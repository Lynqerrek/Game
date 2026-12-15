import * as THREE from 'three';
import { HidingLocker } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { createHermiteCursor, evalHermiteField, prepareHermiteCursor } from './curves';
import {
  applyClampedHideLook,
  applyHideSplitYaw,
  computeHideEnterPathX,
  computeHideEnterPathZ,
  createHideAnchors,
  HidePhase,
  updateHiddenIdleBreath,
} from './hideCommon';
import {
  createLockerEnterFrames,
  createLockerExitFrames,
  LOCKER_ENTER_TURN_ROLL,
  LOCKER_EXIT_TURN_ROLL,
  LOCKER_MICRO_ROLL_ENTER,
  LOCKER_MICRO_ROLL_EXIT,
  LockerFrame,
} from './lockerFrames';
import {
  applyPoseActionLook,
  captureTransitionOrigin,
  clearPoseOffsets,
  commitPoseLook,
  createAnimVariation,
  createCameraOffsetPose,
  dampCameraFov,
  dampPoseActionLook,
  DEG2RAD,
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

export class LockerHandler {
  public phase: HidePhase = 'none';
  public activeLocker: HidingLocker | null = null;
  public activeCandidate: HidingLocker | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly cursor = createHermiteCursor();
  private readonly enterFrames: LockerFrame[] = createLockerEnterFrames();
  private readonly exitFrames: LockerFrame[] = createLockerExitFrames();
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private readonly anchors = createHideAnchors();
  private timer = 0;

  public isAnimating(): boolean {
    return this.phase === 'entering' || this.phase === 'exiting';
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    lockers: HidingLocker[],
    raySync?: RaySyncState,
  ): HidingLocker | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;
    for (let i = 0; i < lockers.length; i++) {
      const l = lockers[i];
      const dx = state.posX - l.centerX;
      const dz = state.posZ - l.centerZ;
      const forwardDist = dx * l.outX + dz * l.outZ;
      const sideDist = Math.abs(dx * -l.outZ + dz * l.outX);
      if (forwardDist < 0.42 || forwardDist > 2.25 || sideDist > 1.05) continue;
      if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.HIDE_RAY_RANGE, l.interactMeshes, this.rayHits, raySync)) {
        return l;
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
      CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW,
      -CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH,
      CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH,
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
    lockers: HidingLocker[],
  ): boolean {
    const l = this.findCandidate(camera, raycaster, state, lockers);
    if (!l) return false;

    captureTransitionOrigin(state, this.pose);
    randomizeAnimVariation(this.animVar, 0.15, 0.06, 2.6, 0.032);

    const insideEye = l.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    this.enterFrames[0].eyeY = this.pose.originY;
    this.enterFrames[3].eyeY = insideEye - 0.08;
    this.enterFrames[4].eyeY = insideEye - 0.03;
    this.enterFrames[5].eyeY = insideEye - 0.06;
    this.enterFrames[6].eyeY = insideEye - 0.02;
    this.enterFrames[7].eyeY = insideEye;

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.intoYaw = state.yaw + wrapAngleDiff(l.intoYaw, state.yaw);
    a.outYaw = a.intoYaw + this.animVar.sign * Math.PI;
    a.startPitch = state.pitch;
    a.frontX = l.centerX + l.outX * l.frontAnchorDist;
    a.frontZ = l.centerZ + l.outZ * l.frontAnchorDist;
    a.insideX = l.centerX + l.outX * l.insideDist;
    a.insideZ = l.centerZ + l.outZ * l.insideDist;

    prepareTransitionStart(state);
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

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.outYaw = state.yaw + wrapAngleDiff(l.outYaw, state.yaw);
    a.startPitch = state.pitch;

    const originY = l.floorY + state.currentEyeHeight + state.bobOffset;
    const insideEye = l.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    this.exitFrames[0].eyeY = originY;
    this.exitFrames[0].fov =
      CONTROLLER_CONSTANTS.LOCKER_FOV_SHIFT +
      (originY < insideEye - 0.1 ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0);
    this.exitFrames[1].eyeY = insideEye - 0.03;
    this.exitFrames[2].eyeY = insideEye - 0.07;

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
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.LOCKER_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.enterFrames;
    const c = this.cursor;
    prepareHermiteCursor(frames, evalT, c);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 16 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.32) / 0.68, 0, 1) * Math.PI);

    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'path'), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'yawAlpha'), 0, 1);
    const baseX = computeHideEnterPathX(this.pose, this.anchors, pathAlpha, 0.2);
    const baseZ = computeHideEnterPathZ(this.pose, this.anchors, pathAlpha, 0.2);
    applyHideSplitYaw(state, this.anchors, yawAlpha, 0.25);

    const sideOff = evalHermiteField(frames, c, 'sideOff') * v.sway;
    this.pose.camX = baseX - l.outZ * sideOff;
    this.pose.camY = evalHermiteField(frames, c, 'eyeY') + v.dipBias * env + micro * 0.004;
    this.pose.camZ = baseZ + l.outX * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, c, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, c, 'roll') * v.sway +
      v.sign * LOCKER_ENTER_TURN_ROLL * turnBias +
      micro * LOCKER_MICRO_ROLL_ENTER;
    this.pose.yawOffset = evalHermiteField(frames, c, 'yaw') * v.sway;

    l.doorPivot.rotation.y = -THREE.MathUtils.clamp(evalHermiteField(frames, c, 'doorDeg'), 0, 108) * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, c, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      settleStandingState(state, this.anchors.insideX, l.floorY, this.anchors.insideZ);
      state.yaw = this.anchors.outYaw;
      state.pitch = 0;
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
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
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.LOCKER_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.exitFrames;
    const c = this.cursor;
    prepareHermiteCursor(frames, evalT, c);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 14 + v.phase) * env;
    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'path'), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, c, 'yawAlpha'), 0, 1);
    const a = this.anchors;

    state.yaw = THREE.MathUtils.lerp(a.startYaw, a.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(a.startPitch, 0, lookAlpha);

    const sideOff = evalHermiteField(frames, c, 'sideOff') * v.sway;
    this.pose.camX = THREE.MathUtils.lerp(a.insideX, a.frontX, pathAlpha) - l.outZ * sideOff;
    this.pose.camY = evalHermiteField(frames, c, 'eyeY') + v.dipBias * env + micro * 0.003;
    this.pose.camZ = THREE.MathUtils.lerp(a.insideZ, a.frontZ, pathAlpha) + l.outX * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, c, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, c, 'roll') * v.sway +
      v.sign * LOCKER_EXIT_TURN_ROLL * env +
      micro * LOCKER_MICRO_ROLL_EXIT;
    this.pose.yawOffset = evalHermiteField(frames, c, 'yaw') * v.sway;

    l.doorPivot.rotation.y = -THREE.MathUtils.clamp(evalHermiteField(frames, c, 'doorDeg'), 0, 108) * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, c, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      l.doorPivot.rotation.y = 0;
      l.doorCollider.disabled = false;
      this.phase = 'none';
      this.activeLocker = null;
      settleStandingState(state, a.frontX, 0, a.frontZ);
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
    }
  }

  public updateHidden(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const targetHeight = state.wantCrouch ? CONTROLLER_CONSTANTS.CROUCH_HEIGHT : CONTROLLER_CONSTANTS.STAND_HEIGHT;
    const targetEye = state.wantCrouch ? CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT : CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;

    state.currentHeight = moveTowards(state.currentHeight, targetHeight, CONTROLLER_CONSTANTS.CROUCH_LINEAR_RATE * dt);
    state.currentEyeHeight = THREE.MathUtils.damp(state.currentEyeHeight, targetEye, 18, dt);

    updateHiddenIdleBreath(state, dt, 1.45, state.wantCrouch ? 0.0016 : 0.0024, 16, 0.5);

    const targetFov =
      CONTROLLER_CONSTANTS.FOV +
      CONTROLLER_CONSTANTS.LOCKER_FOV_SHIFT +
      (state.wantCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0);
    dampCameraFov(camera, state, targetFov, 16, dt);
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
