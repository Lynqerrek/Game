import { clamp } from './math';
import type { EnemyTraits } from './traits';
import type {
  EnemyAIConfig,
  EnemyAIPlayerTarget,
  EnemyAIState,
  EnemyVisionResult,
} from './types';

export interface AwarenessStepResult {
  awareness: number;
  lockedVisible: boolean;
  peripheralSeen: boolean;
  glimpseUpdated: boolean;
}

/**
 * Evaluates eye-contact bonus, instant-lock criteria, and fair peripheral suspicion buildup
 * when the player is inside the AI's visible cone. Writes result into `out`.
 */
export function evaluateVisibleAwareness(
  out: AwarenessStepResult,
  enemyX: number,
  enemyZ: number,
  state: EnemyAIState,
  awareness: number,
  vision: EnemyVisionResult,
  player: EnemyAIPlayerTarget,
  playerSpeed: number,
  config: EnemyAIConfig,
  hasActiveTraits: boolean,
  traits: EnemyTraits,
  dt: number,
  escalationMult = 1,
): void {
  const angleRad = vision.angleRad ?? 0;
  const fovea = vision.foveaFactor ?? 1;
  const exposure = vision.exposureFraction ?? 1;
  const dist = vision.distance;

  // Eye-contact reaction: if the player stares straight back into her eyes from <= 10m
  let eyeContactBoost = 1.0;
  if (Number.isFinite(player.lookYaw) && dist > 0.2 && dist <= 10.0) {
    const toEnemyYaw = Math.atan2(enemyX - player.posX, enemyZ - player.posZ);
    let diff = toEnemyYaw - (player.lookYaw as number);
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) <= 0.36) {
      eyeContactBoost = 1.55;
    }
  }

  // Only instant-lock on full exposure (or while already chasing); partial peeks always scale suspicion
  const instantTrait =
    hasActiveTraits && Boolean(traits.alertOnSight || traits.berserker);
  const isCloseOrFovea =
    instantTrait ||
    state === 'chase' ||
    (exposure >= 0.99 &&
      ((!player.isCrouched && dist <= 5.5) ||
        (player.isCrouched && dist <= 3.6) ||
        (awareness === 0 && angleRad <= 0.56 && dist <= (player.isCrouched ? 5.2 : 9.0))));

  if (isCloseOrFovea) {
    out.awareness = 1;
    out.lockedVisible = true;
    out.peripheralSeen = false;
    out.glimpseUpdated = false;
    return;
  }

  // Fair peripheral / long-range crouch vision scaled by exposure, angle, distance, motion, and eye contact
  const maxSight = player.isCrouched
    ? Math.max(1, config.sightRangeCrouch)
    : Math.max(1, config.sightRangeStand);
  const distNorm = clamp(1.18 - dist / maxSight, 0.30, 1.15);
  const angleFactor = 0.48 + fovea * 0.92;
  const postureFactor = player.isCrouched ? 0.58 : 1.0;
  const exposureFactor = 0.38 + 0.62 * clamp(exposure, 0, 1);
  // Motion-vs-stillness contrast: dead-still crouch is forgiving; fast running/vaulting spikes detection
  const moveFactor =
    player.isCrouched && playerSpeed < 0.25
      ? 0.35
      : clamp(0.55 + playerSpeed * 0.45, 0.55, 1.85);
  const paranoidMult = hasActiveTraits && traits.paranoid ? 2.0 : 1.0;
  const buildRate =
    1.45 *
    distNorm *
    angleFactor *
    postureFactor *
    exposureFactor *
    moveFactor *
    eyeContactBoost *
    paranoidMult *
    escalationMult;

  const nextAwareness =
    hasActiveTraits && traits.noPeripheral && exposure < 0.99
      ? awareness
      : Math.min(1, awareness + buildRate * dt);

  out.awareness = nextAwareness;
  out.glimpseUpdated = true;
  if (nextAwareness >= 1) {
    out.lockedVisible = true;
    out.peripheralSeen = false;
  } else {
    out.lockedVisible = false;
    out.peripheralSeen = !(hasActiveTraits && traits.noPeripheral);
  }
}
