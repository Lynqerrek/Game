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

/**
 * Flat SoA + dual Compressed Sparse Row (CSR) spatial index:
 * - Zero JS cell-bucket arrays (contiguous Int32Array offsets + indices)
 * - Separate vision index pre-filtered against `collisionMask === 'item'`
 * - Contiguous Float64Array AABBs reject non-overlapping boxes before dereferencing objects
 * - Still checks live `allColliders[idx].disabled` for exact runtime door/lid mutation parity
 */
interface ColliderGridCache {
  source: ColliderBox[];
  length: number;
  minCx: number;
  maxCx: number;
  minCz: number;
  maxCz: number;
  cols: number;
  rows: number;
  minX: Float64Array;
  maxX: Float64Array;
  minY: Float64Array;
  maxY: Float64Array;
  minZ: Float64Array;
  maxZ: Float64Array;
  movOffsets: Int32Array;
  movIndices: Int32Array;
  visOffsets: Int32Array;
  visIndices: Int32Array;
  seenStamp: Int32Array;
  stamp: number;
}

const gridCaches = new WeakMap<ColliderBox[], ColliderGridCache>();

function buildColliderGrid(allColliders: ColliderBox[]): ColliderGridCache {
  const len = allColliders.length;
  const minXArr = new Float64Array(len);
  const maxXArr = new Float64Array(len);
  const minYArr = new Float64Array(len);
  const maxYArr = new Float64Array(len);
  const minZArr = new Float64Array(len);
  const maxZArr = new Float64Array(len);
  const isItemArr = new Uint8Array(len);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < len; i++) {
    const b = allColliders[i];
    const bx0 = b.minX;
    const bx1 = b.maxX;
    const bz0 = b.minZ;
    const bz1 = b.maxZ;
    minXArr[i] = bx0;
    maxXArr[i] = bx1;
    minYArr[i] = b.minY;
    maxYArr[i] = b.maxY;
    minZArr[i] = bz0;
    maxZArr[i] = bz1;
    isItemArr[i] = b.collisionMask === 'item' ? 1 : 0;
    if (bx0 < minX) minX = bx0;
    if (bx1 > maxX) maxX = bx1;
    if (bz0 < minZ) minZ = bz0;
    if (bz1 > maxZ) maxZ = bz1;
  }

  const minCx = Math.floor(minX * INV_CELL_SIZE);
  const maxCx = Math.floor(maxX * INV_CELL_SIZE);
  const minCz = Math.floor(minZ * INV_CELL_SIZE);
  const maxCz = Math.floor(maxZ * INV_CELL_SIZE);
  const cols = maxCx - minCx + 1;
  const rows = maxCz - minCz + 1;
  const cellCount = cols * rows;

  const movCounts = new Int32Array(cellCount);
  const visCounts = new Int32Array(cellCount);

  // Pass 1: count entries per cell for both CSR tables
  for (let i = 0; i < len; i++) {
    const x0 = Math.floor(minXArr[i] * INV_CELL_SIZE) - minCx;
    const x1 = Math.floor(maxXArr[i] * INV_CELL_SIZE) - minCx;
    const z0 = Math.floor(minZArr[i] * INV_CELL_SIZE) - minCz;
    const z1 = Math.floor(maxZArr[i] * INV_CELL_SIZE) - minCz;
    const vis = isItemArr[i] === 0;
    for (let rz = z0; rz <= z1; rz++) {
      const rowOffset = rz * cols;
      for (let cx = x0; cx <= x1; cx++) {
        const key = rowOffset + cx;
        movCounts[key]++;
        if (vis) visCounts[key]++;
      }
    }
  }

  // Prefix sums
  const movOffsets = new Int32Array(cellCount + 1);
  const visOffsets = new Int32Array(cellCount + 1);
  let movSum = 0;
  let visSum = 0;
  for (let k = 0; k < cellCount; k++) {
    movOffsets[k] = movSum;
    movSum += movCounts[k];
    visOffsets[k] = visSum;
    visSum += visCounts[k];
  }
  movOffsets[cellCount] = movSum;
  visOffsets[cellCount] = visSum;

  const movIndices = new Int32Array(movSum);
  const visIndices = new Int32Array(visSum);
  const movCursor = new Int32Array(movOffsets.subarray(0, cellCount));
  const visCursor = new Int32Array(visOffsets.subarray(0, cellCount));

  // Pass 2: scatter collider indices into contiguous CSR arrays
  for (let i = 0; i < len; i++) {
    const x0 = Math.floor(minXArr[i] * INV_CELL_SIZE) - minCx;
    const x1 = Math.floor(maxXArr[i] * INV_CELL_SIZE) - minCx;
    const z0 = Math.floor(minZArr[i] * INV_CELL_SIZE) - minCz;
    const z1 = Math.floor(maxZArr[i] * INV_CELL_SIZE) - minCz;
    const vis = isItemArr[i] === 0;
    for (let rz = z0; rz <= z1; rz++) {
      const rowOffset = rz * cols;
      for (let cx = x0; cx <= x1; cx++) {
        const key = rowOffset + cx;
        movIndices[movCursor[key]++] = i;
        if (vis) visIndices[visCursor[key]++] = i;
      }
    }
  }

  return {
    source: allColliders,
    length: len,
    minCx,
    maxCx,
    minCz,
    maxCz,
    cols,
    rows,
    minX: minXArr,
    maxX: maxXArr,
    minY: minYArr,
    maxY: maxYArr,
    minZ: minZArr,
    maxZ: maxZArr,
    movOffsets,
    movIndices,
    visOffsets,
    visIndices,
    seenStamp: new Int32Array(len),
    stamp: 0,
  };
}

