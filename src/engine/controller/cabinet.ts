import * as THREE from 'three';
import { HidingCabinet } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  CABINET_ENTER_TURN_ROLL,
  CABINET_EXIT_TURN_ROLL,
  CABINET_MICRO_ROLL_ENTER,
  CABINET_MICRO_ROLL_EXIT,
  CabinetFrame,
  createDoubleEnterFrames,
  createDoubleExitFrames,
  createSingleEnterFrames,
  createSingleExitFrames,
  setCabinetDoorAngles,
} from './cabinetFrames';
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
  applyPoseActionLook,
  captureTransitionOrigin,
  clearPoseOffsets,
  commitPoseLook,
  createAnimVariation,
  createCameraOffsetPose,
  dampCameraFov,
  dampPoseActionLook,
  hasRayHit,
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

export class CabinetHandler {
  public phase: HidePhase = 'none';
  public activeCabinet: HidingCabinet | null = null;
  public activeCandidate: HidingCabinet | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly cursor = createHermiteCursor();
  private readonly singleEnterFrames: CabinetFrame[] = createSingleEnterFrames();
  private readonly singleExitFrames: CabinetFrame[] = createSingleExitFrames();
  private readonly doubleEnterFrames: CabinetFrame[] = createDoubleEnterFrames();
  private readonly doubleExitFrames: CabinetFrame[] = createDoubleExitFrames();
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private readonly anchors = createHideAnchors();
  private timer = 0;

  public isAnimating(): boolean {
    return this.phase === 'entering' || this.phase === 'exiting';
  }

