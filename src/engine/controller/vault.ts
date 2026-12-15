import * as THREE from 'three';
import { VaultWall } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { catmullRom, evalCatmullField, findFrameIndex } from './curves';
import {
  applyPoseActionLook,
  captureTransitionOrigin,
  clearPoseOffsets,
  commitPoseLook,
  createAnimVariation,
  createCameraOffsetPose,
  dampCameraFov,
  dampPoseActionLook,
  hasRayHit,
  randomizeAnimVariation,
  RaySyncState,
  syncPoseCamera,
  wrapAngleDiff,
} from './math';
import { PlayerMotionState, prepareTransitionStart } from './state';
import { VAULT_ALIGN_PITCH, VAULT_FRAMES, VAULT_MICRO_ROLL } from './vaultFrames';

export class VaultHandler {
  public isVaulting = false;
  public activeCandidate: VaultWall | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private timer = 0;
  private bodyRelocated = false;
  private startYaw = 0;
  private targetYaw = 0;
  private startPitch = 0;
  private anchorX = 0;
  private startZ = 0;
  private endZ = 0;
  private topY = 1.02;

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    vaultWalls: VaultWall[],
    raySync?: RaySyncState,
  ): VaultWall | null {
    if (!state.isGrounded) return null;
    for (let i = 0; i < vaultWalls.length; i++) {
      const w = vaultWalls[i];
      if (state.posX < w.minX - 0.2 || state.posX > w.maxX + 0.2) continue;
      const centerZ = (w.minZ + w.maxZ) * 0.5;
      const distOutside = state.posZ > centerZ ? state.posZ - w.maxZ : w.minZ - state.posZ;
      if (distOutside < 0 || distOutside > 0.85) continue;
      if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.VAULT_RAY_RANGE, w.meshes, this.rayHits, raySync)) {
        return w;
      }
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

    captureTransitionOrigin(state, this.pose);
    this.startYaw = state.yaw;
    this.targetYaw = state.yaw + wrapAngleDiff(fromSouth ? 0 : Math.PI, state.yaw);
    this.startPitch = state.pitch;

    prepareTransitionStart(state);
    this.anchorX = w.centerX;
    this.startZ = fromSouth ? w.maxZ + anchorOffset : w.minZ - anchorOffset;
    this.endZ = fromSouth ? w.minZ - anchorOffset : w.maxZ + anchorOffset;
    this.topY = w.topY;

    randomizeAnimVariation(this.animVar, 0.14, 0.05, 2.6, 0.05);
    this.bodyRelocated = false;
    this.isVaulting = true;
    this.timer = 0;
    return true;
  }

  public applyActionLookDelta(dx: number, dy: number): void {
    applyPoseActionLook(
      this.pose,
      dx,
      dy,
      CONTROLLER_CONSTANTS.VAULT_LOOK_MAX_YAW,
      CONTROLLER_CONSTANTS.VAULT_LOOK_MAX_PITCH,
    );
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    this.timer += dt;
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const t = Math.min(1, this.timer / (CONTROLLER_CONSTANTS.VAULT_DURATION * v.durScale));
    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const alignEnd = 0.15;

    if (t < alignEnd) {
      const p = t / alignEnd;
      const smooth = p * p * (3 - 2 * p);
      state.yaw = THREE.MathUtils.lerp(this.startYaw, this.targetYaw, smooth);
      state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, smooth);
      state.posX = THREE.MathUtils.lerp(this.pose.originX, this.anchorX, smooth);
      state.posZ = THREE.MathUtils.lerp(this.pose.originZ, this.startZ, smooth);
      state.feetY = 0;
      this.pose.camX = state.posX;
      this.pose.camZ = state.posZ;
      this.pose.camY = THREE.MathUtils.lerp(this.pose.originY, standEye, smooth);
      this.pose.pitchOffset = THREE.MathUtils.lerp(0, VAULT_ALIGN_PITCH, smooth);
      this.pose.yawOffset = 0;
      this.pose.rollOffset = 0;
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
    const xSign = Math.cos(this.targetYaw) >= 0 ? 1 : -1;
    const idx = findFrameIndex(VAULT_FRAMES, ct);
    const f0 = VAULT_FRAMES[idx > 0 ? idx - 1 : 0];
    const f1 = VAULT_FRAMES[idx];
    const f2 = VAULT_FRAMES[idx + 1];
    const f3 = VAULT_FRAMES[idx + 2 < VAULT_FRAMES.length ? idx + 2 : VAULT_FRAMES.length - 1];
    const u = THREE.MathUtils.clamp((ct - f1.t) / Math.max(0.0001, f2.t - f1.t), 0, 1);

    const env = Math.sin(ct * Math.PI);
    const micro = Math.sin(ct * 19 + v.phase) * env;
    const swayMult = v.sign * v.sway;

    const zProgress = THREE.MathUtils.clamp(evalCatmullField(f0, f1, f2, f3, 'zProgress', u), 0, 1.01);
    const y0 = (f0.useTopY ? this.topY : standEye) + f0.yOffset;
    const y1 = (f1.useTopY ? this.topY : standEye) + f1.yOffset;
    const y2 = (f2.useTopY ? this.topY : standEye) + f2.yOffset;
    const y3 = (f3.useTopY ? this.topY : standEye) + f3.yOffset;

    this.pose.camX = this.anchorX + evalCatmullField(f0, f1, f2, f3, 'xOff', u) * swayMult * xSign;
    this.pose.camZ = THREE.MathUtils.lerp(this.startZ, this.endZ, zProgress);
    this.pose.camY = catmullRom(y0, y1, y2, y3, u) + v.dipBias * env + micro * 0.004;
    this.pose.pitchOffset = evalCatmullField(f0, f1, f2, f3, 'pitch', u) + v.pitchBias * env;
    this.pose.rollOffset = evalCatmullField(f0, f1, f2, f3, 'roll', u) * swayMult + micro * VAULT_MICRO_ROLL;
    this.pose.yawOffset = evalCatmullField(f0, f1, f2, f3, 'yaw', u) * swayMult;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV - 2.4 * env, 14, dt);

    if (t >= 1) {
      this.isVaulting = false;
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
    }
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
