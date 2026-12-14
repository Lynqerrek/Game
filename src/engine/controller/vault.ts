import * as THREE from 'three';
import { VaultWall } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  catmullRom,
  createAnimVariation,
  dampCameraFov,
  DEG2RAD,
  findFrameIndex,
  randomizeAnimVariation,
  setCameraRay,
  syncCameraPose,
  wrapAngleDiff,
} from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const VAULT_ALIGN_PITCH = -4 * DEG2RAD;
const VAULT_MICRO_ROLL = 0.35 * DEG2RAD;

// [t, zProgress, yOffset, useTopYFlag (0 = standEye, 1 = topY), pitchRad, rollRad, yawRad, xOff]
const VAULT_FRAMES: ReadonlyArray<readonly [number, number, number, 0 | 1, number, number, number, number]> = [
  [0.00, 0.00,  0.00, 0,  -4.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.00],
  [0.10, 0.05, -0.18, 0, -16.0 * DEG2RAD, -3.5 * DEG2RAD,  2.5 * DEG2RAD, -0.03],
  [0.22, 0.18,  0.30, 1, -21.0 * DEG2RAD, -7.0 * DEG2RAD,  4.5 * DEG2RAD, -0.06],
  [0.34, 0.34,  0.56, 1, -19.0 * DEG2RAD, -8.5 * DEG2RAD,  3.0 * DEG2RAD, -0.08],
  [0.48, 0.52,  0.62, 1, -13.0 * DEG2RAD,  1.0 * DEG2RAD, -3.5 * DEG2RAD,  0.02],
  [0.60, 0.68,  0.54, 1,  -9.0 * DEG2RAD,  7.5 * DEG2RAD, -5.0 * DEG2RAD,  0.07],
  [0.72, 0.86,  0.28, 1, -12.0 * DEG2RAD,  4.0 * DEG2RAD, -2.0 * DEG2RAD,  0.04],
  [0.84, 0.98, -0.04, 0,  -4.0 * DEG2RAD,  1.0 * DEG2RAD,  0.0 * DEG2RAD,  0.01],
  [0.90, 1.00, -0.19, 0,   5.5 * DEG2RAD, -2.5 * DEG2RAD,  0.0 * DEG2RAD, -0.01],
  [0.95, 1.00, -0.06, 0,   1.5 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.00],
  [1.00, 1.00,  0.00, 0,   0.0,            0.0,            0.0,            0.00],
];

