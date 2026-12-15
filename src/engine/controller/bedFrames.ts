import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import { updateHiddenIdleBreath } from './hideCommon';
import { DEG2RAD } from './math';
import { PlayerMotionState } from './state';

export const BED_ENTER_TURN_ROLL = 2.1 * DEG2RAD;
export const BED_EXIT_TURN_ROLL = 1.6 * DEG2RAD;
export const BED_MICRO_ROLL = 0.45 * DEG2RAD;

export interface BedFrame {
  readonly t: number;
  readonly path: number;
  readonly yawAlpha: number;
  eyeY: number;
  readonly pitch: number;
  readonly roll: number;
  readonly yaw: number;
  readonly fwdSlip: number;
  readonly fov: number;
}

function bf(
  t: number,
  path: number,
  yawAlpha: number,
  eyeY: number,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  fwdSlip: number,
  fov: number,
): BedFrame {
  return {
    t,
    path,
    yawAlpha,
    eyeY,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    fwdSlip,
    fov,
  };
}

export function createBedEnterFrames(): BedFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
  return [
    bf(0.00, 0.00, 0.00, standEye,         0.0,  0.0,  0.0,  0.000,  0.0),
    bf(0.18, 0.16, 0.18, standEye * 0.72,-10.0, -2.5,  1.8,  0.025, -1.2),
    bf(0.34, 0.26, 0.22, 0.48,           -14.5, -5.2,  3.2,  0.042, -2.4),
    bf(0.56, 0.58, 0.22, 0.23,           -11.0,  5.5, -3.5, -0.032, -3.6),
    bf(0.78, 0.88, 0.48, 0.23,            -7.5, -5.0,  3.0,  0.028, -4.6),
    bf(1.00, 1.00, 0.84, 0.24,            -4.0,  4.8, -2.4, -0.015, -5.3),
    bf(1.18, 1.00, 0.98, lowEye - 0.015,  -1.8, -1.6,  0.6,  0.000, -5.6),
    bf(1.32, 1.00, 1.00, lowEye,           0.0,  0.0,  0.0,  0.000, -5.5),
  ];
}

export function createBedExitFrames(): BedFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
  return [
    bf(0.00, 0.00, 0.00, lowEye,           0.0,  0.0,  0.0,  0.000, -5.5),
    bf(0.18, 0.10, 0.65, lowEye - 0.025,  -8.5, -3.6,  2.2,  0.025, -4.5),
    bf(0.40, 0.46, 1.00, 0.23,           -11.5,  5.2, -3.2, -0.030, -3.2),
    bf(0.64, 0.86, 1.00, 0.36,            -9.0, -4.2,  2.4,  0.024, -1.8),
    bf(0.88, 1.00, 1.00, standEye * 0.78, -4.0,  1.8, -0.8,  0.000, -0.6),
    bf(1.12, 1.00, 1.00, standEye,         0.0,  0.0,  0.0,  0.000,  0.0),
  ];
}

export function updateBedSlideBob(
  state: PlayerMotionState,
  dt: number,
  inX: number,
  actualSpeed: number,
): void {
  if (actualSpeed > 0.05) {
    state.idleBreathPhase += dt * 1.35;
    const speedRatio = Math.min(1, actualSpeed / CONTROLLER_CONSTANTS.BED_SLIDE_SPEED);
    state.bobPhase += dt * 4.2 * (0.4 + 0.6 * speedRatio);
    state.bobOffset = THREE.MathUtils.damp(
      state.bobOffset,
      (Math.sin(state.bobPhase * 2) - 0.15 * Math.sin(state.bobPhase * 4)) * 0.0085 * speedRatio,
      22,
      dt,
    );
    state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, Math.sin(state.bobPhase) * 0.009 * speedRatio, 22, dt);
    state.bobRoll = THREE.MathUtils.damp(state.bobRoll, Math.sin(state.bobPhase - 0.3) * 0.009 * speedRatio, 20, dt);
    state.bobPitch = THREE.MathUtils.damp(
      state.bobPitch,
      Math.cos(state.bobPhase * 2 + 0.2) * 0.0045 * speedRatio,
      20,
      dt,
    );
    state.strafeRoll = THREE.MathUtils.damp(state.strafeRoll, -inX * 0.016 * speedRatio, 16, dt);
  } else {
    state.bobPhase = 0;
    updateHiddenIdleBreath(state, dt, 1.35, 0.0022, 14, 1.4 / 2.2);
    state.strafeRoll = THREE.MathUtils.damp(state.strafeRoll, 0, 16, dt);
  }
}
