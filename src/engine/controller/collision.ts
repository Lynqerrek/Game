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

const GRID_THRESHOLD = 24;
const GRID_CELL_SIZE = 3.0;
const INV_CELL_SIZE = 1 / GRID_CELL_SIZE;

interface ColliderGridCache {
  source: ColliderBox[];
  length: number;
  minCx: number;
  maxCx: number;
  minCz: number;
  maxCz: number;
  cols: number;
  rows: number;
  cells: Array<number[] | undefined>;
  seenStamp: Int32Array;
  stamp: number;
}

const gridCaches = new WeakMap<ColliderBox[], ColliderGridCache>();

function buildColliderGrid(allColliders: ColliderBox[]): ColliderGridCache {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < allColliders.length; i++) {
    const b = allColliders[i];
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }
  const minCx = Math.floor(minX * INV_CELL_SIZE);
  const maxCx = Math.floor(maxX * INV_CELL_SIZE);
  const minCz = Math.floor(minZ * INV_CELL_SIZE);
  const maxCz = Math.floor(maxZ * INV_CELL_SIZE);
  const cols = maxCx - minCx + 1;
  const rows = maxCz - minCz + 1;
  const cells = new Array<number[] | undefined>(cols * rows);

  for (let i = 0; i < allColliders.length; i++) {
    const b = allColliders[i];
    const x0 = Math.floor(b.minX * INV_CELL_SIZE) - minCx;
    const x1 = Math.floor(b.maxX * INV_CELL_SIZE) - minCx;
    const z0 = Math.floor(b.minZ * INV_CELL_SIZE) - minCz;
    const z1 = Math.floor(b.maxZ * INV_CELL_SIZE) - minCz;
    for (let rz = z0; rz <= z1; rz++) {
      const rowOffset = rz * cols;
      for (let cx = x0; cx <= x1; cx++) {
        const key = rowOffset + cx;
        let bucket = cells[key];
        if (!bucket) {
          bucket = [];
          cells[key] = bucket;
        }
        bucket.push(i);
      }
    }
  }

  return {
    source: allColliders,
    length: allColliders.length,
    minCx,
    maxCx,
    minCz,
    maxCz,
    cols,
    rows,
    cells,
    seenStamp: new Int32Array(allColliders.length),
    stamp: 0,
  };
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
  const len = allColliders.length;
  if (len === 0) return;

  if (len < GRID_THRESHOLD) {
    for (let i = 0; i < len; i++) {
      const b = allColliders[i];
      if (b.disabled || b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) {
        continue;
      }
      out.push(b);
    }
    return;
  }

  let grid = gridCaches.get(allColliders);
  if (!grid || grid.length !== len) {
    grid = buildColliderGrid(allColliders);
    gridCaches.set(allColliders, grid);
  }

  const x0 = Math.max(0, Math.floor(minX * INV_CELL_SIZE) - grid.minCx);
  const x1 = Math.min(grid.cols - 1, Math.floor(maxX * INV_CELL_SIZE) - grid.minCx);
  const z0 = Math.max(0, Math.floor(minZ * INV_CELL_SIZE) - grid.minCz);
  const z1 = Math.min(grid.rows - 1, Math.floor(maxZ * INV_CELL_SIZE) - grid.minCz);
  if (x0 > x1 || z0 > z1) return;

  let stamp = grid.stamp + 1;
  if (stamp >= 0x7fffffff) {
    grid.seenStamp.fill(0);
    stamp = 1;
  }
  grid.stamp = stamp;
  const seen = grid.seenStamp;
  const cells = grid.cells;
  const cols = grid.cols;

  for (let rz = z0; rz <= z1; rz++) {
    const rowOffset = rz * cols;
    for (let cx = x0; cx <= x1; cx++) {
      const bucket = cells[rowOffset + cx];
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k++) {
        const idx = bucket[k];
        if (seen[idx] === stamp) continue;
        seen[idx] = stamp;
        const b = allColliders[idx];
        if (b.disabled || b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) {
          continue;
        }
        out.push(b);
      }
    }
  }
}

