import type { ColliderBox } from '../types';
import { findEnemySupportY, isCircleBlockedForEnemy } from './collision';
import type { EnemyAIConfig } from './types';

export const STEER_ANGLE_OFFSETS = [0.52, -0.52, 1.05, -1.05, 1.58, -1.58];

/**
 * Two-stage slope-aware forward probe:
 * Checks step-up height at ~0.30m first so upcoming stair treads are never misread as solid walls,
 * then checks ~0.58m ahead when not actively stepping up a riser.
 */
export function isProbeDirectionBlocked(
  x: number,
  y: number,
  dist: number,
  z: number,
  angle: number,
  colliders: ColliderBox[],
  nearbyColliders: ColliderBox[],
  config: EnemyAIConfig,
  doorColliders: Set<ColliderBox>,
): boolean {
  const sx = Math.sin(angle);
  const sz = Math.cos(angle);
  const nearDist = Math.min(0.32, Math.max(0.20, dist));
  const nx = x + sx * nearDist;
  const nz = z + sz * nearDist;
  const nearSupportY = findEnemySupportY(
    nx,
    nz,
    y,
    colliders,
    nearbyColliders,
    config,
    doorColliders,
  );
  if (nearSupportY < y - 0.55) return true;
  const stepY = nearSupportY <= y + config.stepClearance ? Math.max(y, nearSupportY) : y;
  if (
    isCircleBlockedForEnemy(
      nx,
      nz,
      stepY,
      config.radius,
      colliders,
      nearbyColliders,
      config,
      doorColliders,
    )
  ) {
    return true;
  }

  const farDist = Math.min(0.58, dist);
  // Skip the extended flat look-ahead probe while actively stepping onto a stair riser
  // so the second riser 0.58m ahead doesn't falsely trigger a sideways steer-away off the stairs.
  const steppingUp = nearSupportY > y + 0.05 && nearSupportY <= y + config.stepClearance;
  if (!steppingUp && farDist > nearDist + 0.08) {
    const fx = x + sx * farDist;
    const fz = z + sz * farDist;
    const farSupportY = findEnemySupportY(
      fx,
      fz,
      stepY,
      colliders,
      nearbyColliders,
      config,
      doorColliders,
    );
    if (farSupportY < stepY - 0.55) return true;
    const farStepY =
      farSupportY <= stepY + config.stepClearance ? Math.max(stepY, farSupportY) : stepY;
    return isCircleBlockedForEnemy(
      fx,
      fz,
      farStepY,
      config.radius,
      colliders,
      nearbyColliders,
      config,
      doorColliders,
    );
  }
  return false;
}
