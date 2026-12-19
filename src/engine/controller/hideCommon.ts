import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import { createHermiteCursor, HermiteCursor, prepareHermiteCursor, TimedFrame } from './curves';
import { AnimVariation, CameraOffsetPose, clearPoseOffsets, commitPoseLook, dampPoseActionLook, wrapAngleDiff } from './math';
import {
  PlayerMotionState,
  resetMotionCameraOffsets,
  settleStandingState,
} from './state';

export type HidePhase = 'none' | 'entering' | 'hidden' | 'exiting';

export interface HideAnimClock {
  readonly cursor: HermiteCursor;
  timer: number;
  uNorm: number;
  env: number;
  micro: number;
  done: boolean;
}

export function createHideAnimClock(): HideAnimClock {
  return {
    cursor: createHermiteCursor(),
    timer: 0,
    uNorm: 0,
    env: 0,
    micro: 0,
    done: false,
  };
}

export function resetHideAnimClock(clock: HideAnimClock): void {
  clock.timer = 0;
  clock.uNorm = 0;
  clock.env = 0;
  clock.micro = 0;
  clock.done = false;
  clock.cursor.idx = 0;
}

export function advanceHideAnimClock<T extends TimedFrame>(
  clock: HideAnimClock,
  pose: CameraOffsetPose,
  v: AnimVariation,
  frames: ReadonlyArray<T>,
  baseDur: number,
  microFreq: number,
  dt: number,
): void {
  clock.timer += dt;
  dampPoseActionLook(pose, dt);
  const evalT = Math.min(baseDur, clock.timer / v.durScale);
  const uNorm = evalT / baseDur;
  prepareHermiteCursor(frames, evalT, clock.cursor);
  const env = Math.sin(uNorm * Math.PI);
  clock.uNorm = uNorm;
  clock.env = env;
  clock.micro = Math.sin(uNorm * microFreq + v.phase) * env;
  clock.done = clock.timer >= baseDur * v.durScale;
}

export interface HideAnchors {
  startYaw: number;
  startPitch: number;
  frontX: number;
  frontZ: number;
  insideX: number;
  insideZ: number;
  intoYaw: number;
  outYaw: number;
}

export function createHideAnchors(): HideAnchors {
  return {
    startYaw: 0,
    startPitch: 0,
    frontX: 0,
    frontZ: 0,
    insideX: 0,
    insideZ: 0,
    intoYaw: 0,
    outYaw: 0,
  };
}

export function applyClampedHideLook(
  state: PlayerMotionState,
  centerYaw: number,
  dx: number,
  dy: number,
  maxYaw: number,
  minPitch: number,
  maxPitch: number,
): void {
  const sens =
    CONTROLLER_CONSTANTS.MOUSE_SENS *
    THREE.MathUtils.lerp(1, CONTROLLER_CONSTANTS.SQUINT_LOOK_SENS_SCALE, state.squintAlpha);
  const relYaw = wrapAngleDiff(state.yaw - dx * sens, centerYaw);
  state.yaw = centerYaw + THREE.MathUtils.clamp(relYaw, -maxYaw, maxYaw);
  state.pitch = THREE.MathUtils.clamp(state.pitch - dy * sens, minPitch, maxPitch);
}

export function applyHideSplitYaw(
  state: PlayerMotionState,
  anchors: HideAnchors,
  yawAlpha: number,
  split: number,
): void {
  if (yawAlpha <= split) {
    const p = yawAlpha / split;
    state.yaw = THREE.MathUtils.lerp(anchors.startYaw, anchors.intoYaw, p);
    state.pitch = THREE.MathUtils.lerp(anchors.startPitch, 0, p);
  } else {
    state.yaw = THREE.MathUtils.lerp(anchors.intoYaw, anchors.outYaw, (yawAlpha - split) / (1 - split));
    state.pitch = 0;
  }
}

export function computeHideEnterPathX(
  pose: CameraOffsetPose,
  anchors: HideAnchors,
  pathAlpha: number,
  split: number,
): number {
  return pathAlpha <= split
    ? THREE.MathUtils.lerp(pose.originX, anchors.frontX, pathAlpha / split)
    : THREE.MathUtils.lerp(anchors.frontX, anchors.insideX, (pathAlpha - split) / (1 - split));
}

export function computeHideEnterPathZ(
  pose: CameraOffsetPose,
  anchors: HideAnchors,
  pathAlpha: number,
  split: number,
): number {
  return pathAlpha <= split
    ? THREE.MathUtils.lerp(pose.originZ, anchors.frontZ, pathAlpha / split)
    : THREE.MathUtils.lerp(anchors.frontZ, anchors.insideZ, (pathAlpha - split) / (1 - split));
}

export function prepareHideExitPose(
  pose: CameraOffsetPose,
  anchors: HideAnchors,
  originY: number,
  state: PlayerMotionState,
): void {
  pose.camX = anchors.insideX;
  pose.camY = originY;
  pose.camZ = anchors.insideZ;
  pose.pitchOffset = state.bobPitch;
  pose.yawOffset = 0;
  pose.rollOffset = 0;
  pose.lookYawOffset = 0;
  pose.lookPitchOffset = 0;

  state.wantCrouch = false;
  state.isCrouchBlocked = false;
  resetMotionCameraOffsets(state);
}

export function finishHideEnterState(
  state: PlayerMotionState,
  anchors: HideAnchors,
  floorY: number,
  pose: CameraOffsetPose,
): void {
  settleStandingState(state, anchors.insideX, floorY, anchors.insideZ);
  state.yaw = anchors.outYaw;
  state.pitch = 0;
  commitPoseLook(state, pose);
  clearPoseOffsets(pose);
}

export function finishHideExitState(
  state: PlayerMotionState,
  anchors: HideAnchors,
  floorY: number,
  pose: CameraOffsetPose,
): void {
  settleStandingState(state, anchors.frontX, floorY, anchors.frontZ);
  commitPoseLook(state, pose);
  clearPoseOffsets(pose);
}

export function updateHiddenIdleBreath(
  state: PlayerMotionState,
  dt: number,
  freq: number,
  amp: number,
  dampSpeed: number,
  pitchScale: number,
): void {
  state.idleBreathPhase += dt * freq;
  state.bobOffset = THREE.MathUtils.damp(
    state.bobOffset,
    Math.sin(state.idleBreathPhase) * amp,
    dampSpeed,
    dt,
  );
  state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, 0, 18, dt);
  state.bobRoll = THREE.MathUtils.damp(state.bobRoll, 0, 18, dt);
  state.bobPitch = THREE.MathUtils.damp(
    state.bobPitch,
    Math.cos(state.idleBreathPhase - 0.35) * (amp * pitchScale),
    dampSpeed,
    dt,
  );
}
