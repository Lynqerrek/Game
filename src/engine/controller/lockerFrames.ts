import { CONTROLLER_CONSTANTS } from './constants';
import { DEG2RAD } from './math';

export const LOCKER_ENTER_TURN_ROLL = 1.8 * DEG2RAD;
export const LOCKER_EXIT_TURN_ROLL = 1.1 * DEG2RAD;
export const LOCKER_MICRO_ROLL_ENTER = 0.35 * DEG2RAD;
export const LOCKER_MICRO_ROLL_EXIT = 0.30 * DEG2RAD;

export type LockerFrame = [number, number, number, number, number, number, number, number, number, number];

export function createLockerEnterFrames(): LockerFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,  0.0],
    [0.18, 0.20, 0.25, standEye,       -4.0 * DEG2RAD, -2.0 * DEG2RAD,  1.5 * DEG2RAD,  0.020,  62.0, -1.0],
    [0.34, 0.42, 0.25, standEye - 0.05,-7.5 * DEG2RAD, -4.5 * DEG2RAD,  3.5 * DEG2RAD,  0.045, 102.0, -1.8],
    [0.56, 0.88, 0.25, standEye - 0.08,-9.5 * DEG2RAD,  4.0 * DEG2RAD, -2.0 * DEG2RAD, -0.025, 102.0, -2.5],
    [0.72, 1.00, 0.48, standEye - 0.03,-4.5 * DEG2RAD,  6.2 * DEG2RAD, -4.0 * DEG2RAD,  0.025,  90.0, -3.2],
    [0.94, 1.00, 0.88, standEye - 0.06,-6.0 * DEG2RAD, -4.8 * DEG2RAD,  3.0 * DEG2RAD, -0.015,  24.0, -3.8],
    [1.10, 1.00, 1.00, standEye - 0.02,-2.5 * DEG2RAD, -1.6 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, -4.1],
    [1.24, 1.00, 1.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, -4.0],
  ];
}

export function createLockerExitFrames(): LockerFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,  0.0],
    [0.18, 0.08, 1.00, standEye - 0.03,-3.5 * DEG2RAD, -2.0 * DEG2RAD,  1.5 * DEG2RAD,  0.015,  72.0, -3.0],
    [0.36, 0.45, 1.00, standEye - 0.07,-6.5 * DEG2RAD,  3.8 * DEG2RAD, -2.5 * DEG2RAD,  0.035, 102.0, -1.6],
    [0.62, 0.94, 1.00, standEye - 0.05,-3.5 * DEG2RAD, -2.8 * DEG2RAD,  2.0 * DEG2RAD, -0.018,  84.0, -0.5],
    [0.86, 1.00, 1.00, standEye - 0.01,-1.2 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  12.0,  0.0],
    [1.04, 1.00, 1.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,  0.0],
  ];
}
