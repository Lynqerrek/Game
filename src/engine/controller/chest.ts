import * as THREE from 'three';
import { ColliderBox, HidingChest } from '../types';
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
import { evalHermiteField } from './curves';
import {
  advanceHideAnimClock,
  applyClampedHideLook,
  applyHideSplitYaw,
  applyPanicHideMotion,
  canExitHidingTo,
  computeHideEnterPathX,
  computeHideEnterPathZ,
  createHideAnchors,
  createHideAnimClock,
  finishHideEnterState,
  finishHideExitState,
  HidePhase,
  prepareHideExitPose,
  resetHideAnimClock,
  updatePanicHiddenBreath,
} from './hideCommon';
import {
  applyPoseActionLook,
  captureTransitionOrigin,
  createAnimVariation,
  createCameraOffsetPose,
  dampCameraFov,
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
} from './state';

export class ChestHandler {
  public phase: HidePhase = 'none';
  public activeChest: HidingChest | null = null;
  public activeCandidate: HidingChest | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly clock = createHideAnimClock();
  private readonly enterFrames: ChestFrame[] = createChestEnterFrames();
  private readonly exitFrames: ChestFrame[] = createChestExitFrames();
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private readonly anchors = createHideAnchors();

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
      if (localZ < c.halfD + 0.1 || localZ > c.halfD + 1.85 || Math.abs(localX) > c.halfW + 0.38) {
        continue;
      }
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

    const a = this.anchors;
    a.startYaw = state.yaw;
    a.intoYaw = state.yaw + wrapAngleDiff(c.intoYaw, state.yaw);
    a.outYaw = a.intoYaw + this.animVar.sign * Math.PI;
    a.startPitch = state.pitch;
    a.frontX = c.centerX + c.outX * c.frontAnchorDist;
    a.frontZ = c.centerZ + c.outZ * c.frontAnchorDist;
    a.insideX = c.centerX;
    a.insideZ = c.centerZ;

