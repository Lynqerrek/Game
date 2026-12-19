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
const SHOULDER_HALF_W = 0.16;

const CROUCH_EYE_Y = 0.54;
const CROUCH_TORSO_Y = 0.36;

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
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minZ = Math.min(az, bz);
  const maxZ = Math.max(az, bz);
  collectNearbyColliders(minX, maxX, minZ, maxZ, colliders, buffer);
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (!isEnemyVisionBlocker(b)) continue;
    if (segmentIntersectsAABB(ax, ay, az, bx, by, bz, b)) {
      return false;
    }
  }
  return true;
}

/**
 * Multi-point visibility sensor:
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
): EnemyVisionResult {
  out.visible = false;
  out.distance = Infinity;

  if (player.isHidden) return out;
  // Brief natural blink window: momentarily misses new visual acquisition at peak closure
  if (eyeBlink > 0.85) return out;
  if (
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

  // Vertical gaze trade-off:
  // - Looking UP (eyePitch < -0.14): better range on higher targets, weaker low crouch sight.
  // - Looking DOWN (eyePitch > 0.14): sharper low crouch sight, weaker overhead balcony sight.
  let maxSight = player.isCrouched ? config.sightRangeCrouch : config.sightRangeStand;
  if (eyePitch < -0.14) {
    if (player.isCrouched && dy < 0.4) maxSight *= 0.55;
    else if (dy > 0.8) maxSight *= 1.2;
  } else if (eyePitch > 0.14) {
    if (player.isCrouched && dy < 0.5) maxSight *= 1.22;
    else if (dy > 1.2) maxSight *= 0.55;
  }
  if (distSq > maxSight * maxSight) return out;

  const dist = Math.sqrt(distSq);
  const senseRange = player.isCrouched ? config.senseRangeCrouch : config.senseRangeStand;
  if ((senseRange <= 0 || dist > senseRange) && dist > 1e-4) {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const dot = (dx * fwdX + dz * fwdZ) / dist;
    if (dot < config.cosHalfFov) return out;
  }

  const eyeY = y + config.eyeHeight;

  if (player.isCrouched) {
    // Check crouched head/eyes and low torso
    const targetYs = [player.feetY + CROUCH_EYE_Y, player.feetY + CROUCH_TORSO_Y];
    for (let i = 0; i < targetYs.length; i++) {
      const ty = targetYs[i];
      if (hasLineOfSight3D(x, eyeY, z, player.posX, ty, player.posZ, colliders, losBuffer)) {
        out.visible = true;
        out.pointX = player.posX;
        out.pointY = ty;
        out.pointZ = player.posZ;
        out.distance = dist;
        return out;
      }
    }
    return out;
  }

  // Standing: check head top, eye level, chest, and both shoulders so peeking
  // over/behind tables, chests, cabinets, or vault walls is reliably spotted.
  const centerHeights = [
    player.feetY + STAND_EYE_Y,
    player.feetY + STAND_HEAD_Y,
    player.feetY + STAND_CHEST_Y,
  ];
  for (let i = 0; i < centerHeights.length; i++) {
    const ty = centerHeights[i];
    if (hasLineOfSight3D(x, eyeY, z, player.posX, ty, player.posZ, colliders, losBuffer)) {
      out.visible = true;
      out.pointX = player.posX;
      out.pointY = ty;
      out.pointZ = player.posZ;
      out.distance = dist;
      return out;
    }
  }

  // Shoulder offsets perpendicular to the view ray
  if (dist > 0.25) {
    const px = (-dz / dist) * SHOULDER_HALF_W;
    const pz = (dx / dist) * SHOULDER_HALF_W;
    const sy = player.feetY + STAND_SHOULDER_Y;
    if (hasLineOfSight3D(x, eyeY, z, player.posX + px, sy, player.posZ + pz, colliders, losBuffer)) {
      out.visible = true;
      out.pointX = player.posX + px;
      out.pointY = sy;
      out.pointZ = player.posZ + pz;
      out.distance = dist;
      return out;
    }
    if (hasLineOfSight3D(x, eyeY, z, player.posX - px, sy, player.posZ - pz, colliders, losBuffer)) {
      out.visible = true;
      out.pointX = player.posX - px;
      out.pointY = sy;
      out.pointZ = player.posZ - pz;
      out.distance = dist;
      return out;
    }
  }

  return out;
}
