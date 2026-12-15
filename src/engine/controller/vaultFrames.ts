import { DEG2RAD } from './math';

export interface VaultFrame {
  readonly t: number;
  readonly zProgress: number;
  readonly yOffset: number;
  readonly useTopY: boolean;
  readonly pitch: number;
  readonly roll: number;
  readonly yaw: number;
  readonly xOff: number;
}

function vf(
  t: number,
  zProgress: number,
  yOffset: number,
  useTopY: boolean,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  xOff: number,
): VaultFrame {
  return {
    t,
    zProgress,
    yOffset,
    useTopY,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    xOff,
  };
}

export const VAULT_ALIGN_PITCH = -4 * DEG2RAD;
export const VAULT_MICRO_ROLL = 0.35 * DEG2RAD;

export const VAULT_FRAMES: ReadonlyArray<VaultFrame> = [
  vf(0.00, 0.00,  0.00, false,  -4.0,  0.0,  0.0,  0.00),
  vf(0.10, 0.05, -0.18, false, -16.0, -3.5,  2.5, -0.03),
  vf(0.22, 0.18,  0.30, true,  -21.0, -7.0,  4.5, -0.06),
  vf(0.34, 0.34,  0.56, true,  -19.0, -8.5,  3.0, -0.08),
  vf(0.48, 0.52,  0.62, true,  -13.0,  1.0, -3.5,  0.02),
  vf(0.60, 0.68,  0.54, true,   -9.0,  7.5, -5.0,  0.07),
  vf(0.72, 0.86,  0.28, true,  -12.0,  4.0, -2.0,  0.04),
  vf(0.84, 0.98, -0.04, false,  -4.0,  1.0,  0.0,  0.01),
  vf(0.90, 1.00, -0.19, false,   5.5, -2.5,  0.0, -0.01),
  vf(0.95, 1.00, -0.06, false,   1.5, -0.8,  0.0,  0.00),
  vf(1.00, 1.00,  0.00, false,   0.0,  0.0,  0.0,  0.00),
];
