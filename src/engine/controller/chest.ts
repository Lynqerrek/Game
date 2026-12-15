import * as THREE from 'three';
import { HidingChest } from '../types';
import {
  CHEST_ENTER_TURN_ROLL,
  CHEST_EXIT_TURN_ROLL,
  CHEST_MICRO_ROLL_ENTER,
  CHEST_MICRO_ROLL_EXIT,
  ChestFrame,
  createChestEnterFrames,
  createChestExitFrames,
} from './chestFrames';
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

export class ChestHandler {
  public phase: HidePhase = 'none';
  public activeChest: HidingChest | null = null;
  public activeCandidate: HidingChest | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly cursor = createHermiteCursor();
  private readonly enterFrames: ChestFrame[] = createChestEnterFrames();
  private readonly exitFrames: ChestFrame[] = createChestExitFrames();
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private readonly anchors = createHideAnchors();
  private timer = 0;

  public isAnimating(): boolean {
    return this.phase === 'entering' || this.phase === 'exiting';
  }

  public isEnterLow(): boolean {
    if (this.phase !== 'entering' || !this.activeChest) return false;
    return this.pose.camY - this.activeChest.floorY < CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT - 0.25;
  }

  public isExitLow(): boolean {
    if (this.phase !== 'exiting' || !this.activeChest) return false;
    return this.pose.camY - this.activeChest.floorY < CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT - 0.25;
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    chests: HidingChest[],
    raySync?: RaySyncState,
  ): HidingChest | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;
    for (let i = 0; i < chests.length; i++) {
      const c = chests[i];
      const dx = state.posX - c.centerX;
      const dz = state.posZ - c.centerZ;
      const localX = dx * c.sideX + dz * c.sideZ;
      const localZ = dx * c.outX + dz * c.outZ;
      if (Math.abs(localX) > c.halfW + 1.35 || Math.abs(localZ) > c.halfD + 1.45) continue;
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
      CONTROLLER_CONSTANTS.CHEST_PEEK_MAX_YAW,
      CONTROLLER_CONSTANTS.CHEST_PEEK_MIN_PITCH,
      CONTROLLER_CONSTANTS.CHEST_PEEK_MAX_PITCH,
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
    chests: HidingChest[],
  ): boolean {
    const c = this.findCandidate(camera, raycaster, state, chests);
    if (!c) return false;

    captureTransitionOrigin(state, this.pose);
    randomizeAnimVariation(this.animVar, 0.18, 0.06, 2.8, 0.026);

    const lowEye = c.floorY + c.insideFloorY + CONTROLLER_CONSTANTS.CHEST_INSIDE_EYE_HEIGHT;
    const topEye = c.floorY + c.boxTopY + 0.88;
    const frames = this.enterFrames;
    frames[0].eyeY = this.pose.originY;
    frames[1].eyeY = Math.max(this.pose.originY - 0.16, c.floorY + c.boxTopY + 0.56);
    frames[2].eyeY = topEye;
    frames[3].eyeY = (topEye + lowEye) * 0.5 - 0.12;
    frames[4].eyeY = lowEye - 0.045;
    frames[5].eyeY = lowEye - 0.015;
    frames[6].eyeY = lowEye - 0.025;
    frames[7].eyeY = lowEye;

    const dx = this.pose.originX - c.centerX;
    const dz = this.pose.originZ - c.centerZ;
    const localX = dx * c.sideX + dz * c.sideZ;
    const localZ = dx * c.outX + dz * c.outZ;

    // Pick closest rim approach point (or keep current XY if already standing atop the chest)
    let approachX = this.pose.originX;
    let approachZ = this.pose.originZ;
    if (Math.abs(localX) >= c.halfW || Math.abs(localZ) >= c.halfD) {
      if (Math.abs(localX) <= c.halfW + 0.18 && localZ >= 0) {
        approachX = c.centerX + c.outX * c.frontAnchorDist;
        approachZ = c.centerZ + c.outZ * c.frontAnchorDist;
      } else if (Math.abs(localX) > Math.abs(localZ)) {
        const sx = Math.sign(localX) * (c.halfW + 0.56);
        const czClamp = THREE.MathUtils.clamp(localZ, -c.halfD * 0.4, c.halfD * 0.4);
        approachX = c.centerX + c.sideX * sx + c.outX * czClamp;
        approachZ = c.centerZ + c.sideZ * sx + c.outZ * czClamp;
      } else {
        const sz = (localZ >= 0 ? 1 : -1) * c.frontAnchorDist;
        const cxClamp = THREE.MathUtils.clamp(localX, -c.halfW * 0.45, c.halfW * 0.45);
        approachX = c.centerX + c.sideX * cxClamp + c.outX * sz;
        approachZ = c.centerZ + c.sideZ * cxClamp + c.outZ * sz;
      }
    }

    const toCenterX = c.centerX - this.pose.originX;
    const toCenterZ = c.centerZ - this.pose.originZ;
    const lookIntoYaw =
      Math.hypot(toCenterX, toCenterZ) > 0.15
        ? Math.atan2(-toCenterX, -toCenterZ)
        : c.intoYaw;

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.intoYaw = state.yaw + wrapAngleDiff(lookIntoYaw, state.yaw);
    const outDiff = wrapAngleDiff(c.outYaw, a.intoYaw);
    a.outYaw =
      Math.abs(Math.abs(outDiff) - Math.PI) < 0.35
        ? a.intoYaw + this.animVar.sign * Math.PI
        : a.intoYaw + outDiff;
    a.startPitch = state.pitch;
    a.frontX = approachX;
    a.frontZ = approachZ;
    a.insideX = c.centerX;
    a.insideZ = c.centerZ;

    prepareTransitionStart(state);
    c.lidCollider.disabled = true;
    this.activeChest = c;
    this.activeCandidate = null;
    this.phase = 'entering';
    this.timer = 0;
    return true;
  }

