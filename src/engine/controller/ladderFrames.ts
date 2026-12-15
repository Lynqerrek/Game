import { DEG2RAD } from './math';

export interface LadderBaseFrame {
  readonly t: number;
  readonly climbY: number;
  readonly pitch: number;
  readonly roll: number;
  readonly yaw: number;
  readonly sideOff: number;
  readonly fov: number;
}

export interface LadderUpFrame extends LadderBaseFrame {
  readonly ledgeZ: number;
}

export interface LadderDownFrame extends LadderBaseFrame {
  readonly mount: number;
  readonly exit: number;
}

function luf(
  t: number,
  climbY: number,
  ledgeZ: number,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  sideOff: number,
  fov: number,
): LadderUpFrame {
  return {
    t,
    climbY,
    ledgeZ,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    sideOff,
    fov,
  };
}

function ldf(
  t: number,
  climbY: number,
  mount: number,
  exit: number,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  sideOff: number,
  fov: number,
): LadderDownFrame {
  return {
    t,
    climbY,
    mount,
    exit,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    sideOff,
    fov,
  };
}

export const LADDER_MICRO_ROLL = 0.4 * DEG2RAD;

export const LADDER_FRAMES: ReadonlyArray<LadderUpFrame> = [
  luf(0.00, 0.00, 0.00,  0.0,  0.0,  0.0,  0.000,  0.0),
  luf(0.12, 0.02, 0.00, 12.0, -2.2,  1.2, -0.015, -0.8),
  luf(0.24, 0.18, 0.00, 18.0,  3.6, -2.0,  0.028, -1.6),
  luf(0.36, 0.33, 0.00, 16.0, -3.8,  2.2, -0.030, -2.0),
  luf(0.48, 0.52, 0.00, 18.5,  3.7, -2.1,  0.030, -2.2),
  luf(0.60, 0.68, 0.00, 15.5, -3.6,  2.0, -0.028, -2.2),
  luf(0.72, 0.86, 0.00, 17.0,  3.4, -1.8,  0.025, -2.0),
  luf(0.82, 0.99, 0.18,  8.0, -2.8,  1.4, -0.018, -1.6),
  luf(0.90, 1.02, 0.72, -9.5,  2.0, -0.8,  0.010, -0.8),
  luf(0.96, 0.99, 0.97, -3.0, -0.8,  0.0,  0.000, -0.2),
  luf(1.00, 1.00, 1.00,  0.0,  0.0,  0.0,  0.000,  0.0),
];

export const LADDER_DOWN_FRAMES: ReadonlyArray<LadderDownFrame> = [
  ldf(0.00, 0.00, 0.00, 0.00,   0.0,  0.0,  0.0,  0.000,  0.0),
  ldf(0.12, 0.04, 0.58, 0.00, -12.0, -2.4,  1.4, -0.015, -0.9),
  ldf(0.24, 0.14, 1.00, 0.00, -19.0,  3.4, -2.0,  0.024, -1.8),
  ldf(0.36, 0.31, 1.00, 0.00, -16.5, -3.7,  2.1, -0.028, -2.1),
  ldf(0.48, 0.49, 1.00, 0.00, -18.5,  3.6, -2.1,  0.028, -2.2),
  ldf(0.60, 0.66, 1.00, 0.00, -15.5, -3.5,  1.9, -0.026, -2.1),
  ldf(0.72, 0.83, 1.00, 0.00, -17.0,  3.2, -1.7,  0.022, -1.9),
  ldf(0.84, 0.96, 1.00, 0.22,  -9.5, -2.2,  1.1, -0.014, -1.3),
  ldf(0.93, 1.01, 1.00, 0.78,  -3.5,  1.2, -0.4,  0.006, -0.5),
  ldf(1.00, 1.00, 1.00, 1.00,   0.0,  0.0,  0.0,  0.000,  0.0),
];
