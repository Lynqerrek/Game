import { ColliderBox } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { PlayerMotionState } from './state';

export function circleIntersectsAABB(
  cx: number,
  cz: number,
  r: number,
  b: ColliderBox,
): boolean {
  const closestX = Math.max(b.minX, Math.min(cx, b.maxX));
  const closestZ = Math.max(b.minZ, Math.min(cz, b.maxZ));
  const dx = cx - closestX;
  const dz = cz - closestZ;
  return dx * dx + dz * dz < r * r;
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
  const r = CONTROLLER_CONSTANTS.RADIUS * 0.9;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABB(state.posX, state.posZ, r, b)) return true;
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
  const r = CONTROLLER_CONSTANTS.RADIUS * 0.92;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABB(x, z, r, b)) return false;
  }
  return true;
}

export function tryStepUp(state: PlayerMotionState, colliders: ColliderBox[]): void {
  const len = colliders.length;
  if (len === 0 || (!state.isGrounded && state.velY < -0.25)) return;
  let highestStepY = state.feetY;
  const r = CONTROLLER_CONSTANTS.RADIUS * 0.85;
  const minStepY = state.feetY + 0.01;
  const maxStepY = state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled || b.maxY <= minStepY || b.maxY > maxStepY) {
      continue;
    }
    if (b.maxY > highestStepY && circleIntersectsAABB(state.posX, state.posZ, r, b)) {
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
  const r = CONTROLLER_CONSTANTS.RADIUS;
  const rSq = r * r;
  for (let pass = 0; pass < 3; pass++) {
    const minY = state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET;
    const maxY = state.feetY + state.currentHeight;
    let resolvedAny = false;

    for (let i = 0; i < len; i++) {
      const b = colliders[i];
      if (b.disabled || b.maxY <= minY || b.minY >= maxY) continue;

      const closestX = state.posX < b.minX ? b.minX : state.posX > b.maxX ? b.maxX : state.posX;
      const closestZ = state.posZ < b.minZ ? b.minZ : state.posZ > b.maxZ ? b.maxZ : state.posZ;
      const dx = state.posX - closestX;
      const dz = state.posZ - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= rSq) continue;

      resolvedAny = true;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = r - dist;
        state.posX += (dx / dist) * push;
        state.posZ += (dz / dist) * push;
      } else {
        const pL = Math.abs(state.posX - b.minX);
        const pR = Math.abs(b.maxX - state.posX);
        const pF = Math.abs(state.posZ - b.minZ);
        const pB = Math.abs(b.maxZ - state.posZ);
        const m = Math.min(pL, pR, pF, pB);
        if (m === pL) state.posX = b.minX - r;
        else if (m === pR) state.posX = b.maxX + r;
        else if (m === pF) state.posZ = b.minZ - r;
        else state.posZ = b.maxZ + r;
      }
    }

    if (!resolvedAny) break;
  }
}

export function probeGroundY(state: PlayerMotionState, colliders: ColliderBox[]): number {
  const len = colliders.length;
  if (len === 0) return 0;
  let groundY = 0;
  const r = CONTROLLER_CONSTANTS.RADIUS * 0.92;
  const maxProbeY = state.feetY + 0.08;
  for (let i = 0; i < len; i++) {
    const b = colliders[i];
    if (b.disabled) continue;
    if (b.maxY <= maxProbeY && b.maxY > groundY) {
      if (circleIntersectsAABB(state.posX, state.posZ, r, b)) {
        groundY = b.maxY;
      }
    }
  }
  return groundY;
}