export function collectVisionBlockersFast(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  allColliders: ColliderBox[],
  out: ColliderBox[],
): void {
  out.length = 0;
  const len = allColliders.length;
  if (len === 0) return;

  if (len < GRID_THRESHOLD) {
    for (let i = 0; i < len; i++) {
      const b = allColliders[i];
      if (
        b.disabled ||
        b.collisionMask === 'item' ||
        b.maxY < minY ||
        b.minY > maxY ||
        b.maxX < minX ||
        b.minX > maxX ||
        b.maxZ < minZ ||
        b.minZ > maxZ
      ) {
        continue;
      }
      out.push(b);
    }
    return;
  }

  let grid = gridCaches.get(allColliders);
  if (!grid || grid.length !== len) {
    grid = buildColliderGrid(allColliders);
    gridCaches.set(allColliders, grid);
  }

  const x0 = Math.max(0, Math.floor(minX * INV_CELL_SIZE) - grid.minCx);
  const x1 = Math.min(grid.cols - 1, Math.floor(maxX * INV_CELL_SIZE) - grid.minCx);
  const z0 = Math.max(0, Math.floor(minZ * INV_CELL_SIZE) - grid.minCz);
  const z1 = Math.min(grid.rows - 1, Math.floor(maxZ * INV_CELL_SIZE) - grid.minCz);
  if (x0 > x1 || z0 > z1) return;

  let stamp = grid.stamp + 1;
  if (stamp >= 0x7fffffff) {
    grid.seenStamp.fill(0);
    stamp = 1;
  }
  grid.stamp = stamp;
  const seen = grid.seenStamp;
  const cells = grid.cells;
  const cols = grid.cols;

  for (let rz = z0; rz <= z1; rz++) {
    const rowOffset = rz * cols;
    for (let cx = x0; cx <= x1; cx++) {
      const bucket = cells[rowOffset + cx];
      if (!bucket) continue;
      for (let k = 0; k < bucket.length; k++) {
        const idx = bucket[k];
        if (seen[idx] === stamp) continue;
        seen[idx] = stamp;
        const b = allColliders[idx];
        if (
          b.disabled ||
          b.collisionMask === 'item' ||
          b.maxY < minY ||
          b.minY > maxY ||
          b.maxX < minX ||
          b.minX > maxX ||
          b.maxZ < minZ ||
          b.minZ > maxZ
        ) {
          continue;
        }
        out.push(b);
      }
    }
  }
}

const scratchNearby: ColliderBox[] = [];
const scratchFitNearby: ColliderBox[] = [];

export function checkOverheadBlocked(
  state: PlayerMotionState,
  colliders: ColliderBox[],
): boolean {
  if (colliders.length === 0) return false;
  collectNearbyColliders(
    state.posX - RADIUS - 0.05,
    state.posX + RADIUS + 0.05,
    state.posZ - RADIUS - 0.05,
    state.posZ + RADIUS + 0.05,
    colliders,
    scratchNearby,
  );
  const len = scratchNearby.length;
  if (len === 0) return false;
  const minY = state.feetY + CONTROLLER_CONSTANTS.CROUCH_HEIGHT + 0.04;
  const maxY = state.feetY + CONTROLLER_CONSTANTS.STAND_HEIGHT;
  for (let i = 0; i < len; i++) {
    const b = scratchNearby[i];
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
  if (colliders.length === 0) return true;
  collectNearbyColliders(
    x - RADIUS - 0.05,
    x + RADIUS + 0.05,
    z - RADIUS - 0.05,
    z + RADIUS + 0.05,
    colliders,
    scratchFitNearby,
  );
  const len = scratchFitNearby.length;
  if (len === 0) return true;
  const minY = y + 0.04;
  const maxY = y + height;
  for (let i = 0; i < len; i++) {
    const b = scratchFitNearby[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABBSq(x, z, FIT_R_SQ, b)) return false;
  }
  return true;
}

export function tryStepUp(state: PlayerMotionState, colliders: ColliderBox[]): void {
  if (colliders.length === 0 || (!state.isGrounded && state.velY < -0.25)) return;
  collectNearbyColliders(
    state.posX - RADIUS - 0.05,
    state.posX + RADIUS + 0.05,
    state.posZ - RADIUS - 0.05,
    state.posZ + RADIUS + 0.05,
    colliders,
    scratchNearby,
  );
  const len = scratchNearby.length;
  if (len === 0) return;
  let highestStepY = state.feetY;
  const minStepY = state.feetY + 0.01;
  const maxStepY = state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let i = 0; i < len; i++) {
    const b = scratchNearby[i];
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
  if (colliders.length === 0) return;
  const pad = RADIUS + 0.5;
  collectNearbyColliders(
    state.posX - pad,
    state.posX + pad,
    state.posZ - pad,
    state.posZ + pad,
    colliders,
    scratchNearby,
  );
  const len = scratchNearby.length;
  if (len === 0) return;
  const stepClearance =
    !state.isGrounded && state.velY < -0.25 ? 0.08 : CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let pass = 0; pass < 4; pass++) {
    const minY = state.feetY + stepClearance;
    const maxY = state.feetY + state.currentHeight;
    let resolvedAny = false;

    for (let i = 0; i < len; i++) {
      const b = scratchNearby[i];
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
  if (colliders.length === 0) return 0;
  collectNearbyColliders(
    x - RADIUS - 0.05,
    x + RADIUS + 0.05,
    z - RADIUS - 0.05,
    z + RADIUS + 0.05,
    colliders,
    scratchNearby,
  );
  const len = scratchNearby.length;
  if (len === 0) return 0;
  let groundY = 0;
  const maxProbeY = feetY + 0.08;
  for (let i = 0; i < len; i++) {
    const b = scratchNearby[i];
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
