import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import type { PlayerMotionState } from './state';

export const DEG2RAD = Math.PI / 180;

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

export interface AnimVariation {
  sign: number;
  sway: number;
  durScale: number;
  dipBias: number;
  pitchBias: number;
  phase: number;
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

export function setCameraRay(
  camera: THREE.PerspectiveCamera,
  raycaster: THREE.Raycaster,
  far: number,
): void {
  _rayOrigin.copy(camera.position);
  camera.getWorldDirection(_rayDir);
  raycaster.set(_rayOrigin, _rayDir);
  raycaster.near = 0.05;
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

function cubicHermite(v1: number, v2: number, m1: number, m2: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
}

export function evalTimeHermite(
  frames: ReadonlyArray<readonly number[]>,
  idx: number,
  col: number,
  ct: number,
): number {
  const f1 = frames[idx];
  const f2 = frames[idx + 1];
  const dt12 = Math.max(0.0001, f2[0] - f1[0]);
  const u = THREE.MathUtils.clamp((ct - f1[0]) / dt12, 0, 1);
  const v1 = f1[col];
  const v2 = f2[col];

  let m1 = v2 - v1;
  if (idx > 0) {
    const f0 = frames[idx - 1];
    m1 = 0.5 * ((v1 - f0[col]) / Math.max(0.0001, f1[0] - f0[0]) + m1 / dt12) * dt12;
  }

  let m2 = v2 - v1;
  if (idx < frames.length - 2) {
    const f3 = frames[idx + 2];
    m2 = 0.5 * (m2 / dt12 + (f3[col] - v2) / Math.max(0.0001, f3[0] - f2[0])) * dt12;
  }

  return cubicHermite(v1, v2, m1, m2, u);
}

export function evalMonotoneHermite(
  frames: ReadonlyArray<readonly number[]>,
  idx: number,
  col: number,
  ct: number,
): number {
  const f1 = frames[idx];
  const f2 = frames[idx + 1];
  const dt12 = Math.max(0.0001, f2[0] - f1[0]);
  const u = THREE.MathUtils.clamp((ct - f1[0]) / dt12, 0, 1);
  const v1 = f1[col];
  const v2 = f2[col];
  const sec12 = (v2 - v1) / dt12;

  let s1 = sec12;
  if (idx > 0) {
    const f0 = frames[idx - 1];
    const sec01 = (v1 - f0[col]) / Math.max(0.0001, f1[0] - f0[0]);
    if (sec01 * sec12 <= 0) {
      s1 = 0;
    } else {
      s1 = (sec01 + sec12) * 0.5;
      if (Math.abs(s1) > 3 * Math.abs(sec12)) s1 = 3 * sec12;
      if (Math.abs(s1) > 3 * Math.abs(sec01)) s1 = 3 * sec01;
    }
  }

  let s2 = sec12;
  if (idx < frames.length - 2) {
    const f3 = frames[idx + 2];
    const sec23 = (f3[col] - v2) / Math.max(0.0001, f3[0] - f2[0]);
    if (sec12 * sec23 <= 0) {
      s2 = 0;
    } else {
      s2 = (sec12 + sec23) * 0.5;
      if (Math.abs(s2) > 3 * Math.abs(sec12)) s2 = 3 * sec12;
      if (Math.abs(s2) > 3 * Math.abs(sec23)) s2 = 3 * sec23;
    }
  }

  return cubicHermite(v1, v2, s1 * dt12, s2 * dt12, u);
}