export class VaultHandler {
  public isVaulting = false;
  public activeCandidate: VaultWall | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly animVar = createAnimVariation();
  private timer = 0;
  private bodyRelocated = false;
  private originX = 0;
  private originY = 1.4;
  private originZ = 0;
  private startYaw = 0;
  private targetYaw = 0;
  private startPitch = 0;
  private anchorX = 0;
  private startZ = 0;
  private endZ = 0;
  private topY = 1.02;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private pitchOffset = 0;
  private yawOffset = 0;
  private rollOffset = 0;

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    vaultWalls: VaultWall[],
  ): VaultWall | null {
    if (!state.isGrounded) return null;

    let rayReady = false;
    for (let i = 0; i < vaultWalls.length; i++) {
      const w = vaultWalls[i];
      if (state.posX < w.minX - 0.2 || state.posX > w.maxX + 0.2) continue;
      const centerZ = (w.minZ + w.maxZ) * 0.5;
      const distOutside = state.posZ > centerZ ? state.posZ - w.maxZ : w.minZ - state.posZ;
      if (distOutside < 0 || distOutside > 0.85) continue;

      if (!rayReady) {
        setCameraRay(camera, raycaster, CONTROLLER_CONSTANTS.VAULT_RAY_RANGE);
        rayReady = true;
      }

      this.rayHits.length = 0;
      raycaster.intersectObjects(w.meshes, false, this.rayHits);
      if (this.rayHits.length > 0) return w;
    }
    return null;
  }

  public tryStart(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    vaultWalls: VaultWall[],
  ): boolean {
    const w = this.findCandidate(camera, raycaster, state, vaultWalls);
    if (!w) return false;

    const fromSouth = state.posZ > (w.minZ + w.maxZ) * 0.5;
    const anchorOffset = 0.54;

    this.originX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.originY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.originZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    this.startYaw = state.yaw;
    this.targetYaw = state.yaw + wrapAngleDiff(fromSouth ? 0 : Math.PI, state.yaw);
    this.startPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);

    this.anchorX = w.centerX;
    this.startZ = fromSouth ? w.maxZ + anchorOffset : w.minZ - anchorOffset;
    this.endZ = fromSouth ? w.minZ - anchorOffset : w.maxZ + anchorOffset;
    this.topY = w.topY;

    this.camX = this.originX;
    this.camY = this.originY;
    this.camZ = this.originZ;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;

    randomizeAnimVariation(this.animVar, 0.14, 0.05, 2.6, 0.05);
    this.bodyRelocated = false;
    this.isVaulting = true;
    this.timer = 0;
    return true;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    this.timer += dt;
    const v = this.animVar;
    const t = Math.min(1, this.timer / (CONTROLLER_CONSTANTS.VAULT_DURATION * v.durScale));
    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const alignEnd = 0.15;

    if (t < alignEnd) {
      const p = t / alignEnd;
      const smooth = p * p * (3 - 2 * p);
      state.yaw = THREE.MathUtils.lerp(this.startYaw, this.targetYaw, smooth);
      state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, smooth);
      state.posX = THREE.MathUtils.lerp(this.originX, this.anchorX, smooth);
      state.posZ = THREE.MathUtils.lerp(this.originZ, this.startZ, smooth);
      state.feetY = 0;
      this.camX = state.posX;
      this.camZ = state.posZ;
      this.camY = THREE.MathUtils.lerp(this.originY, standEye, smooth);
      this.pitchOffset = THREE.MathUtils.lerp(0, VAULT_ALIGN_PITCH, smooth);
      this.yawOffset = 0;
      this.rollOffset = 0;
      return;
    }

    if (!this.bodyRelocated) {
      this.bodyRelocated = true;
      state.yaw = this.targetYaw;
      state.pitch = 0;
      state.posX = this.anchorX;
      state.posZ = this.endZ;
      state.feetY = 0;
      state.isGrounded = true;
      state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      state.currentEyeHeight = standEye;
    }

    const ct = (t - alignEnd) / (1 - alignEnd);
    const xSign = this.targetYaw === 0 ? 1 : -1;
    const idx = findFrameIndex(VAULT_FRAMES, ct);
    const f0 = VAULT_FRAMES[idx > 0 ? idx - 1 : 0];
    const f1 = VAULT_FRAMES[idx];
    const f2 = VAULT_FRAMES[idx + 1];
    const f3 = VAULT_FRAMES[idx + 2 < VAULT_FRAMES.length ? idx + 2 : VAULT_FRAMES.length - 1];
    const u = THREE.MathUtils.clamp((ct - f1[0]) / Math.max(0.0001, f2[0] - f1[0]), 0, 1);

    const env = Math.sin(ct * Math.PI);
    const micro = Math.sin(ct * 19 + v.phase) * env;
    const swayMult = v.sign * v.sway;

    const zProgress = THREE.MathUtils.clamp(catmullRom(f0[1], f1[1], f2[1], f3[1], u), 0, 1.01);
    const y0 = (f0[3] ? this.topY : standEye) + f0[2];
    const y1 = (f1[3] ? this.topY : standEye) + f1[2];
    const y2 = (f2[3] ? this.topY : standEye) + f2[2];
    const y3 = (f3[3] ? this.topY : standEye) + f3[2];

    this.camX = this.anchorX + catmullRom(f0[7], f1[7], f2[7], f3[7], u) * swayMult * xSign;
    this.camZ = THREE.MathUtils.lerp(this.startZ, this.endZ, zProgress);
    this.camY = catmullRom(y0, y1, y2, y3, u) + v.dipBias * env + micro * 0.004;
    this.pitchOffset = catmullRom(f0[4], f1[4], f2[4], f3[4], u) + v.pitchBias * env;
    this.rollOffset = catmullRom(f0[5], f1[5], f2[5], f3[5], u) * swayMult + micro * VAULT_MICRO_ROLL;
    this.yawOffset = catmullRom(f0[6], f1[6], f2[6], f3[6], u) * swayMult;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV - 2.4 * env, 14, dt);

    if (t >= 1) {
      this.isVaulting = false;
      this.pitchOffset = 0;
      this.yawOffset = 0;
      this.rollOffset = 0;
    }
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncCameraPose(
      camera,
      this.camX,
      this.camY,
      this.camZ,
      state.pitch + this.pitchOffset,
      state.yaw + this.yawOffset,
      this.rollOffset,
    );
  }
}
