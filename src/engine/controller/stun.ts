import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  createHermiteCursor,
  evalMonotoneField,
  prepareHermiteCursor,
} from './curves';
import {
  createAnimVariation,
  dampCameraFov,
  DEG2RAD,
  randomizeAnimVariation,
  syncCameraPose,
} from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const STUN_SLAM_PITCH = -33.0 * DEG2RAD;
const STUN_SLAM_ROLL = -17.5 * DEG2RAD;
const STUN_SLAM_YAW = 6.6 * DEG2RAD;
const STUN_SHAKE_PITCH = 3.6 * DEG2RAD;
const STUN_SHAKE_ROLL = 2.8 * DEG2RAD;
const STUN_BRACE_PITCH = 2.4 * DEG2RAD;
const STUN_BRACE_ROLL = 1.5 * DEG2RAD;
const STUN_MICRO_ROLL = 0.35 * DEG2RAD;

interface StunFrame {
  readonly t: number;
  readonly eyeY: number;
  readonly pitch: number;
  readonly roll: number;
  readonly yaw: number;
  readonly sideOff: number;
  readonly fov: number;
}

function sf(
  t: number,
  eyeY: number,
  pitchDeg: number,
  rollDeg: number,
  yawDeg: number,
  sideOff: number,
  fov: number,
): StunFrame {
  return {
    t,
    eyeY,
    pitch: pitchDeg * DEG2RAD,
    roll: rollDeg * DEG2RAD,
    yaw: yawDeg * DEG2RAD,
    sideOff,
    fov,
  };
}

const STUN_FRAMES: ReadonlyArray<StunFrame> = [
  sf(0.12, -0.90, -33.0, -17.5,  6.6, -0.092, -5.8),
  sf(0.34, -0.90, -32.0, -16.8,  6.5, -0.090, -4.8),
  sf(0.68, -0.70, -16.5,  -9.0, -3.6, -0.045, -3.0),
  sf(1.04, -0.54, -19.5,   5.2, -4.8,  0.042, -2.2),
  sf(1.38, -0.40, -10.5,   5.6,  1.8,  0.030, -1.2),
  sf(1.68, -0.30,  -7.0,   1.8,  0.6,  0.010, -0.6),
];
const STUN_FRAMES_END = STUN_FRAMES[STUN_FRAMES.length - 1].t;

export class StunHandler {
  public isStunned = false;

  private readonly cursor = createHermiteCursor();
  private readonly animVar = createAnimVariation();
  private timer = 0;
  private holdDuration: number = CONTROLLER_CONSTANTS.STUN_MIN_HOLD;
  private recovering = false;
  private recSide = 0;
  private recEye = 0;
  private recPitch = 0;
  private recYaw = 0;
  private recRoll = 0;
  private recFov = 0;
  private baseEye: number = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  private startPitch = 0;
  private sideOffset = 0;
  private eyeOffset = 0;
  private pitchOffset = 0;
  private yawOffset = 0;
  private rollOffset = 0;
  private fovOffset = 0;
  private dropScale = 1;

  public start(fallHeight: number, state: PlayerMotionState): void {
    const heightNorm = THREE.MathUtils.clamp((fallHeight - CONTROLLER_CONSTANTS.STUN_MIN_HEIGHT) / 2.6, 0, 1);
    this.holdDuration = THREE.MathUtils.lerp(CONTROLLER_CONSTANTS.STUN_MIN_HOLD, CONTROLLER_CONSTANTS.STUN_MAX_HOLD, heightNorm);
    const severity = THREE.MathUtils.lerp(0.84, 1.0, heightNorm);

    this.isStunned = true;
    this.timer = 0;
    this.recovering = false;
    this.baseEye = state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.startPitch = state.pitch;

    randomizeAnimVariation(this.animVar, 0.14, 0.06, 2.4, 0);

    state.velX = 0;
    state.velZ = 0;
    resetMotionCameraOffsets(state);
    const limpDur = THREE.MathUtils.lerp(
      CONTROLLER_CONSTANTS.LIMP_MIN_DURATION,
      CONTROLLER_CONSTANTS.LIMP_MAX_DURATION,
      heightNorm,
    );
    state.limpDuration = limpDur;
    state.limpTimer = limpDur;
    state.limpSide = this.animVar.sign;
    this.sideOffset = 0;
    this.eyeOffset = 0;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;
    this.fovOffset = 0;

    this.dropScale = Math.min(1, Math.max(0.24, state.currentEyeHeight - 0.30) / 0.90) * severity;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    this.timer += dt;
    const v = this.animVar;
    const recoveryStart = 0.22 + this.holdDuration;
    const recoverTime = 0.44 * v.durScale;
    const swayMult = v.sign * v.sway;

    const alignP = Math.min(1, this.timer / 0.12);
    state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, alignP * (2 - alignP));

