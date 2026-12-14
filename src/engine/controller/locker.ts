import * as THREE from 'three';
import { HidingLocker } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  createAnimVariation,
  dampCameraFov,
  DEG2RAD,
  evalTimeHermite,
  findFrameIndex,
  moveTowards,
  randomizeAnimVariation,
  setCameraRay,
  syncCameraPose,
  wrapAngleDiff,
} from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const LOCKER_ENTER_TURN_ROLL = 1.8 * DEG2RAD;
const LOCKER_EXIT_TURN_ROLL = 1.1 * DEG2RAD;
const LOCKER_MICRO_ROLL_ENTER = 0.35 * DEG2RAD;
const LOCKER_MICRO_ROLL_EXIT = 0.30 * DEG2RAD;

type LockerFrame = [number, number, number, number, number, number, number, number, number, number];

function createEnterFrameBuffer(): LockerFrame[] {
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

function createExitFrameBuffer(): LockerFrame[] {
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

export type LockerPhase = 'none' | 'entering' | 'hidden' | 'exiting';

export class LockerHandler {
  public phase: LockerPhase = 'none';
  public activeLocker: HidingLocker | null = null;
  public activeCandidate: HidingLocker | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly enterFrames: LockerFrame[] = createEnterFrameBuffer();
  private readonly exitFrames: LockerFrame[] = createExitFrameBuffer();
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

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    lockers: HidingLocker[],
  ): HidingLocker | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;

    let rayReady = false;
    for (let i = 0; i < lockers.length; i++) {
      const l = lockers[i];
      const dx = state.posX - l.centerX;
      const dz = state.posZ - l.centerZ;
      const forwardDist = dx * l.outX + dz * l.outZ;
      const sideDist = Math.abs(dx * -l.outZ + dz * l.outX);
      if (forwardDist < 0.42 || forwardDist > 2.25 || sideDist > 1.05) continue;

      if (!rayReady) {
        setCameraRay(camera, raycaster, CONTROLLER_CONSTANTS.HIDE_RAY_RANGE);
        rayReady = true;
      }

      this.rayHits.length = 0;
      raycaster.intersectObjects(l.interactMeshes, false, this.rayHits);
      if (this.rayHits.length > 0) return l;
    }
    return null;
  }

  public applyHiddenLookDelta(dx: number, dy: number, state: PlayerMotionState): void {
    const relYaw = wrapAngleDiff(state.yaw - dx * CONTROLLER_CONSTANTS.MOUSE_SENS, this.outYaw);
    state.yaw =
      this.outYaw +
      THREE.MathUtils.clamp(relYaw, -CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW, CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW);
    state.pitch = THREE.MathUtils.clamp(
      state.pitch - dy * CONTROLLER_CONSTANTS.MOUSE_SENS,
      -CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH,
      CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH,
    );
  }

  public tryEnter(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    lockers: HidingLocker[],
  ): boolean {
    const l = this.findCandidate(camera, raycaster, state, lockers);
    if (!l) return false;

    this.originX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.originY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.originZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    randomizeAnimVariation(this.animVar, 0.15, 0.06, 2.6, 0.032);

    const insideEye = l.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    this.enterFrames[0][3] = this.originY;
    this.enterFrames[3][3] = insideEye - 0.08;
    this.enterFrames[4][3] = insideEye - 0.03;
    this.enterFrames[5][3] = insideEye - 0.06;
    this.enterFrames[6][3] = insideEye - 0.02;
    this.enterFrames[7][3] = insideEye;

    this.startYaw = state.yaw;
    this.intoYaw = state.yaw + wrapAngleDiff(l.intoYaw, state.yaw);
    this.outYaw = this.intoYaw + this.animVar.sign * Math.PI;
    this.startPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);
    state.stepSmoothOffset = 0;

    this.frontX = l.centerX + l.outX * l.frontAnchorDist;
    this.frontZ = l.centerZ + l.outZ * l.frontAnchorDist;
    this.insideX = l.centerX + l.outX * l.insideDist;
    this.insideZ = l.centerZ + l.outZ * l.insideDist;

    this.camX = this.originX;
    this.camY = this.originY;
    this.camZ = this.originZ;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;

    l.doorCollider.disabled = true;
    this.activeLocker = l;
    this.activeCandidate = null;
    this.phase = 'entering';
    this.timer = 0;
    return true;
  }

  public tryExit(state: PlayerMotionState): boolean {
    if (this.phase !== 'hidden' || !this.activeLocker) return false;
    const l = this.activeLocker;

    randomizeAnimVariation(this.animVar, 0.12, 0.05, 2.0, 0.024);

    this.startYaw = state.yaw;
    this.outYaw = state.yaw + wrapAngleDiff(l.outYaw, state.yaw);
    this.startPitch = state.pitch;
    this.originY = l.floorY + state.currentEyeHeight + state.bobOffset;

    const insideEye = l.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    this.exitFrames[0][3] = this.originY;
    this.exitFrames[0][9] =
      CONTROLLER_CONSTANTS.LOCKER_FOV_SHIFT +
      (this.originY < insideEye - 0.1 ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0);
    this.exitFrames[1][3] = insideEye - 0.03;
    this.exitFrames[2][3] = insideEye - 0.07;

    this.camX = this.insideX;
    this.camY = this.originY;
    this.camZ = this.insideZ;
    this.pitchOffset = state.bobPitch;
    this.yawOffset = 0;
    this.rollOffset = 0;

    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    state.bobPhase = 0;
    state.bobOffset = 0;
    state.bobOffsetX = 0;
    state.bobRoll = 0;
    state.bobPitch = 0;

    l.doorCollider.disabled = true;
    this.phase = 'exiting';
    this.timer = 0;
    return true;
  }

  public updateEnter(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const l = this.activeLocker;
    if (!l) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.LOCKER_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.enterFrames;
    const idx = findFrameIndex(frames, evalT);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 16 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.32) / 0.68, 0, 1) * Math.PI);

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

    if (yawAlpha <= 0.25) {
      const p = yawAlpha / 0.25;
      state.yaw = THREE.MathUtils.lerp(this.startYaw, this.intoYaw, p);
      state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, p);
    } else {
      state.yaw = THREE.MathUtils.lerp(this.intoYaw, this.outYaw, (yawAlpha - 0.25) / 0.75);
      state.pitch = 0;
    }

    const sideOff = evalTimeHermite(frames, idx, 7, evalT) * v.sway;
    this.camX = baseX - l.outZ * sideOff;
    this.camY = evalTimeHermite(frames, idx, 3, evalT) + v.dipBias * env + micro * 0.004;
    this.camZ = baseZ + l.outX * sideOff;
    this.pitchOffset = evalTimeHermite(frames, idx, 4, evalT) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(frames, idx, 5, evalT) * v.sway +
      v.sign * LOCKER_ENTER_TURN_ROLL * turnBias +
      micro * LOCKER_MICRO_ROLL_ENTER;
    this.yawOffset = evalTimeHermite(frames, idx, 6, evalT) * v.sway;

    l.doorPivot.rotation.y = -THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 8, evalT), 0, 108) * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalTimeHermite(frames, idx, 9, evalT), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      state.posX = this.insideX;
      state.posZ = this.insideZ;
      state.feetY = l.floorY;
      state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      state.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      state.isGrounded = true;
      state.yaw = this.outYaw;
      state.pitch = 0;
      this.pitchOffset = 0;
      this.rollOffset = 0;
      this.yawOffset = 0;
      l.doorPivot.rotation.y = 0;
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const l = this.activeLocker;
    if (!l) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.LOCKER_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.exitFrames;
    const idx = findFrameIndex(frames, evalT);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 14 + v.phase) * env;
    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);

    state.yaw = THREE.MathUtils.lerp(this.startYaw, this.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, lookAlpha);

    const sideOff = evalTimeHermite(frames, idx, 7, evalT) * v.sway;
    this.camX = THREE.MathUtils.lerp(this.insideX, this.frontX, pathAlpha) - l.outZ * sideOff;
    this.camY = evalTimeHermite(frames, idx, 3, evalT) + v.dipBias * env + micro * 0.003;
    this.camZ = THREE.MathUtils.lerp(this.insideZ, this.frontZ, pathAlpha) + l.outX * sideOff;
    this.pitchOffset = evalTimeHermite(frames, idx, 4, evalT) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(frames, idx, 5, evalT) * v.sway +
      v.sign * LOCKER_EXIT_TURN_ROLL * env +
      micro * LOCKER_MICRO_ROLL_EXIT;
    this.yawOffset = evalTimeHermite(frames, idx, 6, evalT) * v.sway;

    l.doorPivot.rotation.y = -THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 8, evalT), 0, 108) * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalTimeHermite(frames, idx, 9, evalT), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      l.doorPivot.rotation.y = 0;
      l.doorCollider.disabled = false;
      this.phase = 'none';
      this.activeLocker = null;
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
    const targetHeight = state.wantCrouch ? CONTROLLER_CONSTANTS.CROUCH_HEIGHT : CONTROLLER_CONSTANTS.STAND_HEIGHT;
    const targetEye = state.wantCrouch ? CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT : CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;

    state.currentHeight = moveTowards(state.currentHeight, targetHeight, CONTROLLER_CONSTANTS.CROUCH_LINEAR_RATE * dt);
    state.currentEyeHeight = THREE.MathUtils.damp(state.currentEyeHeight, targetEye, 18, dt);

    state.idleBreathPhase += dt * 1.45;
    const breathAmp = state.wantCrouch ? 0.0016 : 0.0024;
    state.bobOffset = THREE.MathUtils.damp(state.bobOffset, Math.sin(state.idleBreathPhase) * breathAmp, 16, dt);
    state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, 0, 18, dt);
    state.bobRoll = THREE.MathUtils.damp(state.bobRoll, 0, 18, dt);
    state.bobPitch = THREE.MathUtils.damp(
      state.bobPitch,
      Math.cos(state.idleBreathPhase - 0.4) * (breathAmp * 0.5),
      16,
      dt,
    );

    const targetFov =
      CONTROLLER_CONSTANTS.FOV +
      CONTROLLER_CONSTANTS.LOCKER_FOV_SHIFT +
      (state.wantCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0);
    dampCameraFov(camera, state, targetFov, 16, dt);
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