    prepareTransitionStart(state);
    c.lidCollider.disabled = true;
    this.activeChest = c;
    this.activeCandidate = null;
    this.phase = 'entering';
    resetHideAnimClock(this.clock, state.isChased, false);
    return true;
  }

  public tryExit(state: PlayerMotionState, colliders?: ColliderBox[]): boolean {
    if (this.phase !== 'hidden' || !this.activeChest) return false;
    const c = this.activeChest;
    const a = this.anchors;
    const frontX = c.centerX + c.outX * c.frontAnchorDist;
    const frontZ = c.centerZ + c.outZ * c.frontAnchorDist;
    if (!canExitHidingTo(frontX, c.floorY, frontZ, colliders, c.lidCollider)) {
      return false;
    }

    randomizeAnimVariation(this.animVar, 0.15, 0.05, 2.2, 0.022);

    a.startYaw = state.yaw;
    a.outYaw = state.yaw + wrapAngleDiff(c.outYaw, state.yaw);
    a.startPitch = state.pitch;
    a.frontX = frontX;
    a.frontZ = frontZ;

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

    prepareHideExitPose(this.pose, a, originY, state);

    c.lidCollider.disabled = true;
    this.phase = 'exiting';
    resetHideAnimClock(this.clock, state.isChased, true);
    return true;
  }

  public updateEnter(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeChest;
    if (!c) {
      this.phase = 'none';
      return;
    }

    const v = this.animVar;
    const frames = this.enterFrames;
    const clock = this.clock;
    advanceHideAnimClock(clock, this.pose, v, frames, CONTROLLER_CONSTANTS.CHEST_ENTER_DURATION, 17, dt);
    const { cursor: cur, uNorm, env, micro } = clock;
    const turnBias = Math.sin(THREE.MathUtils.clamp((uNorm - 0.35) / 0.65, 0, 1) * Math.PI);

    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'path'), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'yawAlpha'), 0, 1);
    const baseX = computeHideEnterPathX(this.pose, this.anchors, pathAlpha, 0.18);
    const baseZ = computeHideEnterPathZ(this.pose, this.anchors, pathAlpha, 0.18);
    applyHideSplitYaw(state, this.anchors, yawAlpha, 0.25);

    const sideOff = evalHermiteField(frames, cur, 'sideOff') * v.sway * v.sign;
    this.pose.camX = baseX + c.sideX * sideOff;
    this.pose.camY = Math.max(c.floorY + 0.24, evalHermiteField(frames, cur, 'eyeY') + v.dipBias * env + micro * 0.004);
    this.pose.camZ = baseZ + c.sideZ * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, cur, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, cur, 'roll') * v.sway * v.sign +
      v.sign * CHEST_ENTER_TURN_ROLL * turnBias +
      micro * CHEST_MICRO_ROLL_ENTER;
    this.pose.yawOffset = evalHermiteField(frames, cur, 'yaw') * v.sway * v.sign;
    const panicFov = applyPanicHideMotion(this.pose, clock, v, 1);

    const lidDeg = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'lidDeg'), 0, 108);
    c.lidPivot.rotation.x = -lidDeg * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, cur, 'fov') + panicFov, 16, dt);

    if (clock.done) {
      this.phase = 'hidden';
      finishHideEnterState(state, this.anchors, c.floorY, this.pose);
      state.currentHeight = 0.72;
      state.currentEyeHeight = c.insideFloorY + CONTROLLER_CONSTANTS.CHEST_INSIDE_EYE_HEIGHT;
      c.lidPivot.rotation.x = 0;
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const c = this.activeChest;
    if (!c) {
      this.phase = 'none';
      return;
    }

    const v = this.animVar;
    const frames = this.exitFrames;
    const clock = this.clock;
    advanceHideAnimClock(clock, this.pose, v, frames, CONTROLLER_CONSTANTS.CHEST_EXIT_DURATION, 15, dt);
    const { cursor: cur, env, micro } = clock;
    const pathAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'path'), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'yawAlpha'), 0, 1);
    const a = this.anchors;

    state.yaw = THREE.MathUtils.lerp(a.startYaw, a.outYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(a.startPitch, 0, lookAlpha);

    const sideOff = evalHermiteField(frames, cur, 'sideOff') * v.sway * v.sign;
    this.pose.camX = THREE.MathUtils.lerp(a.insideX, a.frontX, pathAlpha) + c.sideX * sideOff;
    this.pose.camY = Math.max(c.floorY + 0.24, evalHermiteField(frames, cur, 'eyeY') + v.dipBias * env + micro * 0.004);
    this.pose.camZ = THREE.MathUtils.lerp(a.insideZ, a.frontZ, pathAlpha) + c.sideZ * sideOff;
    this.pose.pitchOffset = evalHermiteField(frames, cur, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset =
      evalHermiteField(frames, cur, 'roll') * v.sway * v.sign +
      v.sign * CHEST_EXIT_TURN_ROLL * env +
      micro * CHEST_MICRO_ROLL_EXIT;
    this.pose.yawOffset = evalHermiteField(frames, cur, 'yaw') * v.sway * v.sign;
    const panicFov = applyPanicHideMotion(this.pose, clock, v, 0.72);

    const lidDeg = THREE.MathUtils.clamp(evalHermiteField(frames, cur, 'lidDeg'), 0, 108);
    c.lidPivot.rotation.x = -lidDeg * DEG2RAD;
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, cur, 'fov') + panicFov, 16, dt);

    if (clock.done) {
      c.lidPivot.rotation.x = 0;
      c.lidCollider.disabled = false;
      this.phase = 'none';
      this.activeChest = null;
      finishHideExitState(state, a, c.floorY, this.pose);
    }
  }

  public updateHidden(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    updatePanicHiddenBreath(state, this.clock, dt, 1.4, 0.0020, 15, 0.65);
    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + CONTROLLER_CONSTANTS.CHEST_FOV_SHIFT, 16, dt);
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
