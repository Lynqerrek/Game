import * as THREE from 'three';
import { ColliderBox } from '../types';
import { circleIntersectsAABB } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';

export const PICKUP_RAISE_DURATION = 0.28;
export const DEFAULT_ITEM_HALF_HEIGHT = 0.04;
export const DEFAULT_ITEM_RADIUS = 0.135;
export const THROW_SPEED = 3.25;
export const ITEM_GRAVITY = 24.0;
export const ARENA_ITEM_BOUND = 14.55;
export const ARENA_WALK_BOUND = 14.43;
export const MAX_DROP_STALL_TIME = 3.5;

export function wrapAngleDelta(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export function nearestBoxFaceTarget(angle: number, halfExtent: number, halfH: number): number {
  const a = Math.atan2(Math.sin(angle), Math.cos(angle));
  const tipLimit = Math.atan2(halfExtent, halfH);
  let wrappedTarget: number;
  if (Math.abs(a) <= tipLimit) {
    wrappedTarget = 0;
  } else if (Math.abs(a) >= Math.PI - tipLimit) {
    wrappedTarget = a >= 0 ? Math.PI : -Math.PI;
  } else {
    wrappedTarget = a >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
  }
  return angle + wrapAngleDelta(wrappedTarget - angle);
}

export function stepGravityTip(
  angle: number,
  spin: number,
  target: number,
  dt: number,
): { angle: number; spin: number; settled: boolean } {
  const err = target - angle;
  if (Math.abs(err) <= 0.004 && Math.abs(spin) <= 0.1) {
    return { angle: target, spin: 0, settled: true };
  }
  const dir = Math.sign(err);
  let nextSpin = spin;
  if (nextSpin * dir < 0) {
    nextSpin *= Math.max(0, 1 - 24 * dt);
  }
  const torque = dir * (18 + 38 * Math.sin(Math.min(Math.PI * 0.5, Math.abs(err))));
  nextSpin += torque * dt;
  const nextAngle = angle + nextSpin * dt;
  if ((target - nextAngle) * dir <= 0) {
    return { angle: target, spin: 0, settled: true };
  }
  return { angle: nextAngle, spin: nextSpin, settled: false };
}

export function computeOrientedHalfHeight(
  pitch: number,
  roll: number,
  halfW: number,
  halfH: number,
  halfD: number,
): number {
  const cosP = Math.abs(Math.cos(pitch));
  const sinP = Math.abs(Math.sin(pitch));
  const cosR = Math.abs(Math.cos(roll));
  const sinR = Math.abs(Math.sin(roll));
  return sinR * cosP * halfW + cosR * cosP * halfH + sinP * halfD;
}

export function findSceneRoot(obj: THREE.Object3D): THREE.Scene | null {
  let cur: THREE.Object3D | null = obj;
  while (cur?.parent) cur = cur.parent;
  return cur && (cur as THREE.Scene).isScene ? (cur as THREE.Scene) : null;
}

export function raySegmentIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  b: ColliderBox,
): boolean {
  let tMin = 0;
  let tMax = 1;

  const dx = tx - ox;
  if (Math.abs(dx) < 1e-8) {
    if (ox < b.minX || ox > b.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (b.minX - ox) * inv;
    let t2 = (b.maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  const dy = ty - oy;
  if (Math.abs(dy) < 1e-8) {
    if (oy < b.minY || oy > b.maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (b.minY - oy) * inv;
    let t2 = (b.maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  const dz = tz - oz;
  if (Math.abs(dz) < 1e-8) {
    if (oz < b.minZ || oz > b.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (b.minZ - oz) * inv;
    let t2 = (b.maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMin <= tMax;
}

export function hasClearLineOfSight(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  colliders: ColliderBox[],
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player') continue;
    if (raySegmentIntersectsAABB(ox, oy, oz, tx, ty, tz, b)) return false;
  }
  return true;
}

export function isEmbeddedInItemCollider(
  x: number,
  y: number,
  z: number,
  embedR: number,
  colliders: ColliderBox[],
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player') continue;
    if (y >= b.maxY - 0.015 || y <= b.minY + 0.015) continue;
    if (circleIntersectsAABB(x, z, embedR, b)) return true;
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

      if (distSq >= itemR * itemR) continue;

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
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player' || b.maxY > maxProbeY || b.maxY <= supportY) {
      continue;
    }
    if (circleIntersectsAABB(x, z, supportR, b)) {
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
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player' || b.minY < minProbeY || b.minY >= ceilingY) {
      continue;
    }
    if (circleIntersectsAABB(x, z, supportR, b)) {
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
  const fitR = CONTROLLER_CONSTANTS.RADIUS * 0.92;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY > maxProbeY || b.maxY <= gy) {
      continue;
    }
    if (circleIntersectsAABB(px, pz, fitR, b)) {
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
  const fitR = CONTROLLER_CONSTANTS.RADIUS * 0.92;
  const minY = gy + 0.04;
  const maxY = gy + height;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABB(px, pz, fitR, b)) return false;
  }
  return true;
}
