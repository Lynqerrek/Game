import { collectNearbyColliders } from '../controller/collision';
import type { ColliderBox } from '../types';
import { isEnemyVisionBlocker } from './collision';
import { segmentIntersectsAABB } from './math';
import type { EnemyAIConfig, EnemySoundEvent, SoundEventKind } from './types';

/**
 * Computes hearing radius from a dropped item's actual physical impact speed.
 * - Soft drop onto a table (~1-2 m/s): ~7-9m radius
 * - Normal standing floor drop (~4.5-6 m/s): ~17-20m radius (loud clatter!)
 * - High balcony drop (>7 m/s): up to ~26m radius
 */
export function computeItemImpactNoise(
  speed: number,
  kind: 'surface' | 'wall',
): { radius: number; loudness: number; kind: SoundEventKind } {
  const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  if (kind === 'wall') {
    const t = Math.min(1, Math.max(0, (safeSpeed - 1.0) / 5.5));
    return {
      radius: 14.0 + t * 12.0,
      loudness: 0.75 + t * 0.35,
      kind: 'item_wall',
    };
  }
  const t = Math.min(1, Math.max(0, (safeSpeed - 0.85) / 6.0));
  return {
    radius: 18.0 + t * 20.0,
    loudness: 0.9 + t * 0.4,
    kind: 'item_drop',
  };
}

/**
 * Counts how many opaque walls or closed doors lie between a sound source and
 * the enemy's ears so walls gently muffle quieter noises (like doors) while
 * loud dropped items still carry clearly across rooms.
 */
function countSoundOccluders(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
): number {
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minZ = Math.min(az, bz);
  const maxZ = Math.max(az, bz);
  collectNearbyColliders(minX, maxX, minZ, maxZ, colliders, buffer);

  let hits = 0;
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (!isEnemyVisionBlocker(b)) continue;
    // Only full walls/closed doors muffle sound; low tables/chests do not
    if (b.maxY < 1.35) continue;
    if (segmentIntersectsAABB(ax, ay, az, bx, by, bz, b)) {
      hits++;
      if (hits >= 3) break;
    }
  }
  return hits;
}

/**
 * Evaluates whether the enemy actually hears `event` from her current position.
 * Returns effective urgency (0 if unheard, >0 if heard).
 */
export function evaluateSoundHearing(
  enemyX: number,
  enemyY: number,
  enemyZ: number,
  event: EnemySoundEvent,
  colliders: ColliderBox[],
  buffer: ColliderBox[],
  config: EnemyAIConfig,
  hearingScale = 1,
): { heard: boolean; distance: number; effectiveRadius: number } {
  const dx = event.x - enemyX;
  const dz = event.z - enemyZ;
  const dy = (event.y - enemyY) * 0.75;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

  const safeScale = Number.isFinite(hearingScale) && hearingScale > 0 ? hearingScale : 0;
  const baseRadius = event.radius * config.hearingMultiplier * safeScale;
  if (!Number.isFinite(baseRadius) || baseRadius <= 0 || dist > baseRadius) {
    return {
      heard: false,
      distance: Number.isFinite(dist) ? dist : Infinity,
      effectiveRadius: Number.isFinite(baseRadius) ? Math.max(0, baseRadius) : 0,
    };
  }

  // Soft wall/closed-door muffling: louder sounds (like dropped items) still travel far
  const occluders = countSoundOccluders(
    enemyX,
    enemyY + config.eyeHeight,
    enemyZ,
    event.x,
    event.y + 0.25,
    event.z,
    colliders,
    buffer,
  );
  const attenuationPerWall =
    event.kind === 'door' ? 0.80 : event.kind === 'item_drop' ? 0.96 : 0.90;
  const minAtten = event.kind === 'item_drop' ? 0.85 : 0.60;
  const atten = Math.max(minAtten, Math.pow(attenuationPerWall, occluders));
  const effectiveRadius = baseRadius * atten;

  return {
    heard: dist <= effectiveRadius,
    distance: dist,
    effectiveRadius,
  };
}
