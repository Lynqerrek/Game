import * as THREE from 'three';
import { ColliderBox } from '../types';
import { circleIntersectsAABBSq, collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { createHermiteCursor, HermiteCursor, prepareHermiteCursor, TimedFrame } from './curves';
import { AnimVariation, CameraOffsetPose, clearPoseOffsets, commitPoseLook, dampPoseActionLook, wrapAngleDiff } from './math';
import {
  PlayerMotionState,
  resetMotionCameraOffsets,
  settleStandingState,
} from './state';

const exitCheckNearby: ColliderBox[] = [];

/**
 * Returns true if a standing player capsule fits cleanly at (x, floorY, z)
 * without overlapping any wall, prop, or closed door collider.
 */
export function canExitHidingTo(
  x: number,
  floorY: number,
  z: number,
  colliders?: ColliderBox[],
  ignoreCollider?: ColliderBox,
): boolean {
  if (!colliders || colliders.length === 0) return true;
  const r = CONTROLLER_CONSTANTS.RADIUS;
  const rSq = r * r;
  collectNearbyColliders(x - r - 0.05, x + r + 0.05, z - r - 0.05, z + r + 0.05, colliders, exitCheckNearby);
  const minY = floorY + CONTROLLER_CONSTANTS.STEP_OFFSET;
  const maxY = floorY + CONTROLLER_CONSTANTS.STAND_HEIGHT;
  for (let i = 0; i < exitCheckNearby.length; i++) {
    const b = exitCheckNearby[i];
    if (b === ignoreCollider || b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) {
      continue;
    }
    if (circleIntersectsAABBSq(x, z, rSq, b)) {
      return false;
    }
  }
  return true;
}

export type HidePhase = 'none' | 'entering' | 'hidden' | 'exiting';

export const PANIC_ENTER_DUR_MULT = 0.64;
export const PANIC_EXIT_DUR_MULT = 0.76;
export const PANIC_MICRO_FREQ_MULT = 2.15;
export const PANIC_FOV_PUNCH = 4.2;

export interface HideAnimClock {
  readonly cursor: HermiteCursor;
  timer: number;
  uNorm: number;
  env: number;
  micro: number;
  done: boolean;
  panicked: boolean;
  panicScale: number;
  panicLevel: number;
}

export function createHideAnimClock(): HideAnimClock {
  return {
    cursor: createHermiteCursor(),
    timer: 0,
    uNorm: 0,
    env: 0,
    micro: 0,
    done: false,
    panicked: false,
    panicScale: 1,
    panicLevel: 0,
  };
}

export function resetHideAnimClock(
  clock: HideAnimClock,
  panicked = false,
  isExit = false,
): void {
  clock.timer = 0;
  clock.uNorm = 0;
  clock.env = 0;
  clock.micro = 0;
  clock.done = false;
  clock.cursor.idx = 0;
  clock.panicked = panicked;
  clock.panicScale = panicked ? (isExit ? PANIC_EXIT_DUR_MULT : PANIC_ENTER_DUR_MULT) : 1;
  clock.panicLevel = panicked ? 1 : 0;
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
  const durScale = v.durScale * clock.panicScale;
  const evalT = Math.min(baseDur, clock.timer / durScale);
  const uNorm = evalT / baseDur;
  prepareHermiteCursor(frames, evalT, clock.cursor);
  const env = Math.sin(uNorm * Math.PI);
  const effFreq = clock.panicked ? microFreq * PANIC_MICRO_FREQ_MULT : microFreq;
  clock.uNorm = uNorm;
  clock.env = env;
  clock.micro = clock.panicked
    ? (Math.sin(uNorm * effFreq + v.phase) * 0.72 +
        Math.sin(uNorm * effFreq * 1.93 - v.phase * 1.3) * 0.28) *
      env
    : Math.sin(uNorm * effFreq + v.phase) * env;
  clock.done = clock.timer >= baseDur * durScale;
}

/**
 * Adds anxiety-filled head tremor, hunched tension, and a brief adrenaline FOV
 * punch during panicked (chased) hiding animations. Multiplied by sin(uNorm*PI)
 * so both start and end poses align seamlessly with zero offset drift.
 */
export function applyPanicHideMotion(
  pose: CameraOffsetPose,
  clock: HideAnimClock,
  v: AnimVariation,
  strength = 1,
): number {
  if (!clock.panicked) return 0;
  const t = clock.uNorm;
  const env = clock.env * strength;
  const breathBurst =
    Math.sin(t * 21.0 + v.phase) * 0.55 + Math.sin(t * 37.0 - v.phase * 0.7) * 0.45;
  const headJitter =
    Math.sin(t * 29.0 + v.phase * 1.4) * 0.6 + Math.sin(t * 47.0 + v.phase) * 0.4;
  pose.camY += breathBurst * 0.0095 * env;
  pose.pitchOffset += (0.022 + breathBurst * 0.018) * env;
  pose.rollOffset += (v.sign * 0.026 + headJitter * 0.022) * env;
  pose.yawOffset += headJitter * 0.028 * env;
  return PANIC_FOV_PUNCH * env;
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

/**
 * Updates hidden breathing with panic elevation when actively chased or right
 * after slamming into a hiding spot. Decays smoothly once safe.
 */
export function updatePanicHiddenBreath(
  state: PlayerMotionState,
  clock: HideAnimClock,
  dt: number,
  calmFreq: number,
  calmAmp: number,
  dampSpeed: number,
  pitchScale: number,
): void {
  const targetPanic = state.isChased ? 1 : 0;
  clock.panicLevel = THREE.MathUtils.damp(
    clock.panicLevel,
    targetPanic,
    state.isChased ? 8.0 : 0.38,
    dt,
  );
  if (clock.panicLevel < 1e-3 && !state.isChased) {
    clock.panicLevel = 0;
    clock.panicked = false;
  }
  const p = clock.panicLevel;
  const freq = THREE.MathUtils.lerp(calmFreq, calmFreq * 2.55, p);
  const amp = THREE.MathUtils.lerp(calmAmp, calmAmp * 1.9, p);
  const effDamp = THREE.MathUtils.lerp(dampSpeed, Math.max(dampSpeed, 22), p);
  state.idleBreathPhase += dt * freq;

  const breathSin = Math.sin(state.idleBreathPhase);
  const shiver = p > 0.02 ? Math.sin(state.idleBreathPhase * 2.7) * 0.0014 * p : 0;
  state.bobOffset = THREE.MathUtils.damp(state.bobOffset, breathSin * amp, effDamp, dt);
  state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, shiver * 0.65, effDamp, dt);
  state.bobRoll = THREE.MathUtils.damp(state.bobRoll, shiver * 2.2, effDamp, dt);
  state.bobPitch = THREE.MathUtils.damp(
    state.bobPitch,
    Math.cos(state.idleBreathPhase - 0.35) * (amp * pitchScale) + shiver * 0.9,
    effDamp,
    dt,
  );
}
