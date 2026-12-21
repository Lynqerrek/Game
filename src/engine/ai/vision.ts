import { collectNearbyColliders } from '../controller/collision';
import type { ColliderBox } from '../types';
import { isEnemyVisionBlocker } from './collision';
import { segmentIntersectsAABB } from './math';
import type { EnemyAIConfig, EnemyAIPlayerTarget, EnemyVisionResult } from './types';

// Player body geometry matches controller/constants.ts (STAND_EYE_HEIGHT=1.40, CROUCH_EYE_HEIGHT=0.54)
const STAND_HEAD_Y = 1.50;
const STAND_EYE_Y = 1.40;
const STAND_SHOULDER_Y = 1.30;
const STAND_CHEST_Y = 1.08;
const STAND_HIP_Y = 0.84;
const SHOULDER_HALF_W = 0.16;

const CROUCH_EYE_Y = 0.54;
const CROUCH_TORSO_Y = 0.36;

function collectVisionBlockers(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
): void {
  collectNearbyColliders(minX, maxX, minZ, maxZ, colliders, buffer);
  let write = 0;
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (!isEnemyVisionBlocker(b)) continue;
    if (b.maxY < minY || b.minY > maxY) continue;
    buffer[write++] = b;
  }
  buffer.length = write;
}

function isSegmentClearCached(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  blockers: ColliderBox[],
): boolean {
  for (let i = 0; i < blockers.length; i++) {
    if (segmentIntersectsAABB(ax, ay, az, bx, by, bz, blockers[i])) {
      return false;
    }
  }
  return true;
}

export function hasLineOfSight3D(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
): boolean {
  const minX = ax < bx ? ax : bx;
  const maxX = ax > bx ? ax : bx;
  const minY = ay < by ? ay : by;
  const maxY = ay > by ? ay : by;
  const minZ = az < bz ? az : bz;
  const maxZ = az > bz ? az : bz;
  collectVisionBlockers(minX, maxX, minY, maxY, minZ, maxZ, colliders, buffer);
  return isSegmentClearCached(ax, ay, az, bx, by, bz, buffer);
}

/**
 * Fast slab ray-vs-AABB distance against cached enemy vision blockers (returns hit distance in [0, maxDist]).
 */
export function raycastVisionDistance(
  ox: number,
  oy: number,
  oz: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
  blockers: readonly ColliderBox[],
): number {
  let best = maxDist;
  const invX = Math.abs(dirX) > 1e-8 ? 1 / dirX : 1e12;
  const invZ = Math.abs(dirZ) > 1e-8 ? 1 / dirZ : 1e12;
  for (let i = 0; i < blockers.length; i++) {
    const b = blockers[i];
    if (oy < b.minY || oy > b.maxY) continue;
    let tx1 = (b.minX - ox) * invX;
    let tx2 = (b.maxX - ox) * invX;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    let tz1 = (b.minZ - oz) * invZ;
    let tz2 = (b.maxZ - oz) * invZ;
    if (tz1 > tz2) {
      const tmp = tz1;
      tz1 = tz2;
      tz2 = tmp;
    }
    const tEnter = tx1 > tz1 ? tx1 : tz1;
    const tExit = tx2 < tz2 ? tx2 : tz2;
    if (tExit >= 0 && tEnter <= tExit && tEnter >= 0 && tEnter < best) {
      best = tEnter;
    }
  }
  return best;
}

export function collectVisionBlockersInBox(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
): void {
  collectVisionBlockers(minX, maxX, minY, maxY, minZ, maxZ, colliders, buffer);
}

/**
 * Multi-point visibility sensor (zero-allocation, single-pass broadphase):
 * - Standing behind a table (0.76m), chest (0.78m), cabinet (0.945m), or vault wall (1.12m)
 *   exposes head, eyes, and shoulders above the cover so the enemy spots you clearly.
 * - Crouching behind a table keeps you hidden below the 0.76m tabletop.
 * - Closed doors, full walls, and pillars completely block line of sight.
 * - Hidden players inside hiding spots are never directly visible.
 */
