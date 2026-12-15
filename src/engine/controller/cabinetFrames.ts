import * as THREE from 'three';
import { HidingCabinet } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { DEG2RAD } from './math';

export const CABINET_ENTER_TURN_ROLL = 2.0 * DEG2RAD;
export const CABINET_EXIT_TURN_ROLL = 1.4 * DEG2RAD;
export const CABINET_MICRO_ROLL_ENTER = 0.40 * DEG2RAD;
export const CABINET_MICRO_ROLL_EXIT = 0.34 * DEG2RAD;

export type CabinetFrame = [
  number, number, number, number, number, number, number, number, number, number, number,
];

export function createSingleEnterFrames(): CabinetFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, 0.0,  0.0],
    [0.18, 0.16, 0.22, standEye * 0.78, -9.5 * DEG2RAD, -2.4 * DEG2RAD,  1.8 * DEG2RAD,  0.045,  58.0, 0.0, -1.0],
    [0.36, 0.36, 0.24, 0.72,          -14.5 * DEG2RAD, -4.8 * DEG2RAD,  3.2 * DEG2RAD,  0.085, 102.0, 0.0, -2.1],
    [0.58, 0.84, 0.24, lowEye - 0.05, -11.0 * DEG2RAD,  5.2 * DEG2RAD, -2.8 * DEG2RAD,  0.040, 104.0, 0.0, -3.2],
    [0.78, 1.00, 0.56, lowEye - 0.02,  -6.5 * DEG2RAD,  5.8 * DEG2RAD, -3.6 * DEG2RAD, -0.020,  82.0, 0.0, -4.0],
    [0.98, 1.00, 0.90, lowEye - 0.04,  -4.0 * DEG2RAD, -4.2 * DEG2RAD,  2.2 * DEG2RAD,  0.008,  20.0, 0.0, -4.5],
    [1.14, 1.00, 1.00, lowEye - 0.015, -1.8 * DEG2RAD, -1.4 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, 0.0, -4.7],
    [1.28, 1.00, 1.00, lowEye,          0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, 0.0, -4.6],
  ];
}

export function createSingleExitFrames(): CabinetFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, lowEye,          0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, 0.0, -4.6],
    [0.18, 0.12, 0.86, lowEye - 0.03,  -7.5 * DEG2RAD, -2.6 * DEG2RAD,  1.8 * DEG2RAD,  0.035,  74.0, 0.0, -3.6],
    [0.40, 0.52, 1.00, 0.68,          -10.5 * DEG2RAD,  4.6 * DEG2RAD, -2.8 * DEG2RAD,  0.080, 104.0, 0.0, -2.2],
    [0.66, 0.94, 1.00, standEye * 0.72, -5.0 * DEG2RAD, -3.2 * DEG2RAD,  2.0 * DEG2RAD,  0.024,  78.0, 0.0, -0.8],
    [0.90, 1.00, 1.00, standEye * 0.94, -1.6 * DEG2RAD, -1.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  10.0, 0.0, -0.1],
    [1.08, 1.00, 1.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, 0.0,  0.0],
  ];
}

export function createDoubleEnterFrames(): CabinetFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,   0.0,  0.0],
    [0.18, 0.18, 0.24, standEye * 0.75,-11.0 * DEG2RAD, -2.8 * DEG2RAD,  1.5 * DEG2RAD, -0.022,  64.0,  56.0, -1.1],
    [0.35, 0.40, 0.24, 0.68,          -15.5 * DEG2RAD,  3.8 * DEG2RAD, -2.2 * DEG2RAD,  0.030, 102.0, 100.0, -2.2],
    [0.57, 0.88, 0.24, lowEye - 0.045,-10.0 * DEG2RAD, -4.8 * DEG2RAD,  2.6 * DEG2RAD, -0.028, 102.0, 102.0, -3.4],
    [0.76, 1.00, 0.58, lowEye - 0.015, -5.5 * DEG2RAD,  5.6 * DEG2RAD, -3.2 * DEG2RAD,  0.022,  76.0,  84.0, -4.1],
    [0.96, 1.00, 0.92, lowEye - 0.035, -3.5 * DEG2RAD, -3.8 * DEG2RAD,  1.8 * DEG2RAD, -0.012,  18.0,  24.0, -4.6],
    [1.14, 1.00, 1.00, lowEye - 0.012, -1.5 * DEG2RAD, -1.2 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,   0.0, -4.7],
    [1.28, 1.00, 1.00, lowEye,          0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,   0.0, -4.6],
  ];
}

export function createDoubleExitFrames(): CabinetFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, lowEye,          0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,   0.0, -4.6],
    [0.18, 0.12, 0.88, lowEye - 0.025, -8.0 * DEG2RAD, -2.8 * DEG2RAD,  1.8 * DEG2RAD,  0.020,  72.0,  66.0, -3.5],
    [0.40, 0.56, 1.00, 0.72,          -10.0 * DEG2RAD,  4.4 * DEG2RAD, -2.6 * DEG2RAD, -0.026, 102.0, 102.0, -2.1],
    [0.66, 0.95, 1.00, standEye * 0.74, -4.5 * DEG2RAD, -2.8 * DEG2RAD,  1.8 * DEG2RAD,  0.014,  74.0,  80.0, -0.7],
    [0.90, 1.00, 1.00, standEye * 0.95, -1.4 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  10.0,  14.0, -0.1],
    [1.08, 1.00, 1.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,   0.0,  0.0],
  ];
}

export function setCabinetDoorAngles(c: HidingCabinet, leftDeg: number, rightDeg: number): void {
  c.leftDoorPivot.rotation.y = -THREE.MathUtils.clamp(leftDeg, 0, 108) * DEG2RAD;
  if (c.rightDoorPivot) {
    c.rightDoorPivot.rotation.y = THREE.MathUtils.clamp(rightDeg, 0, 108) * DEG2RAD;
  }
}
