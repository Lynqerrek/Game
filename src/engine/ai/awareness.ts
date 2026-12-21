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

  // Eye-contact reaction: if the player stares straight back into her eyes from <= 16m
  let eyeContactBoost = 1.0;
  if (Number.isFinite(player.lookYaw) && dist > 0.2 && dist <= 16.0) {
    const toEnemyYaw = Math.atan2(enemyX - player.posX, enemyZ - player.posZ);
    let diff = toEnemyYaw - (player.lookYaw as number);
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) <= 0.36) {
      eyeContactBoost = 1.55;
    }
  }

  // Instant-lock when clearly visible in active chase, center fovea, or very close range.
  // Outer starting edge of the FOV cone ALWAYS builds suspicion gradually so edge peeks feel fair.
  const instantTrait =
    hasActiveTraits && Boolean(traits.alertOnSight || traits.berserker);
  const pointBlankLock =
    exposure >= 0.45 &&
    angleRad <= 0.72 &&
    ((!player.isCrouched && dist <= 2.8) || (player.isCrouched && dist <= 1.8));
  const searchLock =
    state === 'search' &&
    exposure >= 0.72 &&
    ((!player.isCrouched && dist <= 8.5) ||
      (player.isCrouched && dist <= 4.8) ||
      (angleRad <= 0.45 && dist <= (player.isCrouched ? 8.5 : 15.5)));
  const highExposureLock =
    exposure >= 0.85 &&
    ((!player.isCrouched && dist <= 6.2) ||
      (player.isCrouched && dist <= 3.6) ||
      (awareness === 0 && angleRad <= 0.42 && dist <= (player.isCrouched ? 8.0 : 15.0)));
  const isCloseOrFovea =
    instantTrait ||
    state === 'chase' ||
    pointBlankLock ||
    searchLock ||
    highExposureLock;

  if (isCloseOrFovea) {
    out.awareness = 1;
    out.lockedVisible = true;
    out.peripheralSeen = false;
    out.glimpseUpdated = false;
    return;
  }

  // Fair peripheral vision: slow at the outer starting angle of her cone, razor sharp near the center.
  const maxSight = player.isCrouched
    ? Math.max(1, config.sightRangeCrouch)
    : Math.max(1, config.sightRangeStand);
  const distNorm = clamp(1.18 - dist / maxSight, 0.42, 1.18);
  const angleFactor = 0.20 + fovea * 0.45 + fovea * fovea * 0.85;
  const postureFactor = player.isCrouched ? 0.56 : 1.0;
  const exposureFactor = 0.34 + 0.66 * clamp(exposure, 0, 1);
  const stateFactor = state === 'search' ? 1.24 : 1.0;
  // Motion-vs-stillness contrast: dead-still crouch is forgiving; fast running/vaulting spikes detection
  const moveFactor =
    player.isCrouched && playerSpeed < 0.25
      ? 0.32
      : clamp(0.54 + playerSpeed * 0.46, 0.54, 1.85);
  const paranoidMult = hasActiveTraits && traits.paranoid ? 2.0 : 1.0;
  const buildRate =
    1.38 *
    distNorm *
    angleFactor *
    postureFactor *
    exposureFactor *
    moveFactor *
    eyeContactBoost *
    paranoidMult *
    stateFactor *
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
