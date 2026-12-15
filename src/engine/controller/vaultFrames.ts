import { DEG2RAD } from './math';

export const VAULT_ALIGN_PITCH = -4 * DEG2RAD;
export const VAULT_MICRO_ROLL = 0.35 * DEG2RAD;

// [t, zProgress, yOffset, useTopYFlag (0 = standEye, 1 = topY), pitchRad, rollRad, yawRad, xOff]
export const VAULT_FRAMES: ReadonlyArray<readonly [number, number, number, 0 | 1, number, number, number, number]> = [
  [0.00, 0.00,  0.00, 0,  -4.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.00],
  [0.10, 0.05, -0.18, 0, -16.0 * DEG2RAD, -3.5 * DEG2RAD,  2.5 * DEG2RAD, -0.03],
  [0.22, 0.18,  0.30, 1, -21.0 * DEG2RAD, -7.0 * DEG2RAD,  4.5 * DEG2RAD, -0.06],
  [0.34, 0.34,  0.56, 1, -19.0 * DEG2RAD, -8.5 * DEG2RAD,  3.0 * DEG2RAD, -0.08],
  [0.48, 0.52,  0.62, 1, -13.0 * DEG2RAD,  1.0 * DEG2RAD, -3.5 * DEG2RAD,  0.02],
  [0.60, 0.68,  0.54, 1,  -9.0 * DEG2RAD,  7.5 * DEG2RAD, -5.0 * DEG2RAD,  0.07],
  [0.72, 0.86,  0.28, 1, -12.0 * DEG2RAD,  4.0 * DEG2RAD, -2.0 * DEG2RAD,  0.04],
  [0.84, 0.98, -0.04, 0,  -4.0 * DEG2RAD,  1.0 * DEG2RAD,  0.0 * DEG2RAD,  0.01],
  [0.90, 1.00, -0.19, 0,   5.5 * DEG2RAD, -2.5 * DEG2RAD,  0.0 * DEG2RAD, -0.01],
  [0.95, 1.00, -0.06, 0,   1.5 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.00],
  [1.00, 1.00,  0.00, 0,   0.0,            0.0,            0.0,            0.00],
];
