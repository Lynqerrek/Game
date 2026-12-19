import { ColliderBox } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { PlayerMotionState } from './state';

const RADIUS = CONTROLLER_CONSTANTS.RADIUS;
const RADIUS_SQ = RADIUS * RADIUS;
const OVERHEAD_R_SQ = (RADIUS * 0.9) * (RADIUS * 0.9);
const FIT_R_SQ = (RADIUS * 0.92) * (RADIUS * 0.92);
const STEP_R_SQ = (RADIUS * 0.85) * (RADIUS * 0.85);

export function circleIntersectsAABBSq(cx: number, cz: number, rSq: number, b: ColliderBox): boolean {
  const closestX = cx < b.minX ? b.minX : cx > b.maxX ? b.maxX : cx;
  const closestZ = cz < b.minZ ? b.minZ : cz > b.maxZ ? b.maxZ : cz;
  const dx = cx - closestX;
  const dz = cz - closestZ;
  return dx * dx + dz * dz < rSq;
}

export function circleIntersectsAABB(
  cx: number,
  cz: number,
  r: number,
  b: ColliderBox,
): boolean {
  return circleIntersectsAABBSq(cx, cz, r * r, b);
}

export function collectNearbyColliders(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  allColliders: ColliderBox[],
  out: ColliderBox[],
): void {
  out.length = 0;
  for (let i = 0; i < allColliders.length; i++) {
    const b = allColliders[i];
    if (b.disabled || b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) {
      continue;
    }
    out.push(b);
  }
}

export function checkOverheadBlocked(
  state: PlayerMotionState,
  colliders: ColliderBox[],
): boolean {
  const len = colliders.length;
  if (len === 0) return false;
  const minY = state.feetY + CONTROLLER_CONSTANTS.CROUCH_HEIGHT + 0.04;
  const maxY = state.feetY + CONTROLLER_CONSTANTS.STAND_HEIGHT;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABBSq(state.posX, state.posZ, OVERHEAD_R_SQ, b)) return true;
  }
  return false;
}

export function canFitAtHeight(
  x: number,
  y: number,
  z: number,
  height: number,
  colliders: ColliderBox[],
): boolean {
  const len = colliders.length;
  if (len === 0) return true;
  const minY = y + 0.04;
  const maxY = y + height;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABBSq(x, z, FIT_R_SQ, b)) return false;
  }
  return true;
}

export function tryStepUp(state: PlayerMotionState, colliders: ColliderBox[]): void {
  const len = colliders.length;
  if (len === 0 || (!state.isGrounded && state.velY < -0.25)) return;
  let highestStepY = state.feetY;
  const minStepY = state.feetY + 0.01;
  const maxStepY = state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minStepY || b.maxY > maxStepY) continue;
    if (b.maxY > highestStepY && circleIntersectsAABBSq(state.posX, state.posZ, STEP_R_SQ, b)) {
      highestStepY = b.maxY;
    }
  }
  if (highestStepY > state.feetY + 0.005) {
    if (canFitAtHeight(state.posX, highestStepY, state.posZ, state.currentHeight, colliders)) {
      const delta = highestStepY - state.feetY;
      state.feetY = highestStepY;
      state.velY = 0;
      state.isGrounded = true;
      state.stepSmoothOffset -= delta;
    }
  }
}

export function resolveHorizontalCollisions(
  state: PlayerMotionState,
  colliders: ColliderBox[],
): void {
  const len = colliders.length;
  if (len === 0) return;
  const stepClearance =
    !state.isGrounded && state.velY < -0.25 ? 0.08 : CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let pass = 0; pass < 4; pass++) {
    const minY = state.feetY + stepClearance;
    const maxY = state.feetY + state.currentHeight;
    let resolvedAny = false;

    for (let i = 0; i < len; i++) {
      const b = colliders[i];
      if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;

      const closestX = state.posX < b.minX ? b.minX : state.posX > b.maxX ? b.maxX : state.posX;
      const closestZ = state.posZ < b.minZ ? b.minZ : state.posZ > b.maxZ ? b.maxZ : state.posZ;
      const dx = state.posX - closestX;
      const dz = state.posZ - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= RADIUS_SQ) continue;

      resolvedAny = true;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = RADIUS - dist;
        state.posX += (dx / dist) * push;
        state.posZ += (dz / dist) * push;
      } else {
        const pL = Math.abs(state.posX - b.minX);
        const pR = Math.abs(b.maxX - state.posX);
        const pF = Math.abs(state.posZ - b.minZ);
        const pB = Math.abs(b.maxZ - state.posZ);
        const m = Math.min(pL, pR, pF, pB);
        if (m === pL) state.posX = b.minX - RADIUS;
        else if (m === pR) state.posX = b.maxX + RADIUS;
        else if (m === pF) state.posZ = b.minZ - RADIUS;
        else state.posZ = b.maxZ + RADIUS;
      }
    }

    if (!resolvedAny) break;
  }
}

export function probeGroundYAt(
  x: number,
  feetY: number,
  z: number,
  colliders: ColliderBox[],
): number {
  const len = colliders.length;
  if (len === 0) return 0;
  let groundY = 0;
  const maxProbeY = feetY + 0.08;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item') continue;
    if (b.maxY <= maxProbeY && b.maxY > groundY) {
      if (circleIntersectsAABBSq(x, z, FIT_R_SQ, b)) {
        groundY = b.maxY;
      }
    }
  }
  return groundY;
}

export function probeGroundY(state: PlayerMotionState, colliders: ColliderBox[]): number {
  return probeGroundYAt(state.posX, state.feetY, state.posZ, colliders);
}
