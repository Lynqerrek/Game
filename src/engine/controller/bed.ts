import * as THREE from 'three';
import { ColliderBox, HidingBed } from '../types';
import { canFitAtHeight } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  BED_ENTER_TURN_ROLL,
  BED_EXIT_TURN_ROLL,
  BED_MICRO_ROLL,
  BedFrame,
  createBedEnterFrames,
  createBedExitFrames,
  updateBedSlideBob,
} from './bedFrames';
import { createHermiteCursor, evalHermiteField, prepareHermiteCursor } from './curves';
import {
  applyClampedHideLook,
  applyHideSplitYaw,
  computeHideEnterPathX,
  computeHideEnterPathZ,
  createHideAnchors,
  HidePhase,
} from './hideCommon';
import {
  applyPoseActionLook,
  captureTransitionOrigin,
  clearPoseOffsets,
  commitPoseLook,
  createAnimVariation,
  createCameraOffsetPose,
  dampCameraFov,
  dampPoseActionLook,
  hasRayHit,
  moveTowards,
  randomizeAnimVariation,
  RaySyncState,
  syncPoseCamera,
  wrapAngleDiff,
} from './math';
import {
  PlayerMotionState,
  prepareTransitionStart,
  resetMotionCameraOffsets,
  settleStandingState,
} from './state';

export class BedHandler {
  public phase: HidePhase = 'none';
  public activeBed: HidingBed | null = null;
  public activeCandidate: HidingBed | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly cursor = createHermiteCursor();
  private readonly enterFrames: BedFrame[] = createBedEnterFrames();
  private readonly exitFrames: BedFrame[] = createBedExitFrames();
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private readonly anchors = createHideAnchors();
  private timer = 0;
  private sideSign = 1;
  private localZ = 0;
  private slideVel = 0;