    if (this.timer < recoveryStart) {
      const slamTime = 0.12;
      if (this.timer < slamTime) {
        const p = this.timer / slamTime;
        const dropCurve = p * (0.35 + 0.65 * p);
        this.eyeOffset = -0.90 * dropCurve * this.dropScale;
        this.pitchOffset = (STUN_SLAM_PITCH + v.pitchBias) * dropCurve;
        this.rollOffset = STUN_SLAM_ROLL * dropCurve * swayMult;
        this.yawOffset = STUN_SLAM_YAW * dropCurve * swayMult;
        this.sideOffset = -0.092 * dropCurve * swayMult;
        this.fovOffset = -5.8 * dropCurve;
      } else {
        const ct = Math.min(this.timer, STUN_FRAMES_END);
        const c = this.cursor;
        prepareHermiteCursor(STUN_FRAMES, ct, c);
        const sinceSlam = this.timer - slamTime;
        const shockEnv = sinceSlam < 0.16 ? Math.min(1, sinceSlam / 0.015) * Math.exp(-sinceSlam * 28) : 0;
        const shakePitch = shockEnv * Math.cos(sinceSlam * 75 + v.phase * 0.2) * STUN_SHAKE_PITCH;
        const shakeRoll = shockEnv * Math.sin(sinceSlam * 65 + v.phase * 0.2) * STUN_SHAKE_ROLL * v.sign;
        const holdU = Math.min(1, sinceSlam / Math.max(0.2, recoveryStart - slamTime));
        const microRoll = Math.sin(holdU * Math.PI) * Math.sin(sinceSlam * 9 + v.phase) * STUN_MICRO_ROLL;

        this.eyeOffset = evalMonotoneField(STUN_FRAMES, c, 'eyeY') * this.dropScale;
        this.pitchOffset = evalMonotoneField(STUN_FRAMES, c, 'pitch') + v.pitchBias * (1 - holdU * 0.7) + shakePitch;
        this.rollOffset = evalMonotoneField(STUN_FRAMES, c, 'roll') * swayMult + shakeRoll + microRoll;
        this.yawOffset = evalMonotoneField(STUN_FRAMES, c, 'yaw') * swayMult;
        this.sideOffset = evalMonotoneField(STUN_FRAMES, c, 'sideOff') * swayMult;
        this.fovOffset = evalMonotoneField(STUN_FRAMES, c, 'fov');
      }
    } else {
      if (!this.recovering) {
        this.recovering = true;
        this.recSide = this.sideOffset;
        this.recEye = this.eyeOffset;
        this.recPitch = this.pitchOffset;
        this.recRoll = this.rollOffset;
        this.recYaw = this.yawOffset;
        this.recFov = this.fovOffset;
      }
      const p = Math.min(1, (this.timer - recoveryStart) / recoverTime);
      const s = p * p * (3 - 2 * p);
      const braceArc = Math.sin(p * Math.PI);

      this.sideOffset = THREE.MathUtils.lerp(this.recSide, 0, s);
      this.eyeOffset = THREE.MathUtils.lerp(this.recEye, 0, s);
      this.pitchOffset = THREE.MathUtils.lerp(this.recPitch, 0, s) - STUN_BRACE_PITCH * braceArc;
      this.rollOffset = THREE.MathUtils.lerp(this.recRoll, 0, s) - STUN_BRACE_ROLL * braceArc * v.sign;
      this.yawOffset = THREE.MathUtils.lerp(this.recYaw, 0, s);
      this.fovOffset = THREE.MathUtils.lerp(this.recFov, 0, s);

      if (p >= 1) {
        this.isStunned = false;
        state.pitch = 0;
        this.sideOffset = 0;
        this.eyeOffset = 0;
        this.pitchOffset = 0;
        this.yawOffset = 0;
        this.rollOffset = 0;
        this.fovOffset = 0;
      }
    }

    const targetFov =
      CONTROLLER_CONSTANTS.FOV +
      (state.wantCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0) +
      this.fovOffset;
    dampCameraFov(camera, state, targetFov, 24, dt);
  }

  public reset(): void {
    this.isStunned = false;
    this.timer = 0;
    this.recovering = false;
    this.sideOffset = 0;
    this.eyeOffset = 0;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;
    this.fovOffset = 0;
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncCameraPose(
      camera,
      state.posX + Math.cos(state.yaw) * this.sideOffset,
      state.feetY + this.baseEye + this.eyeOffset,
      state.posZ - Math.sin(state.yaw) * this.sideOffset,
      state.pitch + this.pitchOffset,
      state.yaw + this.yawOffset,
      this.rollOffset,
    );
  }
}