function getGrid(allColliders: ColliderBox[]): ColliderGridCache {
  let grid = gridCaches.get(allColliders);
  if (!grid || grid.length !== allColliders.length) {
    grid = buildColliderGrid(allColliders);
    gridCaches.set(allColliders, grid);
  }
  return grid;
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

  const grid = getGrid(allColliders);
  const cols = grid.cols;
  const x0 = Math.max(0, Math.floor(minX * INV_CELL_SIZE) - grid.minCx);
  const x1 = Math.min(cols - 1, Math.floor(maxX * INV_CELL_SIZE) - grid.minCx);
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
  const offsets = grid.movOffsets;
  const indices = grid.movIndices;
  const bx0 = grid.minX;
  const bx1 = grid.maxX;
  const bz0 = grid.minZ;
  const bz1 = grid.maxZ;

  // Single-cell fast path avoids outer loop + deduplication entirely
  if (x0 === x1 && z0 === z1) {
    const key = z0 * cols + x0;
    const start = offsets[key];
    const end = offsets[key + 1];
    for (let k = start; k < end; k++) {
      const idx = indices[k];
      if (bx1[idx] < minX || bx0[idx] > maxX || bz1[idx] < minZ || bz0[idx] > maxZ) continue;
      const b = allColliders[idx];
      if (b.disabled) continue;
      out.push(b);
    }
    return;
  }

  for (let rz = z0; rz <= z1; rz++) {
    const rowOffset = rz * cols;
    for (let cx = x0; cx <= x1; cx++) {
      const key = rowOffset + cx;
      const start = offsets[key];
      const end = offsets[key + 1];
      for (let k = start; k < end; k++) {
        const idx = indices[k];
        if (seen[idx] === stamp) continue;
        seen[idx] = stamp;
        if (bx1[idx] < minX || bx0[idx] > maxX || bz1[idx] < minZ || bz0[idx] > maxZ) continue;
        const b = allColliders[idx];
        if (b.disabled) continue;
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

  const grid = getGrid(allColliders);
  const cols = grid.cols;
  const x0 = Math.max(0, Math.floor(minX * INV_CELL_SIZE) - grid.minCx);
  const x1 = Math.min(cols - 1, Math.floor(maxX * INV_CELL_SIZE) - grid.minCx);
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
  const offsets = grid.visOffsets;
  const indices = grid.visIndices;
  const bx0 = grid.minX;
  const bx1 = grid.maxX;
  const by0 = grid.minY;
  const by1 = grid.maxY;
  const bz0 = grid.minZ;
  const bz1 = grid.maxZ;

  if (x0 === x1 && z0 === z1) {
    const key = z0 * cols + x0;
    const start = offsets[key];
    const end = offsets[key + 1];
    for (let k = start; k < end; k++) {
      const idx = indices[k];
      if (
        by1[idx] < minY ||
        by0[idx] > maxY ||
        bx1[idx] < minX ||
        bx0[idx] > maxX ||
        bz1[idx] < minZ ||
        bz0[idx] > maxZ
      ) {
        continue;
      }
      const b = allColliders[idx];
      if (b.disabled) continue;
      out.push(b);
    }
    return;
  }

  for (let rz = z0; rz <= z1; rz++) {
    const rowOffset = rz * cols;
    for (let cx = x0; cx <= x1; cx++) {
      const key = rowOffset + cx;
      const start = offsets[key];
      const end = offsets[key + 1];
      for (let k = start; k < end; k++) {
        const idx = indices[k];
        if (seen[idx] === stamp) continue;
        seen[idx] = stamp;
        if (
          by1[idx] < minY ||
          by0[idx] > maxY ||
          bx1[idx] < minX ||
          bx0[idx] > maxX ||
          bz1[idx] < minZ ||
          bz0[idx] > maxZ
        ) {
          continue;
        }
        const b = allColliders[idx];
        if (b.disabled) continue;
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
  let list = colliders;
  if (colliders.length === 0) return false;
  if (colliders.length >= GRID_THRESHOLD) {
    collectNearbyColliders(
      state.posX - RADIUS - 0.05,
      state.posX + RADIUS + 0.05,
      state.posZ - RADIUS - 0.05,
      state.posZ + RADIUS + 0.05,
      colliders,
      scratchNearby,
    );
    list = scratchNearby;
  }
  const len = list.length;
  if (len === 0) return false;
  const minY = state.feetY + CONTROLLER_CONSTANTS.CROUCH_HEIGHT + 0.04;
  const maxY = state.feetY + CONTROLLER_CONSTANTS.STAND_HEIGHT;
  for (let i = 0; i < len; i++) {
    const b = list[i];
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
  let list = colliders;
  if (colliders.length === 0) return true;
  if (colliders.length >= GRID_THRESHOLD) {
    collectNearbyColliders(
      x - RADIUS - 0.05,
      x + RADIUS + 0.05,
      z - RADIUS - 0.05,
      z + RADIUS + 0.05,
      colliders,
      scratchFitNearby,
    );
    list = scratchFitNearby;
  }
  const len = list.length;
  if (len === 0) return true;
  const minY = y + 0.04;
  const maxY = y + height;
  for (let i = 0; i < len; i++) {
    const b = list[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABBSq(x, z, FIT_R_SQ, b)) return false;
  }
  return true;
}

export function tryStepUp(state: PlayerMotionState, colliders: ColliderBox[]): void {
  if (colliders.length === 0 || (!state.isGrounded && state.velY < -0.25)) return;
  let list = colliders;
  if (colliders.length >= GRID_THRESHOLD) {
    collectNearbyColliders(
      state.posX - RADIUS - 0.05,
      state.posX + RADIUS + 0.05,
      state.posZ - RADIUS - 0.05,
      state.posZ + RADIUS + 0.05,
      colliders,
      scratchNearby,
    );
    list = scratchNearby;
  }
  const len = list.length;
  if (len === 0) return;
  let highestStepY = state.feetY;
  const minStepY = state.feetY + 0.01;
  const maxStepY = state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let i = 0; i < len; i++) {
    const b = list[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minStepY || b.maxY > maxStepY) continue;
    if (b.maxY > highestStepY && circleIntersectsAABBSq(state.posX, state.posZ, STEP_R_SQ, b)) {
      highestStepY = b.maxY;
    }
  }
  if (highestStepY > state.feetY + 0.005) {
    if (canFitAtHeight(state.posX, highestStepY, state.posZ, state.currentHeight, list)) {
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
  let list = colliders;
  if (colliders.length >= GRID_THRESHOLD) {
    const pad = RADIUS + 0.5;
    collectNearbyColliders(
      state.posX - pad,
      state.posX + pad,
      state.posZ - pad,
      state.posZ + pad,
      colliders,
      scratchNearby,
    );
    list = scratchNearby;
  }
  const len = list.length;
  if (len === 0) return;
  const stepClearance =
    !state.isGrounded && state.velY < -0.25 ? 0.08 : CONTROLLER_CONSTANTS.STEP_OFFSET;
  for (let pass = 0; pass < 4; pass++) {
    const minY = state.feetY + stepClearance;
    const maxY = state.feetY + state.currentHeight;
    let resolvedAny = false;

    for (let i = 0; i < len; i++) {
      const b = list[i];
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
  let list = colliders;
  if (colliders.length >= GRID_THRESHOLD) {
    collectNearbyColliders(
      x - RADIUS - 0.05,
      x + RADIUS + 0.05,
      z - RADIUS - 0.05,
      z + RADIUS + 0.05,
      colliders,
      scratchNearby,
    );
    list = scratchNearby;
  }
  const len = list.length;
  if (len === 0) return 0;
  let groundY = 0;
  const maxProbeY = feetY + 0.08;
  for (let i = 0; i < len; i++) {
    const b = list[i];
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