  public tryExit(state: PlayerMotionState): boolean {
    if (this.phase !== 'hidden' || !this.activeChest) return false;
    const c = this.activeChest;

    randomizeAnimVariation(this.animVar, 0.15, 0.05, 2.2, 0.022);

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.outYaw = state.yaw + wrapAngleDiff(c.outYaw, state.yaw);
    a.startPitch = state.pitch;
    a.frontX = c.centerX + c.outX * c.frontAnchorDist;
    a.frontZ = c.centerZ + c.outZ * c.frontAnchorDist;

    const lowEye = c.floorY + c.insideFloorY + CONTROLLER_CONSTANTS.CHEST_INSIDE_EYE_HEIGHT;
    const originY = lowEye + state.bobOffset;

    const frames = this.exitFrames;
    frames[0].eyeY = originY;
    frames[0].lidDeg = 0;
    frames[0].fov = CONTROLLER_CONSTANTS.CHEST_FOV_SHIFT;
    frames[1].eyeY = lowEye - 0.03;
    frames[2].eyeY = c.floorY + c.boxTopY + 0.84;
    frames[3].eyeY = c.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT - 0.08;
    frames[4].eyeY = c.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT - 0.04;
    frames[5].eyeY = c.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;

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

    c.lidCollider.disabled = true;
    this.phase = 'exiting';
    this.timer = 0;
    return true;
  }

  public updateEnter(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeChest;
    if (!c) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.CHEST_ENTER_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.enterFrames;
    const cur = this.cursor;
    prepareHermiteCursor(frames, evalT, cur);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 17 + v.phase) * env;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.35) / 0.65, 0, 1) * Math.PI);

    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'path'), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'yawAlpha'), 0, 1);
    const baseX = computeHideEnterPathX(this.pose, this.anchors, pathAlpha, 0.18);
    const baseZ = computeHideEnterPathZ(this.pose, this.anchors, pathAlpha, 0.18);
    applyHideSplitYaw(state, this.anchors, yawAlpha, 0.25);

    const sideOff = evalHermiteField(frames, cur, 'sideOff') * v.sway * v.sign;
    this.pose.camX = baseX + c.sideX * sideOff;
    this.pose.camY = Math.max(0.24, evalHermiteField(frames, cur, 'eyeY') + v.dipBias * env + micro * 0.004);
    this.pose.camZ = baseZ + c.sideZ * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, cur, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, cur, 'roll') * v.sway * v.sign +
      v.sign * CHEST_ENTER_TURN_ROLL * turnBias +
      micro * CHEST_MICRO_ROLL_ENTER;
    this.pose.yawOffset = evalHermiteField(frames, cur, 'yaw') * v.sway * v.sign;

    const lidDeg = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'lidDeg'), 0, 108);
    c.lidPivot.rotation.x = -lidDeg * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, cur, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      this.phase = 'hidden';
      settleStandingState(state, this.anchors.insideX, c.floorY, this.anchors.insideZ);
      state.currentHeight = 0.72;
      state.currentEyeHeight = c.insideFloorY + CONTROLLER_CONSTANTS.CHEST_INSIDE_EYE_HEIGHT;
      state.yaw = this.anchors.outYaw;
      state.pitch = 0;
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
      c.lidPivot.rotation.x = 0;
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeChest;
    if (!c) {
      this.phase = 'none';
      return;
    }

    this.timer += dt;
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const baseDur = CONTROLLER_CONSTANTS.CHEST_EXIT_DURATION;
    const evalT = Math.min(baseDur, this.timer / v.durScale);
    const uNorm = evalT / baseDur;
    const frames = this.exitFrames;
    const cur = this.cursor;
    prepareHermiteCursor(frames, evalT, cur);

    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 15 + v.phase) * env;
    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'path'), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'yawAlpha'), 0, 1);
    const a = this.anchors;

    state.yaw = THREE.MathUtils.lerp(a.startYaw, a.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(a.startPitch, 0, lookAlpha);

    const sideOff = evalHermiteField(frames, cur, 'sideOff') * v.sway * v.sign;
    this.pose.camX = THREE.MathUtils.lerp(a.insideX, a.frontX, pathAlpha) + c.sideX * sideOff;
    this.pose.camY = Math.max(0.24, evalHermiteField(frames, cur, 'eyeY') + v.dipBias * env + micro * 0.004);
    this.pose.camZ = THREE.MathUtils.lerp(a.insideZ, a.frontZ, pathAlpha) + c.sideZ * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, cur, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, cur, 'roll') * v.sway * v.sign +
      v.sign * CHEST_EXIT_TURN_ROLL * env +
      micro * CHEST_MICRO_ROLL_EXIT;
    this.pose.yawOffset = evalHermiteField(frames, cur, 'yaw') * v.sway * v.sign;

    const lidDeg = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'lidDeg'), 0, 108);
    c.lidPivot.rotation.x = -lidDeg * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, cur, 'fov'), 16, dt);

    if (this.timer >= baseDur * v.durScale) {
      c.lidPivot.rotation.x = 0;
      c.lidCollider.disabled = false;
      this.phase = 'none';
      this.activeChest = null;
      settleStandingState(state, a.frontX, c.floorY, a.frontZ);
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
    }
  }

  public updateHidden(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    updateHiddenIdleBreath(state, dt, 1.4, 0.0020, 15, 0.65);
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + CONTROLLER_CONSTANTS.CHEST_FOV_SHIFT, 16, dt);
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
