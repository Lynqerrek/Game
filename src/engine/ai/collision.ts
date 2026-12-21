import {
  circleIntersectsAABBSq,
  collectNearbyColliders,
} from '../controller/collision';
import type { ColliderBox } from '../types';
import { clamp, segmentIntersectsAABB2DExpanded } from './math';
import type { EnemyAIConfig } from './types';

/**
 * Returns true if a collider blocks enemy movement at [minY, maxY].
 * Intentionally INCLUDES `collisionMask === 'item'` boxes because lockers,
 * cabinets, chests, and beds register sealed solid outer shells under `'item'`,
 * preventing the AI from ever entering inside a hiding spot (even when open).
 */
export function isEnemyMovementBlocker(
  box: ColliderBox,
  minY: number,
  maxY: number,
): boolean {
  if (box.disabled) return false;
  if (box.maxY <= minY || box.minY >= maxY) return false;
  return true;
}

/**
 * Returns true if a collider blocks enemy line-of-sight rays.
 * Skips `collisionMask === 'item'` so vision matches actual visible geometry
 * (walls, closed doors, vault ledges, tables, cabinets, etc.).
 */
export function isEnemyVisionBlocker(box: ColliderBox): boolean {
  return !box.disabled && box.collisionMask !== 'item';
}

export function isCircleBlockedForEnemy(
  px: number,
  pz: number,
  y: number,
  radius: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
  config: EnemyAIConfig,
  ignoreSet?: ReadonlySet<ColliderBox>,
  preCollected = false,
): boolean {
  if (
    px < config.arenaMin ||
    px > config.arenaMax ||
    pz < config.arenaMin ||
    pz > config.arenaMax
  ) {
    return true;
  }
  if (!preCollected) {
    collectNearbyColliders(
      px - radius - 0.1,
      px + radius + 0.1,
      pz - radius - 0.1,
      pz + radius + 0.1,
      colliders,
      buffer,
    );
  }
  const minY = y + config.stepClearance;
  const maxY = y + config.height;
  const rSq = radius * radius;
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (ignoreSet && ignoreSet.has(b)) continue;
    if (!isEnemyMovementBlocker(b, minY, maxY)) continue;
    if (circleIntersectsAABBSq(px, pz, rSq, b)) {
      return true;
    }
  }
  return false;
}

export function isSegmentClearForEnemy(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  pad: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
  config: EnemyAIConfig,
  ignoreSet?: ReadonlySet<ColliderBox>,
): boolean {
  const minX = Math.min(ax, bx) - pad;
  const maxX = Math.max(ax, bx) + pad;
  const minZ = Math.min(az, bz) - pad;
  const maxZ = Math.max(az, bz) + pad;
  collectNearbyColliders(minX, maxX, minZ, maxZ, colliders, buffer);

  const minY = y + config.stepClearance;
  const maxY = y + config.height;
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (ignoreSet && ignoreSet.has(b)) continue;
    if (!isEnemyMovementBlocker(b, minY, maxY)) continue;
    if (segmentIntersectsAABB2DExpanded(ax, az, bx, bz, b, pad)) {
      return false;
    }
  }
  return true;
}

export function resolveEnemyCollisions(
  pos: { x: number; y: number; z: number },
  colliders: ColliderBox[],
  buffer: ColliderBox[],
  config: EnemyAIConfig,
  ignoreSet?: ReadonlySet<ColliderBox>,
): void {
  const r = config.radius;
  const rSq = config.radiusSq;

  collectNearbyColliders(
    pos.x - r - 0.5,
    pos.x + r + 0.5,
    pos.z - r - 0.5,
    pos.z + r + 0.5,
    colliders,
    buffer,
  );
  const len = buffer.length;
  if (len > 0) {
    const minY = pos.y + config.stepClearance;
    const maxY = pos.y + config.height;

    for (let pass = 0; pass < 4; pass++) {
      let resolvedAny = false;
      for (let i = 0; i < len; i++) {
        const b = buffer[i];
        if (ignoreSet && ignoreSet.has(b)) continue;
        if (!isEnemyMovementBlocker(b, minY, maxY)) continue;

        const closestX = pos.x < b.minX ? b.minX : pos.x > b.maxX ? b.maxX : pos.x;
        const closestZ = pos.z < b.minZ ? b.minZ : pos.z > b.maxZ ? b.maxZ : pos.z;
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq >= rSq) continue;

        resolvedAny = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = r - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          const pL = Math.abs(pos.x - b.minX);
          const pR = Math.abs(b.maxX - pos.x);
          const pF = Math.abs(pos.z - b.minZ);
          const pB = Math.abs(b.maxZ - pos.z);
          const m = Math.min(pL, pR, pF, pB);
          if (m === pL) pos.x = b.minX - r;
          else if (m === pR) pos.x = b.maxX + r;
          else if (m === pF) pos.z = b.minZ - r;
          else pos.z = b.maxZ + r;
        }
      }
      if (!resolvedAny) break;
    }
  }

  pos.x = clamp(pos.x, config.arenaMin, config.arenaMax);
  pos.z = clamp(pos.z, config.arenaMin, config.arenaMax);
}

/**
 * Returns the highest walkable supporting surface top at (px, pz) reachable from `currentY`
 * within `config.stepClearance` (so 0.24m stair steps are climbable while 0.76m tables,
 * 0.60m beds, and 1.12m vault walls are not), skipping surfaces blocked overhead.
 */
export function findEnemySupportY(
  px: number,
  pz: number,
  currentY: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
  config: EnemyAIConfig,
  ignoreSet?: ReadonlySet<ColliderBox>,
  preCollected = false,
): number {
  const footMargin = 0.03;
  if (!preCollected) {
    collectNearbyColliders(
      px - footMargin,
      px + footMargin,
      pz - footMargin,
      pz + footMargin,
      colliders,
      buffer,
    );
  }
  const maxStepTop = currentY + config.stepClearance;
  let bestY = 0;

  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (b.disabled || b.collisionMask === 'item') continue;
    if (ignoreSet && ignoreSet.has(b)) continue;
    if (b.maxY <= bestY || b.maxY > maxStepTop) continue;
    if (
      px < b.minX - footMargin ||
      px > b.maxX + footMargin ||
      pz < b.minZ - footMargin ||
      pz > b.maxZ + footMargin
    ) {
      continue;
    }
    // Check headroom above this surface top so the enemy never pops underneath a low ceiling/arch
    const headMin = b.maxY + 0.1;
    const headMax = b.maxY + config.height - 0.06;
    let blockedAbove = false;
    for (let j = 0; j < buffer.length; j++) {
      if (j === i) continue;
      const o = buffer[j];
      if (o.disabled || o.collisionMask === 'item') continue;
      if (ignoreSet && ignoreSet.has(o)) continue;
      if (o.maxY <= headMin || o.minY >= headMax) continue;
      if (px >= o.minX && px <= o.maxX && pz >= o.minZ && pz <= o.maxZ) {
        blockedAbove = true;
        break;
      }
    }
    if (!blockedAbove) {
      bestY = b.maxY;
    }
  }
  return bestY;
}

