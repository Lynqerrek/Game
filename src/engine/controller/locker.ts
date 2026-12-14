import * as THREE from 'three';
import { HidingLocker } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { DEG2RAD, evalTimeHermite, moveTowards } from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

const LOCKER_ENTER_PITCH_BIAS_RANGE = 2.6 * DEG2RAD;
const LOCKER_EXIT_PITCH_BIAS_RANGE = 2.0 * DEG2RAD;
const LOCKER_ENTER_TURN_ROLL = 1.8 * DEG2RAD;
const LOCKER_EXIT_TURN_ROLL = 1.1 * DEG2RAD;
const LOCKER_MICRO_ROLL_ENTER = 0.35 * DEG2RAD;
const LOCKER_MICRO_ROLL_EXIT = 0.30 * DEG2RAD;

type LockerFrame = [number, number, number, number, number, number, number, number, number, number];

function createEnterFrameBuffer(): LockerFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,       0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,  0.0],
    [0.18, 0.20, 0.25, standEye,      -4.0 * DEG2RAD, -2.0 * DEG2RAD,  1.5 * DEG2RAD,  0.020,  62.0, -1.0],
    [0.34, 0.42, 0.25, standEye - 0.05,-7.5 * DEG2RAD, -4.5 * DEG2RAD,  3.5 * DEG2RAD,  0.045, 102.0, -1.8],
    [0.56, 0.88, 0.25, standEye - 0.08,-9.5 * DEG2RAD,  4.0 * DEG2RAD, -2.0 * DEG2RAD, -0.025, 102.0, -2.5],
    [0.72, 1.00, 0.48, standEye - 0.03,-4.5 * DEG2RAD,  6.2 * DEG2RAD, -4.0 * DEG2RAD,  0.025,  90.0, -3.2],
    [0.94, 1.00, 0.88, standEye - 0.06,-6.0 * DEG2RAD, -4.8 * DEG2RAD,  3.0 * DEG2RAD, -0.015,  24.0, -3.8],
    [1.10, 1.00, 1.00, standEye - 0.02,-2.5 * DEG2RAD, -1.6 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, -4.1],
    [1.24, 1.00, 1.00, standEye,       0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0, -4.0],
  ];
}

function createExitFrameBuffer(): LockerFrame[] {
  const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  return [
    [0.00, 0.00, 0.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,  0.0],
    [0.18, 0.08, 1.00, standEye - 0.03, -3.5 * DEG2RAD, -2.0 * DEG2RAD,  1.5 * DEG2RAD,  0.015,  72.0, -3.0],
    [0.36, 0.45, 1.00, standEye - 0.07, -6.5 * DEG2RAD,  3.8 * DEG2RAD, -2.5 * DEG2RAD,  0.035, 102.0, -1.6],
    [0.62, 0.94, 1.00, standEye - 0.05, -3.5 * DEG2RAD, -2.8 * DEG2RAD,  2.0 * DEG2RAD, -0.018,  84.0, -0.5],
    [0.86, 1.00, 1.00, standEye - 0.01, -1.2 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  12.0,  0.0],
    [1.04, 1.00, 1.00, standEye,        0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,   0.0,  0.0],
  ];
}

export type LockerPhase = 'none' | 'entering' | 'hidden' | 'exiting';

export class LockerHandler {
  public phase: LockerPhase = 'none';
  public activeLocker: HidingLocker | null = null;
  public activeCandidate: HidingLocker | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly enterFrames: LockerFrame[] = createEnterFrameBuffer();
  private readonly exitFrames: LockerFrame[] = createExitFrameBuffer();
  private lockerTimer = 0;
  private lockerOriginX = 0;
  private lockerOriginY = 1.40;
  private lockerOriginZ = 0;
  private lockerStartYaw = 0;
  private lockerStartPitch = 0;
  private lockerFrontX = 0;
  private lockerFrontZ = 0;
  private lockerInsideX = 0;
  private lockerInsideZ = 0;
  private lockerIntoYaw = 0;
  private lockerOutYaw = 0;
  private lockerCamX = 0;
  private lockerCamY = 0;
  private lockerCamZ = 0;
  private lockerPitchOffset = 0;
  private lockerYawOffset = 0;
  private lockerRollOffset = 0;

