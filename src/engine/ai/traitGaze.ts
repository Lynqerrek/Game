import type { EnemyMeshHandle } from '../scene/enemyMesh';
import type { ColliderBox } from '../types';
import type { GazeResult } from './gaze';
import { approachAngle, clamp } from './math';
import type { EnemyTraits } from './traits';
import type { EnemyAIPlayerTarget, EnemyAIState } from './types';
import { hasLineOfSight3D } from './vision';

/**
 * Checks whether the player is actively looking at this AI within its watch cone and 3D LOS.
 * Used by Weeping-Angel (`freezeWhenWatched`), `shy`, and `stalkFromBehind` traits.
 */
export function isWatchedByPlayer(
  x: number,
  y: number,
  z: number,
  eyeHeight: number,
  traits: EnemyTraits,
  player: EnemyAIPlayerTarget,
  colliders: ColliderBox[],
  losScratch: ColliderBox[],
): boolean {
  if (
    !(traits.freezeWhenWatched || traits.shy || traits.stalkFromBehind) ||
    !Number.isFinite(player.lookYaw) ||
    player.isHidden
  ) {
    return false;
  }
  const wdx = x - player.posX;
  const wdz = z - player.posZ;
  const wDistSq = wdx * wdx + wdz * wdz;
  const maxDist = traits.watchMaxDist ?? 16;
  if (wDistSq <= 0.04 || wDistSq > maxDist * maxDist) {
    return false;
  }
  const toEnemyYaw = Math.atan2(wdx, wdz);
  let diff = toEnemyYaw - (player.lookYaw as number);
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const cone = traits.watchConeRad ?? 0.48;
  if (Math.abs(diff) > cone) {
    return false;
  }
  return hasLineOfSight3D(
    player.posX,
    player.feetY + (player.isCrouched ? 0.92 : 1.45),
    player.posZ,
    x,
    y + eyeHeight * 0.8,
    z,
    colliders,
    losScratch,
  );
}

/**
 * Applies active visual/eye trait overrides (blink cadence, dead/locked/side/twitchy eyes,
 * sixth sense, mirror gaze, flicker) and returns the potentially updated body yaw.
 */
export function applyTraitGazeOverrides(
  traits: EnemyTraits,
  gazeResult: GazeResult,
  bodyX: number,
  bodyZ: number,
  bodyYaw: number,
  state: EnemyAIState,
  elapsed: number,
  dt: number,
  player: EnemyAIPlayerTarget,
  mesh?: EnemyMeshHandle,
): number {
  let yaw = bodyYaw;

  if (traits.blind) {
    gazeResult.eyeBlink = 1;
    gazeResult.eyeYawOffset = 0;
    gazeResult.eyePitch = 0;
    gazeResult.gazeYaw = yaw;
    gazeResult.eyeFocus = 0;
  } else {
    if (traits.noBlink || traits.deadEyes) {
      gazeResult.eyeBlink = 0;
    } else {
      if (traits.sleepy) {
        gazeResult.eyeBlink = Math.max(gazeResult.eyeBlink, 0.28);
      }
      if (traits.slowBlink) {
        const slowC = elapsed % 4.6;
        if (slowC > 3.7) {
          const p = (slowC - 3.7) / 0.9;
          gazeResult.eyeBlink = Math.max(gazeResult.eyeBlink, Math.sin(p * Math.PI));
        }
      }
      if (traits.rapidBlink) {
        const cycle = elapsed % 1.45;
        if (cycle > 1.24) {
          const p = (cycle - 1.24) / 0.21;
          gazeResult.eyeBlink = Math.max(gazeResult.eyeBlink, Math.sin(p * Math.PI));
        }
      }
    }
    if (traits.deadEyes) {
      gazeResult.eyeFocus = 0;
      gazeResult.eyeYawOffset = 0;
      gazeResult.eyePitch = 0;
      gazeResult.gazeYaw = yaw;
    } else if (traits.lockedEyes) {
      gazeResult.eyeYawOffset = 0;
      gazeResult.gazeYaw = yaw;
    }
    if (traits.sideEye) {
      gazeResult.eyeYawOffset = clamp(gazeResult.eyeYawOffset + 0.42, -0.58, 0.58);
    }
    if (traits.upwardGaze) {
      gazeResult.eyePitch = -0.34;
    } else if (traits.downwardGaze) {
      gazeResult.eyePitch = 0.34;
    }
    if (traits.twitchyEyes) {
      gazeResult.eyeYawOffset = clamp(
        gazeResult.eyeYawOffset + Math.sin(elapsed * 19.3) * 0.22,
        -0.58,
        0.58,
      );
    }
    if (traits.sixthSense && Number.isFinite(player.posX) && Number.isFinite(player.posZ)) {
      const sYaw = Math.atan2(player.posX - bodyX, player.posZ - bodyZ);
      let diff = sYaw - yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      gazeResult.eyeYawOffset = clamp(diff, -0.56, 0.56);
    }
  }

  if (traits.mirrorGaze && state !== 'chase' && Number.isFinite(player.lookYaw)) {
    const mdx = player.posX - bodyX;
    const mdz = player.posZ - bodyZ;
    if (mdx * mdx + mdz * mdz <= 8.0 * 8.0) {
      yaw = approachAngle(yaw, player.lookYaw as number, 6.0 * dt);
    }
  }

  if (traits.flicker) {
    const show = Math.sin(elapsed * 14.0) + Math.sin(elapsed * 31.7) > -0.55;
    mesh?.setVisible(show);
  } else {
    mesh?.setVisible(true);
  }

  return yaw;
}

