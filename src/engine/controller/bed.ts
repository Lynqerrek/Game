import * as THREE from 'three';
import { ColliderBox, HidingBed } from '../types';
import { canFitAtHeight } from './collision';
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

const BED_ENTER_TURN_ROLL = 2.1 * DEG2RAD;
const BED_EXIT_TURN_ROLL = 1.6 * DEG2RAD;
const BED_MICRO_ROLL = 0.45 * DEG2RAD;

// [t, pathAlpha (0->0.26 side anchor, 0.26->1.0 under bed), yawAlpha (0->0.22 face bed, 0.22->1.0 turn out), eyeY, pitchRad, rollRad, yawRad, fwdSlip, fovOffset]
type BedFrame = [number, number, number, number, number, number, number, number, number];

function createBedEnterFrames(): BedFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,       0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
    [0.18, 0.16, 0.18, standEye * 0.72, -10.0 * DEG2RAD, -2.5 * DEG2RAD,  1.8 * DEG2RAD,  0.025, -1.2],
    [0.34, 0.26, 0.22, 0.48,          -14.5 * DEG2RAD, -5.2 * DEG2RAD,  3.2 * DEG2RAD,  0.042, -2.4],
    [0.56, 0.58, 0.22, 0.23,          -11.0 * DEG2RAD,  5.5 * DEG2RAD, -3.5 * DEG2RAD, -0.032, -3.6],
    [0.78, 0.88, 0.48, 0.23,           -7.5 * DEG2RAD, -5.0 * DEG2RAD,  3.0 * DEG2RAD,  0.028, -4.6],
    [1.00, 1.00, 0.84, 0.24,           -4.0 * DEG2RAD,  4.8 * DEG2RAD, -2.4 * DEG2RAD, -0.015, -5.3],
    [1.18, 1.00, 0.98, lowEye - 0.015, -1.8 * DEG2RAD, -1.6 * DEG2RAD,  0.6 * DEG2RAD,  0.000, -5.6],
    [1.32, 1.00, 1.00, lowEye,          0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000, -5.5],
  ];
}

function createBedExitFrames(): BedFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  const lowEye = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, lowEye,          0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000, -5.5],
    [0.18, 0.10, 0.65, lowEye - 0.025, -8.5 * DEG2RAD, -3.6 * DEG2RAD,  2.2 * DEG2RAD,  0.025, -4.5],
    [0.40, 0.46, 1.00, 0.23,          -11.5 * DEG2RAD,  5.2 * DEG2RAD, -3.2 * DEG2RAD, -0.030, -3.2],
    [0.64, 0.86, 1.00, 0.36,           -9.0 * DEG2RAD, -4.2 * DEG2RAD,  2.4 * DEG2RAD,  0.024, -1.8],
    [0.88, 1.00, 1.00, standEye * 0.78, -4.0 * DEG2RAD,  1.8 * DEG2RAD, -0.8 * DEG2RAD,  0.000, -0.6],
    [1.12, 1.00, 1.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
  ];
}

export type BedPhase = 'none' | 'entering' | 'hidden' | 'exiting';

