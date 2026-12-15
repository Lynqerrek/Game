import { DEG2RAD } from './math';

export const LADDER_MICRO_ROLL = 0.4 * DEG2RAD;

// [t, climbYAlpha, ledgeZAlpha, pitchRad, rollRad, yawRad, lateralOff, fovOffset]
export const LADDER_FRAMES: ReadonlyArray<readonly [number, number, number, number, number, number, number, number]> = [
  [0.00, 0.00, 0.00,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
  [0.12, 0.02, 0.00, 12.0 * DEG2RAD, -2.2 * DEG2RAD,  1.2 * DEG2RAD, -0.015, -0.8],
  [0.24, 0.18, 0.00, 18.0 * DEG2RAD,  3.6 * DEG2RAD, -2.0 * DEG2RAD,  0.028, -1.6],
  [0.36, 0.33, 0.00, 16.0 * DEG2RAD, -3.8 * DEG2RAD,  2.2 * DEG2RAD, -0.030, -2.0],
  [0.48, 0.52, 0.00, 18.5 * DEG2RAD,  3.7 * DEG2RAD, -2.1 * DEG2RAD,  0.030, -2.2],
  [0.60, 0.68, 0.00, 15.5 * DEG2RAD, -3.6 * DEG2RAD,  2.0 * DEG2RAD, -0.028, -2.2],
  [0.72, 0.86, 0.00, 17.0 * DEG2RAD,  3.4 * DEG2RAD, -1.8 * DEG2RAD,  0.025, -2.0],
  [0.82, 0.99, 0.18,  8.0 * DEG2RAD, -2.8 * DEG2RAD,  1.4 * DEG2RAD, -0.018, -1.6],
  [0.90, 1.02, 0.72, -9.5 * DEG2RAD,  2.0 * DEG2RAD, -0.8 * DEG2RAD,  0.010, -0.8],
  [0.96, 0.99, 0.97, -3.0 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.000, -0.2],
  [1.00, 1.00, 1.00,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
];

// [t, climbDownAlpha, mountAlpha, exitAlpha, pitchRad, rollRad, yawRad, lateralOff, fovOffset]
export const LADDER_DOWN_FRAMES: ReadonlyArray<
  readonly [number, number, number, number, number, number, number, number, number]
> = [
  [0.00, 0.00, 0.00, 0.00,   0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
  [0.12, 0.04, 0.58, 0.00, -12.0 * DEG2RAD, -2.4 * DEG2RAD,  1.4 * DEG2RAD, -0.015, -0.9],
  [0.24, 0.14, 1.00, 0.00, -19.0 * DEG2RAD,  3.4 * DEG2RAD, -2.0 * DEG2RAD,  0.024, -1.8],
  [0.36, 0.31, 1.00, 0.00, -16.5 * DEG2RAD, -3.7 * DEG2RAD,  2.1 * DEG2RAD, -0.028, -2.1],
  [0.48, 0.49, 1.00, 0.00, -18.5 * DEG2RAD,  3.6 * DEG2RAD, -2.1 * DEG2RAD,  0.028, -2.2],
  [0.60, 0.66, 1.00, 0.00, -15.5 * DEG2RAD, -3.5 * DEG2RAD,  1.9 * DEG2RAD, -0.026, -2.1],
  [0.72, 0.83, 1.00, 0.00, -17.0 * DEG2RAD,  3.2 * DEG2RAD, -1.7 * DEG2RAD,  0.022, -1.9],
  [0.84, 0.96, 1.00, 0.22,  -9.5 * DEG2RAD, -2.2 * DEG2RAD,  1.1 * DEG2RAD, -0.014, -1.3],
  [0.93, 1.01, 1.00, 0.78,  -3.5 * DEG2RAD,  1.2 * DEG2RAD, -0.4 * DEG2RAD,  0.006, -0.5],
  [1.00, 1.00, 1.00, 1.00,   0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
];