  // Subtle per-transition procedural variation
  private varTurnSign = 1;
  private varSwayScale = 1;
  private varDurationScale = 1;
  private varDipBias = 0;
  private varPitchBias = 0;
  private varMicroPhase = 0;

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    lockers: HidingLocker[],
  ): HidingLocker | null {
    if (this.phase !== 'none' || !state.isGrounded) return null;

    let rayReady = false;
    for (let i = 0; i < lockers.length; i++) {
      const l = lockers[i];
      const dx = state.posX - l.centerX;
      const dz = state.posZ - l.centerZ;
      const forwardDist = dx * l.outX + dz * l.outZ;
      const sideDist = Math.abs(dx * -l.outZ + dz * l.outX);
      if (forwardDist < 0.42 || forwardDist > 2.25 || sideDist > 1.05) continue;

      if (!rayReady) {
        _rayOrigin.copy(camera.position);
        camera.getWorldDirection(_rayDir);
        raycaster.set(_rayOrigin, _rayDir);
        raycaster.near = 0.05;
        raycaster.far = CONTROLLER_CONSTANTS.HIDE_RAY_RANGE;
        rayReady = true;
      }

      this.rayHits.length = 0;
      raycaster.intersectObjects(l.interactMeshes, false, this.rayHits);
      if (this.rayHits.length > 0) {
        return l;
      }
    }
    return null;
  }

  public applyHiddenLookDelta(dx: number, dy: number, state: PlayerMotionState): void {
    const targetYaw = state.yaw - dx * CONTROLLER_CONSTANTS.MOUSE_SENS;
    const relYaw = Math.atan2(
      Math.sin(targetYaw - this.lockerOutYaw),
      Math.cos(targetYaw - this.lockerOutYaw),
    );
    const clampedRel = THREE.MathUtils.clamp(
      relYaw,
      -CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW,
      CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW,
    );
    state.yaw = this.lockerOutYaw + clampedRel;
    state.pitch = THREE.MathUtils.clamp(
      state.pitch - dy * CONTROLLER_CONSTANTS.MOUSE_SENS,
      -CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH,
      CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH,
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

    this.lockerOriginX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.lockerOriginY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.lockerOriginZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    this.varTurnSign = Math.random() < 0.5 ? 1 : -1;
    this.varSwayScale = 0.85 + Math.random() * 0.30;
    this.varDurationScale = 0.94 + Math.random() * 0.12;
    this.varDipBias = (Math.random() - 0.5) * 0.032;
    this.varPitchBias = (Math.random() - 0.5) * LOCKER_ENTER_PITCH_BIAS_RANGE;
    this.varMicroPhase = Math.random() * Math.PI * 2;

    const insideEye = l.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    this.enterFrames[0][3] = this.lockerOriginY;
    this.enterFrames[3][3] = insideEye - 0.08;
    this.enterFrames[4][3] = insideEye - 0.03;
    this.enterFrames[5][3] = insideEye - 0.06;
    this.enterFrames[6][3] = insideEye - 0.02;
    this.enterFrames[7][3] = insideEye;

    const intoDiff = Math.atan2(Math.sin(l.intoYaw - state.yaw), Math.cos(l.intoYaw - state.yaw));
    this.lockerStartYaw = state.yaw;
    this.lockerIntoYaw = state.yaw + intoDiff;
    this.lockerOutYaw = this.lockerIntoYaw + this.varTurnSign * Math.PI;
    this.lockerStartPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);
    state.stepSmoothOffset = 0;

    this.lockerFrontX = l.centerX + l.outX * l.frontAnchorDist;
    this.lockerFrontZ = l.centerZ + l.outZ * l.frontAnchorDist;
    this.lockerInsideX = l.centerX + l.outX * l.insideDist;
    this.lockerInsideZ = l.centerZ + l.outZ * l.insideDist;

    this.lockerCamX = this.lockerOriginX;
    this.lockerCamY = this.lockerOriginY;
    this.lockerCamZ = this.lockerOriginZ;
    this.lockerPitchOffset = 0;
    this.lockerYawOffset = 0;
    this.lockerRollOffset = 0;

    l.doorCollider.disabled = true;
    this.activeLocker = l;
    this.activeCandidate = null;
    this.phase = 'entering';
    this.lockerTimer = 0;
    return true;
  }

  public tryExit(state: PlayerMotionState): boolean {
    if (this.phase !== 'hidden' || !this.activeLocker) return false;
    const l = this.activeLocker;

    this.varTurnSign = Math.random() < 0.5 ? 1 : -1;
    this.varSwayScale = 0.88 + Math.random() * 0.24;
    this.varDurationScale = 0.95 + Math.random() * 0.10;
    this.varDipBias = (Math.random() - 0.5) * 0.024;
    this.varPitchBias = (Math.random() - 0.5) * LOCKER_EXIT_PITCH_BIAS_RANGE;
    this.varMicroPhase = Math.random() * Math.PI * 2;

    const outDiff = Math.atan2(Math.sin(l.outYaw - state.yaw), Math.cos(l.outYaw - state.yaw));
    this.lockerStartYaw = state.yaw;
    this.lockerOutYaw = state.yaw + outDiff;
    this.lockerStartPitch = state.pitch;
    this.lockerOriginY = l.floorY + state.currentEyeHeight + state.bobOffset;

    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const insideEye = l.floorY + standEye;
    const startFovDelta =
      CONTROLLER_CONSTANTS.LOCKER_FOV_SHIFT +
      (this.lockerOriginY < insideEye - 0.1 ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0);

    this.exitFrames[0][3] = this.lockerOriginY;
    this.exitFrames[0][9] = startFovDelta;
    this.exitFrames[1][3] = insideEye - 0.03;
    this.exitFrames[2][3] = insideEye - 0.07;

    this.lockerCamX = this.lockerInsideX;
    this.lockerCamY = this.lockerOriginY;
    this.lockerCamZ = this.lockerInsideZ;
    this.lockerPitchOffset = state.bobPitch;
    this.lockerYawOffset = 0;
    this.lockerRollOffset = 0;

    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    state.bobPhase = 0;
    state.bobOffset = 0;
    state.bobOffsetX = 0;
    state.bobRoll = 0;
    state.bobPitch = 0;

    l.doorCollider.disabled = true;
    this.phase = 'exiting';
    this.lockerTimer = 0;
    return true;
  }

  public updateEnter(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const l = this.activeLocker;
    if (!l) {
      this.phase = 'none';
      return;
    }

    this.lockerTimer += dt;
    const baseDur = CONTROLLER_CONSTANTS.LOCKER_ENTER_DURATION;
    const dur = baseDur * this.varDurationScale;
    const evalT = Math.min(baseDur, this.lockerTimer / this.varDurationScale);
    const uNorm = evalT / baseDur;
    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const frames = this.enterFrames;

    let idx = 0;
    while (idx < frames.length - 2 && evalT > frames[idx + 1][0]) {
      idx++;
    }

    const env = Math.sin(uNorm * Math.PI);
    const microWave = Math.sin(uNorm * 16 + this.varMicroPhase) * env;
    const turnPhase = THREE.MathUtils.clamp((uNorm - 0.32) / 0.68, 0, 1);
    const turnBias = Math.sin(turnPhase * Math.PI);

    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const yawAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);
    const camY = evalTimeHermite(frames, idx, 3, evalT) + this.varDipBias * env + microWave * 0.004;
    const pitchOff = evalTimeHermite(frames, idx, 4, evalT) + this.varPitchBias * env;
    const rollOff =
      evalTimeHermite(frames, idx, 5, evalT) * this.varSwayScale +
      this.varTurnSign * LOCKER_ENTER_TURN_ROLL * turnBias +
      microWave * LOCKER_MICRO_ROLL_ENTER;
    const yawOff = evalTimeHermite(frames, idx, 6, evalT) * this.varSwayScale;
    const sideOff = evalTimeHermite(frames, idx, 7, evalT) * this.varSwayScale;
    const doorDeg = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 8, evalT), 0, 108);
    const fovDelta = evalTimeHermite(frames, idx, 9, evalT);

    let baseX: number;
    let baseZ: number;
    if (pathAlpha <= 0.2) {
      const p = pathAlpha / 0.2;
      baseX = THREE.MathUtils.lerp(this.lockerOriginX, this.lockerFrontX, p);
      baseZ = THREE.MathUtils.lerp(this.lockerOriginZ, this.lockerFrontZ, p);
    } else {
      const p = (pathAlpha - 0.2) / 0.8;
      baseX = THREE.MathUtils.lerp(this.lockerFrontX, this.lockerInsideX, p);
      baseZ = THREE.MathUtils.lerp(this.lockerFrontZ, this.lockerInsideZ, p);
    }

    if (yawAlpha <= 0.25) {
      const p = yawAlpha / 0.25;
      state.yaw = THREE.MathUtils.lerp(this.lockerStartYaw, this.lockerIntoYaw, p);
      state.pitch = THREE.MathUtils.lerp(this.lockerStartPitch, 0, p);
    } else {
      const p = (yawAlpha - 0.25) / 0.75;
      state.yaw = THREE.MathUtils.lerp(this.lockerIntoYaw, this.lockerOutYaw, p);
      state.pitch = 0;
    }

    const sideX = -l.outZ;
    const sideZ = l.outX;
    this.lockerCamX = baseX + sideX * sideOff;
    this.lockerCamY = camY;
    this.lockerCamZ = baseZ + sideZ * sideOff;
    this.lockerPitchOffset = pitchOff;
    this.lockerRollOffset = rollOff;
    this.lockerYawOffset = yawOff;

    l.doorPivot.rotation.y = -doorDeg * DEG2RAD;

    const targetFov = CONTROLLER_CONSTANTS.FOV + fovDelta;
    state.currentFov = THREE.MathUtils.damp(state.currentFov, targetFov, 16, dt);
    if (Math.abs(camera.fov - state.currentFov) > 0.005) {
      camera.fov = state.currentFov;
      camera.updateProjectionMatrix();
    }

    if (this.lockerTimer >= dur) {
      this.phase = 'hidden';
      state.posX = this.lockerInsideX;
      state.posZ = this.lockerInsideZ;
      state.feetY = l.floorY;
      state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      state.currentEyeHeight = standEye;
      state.isGrounded = true;
      state.yaw = this.lockerOutYaw;
      state.pitch = 0;
      this.lockerPitchOffset = 0;
      this.lockerRollOffset = 0;
      this.lockerYawOffset = 0;
      l.doorPivot.rotation.y = 0;
    }
  }

  public updateExit(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const l = this.activeLocker;
    if (!l) {
      this.phase = 'none';
      return;
    }

    this.lockerTimer += dt;
    const baseDur = CONTROLLER_CONSTANTS.LOCKER_EXIT_DURATION;
    const dur = baseDur * this.varDurationScale;
    const evalT = Math.min(baseDur, this.lockerTimer / this.varDurationScale);
    const uNorm = evalT / baseDur;
    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const frames = this.exitFrames;

    let idx = 0;
    while (idx < frames.length - 2 && evalT > frames[idx + 1][0]) {
      idx++;
    }

    const env = Math.sin(uNorm * Math.PI);
    const microWave = Math.sin(uNorm * 14 + this.varMicroPhase) * env;

    const pathAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 1, evalT), 0, 1);
    const lookAlpha = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 2, evalT), 0, 1);
    const camY = evalTimeHermite(frames, idx, 3, evalT) + this.varDipBias * env + microWave * 0.003;
    const pitchOff = evalTimeHermite(frames, idx, 4, evalT) + this.varPitchBias * env;
    const rollOff =
      evalTimeHermite(frames, idx, 5, evalT) * this.varSwayScale +
      this.varTurnSign * LOCKER_EXIT_TURN_ROLL * env +
      microWave * LOCKER_MICRO_ROLL_EXIT;
    const yawOff = evalTimeHermite(frames, idx, 6, evalT) * this.varSwayScale;
    const sideOff = evalTimeHermite(frames, idx, 7, evalT) * this.varSwayScale;
    const doorDeg = THREE.MathUtils.clamp(evalTimeHermite(frames, idx, 8, evalT), 0, 108);
    const fovDelta = evalTimeHermite(frames, idx, 9, evalT);

    state.yaw = THREE.MathUtils.lerp(this.lockerStartYaw, this.lockerOutYaw, lookAlpha);
    state.pitch = THREE.MathUtils.lerp(this.lockerStartPitch, 0, lookAlpha);

    const sideX = -l.outZ;
    const sideZ = l.outX;
    this.lockerCamX = THREE.MathUtils.lerp(this.lockerInsideX, this.lockerFrontX, pathAlpha) + sideX * sideOff;
    this.lockerCamY = camY;
    this.lockerCamZ = THREE.MathUtils.lerp(this.lockerInsideZ, this.lockerFrontZ, pathAlpha) + sideZ * sideOff;
    this.lockerPitchOffset = pitchOff;
    this.lockerRollOffset = rollOff;
    this.lockerYawOffset = yawOff;

    l.doorPivot.rotation.y = -doorDeg * DEG2RAD;

    const targetFov = CONTROLLER_CONSTANTS.FOV + fovDelta;
    state.currentFov = THREE.MathUtils.damp(state.currentFov, targetFov, 16, dt);
    if (Math.abs(camera.fov - state.currentFov) > 0.005) {
      camera.fov = state.currentFov;
      camera.updateProjectionMatrix();
    }

    if (this.lockerTimer >= dur) {
      l.doorPivot.rotation.y = 0;
      l.doorCollider.disabled = false;
      this.phase = 'none';
      this.activeLocker = null;
      state.posX = this.lockerFrontX;
      state.posZ = this.lockerFrontZ;
      state.feetY = 0;
      state.fallPeakY = 0;
      state.velX = 0;
      state.velY = 0;
      state.velZ = 0;
      state.isGrounded = true;
      state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      state.currentEyeHeight = standEye;
      this.lockerPitchOffset = 0;
      this.lockerRollOffset = 0;
      this.lockerYawOffset = 0;
    }
  }

  public updateHidden(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const targetHeight = state.wantCrouch
      ? CONTROLLER_CONSTANTS.CROUCH_HEIGHT
      : CONTROLLER_CONSTANTS.STAND_HEIGHT;
    const targetEye = state.wantCrouch
      ? CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT
      : CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;

    state.currentHeight = moveTowards(
      state.currentHeight,
      targetHeight,
      CONTROLLER_CONSTANTS.CROUCH_LINEAR_RATE * dt,
    );
    state.currentEyeHeight = THREE.MathUtils.damp(state.currentEyeHeight, targetEye, 18, dt);

    state.idleBreathPhase += dt * 1.45;
    const breathAmp = state.wantCrouch ? 0.0016 : 0.0024;
    const idleVert = Math.sin(state.idleBreathPhase) * breathAmp;
    const idlePitch = Math.cos(state.idleBreathPhase - 0.4) * (breathAmp * 0.5);
    state.bobOffset = THREE.MathUtils.damp(state.bobOffset, idleVert, 16, dt);
    state.bobOffsetX = THREE.MathUtils.damp(state.bobOffsetX, 0, 18, dt);
    state.bobRoll = THREE.MathUtils.damp(state.bobRoll, 0, 18, dt);
    state.bobPitch = THREE.MathUtils.damp(state.bobPitch, idlePitch, 16, dt);

    const targetFov =
      CONTROLLER_CONSTANTS.FOV +
      CONTROLLER_CONSTANTS.LOCKER_FOV_SHIFT +
      (state.wantCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0);
    state.currentFov = THREE.MathUtils.damp(state.currentFov, targetFov, 16, dt);
    if (Math.abs(camera.fov - state.currentFov) > 0.005) {
      camera.fov = state.currentFov;
      camera.updateProjectionMatrix();
    }
  }

  public syncAnimatingCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    camera.position.set(this.lockerCamX, this.lockerCamY, this.lockerCamZ);
    const clampedPitch = THREE.MathUtils.clamp(
      state.pitch + this.lockerPitchOffset,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    camera.rotation.set(
      clampedPitch,
      state.yaw + this.lockerYawOffset,
      this.lockerRollOffset,
      'YXZ',
    );
  }
}
