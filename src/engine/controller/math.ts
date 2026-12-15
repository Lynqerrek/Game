import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import type { PlayerMotionState } from './state';

export const DEG2RAD = Math.PI / 180;

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

export interface RaySyncState {
  ready: boolean;
}

export interface AnimVariation {
  sign: number;
  sway: number;
  durScale: number;
  dipBias: number;
  pitchBias: number;
  phase: number;
}

export interface HermiteCursor {
  idx: number;
  hasPrev: boolean;
  hasNext: boolean;
  invDt01: number;
  invDt12: number;
  invDt23: number;
  h00: number;
  h10: number;
  h01: number;
  h11: number;
}

export function createAnimVariation(): AnimVariation {
  return { sign: 1, sway: 1, durScale: 1, dipBias: 0, pitchBias: 0, phase: 0 };
}

export function randomizeAnimVariation(
  v: AnimVariation,
  swayHalf: number,
  durHalf: number,
  pitchRangeDeg: number,
  dipRange: number,
): void {
  v.sign = Math.random() < 0.5 ? 1 : -1;
  v.sway = 1 + (Math.random() * 2 - 1) * swayHalf;
  v.durScale = 1 + (Math.random() * 2 - 1) * durHalf;
  v.dipBias = (Math.random() - 0.5) * dipRange;
  v.pitchBias = (Math.random() - 0.5) * pitchRangeDeg * DEG2RAD;
  v.phase = Math.random() * Math.PI * 2;
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

export function wrapAngleDiff(target: number, current: number): number {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

export function findFrameIndex(frames: ReadonlyArray<readonly number[]>, t: number): number {
  let idx = 0;
  const last = frames.length - 2;
  while (idx < last && t > frames[idx + 1][0]) idx++;
  return idx;
}

export function ensureCameraRay(
  camera: THREE.PerspectiveCamera,
  raycaster: THREE.Raycaster,
  far: number,
  raySync?: RaySyncState,
): void {
  if (!raySync || !raySync.ready) {
    _rayOrigin.copy(camera.position);
    camera.getWorldDirection(_rayDir);
    raycaster.set(_rayOrigin, _rayDir);
    raycaster.near = 0.05;
    if (raySync) raySync.ready = true;
  }
  raycaster.far = far;
}

export function applyCameraFov(
  camera: THREE.PerspectiveCamera,
  state: PlayerMotionState,
  nextFov: number,
): void {
  state.currentFov = nextFov;
  if (Math.abs(camera.fov - nextFov) > 0.005) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
}

export function dampCameraFov(
  camera: THREE.PerspectiveCamera,
  state: PlayerMotionState,
  targetFov: number,
  lambda: number,
  dt: number,
): void {
  applyCameraFov(camera, state, THREE.MathUtils.damp(state.currentFov, targetFov, lambda, dt));
}

export function syncCameraPose(
  camera: THREE.PerspectiveCamera,
  x: number,
  y: number,
  z: number,
  pitch: number,
  yaw: number,
  roll: number,
): void {
  camera.position.set(x, y, z);
  camera.rotation.set(
    THREE.MathUtils.clamp(pitch, -CONTROLLER_CONSTANTS.MAX_PITCH, CONTROLLER_CONSTANTS.MAX_PITCH),
    yaw,
    roll,
    'YXZ',
  );
}

export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t2 * t)
  );
}

export function createHermiteCursor(): HermiteCursor {
  return {
    idx: 0,
    hasPrev: false,
    hasNext: false,
    invDt01: 0,
    invDt12: 1,
    invDt23: 0,
    h00: 1,
    h10: 0,
    h01: 0,
    h11: 0,
  };
}

export function prepareHermiteCursor(
  frames: ReadonlyArray<readonly number[]>,
  ct: number,
  out: HermiteCursor,
): void {
  const idx = findFrameIndex(frames, ct);
  const f1 = frames[idx];
  const f2 = frames[idx + 1];
  const dt12 = Math.max(0.0001, f2[0] - f1[0]);
  const u = THREE.MathUtils.clamp((ct - f1[0]) / dt12, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;

  out.idx = idx;
  out.invDt12 = 1 / dt12;
  out.hasPrev = idx > 0;
  out.invDt01 = idx > 0 ? 1 / Math.max(0.0001, f1[0] - frames[idx - 1][0]) : 0;
  out.hasNext = idx < frames.length - 2;
  out.invDt23 = idx < frames.length - 2 ? 1 / Math.max(0.0001, frames[idx + 2][0] - f2[0]) : 0;
  out.h00 = 2 * u3 - 3 * u2 + 1;
  out.h01 = -2 * u3 + 3 * u2;
  out.h10 = (u3 - 2 * u2 + u) * dt12;
  out.h11 = (u3 - u2) * dt12;
}

export function evalHermiteCol(
  frames: ReadonlyArray<readonly number[]>,
  c: HermiteCursor,
  col: number,
): number {
  const idx = c.idx;
  const v1 = frames[idx][col];
  const v2 = frames[idx + 1][col];
  const sec12 = (v2 - v1) * c.invDt12;
  const s1 = c.hasPrev ? 0.5 * ((v1 - frames[idx - 1][col]) * c.invDt01 + sec12) : sec12;
  const s2 = c.hasNext ? 0.5 * (sec12 + (frames[idx + 2][col] - v2) * c.invDt23) : sec12;
  return c.h00 * v1 + c.h10 * s1 + c.h01 * v2 + c.h11 * s2;
}

export function evalMonotoneCol(
  frames: ReadonlyArray<readonly number[]>,
  c: HermiteCursor,
  col: number,
): number {
  const idx = c.idx;
  const v1 = frames[idx][col];
  const v2 = frames[idx + 1][col];
  const sec12 = (v2 - v1) * c.invDt12;

  let s1 = sec12;
  if (c.hasPrev) {
    const sec01 = (v1 - frames[idx - 1][col]) * c.invDt01;
    if (sec01 * sec12 <= 0) {
      s1 = 0;
    } else {
      s1 = (sec01 + sec12) * 0.5;
      if (Math.abs(s1) > 3 * Math.abs(sec12)) s1 = 3 * sec12;
      if (Math.abs(s1) > 3 * Math.abs(sec01)) s1 = 3 * sec01;
    }
  }

  let s2 = sec12;
  if (c.hasNext) {
    const sec23 = (frames[idx + 2][col] - v2) * c.invDt23;
    if (sec12 * sec23 <= 0) {
      s2 = 0;
    } else {
      s2 = (sec12 + sec23) * 0.5;
      if (Math.abs(s2) > 3 * Math.abs(sec12)) s2 = 3 * sec12;
      if (Math.abs(s2) > 3 * Math.abs(sec23)) s2 = 3 * sec23;
    }
  }

  return c.h00 * v1 + c.h10 * s1 + c.h01 * v2 + c.h11 * s2;
}
