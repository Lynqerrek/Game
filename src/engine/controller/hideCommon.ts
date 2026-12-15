import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import { CameraOffsetPose, wrapAngleDiff } from './math';
import { PlayerMotionState } from './state';

export type HidePhase = 'none' | 'entering' | 'hidden' | 'exiting';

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