export class BedHandler {
  public phase: BedPhase = 'none';
  public activeBed: HidingBed | null = null;
  public activeCandidate: HidingBed | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly enterFrames: BedFrame[] = createBedEnterFrames();
  private readonly exitFrames: BedFrame[] = createBedExitFrames();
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
  private sideSign = 1;
  private localZ = 0;
  private slideVel = 0;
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
    beds: HidingBed[],
  ): HidingBed | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;

    let rayReady = false;
    for (let i = 0; i < beds.length; i++) {
      const b = beds[i];
      const dx = state.posX - b.centerX;
      const dz = state.posZ - b.centerZ;
      const localX = Math.abs(dx * b.sideX + dz * b.sideZ);
      const localZ = Math.abs(dx * b.fwdX + dz * b.fwdZ);
      if (localX < b.halfW - 0.05 || localX > b.halfW + 1.45 || localZ > b.halfL - 0.05) {
        continue;
      }

      if (!rayReady) {
        setCameraRay(camera, raycaster, CONTROLLER_CONSTANTS.HIDE_RAY_RANGE);
        rayReady = true;
      }

      this.rayHits.length = 0;
      raycaster.intersectObjects(b.interactMeshes, false, this.rayHits);
      if (this.rayHits.length > 0) return b;
    }
    return null;
  }

  public applyHiddenLookDelta(dx: number, dy: number, state: PlayerMotionState): void {
    const relYaw = wrapAngleDiff(state.yaw - dx * CONTROLLER_CONSTANTS.MOUSE_SENS, this.outYaw);
    state.yaw =
      this.outYaw +
      THREE.MathUtils.clamp(relYaw, -CONTROLLER_CONSTANTS.BED_PEEK_MAX_YAW, CONTROLLER_CONSTANTS.BED_PEEK_MAX_YAW);
    state.pitch = THREE.MathUtils.clamp(
      state.pitch - dy * CONTROLLER_CONSTANTS.MOUSE_SENS,
      CONTROLLER_CONSTANTS.BED_PEEK_MIN_PITCH,
      CONTROLLER_CONSTANTS.BED_PEEK_MAX_PITCH,
    );
  }

  public tryEnter(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    beds: HidingBed[],
  ): boolean {
    const b = this.findCandidate(camera, raycaster, state, beds);
    if (!b) return false;

    const dx = state.posX - b.centerX;
    const dz = state.posZ - b.centerZ;
    const localX = dx * b.sideX + dz * b.sideZ;
    const maxSlide = Math.max(0, b.halfL - CONTROLLER_CONSTANTS.BED_SLIDE_EDGE_MARGIN);
    const localZ = THREE.MathUtils.clamp(dx * b.fwdX + dz * b.fwdZ, -maxSlide, maxSlide);
    const sideSign = localX >= 0 ? 1 : -1;

    this.originX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.originY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.originZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    randomizeAnimVariation(this.animVar, 0.16, 0.06, 2.4, 0.018);

    const lowEye = b.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
    this.enterFrames[0][3] = this.originY;
    this.enterFrames[1][3] = Math.min(this.originY * 0.72, 0.96);
    this.enterFrames[3][3] = lowEye - 0.03;
    this.enterFrames[4][3] = lowEye - 0.03;
    this.enterFrames[5][3] = lowEye - 0.02;
    this.enterFrames[6][3] = lowEye - 0.015;
    this.enterFrames[7][3] = lowEye;

    const targetIntoYaw = b.rotY + (sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    this.startYaw = state.yaw;
    this.intoYaw = state.yaw + wrapAngleDiff(targetIntoYaw, state.yaw);
    this.outYaw = this.intoYaw + this.animVar.sign * Math.PI;
    this.startPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);
    state.stepSmoothOffset = 0;

    this.sideSign = sideSign;
    this.localZ = localZ;
    this.slideVel = 0;
    this.frontX = b.centerX + b.sideX * (sideSign * b.frontOffset) + b.fwdX * localZ;
    this.frontZ = b.centerZ + b.sideZ * (sideSign * b.frontOffset) + b.fwdZ * localZ;
    this.insideX = b.centerX + b.fwdX * localZ;
    this.insideZ = b.centerZ + b.fwdZ * localZ;

    this.camX = this.originX;
    this.camY = this.originY;
    this.camZ = this.originZ;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;

    this.activeBed = b;
    this.activeCandidate = null;
    this.phase = 'entering';
    this.timer = 0;
    return true;
  }

  public tryExit(state: PlayerMotionState): boolean {
    if (this.phase !== 'hidden' || !this.activeBed) return false;
    const b = this.activeBed;

    randomizeAnimVariation(this.animVar, 0.14, 0.05, 2.0, 0.016);

    const targetOutYaw = b.rotY + (
      (this.frontX - b.centerX) * b.sideX + (this.frontZ - b.centerZ) * b.sideZ >= 0
        ? -Math.PI * 0.5
        : Math.PI * 0.5
    );
    this.startYaw = state.yaw;
    this.outYaw = state.yaw + wrapAngleDiff(targetOutYaw, state.yaw);
    this.startPitch = state.pitch;
    this.originY = b.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT + state.bobOffset;
    this.exitFrames[0][3] = this.originY;

    this.slideVel = 0;
    this.camX = this.insideX;
    this.camY = this.originY;
    this.camZ = this.insideZ;
    this.pitchOffset = state.bobPitch;
    this.yawOffset = 0;
    this.rollOffset = 0;

    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);

    this.phase = 'exiting';
    this.timer = 0;
    return true;
  }

  public updateEnter(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const b = this.activeBed;
    if (!b) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.BED_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.enterFrames;
    const idx = findFrameIndex(frames, evalT);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 18 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.38) / 0.62, 0, 1) * Math.PI);

    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);

    let baseX: number;
    let baseZ: number;
    if (pathAlpha <= 0.26) {
      const p = pathAlpha / 0.26;
      baseX = THREE.MathUtils.lerp(this.originX, this.frontX, p);
      baseZ = THREE.MathUtils.lerp(this.originZ, this.frontZ, p);
    } else {
      const p = (pathAlpha - 0.26) / 0.74;
      baseX = THREE.MathUtils.lerp(this.frontX, this.insideX, p);
      baseZ = THREE.MathUtils.lerp(this.frontZ, this.insideZ, p);
    }

    if (yawAlpha <= 0.22) {
      const p = yawAlpha / 0.22;
      state.yaw = THREE.MathUtils.lerp(this.startYaw, this.intoYaw, p);
      state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, p);
    } else {
      state.yaw = THREE.MathUtils.lerp(this.intoYaw, this.outYaw, (yawAlpha - 0.22) / 0.78);
      state.pitch = 0;
    }

    const fwdSlip = evalTimeHermite(frames, idx, 7, evalT) * v.sway * v.sign;
    this.camX = baseX + b.fwdX * fwdSlip;
    this.camY = Math.max(0.14, evalTimeHermite(frames, idx, 3, evalT) + v.dipBias * env + micro * 0.003);
    this.camZ = baseZ + b.fwdZ * fwdSlip;
    this.pitchOffset = evalTimeHermite(frames, idx, 4, evalT) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(frames, idx, 5, evalT) * v.sway * v.sign +
      v.sign * BED_ENTER_TURN_ROLL * turnBias +
      micro * BED_MICRO_ROLL;
    this.yawOffset = evalTimeHermite(frames, idx, 6, evalT) * v.sway * v.sign;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalTimeHermite(frames, idx, 8, evalT), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      this.slideVel = 0;
      state.posX = this.insideX;
      state.posZ = this.insideZ;
      state.feetY = b.floorY;
      state.currentHeight = 0.42;
      state.currentEyeHeight = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
      state.isGrounded = true;
      state.yaw = this.outYaw;
      state.pitch = 0;
      this.pitchOffset = 0;
      this.rollOffset = 0;
      this.yawOffset = 0;
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const b = this.activeBed;
    if (!b) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.BED_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.exitFrames;
    const idx = findFrameIndex(frames, evalT);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 16 + v.phase) * env;
    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);

    state.yaw = THREE.MathUtils.lerp(this.startYaw, this.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, lookAlpha);

    const fwdSlip = evalTimeHermite(frames, idx, 7, evalT) * v.sway * v.sign;
    this.camX = THREE.MathUtils.lerp(this.insideX, this.frontX, pathAlpha) + b.fwdX * fwdSlip;
    this.camY = Math.max(0.14, evalTimeHermite(frames, idx, 3, evalT) + v.dipBias * env + micro * 0.003);
    this.camZ = THREE.MathUtils.lerp(this.insideZ, this.frontZ, pathAlpha) + b.fwdZ * fwdSlip;
    this.pitchOffset = evalTimeHermite(frames, idx, 4, evalT) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(frames, idx, 5, evalT) * v.sway * v.sign +
      v.sign * BED_EXIT_TURN_ROLL * env +
      micro * BED_MICRO_ROLL;
    this.yawOffset = evalTimeHermite(frames, idx, 6, evalT) * v.sway * v.sign;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalTimeHermite(frames, idx, 8, evalT), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'none';
      this.activeBed = null;
      this.slideVel = 0;
      state.posX = this.frontX;
      state.posZ = this.frontZ;
      state.feetY = b.floorY;
      state.fallPeakY = b.floorY;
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

  public updateHidden(
    dt: number,
    camera: THREE.PerspectiveCamera,
    state: PlayerMotionState,
    inX: number,
    colliders: ColliderBox[],
  ): void {
    const b = this.activeBed;
    let actualSpeed = 0;

    if (b) {
      const rightDotFwd = Math.cos(this.outYaw) * b.fwdX - Math.sin(this.outYaw) * b.fwdZ;
      const slideAxisSign = rightDotFwd >= 0 ? 1 : -1;
      const wishVel = inX * slideAxisSign * CONTROLLER_CONSTANTS.BED_SLIDE_SPEED;

      if (inX !== 0) {
        this.slideVel = moveTowards(this.slideVel, wishVel, CONTROLLER_CONSTANTS.BED_SLIDE_ACCEL * dt);
      } else {
        this.slideVel = 0;
      }

      const maxSlide = Math.max(0, b.halfL - CONTROLLER_CONSTANTS.BED_SLIDE_EDGE_MARGIN);
      const prevLocalZ = this.localZ;
      const nextLocalZ = THREE.MathUtils.clamp(prevLocalZ + this.slideVel * dt, -maxSlide, maxSlide);
      if (Math.abs(nextLocalZ - prevLocalZ) > 1e-5) {
        const nextX = b.centerX + b.fwdX * nextLocalZ;
        const nextZ = b.centerZ + b.fwdZ * nextLocalZ;
        if (canFitAtHeight(nextX, b.floorY, nextZ, 0.40, colliders)) {
          this.localZ = nextLocalZ;
          this.insideX = nextX;
          this.insideZ = nextZ;
          this.frontX = b.centerX + b.sideX * (this.sideSign * b.frontOffset) + b.fwdX * nextLocalZ;
          this.frontZ = b.centerZ + b.sideZ * (this.sideSign * b.frontOffset) + b.fwdZ * nextLocalZ;
          state.posX = nextX;
          state.posZ = nextZ;
          actualSpeed = dt > 1e-4 ? Math.abs(nextLocalZ - prevLocalZ) / dt : 0;
        } else {
          this.slideVel = 0;
        }
      }
    }

    state.idleBreathPhase += dt * 1.35;
    if (actualSpeed > 0.05) {
      const speedRatio = Math.min(1, actualSpeed / CONTROLLER_CONSTANTS.BED_SLIDE_SPEED);
      state.bobPhase += dt * 4.2 * (0.4 + 0.6 * speedRatio);
      const vertTarget =
        (Math.sin(state.bobPhase * 2) - 0.15 * Math.sin(state.bobPhase * 4)) * 0.0085 * speedRatio;
      const horizTarget = Math.sin(state.bobPhase) * 0.009 * speedRatio;
      const rollTarget = Math.sin(state.bobPhase - 0.3) * 0.009 * speedRatio;
      const pitchTarget = Math.cos(state.bobPhase * 2 + 0.2) * 0.0045 * speedRatio;

      state.bobOffset = THREE.MathUtils.damp(state.bobOffset, vertTarget, 22, dt);
      state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, horizTarget, 22, dt);
      state.bobRoll = THREE.MathUtils.damp(state.bobRoll, rollTarget, 20, dt);
      state.bobPitch = THREE.MathUtils.damp(state.bobPitch, pitchTarget, 20, dt);
      state.strafeRoll = THREE.MathUtils.damp(state.strafeRoll, -inX * 0.016 * speedRatio, 16, dt);
    } else {
      state.bobPhase = 0;
      state.bobOffset = THREE.MathUtils.damp(state.bobOffset, Math.sin(state.idleBreathPhase) * 0.0022, 14, dt);
      state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, 0, 18, dt);
      state.bobRoll = THREE.MathUtils.damp(state.bobRoll, 0, 18, dt);
      state.bobPitch = THREE.MathUtils.damp(
        state.bobPitch,
        Math.cos(state.idleBreathPhase - 0.35) * 0.0014,
        14,
        dt,
      );
      state.strafeRoll = THREE.MathUtils.damp(state.strafeRoll, 0, 16, dt);
    }
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + CONTROLLER_CONSTANTS.BED_FOV_SHIFT, 16, dt);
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