  public isAnimating(): boolean {
    return this.phase === 'entering' || this.phase === 'exiting';
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    beds: HidingBed[],
    raySync?: RaySyncState,
  ): HidingBed | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;
    for (let i = 0; i < beds.length; i++) {
      const b = beds[i];
      const dx = state.posX - b.centerX;
      const dz = state.posZ - b.centerZ;
      const localX = Math.abs(dx * b.sideX + dz * b.sideZ);
      const localZ = Math.abs(dx * b.fwdX + dz * b.fwdZ);
      if (localX < b.halfW - 0.05 || localX > b.halfW + 1.45 || localZ > b.halfL - 0.05) continue;
      if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.HIDE_RAY_RANGE, b.interactMeshes, this.rayHits, raySync)) {
        return b;
      }
    }
    return null;
  }

  public applyHiddenLookDelta(dx: number, dy: number, state: PlayerMotionState): void {
    applyClampedHideLook(
      state,
      this.anchors.outYaw,
      dx,
      dy,
      CONTROLLER_CONSTANTS.BED_PEEK_MAX_YAW,
      CONTROLLER_CONSTANTS.BED_PEEK_MIN_PITCH,
      CONTROLLER_CONSTANTS.BED_PEEK_MAX_PITCH,
    );
  }

  public applyActionLookDelta(dx: number, dy: number): void {
    applyPoseActionLook(
      this.pose,
      dx,
      dy,
      CONTROLLER_CONSTANTS.HIDE_ANIM_LOOK_MAX_YAW,
      CONTROLLER_CONSTANTS.HIDE_ANIM_LOOK_MAX_PITCH,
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

    captureTransitionOrigin(state, this.pose);
    randomizeAnimVariation(this.animVar, 0.16, 0.06, 2.4, 0.018);

    const lowEye = b.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
    this.enterFrames[0].eyeY = this.pose.originY;
    this.enterFrames[1].eyeY = Math.min(this.pose.originY * 0.72, 0.96);
    this.enterFrames[3].eyeY = lowEye - 0.03;
    this.enterFrames[4].eyeY = lowEye - 0.03;
    this.enterFrames[5].eyeY = lowEye - 0.02;
    this.enterFrames[6].eyeY = lowEye - 0.015;
    this.enterFrames[7].eyeY = lowEye;

    const a = this.anchors;
    const targetIntoYaw = b.rotY + (sideSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    a.startYaw = state.yaw;
    a.intoYaw = state.yaw + wrapAngleDiff(targetIntoYaw, state.yaw);
    a.outYaw = a.intoYaw + this.animVar.sign * Math.PI;
    a.startPitch = state.pitch;
    a.frontX = b.centerX + b.sideX * (sideSign * b.frontOffset) + b.fwdX * localZ;
    a.frontZ = b.centerZ + b.sideZ * (sideSign * b.frontOffset) + b.fwdZ * localZ;
    a.insideX = b.centerX + b.fwdX * localZ;
    a.insideZ = b.centerZ + b.fwdZ * localZ;

    prepareTransitionStart(state);
    this.sideSign = sideSign;
    this.localZ = localZ;
    this.slideVel = 0;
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

    const a = this.anchors;
    const targetOutYaw = b.rotY + (
      (a.frontX - b.centerX) * b.sideX + (a.frontZ - b.centerZ) * b.sideZ >= 0
        ? -Math.PI * 0.5
        : Math.PI * 0.5
    );
    a.startYaw = state.yaw;
    a.outYaw = state.yaw + wrapAngleDiff(targetOutYaw, state.yaw);
    a.startPitch = state.pitch;

    const originY = b.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT + state.bobOffset;
    this.exitFrames[0].eyeY = originY;

    this.slideVel = 0;
    this.pose.camX = a.insideX;
    this.pose.camY = originY;
    this.pose.camZ = a.insideZ;
    this.pose.pitchOffset = state.bobPitch;
    this.pose.yawOffset = 0;
    this.pose.rollOffset = 0;
    this.pose.lookYawOffset = 0;
    this.pose.lookPitchOffset = 0;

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
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.BED_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.enterFrames;
    const c = this.cursor;
    prepareHermiteCursor(frames, evalT, c);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 18 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.38) / 0.62, 0, 1) * Math.PI);

    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'path'), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'yawAlpha'), 0, 1);
    const baseX = computeHideEnterPathX(this.pose, this.anchors, pathAlpha, 0.26);
    const baseZ = computeHideEnterPathZ(this.pose, this.anchors, pathAlpha, 0.26);
    applyHideSplitYaw(state, this.anchors, yawAlpha, 0.22);

    const fwdSlip = evalHermiteField(frames, c, 'fwdSlip') * v.sway * v.sign;
    this.pose.camX = baseX + b.fwdX * fwdSlip;
    this.pose.camY = Math.max(0.14, evalHermiteField(frames, c, 'eyeY') + v.dipBias * env + micro * 0.003);
    this.pose.camZ = baseZ + b.fwdZ * fwdSlip;
    this.pose.pitchOffset = evalHermiteField(frames, c, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, c, 'roll') * v.sway * v.sign +
      v.sign * BED_ENTER_TURN_ROLL * turnBias +
      micro * BED_MICRO_ROLL;
    this.pose.yawOffset = evalHermiteField(frames, c, 'yaw') * v.sway * v.sign;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, c, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      this.slideVel = 0;
      settleStandingState(state, this.anchors.insideX, b.floorY, this.anchors.insideZ);
      state.currentHeight = 0.42;
      state.currentEyeHeight = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
      state.yaw = this.anchors.outYaw;
      state.pitch = 0;
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const b = this.activeBed;
    if (!b) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.BED_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.exitFrames;
    const c = this.cursor;
    prepareHermiteCursor(frames, evalT, c);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 16 + v.phase) * env;
    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'path'), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'yawAlpha'), 0, 1);
    const a = this.anchors;

    state.yaw = THREE.MathUtils.lerp(a.startYaw, a.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(a.startPitch, 0, lookAlpha);

    const fwdSlip = evalHermiteField(frames, c, 'fwdSlip') * v.sway * v.sign;
    this.pose.camX = THREE.MathUtils.lerp(a.insideX, a.frontX, pathAlpha) + b.fwdX * fwdSlip;
    this.pose.camY = Math.max(0.14, evalHermiteField(frames, c, 'eyeY') + v.dipBias * env + micro * 0.003);
    this.pose.camZ = THREE.MathUtils.lerp(a.insideZ, a.frontZ, pathAlpha) + b.fwdZ * fwdSlip;
    this.pose.pitchOffset = evalHermiteField(frames, c, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, c, 'roll') * v.sway * v.sign +
      v.sign * BED_EXIT_TURN_ROLL * env +
      micro * BED_MICRO_ROLL;
    this.pose.yawOffset = evalHermiteField(frames, c, 'yaw') * v.sway * v.sign;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, c, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'none';
      this.activeBed = null;
      this.slideVel = 0;
      settleStandingState(state, a.frontX, b.floorY, a.frontZ);
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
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
    const a = this.anchors;
    let actualSpeed = 0;

    if (b) {
      const rightDotFwd = Math.cos(a.outYaw) * b.fwdX - Math.sin(a.outYaw) * b.fwdZ;
      const wishVel = inX * (rightDotFwd >= 0 ? 1 : -1) * CONTROLLER_CONSTANTS.BED_SLIDE_SPEED;
      this.slideVel = inX !== 0 ? moveTowards(this.slideVel, wishVel, CONTROLLER_CONSTANTS.BED_SLIDE_ACCEL * dt) : 0;

      const maxSlide = Math.max(0, b.halfL - CONTROLLER_CONSTANTS.BED_SLIDE_EDGE_MARGIN);
      const prevLocalZ = this.localZ;
      const nextLocalZ = THREE.MathUtils.clamp(prevLocalZ + this.slideVel * dt, -maxSlide, maxSlide);
      if (Math.abs(nextLocalZ - prevLocalZ) > 1e-5) {
        const nextX = b.centerX + b.fwdX * nextLocalZ;
        const nextZ = b.centerZ + b.fwdZ * nextLocalZ;
        if (canFitAtHeight(nextX, b.floorY, nextZ, 0.40, colliders)) {
          this.localZ = nextLocalZ;
          a.insideX = nextX;
          a.insideZ = nextZ;
          a.frontX = b.centerX + b.sideX * (this.sideSign * b.frontOffset) + b.fwdX * nextLocalZ;
          a.frontZ = b.centerZ + b.sideZ * (this.sideSign * b.frontOffset) + b.fwdZ * nextLocalZ;
          state.posX = nextX;
          state.posZ = nextZ;
          actualSpeed = dt > 1e-4 ? Math.abs(nextLocalZ - prevLocalZ) / dt : 0;
        } else {
          this.slideVel = 0;
        }
      }
    }

    updateBedSlideBob(state, dt, inX, actualSpeed);
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + CONTROLLER_CONSTANTS.BED_FOV_SHIFT, 16, dt);
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