export interface ChaseTraitGoal {
  goalX: number;
  goalZ: number;
  speedMult: number;
}

/**
 * Evaluates chase speed multipliers and movement steering offsets for active AI traits.
 * Writes into `out` to preserve zero per-frame allocations.
 */
export function computeChaseTraitGoal(
  out: ChaseTraitGoal,
  hasActiveTraits: boolean,
  traits: EnemyTraits,
  x: number,
  z: number,
  targetX: number,
  targetZ: number,
  dx: number,
  dz: number,
  distSq: number,
  enrageTime: number,
  elapsed: number,
  arenaMin: number,
  arenaMax: number,
): void {
  const enrageMult =
    hasActiveTraits && traits.enraged
      ? 1 + clamp(enrageTime / 8, 0, 1) * (traits.enrageMaxBonus ?? 0.55)
      : 1;
  const erraticMult =
    hasActiveTraits && traits.erratic
      ? 0.8 + 0.48 * (0.5 + 0.5 * Math.sin(elapsed * 4.3 + Math.sin(elapsed * 1.9)))
      : 1;
  const leapMult =
    hasActiveTraits && traits.leaper && elapsed % 3.2 > 2.65 ? 1.85 : 1;

  let goalX = targetX;
  let goalZ = targetZ;
  if (hasActiveTraits && traits.zigzag && distSq > 2.5 * 2.5) {
    const invD = 1 / Math.max(0.1, Math.sqrt(distSq));
    const perpX = -dz * invD;
    const perpZ = dx * invD;
    const wave = Math.sin(elapsed * 4.6) * 1.4;
    goalX = clamp(targetX + perpX * wave, arenaMin + 0.5, arenaMax - 0.5);
    goalZ = clamp(targetZ + perpZ * wave, arenaMin + 0.5, arenaMax - 0.5);
  }
  if (hasActiveTraits && traits.hitAndRun && distSq < 2.2 * 2.2 && elapsed % 5.0 > 3.2) {
    const invD = 1 / Math.max(0.1, Math.sqrt(distSq));
    goalX = clamp(x - dx * invD * 4.5, arenaMin + 0.6, arenaMax - 0.6);
    goalZ = clamp(z - dz * invD * 4.5, arenaMin + 0.6, arenaMax - 0.6);
  }

  out.goalX = goalX;
  out.goalZ = goalZ;
  out.speedMult = enrageMult * erraticMult * leapMult;
}
