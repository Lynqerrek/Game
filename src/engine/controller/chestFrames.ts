import { CONTROLLER_CONSTANTS } from './constants';
import { DEG2RAD } from './math';

export const CHEST_ENTER_TURN_ROLL = 2.2 * DEG2RAD;
export const CHEST_EXIT_TURN_ROLL = 1.5 * DEG2RAD;
export const CHEST_MICRO_ROLL_ENTER = 0.42 * DEG2RAD;
export const CHEST_MICRO_ROLL_EXIT = 0.36 * DEG2RAD;

export interface ChestFrame {
  readonly t: number;
  readonly path: number;
  readonly yawAlpha: number;
  eyeY: number;
  readonly pitch: number;
  readonly roll: number;
  readonly yaw: number;
  readonly sideOff: number;
  lidDeg: number;
  fov: number;
}

function chf(
  t: number,
  path: number,
  yawAlpha: number,
  eyeY: number,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  sideOff: number,
  lidDeg: number,
  fov: number,
): ChestFrame {
  return {
    t,
    path,
    yawAlpha,
    eyeY,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    sideOff,
    lidDeg,
    fov,
  };
}

export function createChestEnterFrames(): ChestFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.CHEST_INSIDE_EYE_HEIGHT + 0.05;
  return [
    chf(0.00, 0.00, 0.00, standEye,       0.0,  0.0,  0.0,  0.000,   0.0,  0.0),
    chf(0.18, 0.18, 0.22, 1.24,         -11.0, -3.2,  2.0,  0.045,  68.0, -0.8),
    chf(0.40, 0.48, 0.25, 1.56,         -34.0, -6.5,  3.8,  0.075, 104.0, -2.0),
    chf(0.64, 0.88, 0.42, 0.88,         -24.0,  6.8, -4.2, -0.040, 104.0, -3.1),
    chf(0.84, 1.00, 0.78, lowEye - 0.045,-10.5,  5.4, -3.2,  0.024,  92.0, -4.0),
    chf(1.04, 1.00, 0.96, lowEye - 0.015,  6.5, -4.2,  2.0, -0.010,  32.0, -4.7),
    chf(1.22, 1.00, 1.00, lowEye - 0.025, -2.0, -1.5,  0.0,  0.000,   0.0, -5.1),
    chf(1.38, 1.00, 1.00, lowEye,          0.0,  0.0,  0.0,  0.000,   0.0, -5.0),
  ];
}

export function createChestExitFrames(): ChestFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.CHEST_INSIDE_EYE_HEIGHT + 0.05;
  return [
    chf(0.00, 0.00, 0.00, lowEye,          0.0,  0.0,  0.0,  0.000,   0.0, -5.0),
    chf(0.20, 0.06, 0.85, lowEye - 0.030,  8.0, -3.0,  1.8,  0.025,  82.0, -3.6),
    chf(0.46, 0.44, 1.00, 1.52,          -20.0,  5.2, -3.0,  0.065, 104.0, -2.0),
    chf(0.72, 0.90, 1.00, 1.32,           -9.5, -3.6,  2.0, -0.025,  84.0, -0.8),
    chf(0.96, 1.00, 1.00, 1.36,            2.5, -1.2,  0.0,  0.000,  16.0, -0.1),
    chf(1.18, 1.00, 1.00, standEye,        0.0,  0.0,  0.0,  0.000,   0.0,  0.0),
  ];
}
