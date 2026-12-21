import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import { collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  ARENA_ITEM_BOUND,
  ARENA_WALK_BOUND,
  canPlayerFitPosture,
  computeOrientedHalfHeight,
  DEFAULT_ITEM_HALF_HEIGHT,
  DEFAULT_ITEM_RADIUS,
  findSceneRoot,
  hasClearLineOfSight,
  isEmbeddedInItemCollider,
  probeItemSupportY,
  probeWalkablePlayerGroundY,
} from './pickupPhysics';
import { PlayerMotionState } from './state';

const PROBE_RADII = [0.55, 0.95, 1.15, 1.35, 1.65, 2.0] as const;
const PROBE_ANGLES = 12;
const PROBE_COS = Array.from({ length: PROBE_ANGLES }, (_, i) =>
  Math.cos((i * Math.PI * 2) / PROBE_ANGLES),
);
const PROBE_SIN = Array.from({ length: PROBE_ANGLES }, (_, i) =>
  Math.sin((i * Math.PI * 2) / PROBE_ANGLES),
);
const RECOVERY_OFFSETS: readonly [number, number][] = [
  [0.42, 0],
  [0.24, 0],
  [0, 0],
  [-0.22, 0],
  [0.28, 0.28],
  [0.28, -0.28],
];

export interface SafeAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export function updateSafeAnchor(
  anchor: SafeAnchor | null,
  state: PlayerMotionState,
  colliders: ColliderBox[],
  scratch: ColliderBox[],
): SafeAnchor | null {
  if (
    !state.isGrounded ||
    !Number.isFinite(state.posX) ||
    !Number.isFinite(state.feetY) ||
    !Number.isFinite(state.posZ) ||
    !Number.isFinite(state.yaw)
  ) {
    return anchor;
  }
  if (
    Math.abs(state.posX) > ARENA_WALK_BOUND ||
    Math.abs(state.posZ) > ARENA_WALK_BOUND ||
    state.feetY < -0.02 ||
    state.feetY > 3.6
  ) {
    return anchor;
  }

  // Fast-path: skip collider query when standing still at the exact same safe anchor position
  if (
    anchor &&
    Math.abs(state.posX - anchor.x) < 1e-4 &&
    Math.abs(state.feetY - anchor.y) < 1e-4 &&
    Math.abs(state.posZ - anchor.z) < 1e-4
  ) {
    anchor.yaw = state.yaw;
    return anchor;
  }

  collectNearbyColliders(
    state.posX - 0.8,
    state.posX + 0.8,
    state.posZ - 0.8,
    state.posZ + 0.8,
    colliders,
    scratch,
  );
  if (isEmbeddedInItemCollider(state.posX, state.feetY + 0.1, state.posZ, 0.05, scratch)) {
    return anchor;
  }

  if (!anchor) {
    return { x: state.posX, y: state.feetY, z: state.posZ, yaw: state.yaw };
  }
  anchor.x = state.posX;
  anchor.y = state.feetY;
  anchor.z = state.posZ;
  anchor.yaw = state.yaw;
  return anchor;
}

export function isPickupReachable(
  x: number,
  y: number,
  z: number,
  halfH: number,
  itemR: number,
  colliders: ColliderBox[],
  scratch: ColliderBox[],
): boolean {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    Math.abs(x) > ARENA_ITEM_BOUND ||
    Math.abs(z) > ARENA_ITEM_BOUND ||
    y < 0.01 ||
    y > 7.0
  ) {
    return false;
  }

  collectNearbyColliders(x - 2.6, x + 2.6, z - 2.6, z + 2.6, colliders, scratch);

  if (isEmbeddedInItemCollider(x, y, z, Math.max(0.03, itemR * 0.42), scratch)) {
    return false;
  }

  const maxReach = CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE - 0.12;
  const maxReachSq = maxReach * maxReach;
  const targetY = y + 0.015;
  const itemBottomY = y - halfH;

  const checkSpot = (px: number, pz: number): boolean => {
    if (Math.abs(px) > ARENA_WALK_BOUND || Math.abs(pz) > ARENA_WALK_BOUND) return false;
    const gy = probeWalkablePlayerGroundY(px, pz, y, scratch);
    if (itemBottomY > gy + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT + 0.12) return false;

    const dx = x - px;
    const dz = z - pz;
    const horizSq = dx * dx + dz * dz;
    if (horizSq > maxReachSq) return false;

    if (canPlayerFitPosture(px, gy, pz, CONTROLLER_CONSTANTS.STAND_HEIGHT, scratch)) {
      const eyeY = gy + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      const dy = targetY - eyeY;
      if (
        horizSq + dy * dy <= maxReachSq &&
        hasClearLineOfSight(px, eyeY, pz, x, targetY, z, scratch)
      ) {
        return true;
      }
    }

    if (canPlayerFitPosture(px, gy, pz, CONTROLLER_CONSTANTS.CROUCH_HEIGHT, scratch)) {
      const eyeY = gy + CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT;
      const dy = targetY - eyeY;
      if (
        horizSq + dy * dy <= maxReachSq &&
        hasClearLineOfSight(px, eyeY, pz, x, targetY, z, scratch)
      ) {
        return true;
      }
    }

    return false;
  };

  if (checkSpot(x, z)) return true;

  for (let rIdx = 0; rIdx < PROBE_RADII.length; rIdx++) {
    const r = PROBE_RADII[rIdx];
    for (let aIdx = 0; aIdx < PROBE_ANGLES; aIdx++) {
      const px = x + PROBE_COS[aIdx] * r;
      const pz = z + PROBE_SIN[aIdx] * r;
      if (checkSpot(px, pz)) return true;
    }
  }

  return false;
}