export function detectPlayer(
  x: number,
  y: number,
  z: number,
  yaw: number,
  player: EnemyAIPlayerTarget,
  colliders: ColliderBox[],
  losBuffer: ColliderBox[],
  config: EnemyAIConfig,
  out: EnemyVisionResult,
  eyePitch = 0,
  eyeBlink = 0,
  omniVision = false,
  xrayVision = false,
  senseOnly = false,
  inActiveChase = false,
  inAlertSearch = false,
): EnemyVisionResult {
  out.visible = false;
  out.distance = Infinity;
  out.angleRad = Math.PI;
  out.foveaFactor = 0;
  out.exposureFraction = 0;

  if (player.isHidden) return out;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    !Number.isFinite(yaw) ||
    !Number.isFinite(player.posX) ||
    !Number.isFinite(player.posZ) ||
    !Number.isFinite(player.feetY)
  ) {
    return out;
  }

  const dy = player.feetY - y;
  if (dy > 4.2 || dy < -4.2) return out;

  const dx = player.posX - x;
  const dz = player.posZ - z;
  const distSq = dx * dx + dz * dz;

  const isAlert = inActiveChase || inAlertSearch;
  const safePitch = Number.isFinite(eyePitch) ? eyePitch : 0;
  // Alert sight sharpening: while actively hunting or searching, she scans slightly farther (~1.12x)
  // without vertical pitch blind spots. Calm patrol keeps fair pitch trade-offs.
  let maxSight = senseOnly ? 0 : player.isCrouched ? config.sightRangeCrouch : config.sightRangeStand;
  if (!senseOnly && isAlert) {
    maxSight *= 1.12;
  } else if (!senseOnly) {
    if (safePitch < -0.14) {
      if (player.isCrouched && dy < 0.4) maxSight *= 0.55;
      else if (dy > 0.8) maxSight *= 1.2;
    } else if (safePitch > 0.14) {
      if (player.isCrouched && dy < 0.5) maxSight *= 1.22;
      else if (dy > 1.2) maxSight *= 0.55;
    }
  }
  const senseRange = player.isCrouched ? config.senseRangeCrouch : config.senseRangeStand;
  const effectiveRange = maxSight > senseRange ? maxSight : senseRange;
  if (effectiveRange <= 0 || distSq > effectiveRange * effectiveRange) return out;

  const dist = Math.sqrt(distSq);
  const inSenseRadius = senseRange > 0 && dist <= senseRange;
  // During active chase, brushing right past her elbow/shoulder still triggers close-contact LOS tracking
  // (walls, closed doors, and hiding spots still block it completely).
  const chaseCloseReflex =
    !senseOnly &&
    inActiveChase &&
    dist <= (player.isCrouched ? 1.05 : 1.55);
  const safeBlink = Number.isFinite(eyeBlink) ? eyeBlink : 0;
  // Brief natural blink window: momentarily misses new visual acquisition when eyelids seal shut,
  // but never disables non-visual proximity sense (bloodhound / senseRadius).
  if (!inSenseRadius && !chaseCloseReflex && (senseOnly || safeBlink > 0.80)) return out;
  if (!inSenseRadius && dist > maxSight) return out;

  let angleRad = 0;
  let foveaFactor = 1;
  if (dist > 1e-4) {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rawDot = (dx * fwdX + dz * fwdZ) / dist;
    const clampedDot = rawDot > 1 ? 1 : rawDot < -1 ? -1 : rawDot;
    angleRad = Math.acos(clampedDot);
    // Strict cone alignment: never see outside the visible FOV cone drawn on the floor.
    if (!omniVision && !inSenseRadius && !chaseCloseReflex && rawDot < config.cosHalfFov) return out;
    foveaFactor =
      omniVision || inSenseRadius || chaseCloseReflex
        ? 1
        : config.fovHalfAngleRad > 1e-4
          ? Math.max(0, Math.min(1, 1 - angleRad / config.fovHalfAngleRad))
          : 1;
    // Outer peripheral rim tapers sight range slightly so starting-angle peeks feel fair (never outside close range).
    if (!omniVision && !inSenseRadius && !chaseCloseReflex && !inActiveChase && foveaFactor < 0.25) {
      const edgeScale = 0.86 + (foveaFactor / 0.25) * 0.14;
      if (dist > maxSight * edgeScale) return out;
    }
  }
  out.angleRad = angleRad;
  out.foveaFactor = foveaFactor;

  if (xrayVision) {
    out.visible = true;
    out.distance = dist;
    out.pointX = player.posX;
    out.pointY = player.feetY + (player.isCrouched ? CROUCH_EYE_Y : STAND_EYE_Y);
    out.pointZ = player.posZ;
    out.exposureFraction = 1;
    return out;
  }

  const eyeY = y + config.eyeHeight;

  if (player.isCrouched) {
    const tyEye = player.feetY + CROUCH_EYE_Y;
    const tyTorso = player.feetY + CROUCH_TORSO_Y;
    collectVisionBlockers(
      x < player.posX ? x : player.posX,
      x > player.posX ? x : player.posX,
      Math.min(eyeY, tyTorso),
      Math.max(eyeY, tyEye),
      z < player.posZ ? z : player.posZ,
      z > player.posZ ? z : player.posZ,
      colliders,
      losBuffer,
    );
    let clearCount = 0;
    if (isSegmentClearCached(x, eyeY, z, player.posX, tyEye, player.posZ, losBuffer)) {
      if (clearCount === 0) {
        out.pointX = player.posX;
        out.pointY = tyEye;
        out.pointZ = player.posZ;
      }
      clearCount++;
    }
    if (isSegmentClearCached(x, eyeY, z, player.posX, tyTorso, player.posZ, losBuffer)) {
      if (clearCount === 0) {
        out.pointX = player.posX;
        out.pointY = tyTorso;
        out.pointZ = player.posZ;
      }
      clearCount++;
    }
    if (clearCount > 0) {
      out.visible = true;
      out.distance = dist;
      out.exposureFraction = clearCount / 2;
    }
    return out;
  }

  // Standing: single broadphase query expanded by shoulder half-width covers all 6 rays
  const checkShoulders = dist > 0.25;
  const padXZ = checkShoulders ? SHOULDER_HALF_W : 0;
  const tyHead = player.feetY + STAND_HEAD_Y;
  const tyEye = player.feetY + STAND_EYE_Y;
  const tyChest = player.feetY + STAND_CHEST_Y;
  const tyHip = player.feetY + STAND_HIP_Y;
  collectVisionBlockers(
    (x < player.posX ? x : player.posX) - padXZ,
    (x > player.posX ? x : player.posX) + padXZ,
    Math.min(eyeY, tyHip),
    Math.max(eyeY, tyHead),
    (z < player.posZ ? z : player.posZ) - padXZ,
    (z > player.posZ ? z : player.posZ) + padXZ,
    colliders,
    losBuffer,
  );

  // Test all exposed body points so partial peeks around corners scale suspicion fairly
  const p0 = safePitch > 0.05 || dy < -0.35 ? tyHead : tyEye;
  const p1 = p0 === tyHead ? tyEye : tyHead;
  let clearCount = 0;
  const totalRays = checkShoulders ? 6 : 4;

  if (isSegmentClearCached(x, eyeY, z, player.posX, p0, player.posZ, losBuffer)) {
    out.pointX = player.posX;
    out.pointY = p0;
    out.pointZ = player.posZ;
    clearCount++;
  }
  if (isSegmentClearCached(x, eyeY, z, player.posX, p1, player.posZ, losBuffer)) {
    if (clearCount === 0) {
      out.pointX = player.posX;
      out.pointY = p1;
      out.pointZ = player.posZ;
    }
    clearCount++;
  }
  if (isSegmentClearCached(x, eyeY, z, player.posX, tyChest, player.posZ, losBuffer)) {
    if (clearCount === 0) {
      out.pointX = player.posX;
      out.pointY = tyChest;
      out.pointZ = player.posZ;
    }
    clearCount++;
  }
  if (isSegmentClearCached(x, eyeY, z, player.posX, tyHip, player.posZ, losBuffer)) {
    if (clearCount === 0) {
      out.pointX = player.posX;
      out.pointY = tyHip;
      out.pointZ = player.posZ;
    }
    clearCount++;
  }

  // Shoulder offsets perpendicular to the view ray
  if (checkShoulders) {
    const px = (-dz / dist) * SHOULDER_HALF_W;
    const pz = (dx / dist) * SHOULDER_HALF_W;
    const sy = player.feetY + STAND_SHOULDER_Y;
    if (isSegmentClearCached(x, eyeY, z, player.posX + px, sy, player.posZ + pz, losBuffer)) {
      if (clearCount === 0) {
        out.pointX = player.posX + px;
        out.pointY = sy;
        out.pointZ = player.posZ + pz;
      }
      clearCount++;
    }
    if (isSegmentClearCached(x, eyeY, z, player.posX - px, sy, player.posZ - pz, losBuffer)) {
      if (clearCount === 0) {
        out.pointX = player.posX - px;
        out.pointY = sy;
        out.pointZ = player.posZ - pz;
      }
      clearCount++;
    }
  }

  if (clearCount > 0) {
    out.visible = true;
    out.distance = dist;
    out.exposureFraction = clearCount / totalRays;
  }

  return out;
}
