import { ColliderBox } from '../types';
import { circleIntersectsAABBSq } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';

const FIT_R = CONTROLLER_CONSTANTS.RADIUS * 0.92;
const FIT_R_SQ = FIT_R * FIT_R;

export {
  ARENA_ITEM_BOUND,
  ARENA_WALK_BOUND,
  computeOrientedHalfHeight,
  DEFAULT_ITEM_HALF_HEIGHT,
  DEFAULT_ITEM_RADIUS,
  findSceneRoot,
  hasClearLineOfSight,
  ITEM_GRAVITY,
  MAX_DROP_STALL_TIME,
  nearestBoxFaceTarget,
  PICKUP_RAISE_DURATION,
  raySegmentIntersectsAABB,
  stepGravityTip,
  THROW_SPEED,
  wrapAngleDelta,
} from './pickupGeometry';

export function isEmbeddedInItemCollider(
  x: number,
  y: number,
  z: number,
  embedR: number,
  colliders: ColliderBox[],
): boolean {
  const rSq = embedR * embedR;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player') continue;
    if (y >= b.maxY - 0.015 || y <= b.minY + 0.015) continue;
    if (circleIntersectsAABBSq(x, z, rSq, b)) return true;
  }
  return false;
}

export function resolveItemHorizontal(
  drop: { x: number; y: number; z: number; vx: number; vz: number },
  bottomY: number,
  topY: number,
  itemR: number,
  colliders: ColliderBox[],
): { hitWall: boolean; nx: number; nz: number; preVx: number; preVz: number } {
  let hitWall = false;
  let lastNx = 0;
  let lastNz = 0;
  let preVx = drop.vx;
  let preVz = drop.vz;

  const itemRSq = itemR * itemR;
  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (
        b.disabled ||
        b.collisionMask === 'player' ||
        b.maxY <= bottomY + 0.005 ||
        b.minY >= topY - 0.005
      ) {
        continue;
      }

      const closestX = drop.x < b.minX ? b.minX : drop.x > b.maxX ? b.maxX : drop.x;
      const closestZ = drop.z < b.minZ ? b.minZ : drop.z > b.maxZ ? b.maxZ : drop.z;
      const dx = drop.x - closestX;
      const dz = drop.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= itemRSq) continue;

      pushed = true;
      if (!hitWall) {
        preVx = drop.vx;
        preVz = drop.vz;
      }
      hitWall = true;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        lastNx = nx;
        lastNz = nz;
        const push = itemR - dist;
        drop.x += nx * push;
        drop.z += nz * push;
        const vn = drop.vx * nx + drop.vz * nz;
        if (vn < 0) {
          drop.vx -= vn * nx;
          drop.vz -= vn * nz;
          drop.vx *= 0.55;
          drop.vz *= 0.55;
        }
      } else {
        const pL = Math.abs(drop.x - b.minX);
        const pR = Math.abs(b.maxX - drop.x);
        const pF = Math.abs(drop.z - b.minZ);
        const pB = Math.abs(b.maxZ - drop.z);
        const m = Math.min(pL, pR, pF, pB);
        if (m === pL) {
          drop.x = b.minX - itemR;
          lastNx = -1;
          lastNz = 0;
          if (drop.vx > 0) drop.vx = 0;
        } else if (m === pR) {
          drop.x = b.maxX + itemR;
          lastNx = 1;
          lastNz = 0;
          if (drop.vx < 0) drop.vx = 0;
        } else if (m === pF) {
          drop.z = b.minZ - itemR;
          lastNx = 0;
          lastNz = -1;
          if (drop.vz > 0) drop.vz = 0;
        } else {
          drop.z = b.maxZ + itemR;
          lastNx = 0;
          lastNz = 1;
          if (drop.vz < 0) drop.vz = 0;
        }
      }
    }
    if (!pushed) break;
  }
  return { hitWall, nx: lastNx, nz: lastNz, preVx, preVz };
}

export function probeItemSupportY(
  x: number,
  prevBottomY: number,
  z: number,
  supportR: number,
  colliders: ColliderBox[],
): number {
  let supportY = 0;
  const maxProbeY = prevBottomY + 0.04;
  const rSq = supportR * supportR;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player' || b.maxY > maxProbeY || b.maxY <= supportY) {
      continue;
    }
    if (circleIntersectsAABBSq(x, z, rSq, b)) {
      supportY = b.maxY;
    }
  }
  return supportY;
}

export function probeItemCeilingY(
  x: number,
  prevTopY: number,
  z: number,
  supportR: number,
  colliders: ColliderBox[],
): number {
  let ceilingY = Infinity;
  const minProbeY = prevTopY - 0.04;
  const rSq = supportR * supportR;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player' || b.minY < minProbeY || b.minY >= ceilingY) {
      continue;
    }
    if (circleIntersectsAABBSq(x, z, rSq, b)) {
      ceilingY = b.minY;
    }
  }
  return ceilingY;
}

export function probeWalkablePlayerGroundY(
  px: number,
  pz: number,
  itemY: number,
  colliders: ColliderBox[],
): number {
  let maxProbeY = 0.35;
  if (px >= 5.7 && px <= 9.3 && pz >= -1.1 && pz <= 3.9) {
    maxProbeY = 0.85;
  } else if (px >= 9.9 && px <= 14.2 && pz >= -6.0 && pz <= 12.1) {
    maxProbeY = Math.min(3.55, Math.max(0.35, itemY + 0.45));
  }
  let gy = 0;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY > maxProbeY || b.maxY <= gy) {
      continue;
    }
    if (circleIntersectsAABBSq(px, pz, FIT_R_SQ, b)) {
      gy = b.maxY;
    }
  }
  return gy;
}

export function canPlayerFitPosture(
  px: number,
  gy: number,
  pz: number,
  height: number,
  colliders: ColliderBox[],
): boolean {
  const minY = gy + 0.04;
  const maxY = gy + height;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABBSq(px, pz, FIT_R_SQ, b)) return false;
  }
  return true;
}