export function recoverPickupItem(
  item: PickupItem,
  colliders: ColliderBox[],
  safeAnchor: SafeAnchor | null,
  worldScene: THREE.Scene | null,
  nearbyScratch: ColliderBox[],
  recoveryScratch: ColliderBox[],
): THREE.Scene | null {
  const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
  const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;

  let rx = item.spawnX ?? -2.6;
  let ry = item.spawnY ?? 0.76 + halfH;
  let rz = item.spawnZ ?? 5.2;
  let rYaw = item.spawnYaw ?? 0.35;
  let found = false;

  if (safeAnchor) {
    const fwdX = -Math.sin(safeAnchor.yaw);
    const fwdZ = -Math.cos(safeAnchor.yaw);
    const rightX = Math.cos(safeAnchor.yaw);
    const rightZ = -Math.sin(safeAnchor.yaw);

    for (let i = 0; i < RECOVERY_OFFSETS.length; i++) {
      const [fwdDist, latDist] = RECOVERY_OFFSETS[i];
      const cx = safeAnchor.x + fwdX * fwdDist + rightX * latDist;
      const cz = safeAnchor.z + fwdZ * fwdDist + rightZ * latDist;
      if (Math.abs(cx) > ARENA_WALK_BOUND - 0.1 || Math.abs(cz) > ARENA_WALK_BOUND - 0.1) {
        continue;
      }
      collectNearbyColliders(cx - 1.0, cx + 1.0, cz - 1.0, cz + 1.0, colliders, recoveryScratch);
      const supportY = probeItemSupportY(cx, safeAnchor.y + 0.35, cz, 0.018, recoveryScratch);
      if (Math.abs(supportY - safeAnchor.y) > 0.3) continue;

      const cy = supportY + halfH;
      if (isPickupReachable(cx, cy, cz, halfH, itemR, colliders, nearbyScratch)) {
        rx = cx;
        ry = cy;
        rz = cz;
        rYaw = safeAnchor.yaw - 0.35;
        found = true;
        break;
      }
    }
  }

  if (!found) {
    const sx = item.spawnX ?? -2.6;
    const sy = item.spawnY ?? 0.76 + halfH;
    const sz = item.spawnZ ?? 5.2;
    if (isPickupReachable(sx, sy, sz, halfH, itemR, colliders, nearbyScratch)) {
      rx = sx;
      ry = sy;
      rz = sz;
      rYaw = item.spawnYaw ?? 0.35;
    } else {
      rx = 0;
      ry = halfH;
      rz = 4.5;
      rYaw = 0.35;
    }
  }

  const nextSceneRoot = worldScene ?? findSceneRoot(item.mesh);
  if (nextSceneRoot && item.mesh.parent !== nextSceneRoot) {
    nextSceneRoot.add(item.mesh);
  }

  item.isHeld = false;
  item.hitMesh.visible = true;
  item.mesh.matrixAutoUpdate = true;
  item.mesh.traverse((child) => {
    if ((child as THREE.Mesh).isMesh && child !== item.hitMesh) {
      child.castShadow = true;
    }
  });
  item.mesh.position.set(rx, ry, rz);
  item.mesh.rotation.order = 'YXZ';
  item.mesh.rotation.set(0, rYaw, 0);
  item.mesh.updateMatrixWorld(true);

  item.centerX = rx;
  item.centerY = ry;
  item.centerZ = rz;
  return nextSceneRoot;
}

export function verifyPickupItemAtRest(
  item: PickupItem,
  colliders: ColliderBox[],
  nearbyScratch: ColliderBox[],
  recoveryScratch: ColliderBox[],
): boolean {
  const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
  const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;
  const effHalfH = computeOrientedHalfHeight(
    item.mesh.rotation.x,
    item.mesh.rotation.z,
    item.halfWidth ?? itemR * 0.85,
    halfH,
    item.halfDepth ?? itemR * 0.55,
  );

  if (
    !Number.isFinite(item.centerX) ||
    !Number.isFinite(item.centerY) ||
    !Number.isFinite(item.centerZ) ||
    Math.abs(item.centerX) > ARENA_ITEM_BOUND ||
    Math.abs(item.centerZ) > ARENA_ITEM_BOUND ||
    item.centerY < 0.01 ||
    item.centerY > 7.0
  ) {
    return false;
  }

  collectNearbyColliders(
    item.centerX - 1.2,
    item.centerX + 1.2,
    item.centerZ - 1.2,
    item.centerZ + 1.2,
    colliders,
    recoveryScratch,
  );

  const supportY = probeItemSupportY(
    item.centerX,
    item.centerY - effHalfH + 0.04,
    item.centerZ,
    0.018,
    recoveryScratch,
  );
  if (item.centerY - effHalfH > supportY + 0.035) {
    return false;
  }

  return isPickupReachable(item.centerX, item.centerY, item.centerZ, effHalfH, itemR, colliders, nearbyScratch);
}
