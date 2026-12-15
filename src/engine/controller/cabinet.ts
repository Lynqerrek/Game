import * as THREE from 'three';
import { HidingCabinet } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  createAnimVariation,
  dampCameraFov,
  DEG2RAD,
  evalTimeHermite,
  findFrameIndex,
  randomizeAnimVariation,
  setCameraRay,
  syncCameraPose,
  wrapAngleDiff,
} from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const CABINET_ENTER_TURN_ROLL = 2.0 * DEG2RAD;
const CABINET_EXIT_TURN_ROLL = 1.4 * DEG2RAD;
const CABINET_MICRO_ROLL_ENTER = 0.40 * DEG2RAD;
const CABINET_MICRO_ROLL_EXIT = 0.34 * DEG2RAD;

// [t, pathAlpha, yawAlpha, eyeY, pitchRad, rollRad, yawRad, sideOff, leftDoorDeg, rightDoorDeg, fovOffset]
type CabinetFrame = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

function createSingleEnterFrames(): CabinetFrame[] {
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

function createSingleExitFrames(): CabinetFrame[] {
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

function createDoubleEnterFrames(): CabinetFrame[] {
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

function createDoubleExitFrames(): CabinetFrame[] {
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

export type CabinetPhase = 'none' | 'entering' | 'hidden' | 'exiting';

export class CabinetHandler {
  public phase: CabinetPhase = 'none';
  public activeCabinet: HidingCabinet | null = null;
  public activeCandidate: HidingCabinet | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly singleEnterFrames: CabinetFrame[] = createSingleEnterFrames();
  private readonly singleExitFrames: CabinetFrame[] = createSingleExitFrames();
  private readonly doubleEnterFrames: CabinetFrame[] = createDoubleEnterFrames();
  private readonly doubleExitFrames: CabinetFrame[] = createDoubleExitFrames();
  private readonly animVar = createAnimVariation();
  private timer = 0;
  private originX = 0;
  private originY = 1.4;
  private originZ = 0;
  private startYaw = 0;
  private startPitch = 0;
  private frontX = 0;
  private frontZ = 0;
  private insideX = 0;
  private insideZ = 0;
  private intoYaw = 0;
  private outYaw = 0;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private pitchOffset = 0;
  private yawOffset = 0;
  private rollOffset = 0;

  public isAnimating(): boolean {
    return this.phase === 'entering' || this.phase === 'exiting';
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    cabinets: HidingCabinet[],
  ): HidingCabinet | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;

    let rayReady = false;
    for (let i = 0; i < cabinets.length; i++) {
      const c = cabinets[i];
      const dx = state.posX - c.centerX;
      const dz = state.posZ - c.centerZ;
      const forwardDist = dx * c.outX + dz * c.outZ;
      const sideDist = Math.abs(dx * -c.outZ + dz * c.outX);
      if (forwardDist < 0.35 || forwardDist > 2.25 || sideDist > 1.08) continue;

      if (!rayReady) {
        setCameraRay(camera, raycaster, CONTROLLER_CONSTANTS.HIDE_RAY_RANGE);
        rayReady = true;
      }

      this.rayHits.length = 0;
      raycaster.intersectObjects(c.interactMeshes, false, this.rayHits);
      if (this.rayHits.length > 0) return c;
    }
    return null;
  }

  public applyHiddenLookDelta(dx: number, dy: number, state: PlayerMotionState): void {
    const relYaw = wrapAngleDiff(state.yaw - dx * CONTROLLER_CONSTANTS.MOUSE_SENS, this.outYaw);
    state.yaw =
      this.outYaw +
      THREE.MathUtils.clamp(
        relYaw,
        -CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_YAW,
        CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_YAW,
      );
    state.pitch = THREE.MathUtils.clamp(
      state.pitch - dy * CONTROLLER_CONSTANTS.MOUSE_SENS,
      -CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_PITCH,
      CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_PITCH,
    );
  }

  public tryEnter(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    cabinets: HidingCabinet[],
  ): boolean {
    const c = this.findCandidate(camera, raycaster, state, cabinets);
    if (!c) return false;

    this.originX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.originY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.originZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    randomizeAnimVariation(this.animVar, 0.16, 0.06, 2.4, 0.022);

    const lowEye = c.floorY + CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
    const frames = c.variant === 'double' ? this.doubleEnterFrames : this.singleEnterFrames;
    frames[0][3] = this.originY;
    frames[1][3] = Math.min(this.originY * 0.76, 1.08);
    frames[3][3] = lowEye - 0.045;
    frames[4][3] = lowEye - 0.015;
    frames[5][3] = lowEye - 0.035;
    frames[6][3] = lowEye - 0.012;
    frames[7][3] = lowEye;

    this.startYaw = state.yaw;
    this.intoYaw = state.yaw + wrapAngleDiff(c.intoYaw, state.yaw);
    this.outYaw = this.intoYaw + this.animVar.sign * Math.PI;
    this.startPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);
    state.stepSmoothOffset = 0;

    this.frontX = c.centerX + c.outX * c.frontAnchorDist;
    this.frontZ = c.centerZ + c.outZ * c.frontAnchorDist;
    this.insideX = c.centerX + c.outX * c.insideDist;
    this.insideZ = c.centerZ + c.outZ * c.insideDist;

    this.camX = this.originX;
    this.camY = this.originY;
    this.camZ = this.originZ;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;

    c.doorCollider.disabled = true;
    this.activeCabinet = c;
    this.activeCandidate = null;
    this.phase = 'entering';
    this.timer = 0;
    return true;
  }

  public tryExit(state: PlayerMotionState): boolean {
    if (this.phase !== 'hidden' || !this.activeCabinet) return false;
    const c = this.activeCabinet;

    randomizeAnimVariation(this.animVar, 0.14, 0.05, 2.0, 0.02);

    this.startYaw = state.yaw;
    this.outYaw = state.yaw + wrapAngleDiff(c.outYaw, state.yaw);
    this.startPitch = state.pitch;
    this.originY = c.floorY + CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT + state.bobOffset;

    const frames = c.variant === 'double' ? this.doubleExitFrames : this.singleExitFrames;
    frames[0][3] = this.originY;
    frames[1][3] = this.originY - 0.025;

    this.camX = this.insideX;
    this.camY = this.originY;
    this.camZ = this.insideZ;
    this.pitchOffset = state.bobPitch;
    this.yawOffset = 0;
    this.rollOffset = 0;

    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);

    c.doorCollider.disabled = true;
    this.phase = 'exiting';
    this.timer = 0;
    return true;
  }

  public updateEnter(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeCabinet;
    if (!c) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const isDouble = c.variant === 'double';
    const baseDur = CONTROLLER_CONSTANTS.CABINET_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = isDouble ? this.doubleEnterFrames : this.singleEnterFrames;
    const idx = findFrameIndex(frames, evalT);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 17 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.34) / 0.66, 0, 1) * Math.PI);
    const swayMult = isDouble ? v.sign * v.sway : v.sway;

    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);

    let baseX: number;
    let baseZ: number;
    if (pathAlpha <= 0.2) {
      const p = pathAlpha / 0.2;
      baseX = THREE.MathUtils.lerp(this.originX, this.frontX, p);
      baseZ = THREE.MathUtils.lerp(this.originZ, this.frontZ, p);
    } else {
      const p = (pathAlpha - 0.2) / 0.8;
      baseX = THREE.MathUtils.lerp(this.frontX, this.insideX, p);
      baseZ = THREE.MathUtils.lerp(this.frontZ, this.insideZ, p);
    }

    if (yawAlpha <= 0.24) {
      const p = yawAlpha / 0.24;
      state.yaw = THREE.MathUtils.lerp(this.startYaw, this.intoYaw, p);
      state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, p);
    } else {
      state.yaw = THREE.MathUtils.lerp(this.intoYaw, this.outYaw, (yawAlpha - 0.24) / 0.76);
      state.pitch = 0;
    }

    const sideOff = evalTimeHermite(frames, idx, 7, evalT) * swayMult;
    this.camX = baseX - c.outZ * sideOff;
    this.camY = Math.max(0.24, evalTimeHermite(frames, idx, 3, evalT) + v.dipBias * env + micro * 0.003);
    this.camZ = baseZ + c.outX * sideOff;
    this.pitchOffset = evalTimeHermite(frames, idx, 4, evalT) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(frames, idx, 5, evalT) * v.sway * v.sign +
      v.sign * CABINET_ENTER_TURN_ROLL * turnBias +
      micro * CABINET_MICRO_ROLL_ENTER;
    this.yawOffset = evalTimeHermite(frames, idx, 6, evalT) * v.sway * v.sign;

    const leftDeg = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 8, evalT), 0, 108);
    c.leftDoorPivot.rotation.y = -leftDeg * DEG2RAD;
    if (c.rightDoorPivot) {
      const rightDeg = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 9, evalT), 0, 108);
      c.rightDoorPivot.rotation.y = rightDeg * DEG2RAD;
    }

    dampCameraFov(
      camera,
      state,
      CONTROLLER_CONSTANTS.FOV + evalTimeHermite(frames, idx, 10, evalT),
      16,
      dt,
    );

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      state.posX = this.insideX;
      state.posZ = this.insideZ;
      state.feetY = c.floorY;
      state.currentHeight = 0.78;
      state.currentEyeHeight = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
      state.isGrounded = true;
      state.yaw = this.outYaw;
      state.pitch = 0;
      this.pitchOffset = 0;
      this.rollOffset = 0;
      this.yawOffset = 0;
      c.leftDoorPivot.rotation.y = 0;
      if (c.rightDoorPivot) c.rightDoorPivot.rotation.y = 0;
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeCabinet;
    if (!c) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const isDouble = c.variant === 'double';
    const baseDur = CONTROLLER_CONSTANTS.CABINET_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = isDouble ? this.doubleExitFrames : this.singleExitFrames;
    const idx = findFrameIndex(frames, evalT);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 15 + v.phase) * env;
    const swayMult = isDouble ? v.sign * v.sway : v.sway;
    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);

    state.yaw = THREE.MathUtils.lerp(this.startYaw, this.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, lookAlpha);

    const sideOff = evalTimeHermite(frames, idx, 7, evalT) * swayMult;
    this.camX = THREE.MathUtils.lerp(this.insideX, this.frontX, pathAlpha) - c.outZ * sideOff;
    this.camY = Math.max(0.24, evalTimeHermite(frames, idx, 3, evalT) + v.dipBias * env + micro * 0.003);
    this.camZ = THREE.MathUtils.lerp(this.insideZ, this.frontZ, pathAlpha) + c.outX * sideOff;
    this.pitchOffset = evalTimeHermite(frames, idx, 4, evalT) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(frames, idx, 5, evalT) * v.sway * v.sign +
      v.sign * CABINET_EXIT_TURN_ROLL * env +
      micro * CABINET_MICRO_ROLL_EXIT;
    this.yawOffset = evalTimeHermite(frames, idx, 6, evalT) * v.sway * v.sign;

    const leftDeg = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 8, evalT), 0, 108);
    c.leftDoorPivot.rotation.y = -leftDeg * DEG2RAD;
    if (c.rightDoorPivot) {
      const rightDeg = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 9, evalT), 0, 108);
      c.rightDoorPivot.rotation.y = rightDeg * DEG2RAD;
    }

    dampCameraFov(
      camera,
      state,
      CONTROLLER_CONSTANTS.FOV + evalTimeHermite(frames, idx, 10, evalT),
      16,
      dt,
    );

    if (this.timer >= baseDur * v.durScale) {
      c.leftDoorPivot.rotation.y = 0;
      if (c.rightDoorPivot) c.rightDoorPivot.rotation.y = 0;
      c.doorCollider.disabled = false;
      this.phase = 'none';
      this.activeCabinet = null;
      state.posX = this.frontX;
      state.posZ = this.frontZ;
      state.feetY = 0;
      state.fallPeakY = 0;
      state.velX = 0;
      state.velY = 0;
      state.velZ = 0;
      state.isGrounded = true;
      state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      state.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      this.pitchOffset = 0;
      this.rollOffset = 0;
      this.yawOffset = 0;
    }
  }

  public updateHidden(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    state.idleBreathPhase += dt * 1.4;
    state.bobOffset = THREE.MathUtils.damp(state.bobOffset, Math.sin(state.idleBreathPhase) * 0.0018, 15, dt);
    state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, 0, 18, dt);
    state.bobRoll = THREE.MathUtils.damp(state.bobRoll, 0, 18, dt);
    state.bobPitch = THREE.MathUtils.damp(
      state.bobPitch,
      Math.cos(state.idleBreathPhase - 0.35) * 0.0012,
      15,
      dt,
    );
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + CONTROLLER_CONSTANTS.CABINET_FOV_SHIFT, 16, dt);
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncCameraPose(
      camera,
      this.camX,
      this.camY,
      this.camZ,
      state.pitch + this.pitchOffset,
      state.yaw + this.yawOffset,
      this.rollOffset,
    );
  }
}