  public isExitCrouched(): boolean {
    if (this.phase !== 'exiting' || !this.activeCabinet) return false;
    return this.pose.camY - this.activeCabinet.floorY < CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT - 0.22;
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    cabinets: HidingCabinet[],
    raySync?: RaySyncState,
  ): HidingCabinet | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;
    for (let i = 0; i < cabinets.length; i++) {
      const c = cabinets[i];
      const dx = state.posX - c.centerX;
      const dz = state.posZ - c.centerZ;
      const forwardDist = dx * c.outX + dz * c.outZ;
      const sideDist = Math.abs(dx * -c.outZ + dz * c.outX);
      if (forwardDist < 0.35 || forwardDist > 2.25 || sideDist > 1.08) continue;
      if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.HIDE_RAY_RANGE, c.interactMeshes, this.rayHits, raySync)) {
        return c;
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
      CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_YAW,
      -CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_PITCH,
      CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_PITCH,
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
    cabinets: HidingCabinet[],
  ): boolean {
    const c = this.findCandidate(camera, raycaster, state, cabinets);
    if (!c) return false;

    captureTransitionOrigin(state, this.pose);
    randomizeAnimVariation(this.animVar, 0.16, 0.06, 2.4, 0.022);

    const lowEye = c.floorY + CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
    const frames = c.variant === 'double' ? this.doubleEnterFrames : this.singleEnterFrames;
    frames[0].eyeY = this.pose.originY;
    frames[1].eyeY = Math.min(this.pose.originY * 0.76, 1.08);
    frames[3].eyeY = lowEye - 0.045;
    frames[4].eyeY = lowEye - 0.015;
    frames[5].eyeY = lowEye - 0.035;
    frames[6].eyeY = lowEye - 0.012;
    frames[7].eyeY = lowEye;

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.intoYaw = state.yaw + wrapAngleDiff(c.intoYaw, state.yaw);
    a.outYaw = a.intoYaw + this.animVar.sign * Math.PI;
    a.startPitch = state.pitch;
    a.frontX = c.centerX + c.outX * c.frontAnchorDist;
    a.frontZ = c.centerZ + c.outZ * c.frontAnchorDist;
    a.insideX = c.centerX + c.outX * c.insideDist;
    a.insideZ = c.centerZ + c.outZ * c.insideDist;

    prepareTransitionStart(state);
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

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.outYaw = state.yaw + wrapAngleDiff(c.outYaw, state.yaw);
    a.startPitch = state.pitch;

    const originY = c.floorY + CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT + state.bobOffset;
    const frames = c.variant === 'double' ? this.doubleExitFrames : this.singleExitFrames;
    frames[0].eyeY = originY;
    frames[1].eyeY = originY - 0.025;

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
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const isDouble = c.variant === 'double';
    const baseDur = CONTROLLER_CONSTANTS.CABINET_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = isDouble ? this.doubleEnterFrames : this.singleEnterFrames;
    const cur = this.cursor;
    prepareHermiteCursor(frames, evalT, cur);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 17 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.34) / 0.66, 0, 1) * Math.PI);
    const swayMult = isDouble ? v.sign * v.sway : v.sway;

    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'path'), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'yawAlpha'), 0, 1);
    const baseX = computeHideEnterPathX(this.pose, this.anchors, pathAlpha, 0.2);
    const baseZ = computeHideEnterPathZ(this.pose, this.anchors, pathAlpha, 0.2);
    applyHideSplitYaw(state, this.anchors, yawAlpha, 0.24);

    const sideOff = evalHermiteField(frames, cur, 'sideOff') * swayMult;
    this.pose.camX = baseX - c.outZ * sideOff;
    this.pose.camY = Math.max(0.24, evalHermiteField(frames, cur, 'eyeY') + v.dipBias * env + micro * 0.003);
    this.pose.camZ = baseZ + c.outX * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, cur, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, cur, 'roll') * v.sway * v.sign +
      v.sign * CABINET_ENTER_TURN_ROLL * turnBias +
      micro * CABINET_MICRO_ROLL_ENTER;
    this.pose.yawOffset = evalHermiteField(frames, cur, 'yaw') * v.sway * v.sign;

    setCabinetDoorAngles(
      c,
      evalHermiteField(frames, cur, 'leftDoorDeg'),
      evalHermiteField(frames, cur, 'rightDoorDeg'),
    );
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, cur, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      settleStandingState(state, this.anchors.insideX, c.floorY, this.anchors.insideZ);
      state.currentHeight = 0.78;
      state.currentEyeHeight = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT;
      state.yaw = this.anchors.outYaw;
      state.pitch = 0;
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
      setCabinetDoorAngles(c, 0, 0);
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeCabinet;
    if (!c) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const isDouble = c.variant === 'double';
    const baseDur = CONTROLLER_CONSTANTS.CABINET_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = isDouble ? this.doubleExitFrames : this.singleExitFrames;
    const cur = this.cursor;
    prepareHermiteCursor(frames, evalT, cur);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 15 + v.phase) * env;
    const swayMult = isDouble ? v.sign * v.sway : v.sway;
    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'path'), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'yawAlpha'), 0, 1);
    const a = this.anchors;

    state.yaw = THREE.MathUtils.lerp(a.startYaw, a.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(a.startPitch, 0, lookAlpha);

    const sideOff = evalHermiteField(frames, cur, 'sideOff') * swayMult;
    this.pose.camX = THREE.MathUtils.lerp(a.insideX, a.frontX, pathAlpha) - c.outZ * sideOff;
    this.pose.camY = Math.max(0.24, evalHermiteField(frames, cur, 'eyeY') + v.dipBias * env + micro * 0.003);
    this.pose.camZ = THREE.MathUtils.lerp(a.insideZ, a.frontZ, pathAlpha) + c.outX * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, cur, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, cur, 'roll') * v.sway * v.sign +
      v.sign * CABINET_EXIT_TURN_ROLL * env +
      micro * CABINET_MICRO_ROLL_EXIT;
    this.pose.yawOffset = evalHermiteField(frames, cur, 'yaw') * v.sway * v.sign;

    setCabinetDoorAngles(
      c,
      evalHermiteField(frames, cur, 'leftDoorDeg'),
      evalHermiteField(frames, cur, 'rightDoorDeg'),
    );
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, cur, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      setCabinetDoorAngles(c, 0, 0);
      c.doorCollider.disabled = false;
      this.phase = 'none';
      this.activeCabinet = null;
      settleStandingState(state, a.frontX, 0, a.frontZ);
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
    }
  }

  public updateHidden(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    updateHiddenIdleBreath(state, dt, 1.4, 0.0018, 15, 0.667);
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + CONTROLLER_CONSTANTS.CABINET_FOV_SHIFT, 16, dt);
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
