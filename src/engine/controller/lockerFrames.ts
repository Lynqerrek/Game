import { CONTROLLER_CONSTANTS } from './constants';
import { DEG2RAD } from './math';

export const LOCKER_ENTER_TURN_ROLL = 1.8 * DEG2RAD;
export const LOCKER_EXIT_TURN_ROLL = 1.1 * DEG2RAD;
export const LOCKER_MICRO_ROLL_ENTER = 0.35 * DEG2RAD;
export const LOCKER_MICRO_ROLL_EXIT = 0.30 * DEG2RAD;

export interface LockerFrame {
  readonly t: number;
  readonly path: number;
  readonly yawAlpha: number;
  eyeY: number;
  readonly pitch: number;
  readonly roll: number;
  readonly yaw: number;
  readonly sideOff: number;
  readonly doorDeg: number;
  fov: number;
}

function lf(
  t: number,
  path: number,
  yawAlpha: number,
  eyeY: number,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  sideOff: number,
  doorDeg: number,
  fov: number,
): LockerFrame {
  return {
    t,
    path,
    yawAlpha,
    eyeY,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    sideOff,
    doorDeg,
    fov,
  };
}

export function createLockerEnterFrames(): LockerFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  return [
    lf(0.00, 0.00, 0.00, standEye,         0.0,  0.0,  0.0,  0.000,   0.0,  0.0),
    lf(0.18, 0.20, 0.25, standEye,        -4.0, -2.0,  1.5,  0.020,  62.0, -1.0),
    lf(0.34, 0.42, 0.25, standEye - 0.05, -7.5, -4.5,  3.5,  0.045, 102.0, -1.8),
    lf(0.56, 0.88, 0.25, standEye - 0.08, -9.5,  4.0, -2.0, -0.025, 102.0, -2.5),
    lf(0.72, 1.00, 0.48, standEye - 0.03, -4.5,  6.2, -4.0,  0.025,  90.0, -3.2),
    lf(0.94, 1.00, 0.88, standEye - 0.06, -6.0, -4.8,  3.0, -0.015,  24.0, -3.8),
    lf(1.10, 1.00, 1.00, standEye - 0.02, -2.5, -1.6,  0.0,  0.000,   0.0, -4.1),
    lf(1.24, 1.00, 1.00, standEye,         0.0,  0.0,  0.0,  0.000,   0.0, -4.0),
  ];
}

export function createLockerExitFrames(): LockerFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  return [
    lf(0.00, 0.00, 0.00, standEye,         0.0,  0.0,  0.0,  0.000,   0.0,  0.0),
    lf(0.18, 0.08, 1.00, standEye - 0.03, -3.5, -2.0,  1.5,  0.015,  72.0, -3.0),
    lf(0.36, 0.45, 1.00, standEye - 0.07, -6.5,  3.8, -2.5,  0.035, 102.0, -1.6),
    lf(0.62, 0.94, 1.00, standEye - 0.05, -3.5, -2.8,  2.0, -0.018,  84.0, -0.5),
    lf(0.86, 1.00, 1.00, standEye - 0.01, -1.2, -0.8,  0.0,  0.000,  12.0,  0.0),
    lf(1.04, 1.00, 1.00, standEye,         0.0,  0.0,  0.0,  0.000,   0.0,  0.0),
  ];
}
