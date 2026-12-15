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

export interface CameraOffsetPose {
  originX: number;
  originY: number;
  originZ: number;
  camX: number;
  camY: number;
  camZ: number;
  pitchOffset: number;
  yawOffset: number;
  rollOffset: number;
  lookYawOffset: number;
  lookPitchOffset: number;
}

export function createAnimVariation(): AnimVariation {
  return { sign: 1, sway: 1, durScale: 1, dipBias: 0, pitchBias: 0, phase: 0 };
}

export function createCameraOffsetPose(): CameraOffsetPose {
  return {
    originX: 0,
    originY: 1.4,
    originZ: 0,
    camX: 0,
    camY: 1.4,
    camZ: 0,
    pitchOffset: 0,
    yawOffset: 0,
    rollOffset: 0,
    lookYawOffset: 0,
    lookPitchOffset: 0,
  };
}

export function captureTransitionOrigin(state: PlayerMotionState, pose: CameraOffsetPose): void {
  pose.originX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
  pose.originY =
    state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
  pose.originZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;
  pose.camX = pose.originX;
  pose.camY = pose.originY;
  pose.camZ = pose.originZ;
  pose.pitchOffset = 0;
  pose.yawOffset = 0;
  pose.rollOffset = 0;
  pose.lookYawOffset = 0;
  pose.lookPitchOffset = 0;
}

export function clearPoseOffsets(pose: CameraOffsetPose): void {
  pose.pitchOffset = 0;
  pose.yawOffset = 0;
  pose.rollOffset = 0;
  pose.lookYawOffset = 0;
  pose.lookPitchOffset = 0;
}

export function applyPoseActionLook(
  pose: CameraOffsetPose,
  dx: number,
  dy: number,
  maxYaw: number,
  maxPitch: number,
): void {
  const step = CONTROLLER_CONSTANTS.MOUSE_SENS * CONTROLLER_CONSTANTS.ACTION_LOOK_SENS_SCALE;
  const rawYawDelta = -dx * step;
  const rawPitchDelta = -dy * step;
  const yawResist =
    maxYaw > 0 && rawYawDelta * pose.lookYawOffset > 0
      ? 1 - 0.55 * Math.min(1, Math.abs(pose.lookYawOffset) / maxYaw)
      : 1;
  const pitchResist =
    maxPitch > 0 && rawPitchDelta * pose.lookPitchOffset > 0
      ? 1 - 0.55 * Math.min(1, Math.abs(pose.lookPitchOffset) / maxPitch)
      : 1;
  pose.lookYawOffset = THREE.MathUtils.clamp(pose.lookYawOffset + rawYawDelta * yawResist, -maxYaw, maxYaw);
  pose.lookPitchOffset = THREE.MathUtils.clamp(
    pose.lookPitchOffset + rawPitchDelta * pitchResist,
    -maxPitch,
    maxPitch,
  );
}

export function dampPoseActionLook(pose: CameraOffsetPose, dt: number): void {
  if (dt <= 0) return;
  const rate = CONTROLLER_CONSTANTS.ACTION_LOOK_RETURN_SPEED;
  pose.lookYawOffset = THREE.MathUtils.damp(pose.lookYawOffset, 0, rate, dt);
  pose.lookPitchOffset = THREE.MathUtils.damp(pose.lookPitchOffset, 0, rate, dt);
  if (Math.abs(pose.lookYawOffset) < 1e-5) pose.lookYawOffset = 0;
  if (Math.abs(pose.lookPitchOffset) < 1e-5) pose.lookPitchOffset = 0;
}

export function commitPoseLook(state: PlayerMotionState, pose: CameraOffsetPose): void {
  state.yaw += pose.lookYawOffset;
  state.pitch = THREE.MathUtils.clamp(
    state.pitch + pose.lookPitchOffset,
    -CONTROLLER_CONSTANTS.MAX_PITCH,
    CONTROLLER_CONSTANTS.MAX_PITCH,
  );
  pose.lookYawOffset = 0;
  pose.lookPitchOffset = 0;
}

export function syncPoseCamera(
  camera: THREE.PerspectiveCamera,
  state: PlayerMotionState,
  pose: CameraOffsetPose,
): void {
  syncCameraPose(
    camera,
    pose.camX,
    pose.camY,
    pose.camZ,
    state.pitch + pose.pitchOffset + pose.lookPitchOffset,
    state.yaw + pose.yawOffset + pose.lookYawOffset,
    pose.rollOffset,
  );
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

export function hasRayHit(
  camera: THREE.PerspectiveCamera,
  raycaster: THREE.Raycaster,
  far: number,
  objects: THREE.Object3D[],
  rayHits: THREE.Intersection[],
  raySync?: RaySyncState,
): boolean {
  ensureCameraRay(camera, raycaster, far, raySync);
  rayHits.length = 0;
  raycaster.intersectObjects(objects, false, rayHits);
  return rayHits.length > 0;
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

export function applyCameraZoom(camera: THREE.PerspectiveCamera, nextZoom: number): void {
  if (Math.abs(camera.zoom - nextZoom) > 1e-4) {
    camera.zoom = nextZoom;
    camera.updateProjectionMatrix();
  }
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
