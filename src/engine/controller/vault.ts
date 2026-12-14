import * as THREE from 'three';
import { VaultWall } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { catmullRom } from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

export class VaultHandler {
  public isVaulting = false;
  public activeCandidate: VaultWall | null = null;

  private vaultTimer = 0;
  private vaultBodyRelocated = false;
  private vaultOriginX = 0;
  private vaultOriginY = 1.40;
  private vaultOriginZ = 0;
  private vaultStartYaw = 0;
  private vaultTargetYaw = 0;
  private vaultStartPitch = 0;
  private vaultAnchorX = 0;
  private vaultStartZ = 0;
  private vaultEndZ = 0;
  private vaultApexY = 1.60;
  private vaultCamX = 0;
  private vaultCamY = 0;
  private vaultCamZ = 0;
  private vaultPitchOffset = 0;
  private vaultYawOffset = 0;
  private vaultRollOffset = 0;

  // Subtle per-vault procedural variation
  private varRollSign = 1;
  private varSwayScale = 1;
  private varDurationScale = 1;
  private varCrestOffset = 0;
  private varPitchBias = 0;
  private varMicroPhase = 0;

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    vaultWalls: VaultWall[],
  ): VaultWall | null {
    if (!state.isGrounded) return null;

    _rayOrigin.copy(camera.position);
    camera.getWorldDirection(_rayDir);
    raycaster.set(_rayOrigin, _rayDir);
    raycaster.near = 0.05;
    raycaster.far = CONTROLLER_CONSTANTS.VAULT_RAY_RANGE;

    for (let i = 0; i < vaultWalls.length; i++) {
      const w = vaultWalls[i];
      if (state.posX < w.minX - 0.2 || state.posX > w.maxX + 0.2) continue;
      const centerZ = (w.minZ + w.maxZ) * 0.5;
      const distOutside = state.posZ > centerZ ? state.posZ - w.maxZ : w.minZ - state.posZ;
      if (distOutside < 0 || distOutside > 0.85) continue;

      const hits = raycaster.intersectObjects(w.meshes, false);
      if (hits.length > 0) {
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

    const centerZ = (w.minZ + w.maxZ) * 0.5;
    const fromSouth = state.posZ > centerZ;

    const anchorOffset = 0.54;
    const frontAnchorZ = fromSouth ? w.maxZ + anchorOffset : w.minZ - anchorOffset;
    const endAnchorZ = fromSouth ? w.minZ - anchorOffset : w.maxZ + anchorOffset;

    this.vaultOriginX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.vaultOriginY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.vaultOriginZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    const rawTargetYaw = fromSouth ? 0 : Math.PI;
    const yawDiff = Math.atan2(Math.sin(rawTargetYaw - state.yaw), Math.cos(rawTargetYaw - state.yaw));
    this.vaultStartYaw = state.yaw;
    this.vaultTargetYaw = state.yaw + yawDiff;
    this.vaultStartPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);

    this.vaultAnchorX = w.centerX;
    this.vaultStartZ = frontAnchorZ;
    this.vaultEndZ = endAnchorZ;
    this.vaultApexY = w.topY + 0.58;

    this.vaultCamX = this.vaultOriginX;
    this.vaultCamY = this.vaultOriginY;
    this.vaultCamZ = this.vaultOriginZ;
    this.vaultPitchOffset = 0;
    this.vaultYawOffset = 0;
    this.vaultRollOffset = 0;

    this.varRollSign = Math.random() < 0.5 ? 1 : -1;
    this.varSwayScale = 0.86 + Math.random() * 0.28;
    this.varDurationScale = 0.95 + Math.random() * 0.10;
    this.varCrestOffset = (Math.random() - 0.5) * 0.05;
    this.varPitchBias = (Math.random() - 0.5) * THREE.MathUtils.degToRad(2.6);
    this.varMicroPhase = Math.random() * Math.PI * 2;

    this.vaultBodyRelocated = false;
    this.isVaulting = true;
    this.vaultTimer = 0;
    return true;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    this.vaultTimer += dt;
    const dur = CONTROLLER_CONSTANTS.VAULT_DURATION * this.varDurationScale;
    const t = Math.min(1, this.vaultTimer / dur);

    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const deg = THREE.MathUtils.degToRad;
    const alignEnd = 0.15;

    if (t < alignEnd) {
      const p = t / alignEnd;
      const smooth = p * p * (3 - 2 * p);

      state.yaw = THREE.MathUtils.lerp(this.vaultStartYaw, this.vaultTargetYaw, smooth);
      state.pitch = THREE.MathUtils.lerp(this.vaultStartPitch, 0, smooth);

      state.posX = THREE.MathUtils.lerp(this.vaultOriginX, this.vaultAnchorX, smooth);
      state.posZ = THREE.MathUtils.lerp(this.vaultOriginZ, this.vaultStartZ, smooth);
      state.feetY = 0;

      this.vaultCamX = state.posX;
      this.vaultCamZ = state.posZ;
      this.vaultCamY = THREE.MathUtils.lerp(this.vaultOriginY, standEye, smooth);
      this.vaultPitchOffset = THREE.MathUtils.lerp(0, deg(-4), smooth);
      this.vaultYawOffset = 0;
      this.vaultRollOffset = 0;
      return;
    }

    if (!this.vaultBodyRelocated) {
      this.vaultBodyRelocated = true;
      state.yaw = this.vaultTargetYaw;
      state.pitch = 0;
      state.posX = this.vaultAnchorX;
      state.posZ = this.vaultEndZ;
      state.feetY = 0;
      state.isGrounded = true;
      state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      state.currentEyeHeight = standEye;
    }

    const ct = (t - alignEnd) / (1 - alignEnd);
    const topY = this.vaultApexY - 0.58;
    const xSign = this.vaultTargetYaw === 0 ? 1 : -1;

    const frames: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
      [0.00, 0.00, standEye, deg(-4.0), 0, 0, 0],
      [0.10, 0.05, standEye - 0.18, deg(-16.0), deg(-3.5), deg(2.5), -0.03],
      [0.22, 0.18, topY + 0.30, deg(-21.0), deg(-7.0), deg(4.5), -0.06],
      [0.34, 0.34, topY + 0.56, deg(-19.0), deg(-8.5), deg(3.0), -0.08],
      [0.48, 0.52, topY + 0.62, deg(-13.0), deg(1.0), deg(-3.5), 0.02],
      [0.60, 0.68, topY + 0.54, deg(-9.0), deg(7.5), deg(-5.0), 0.07],
      [0.72, 0.86, topY + 0.28, deg(-12.0), deg(4.0), deg(-2.0), 0.04],
      [0.84, 0.98, standEye - 0.04, deg(-4.0), deg(1.0), deg(0.0), 0.01],
      [0.90, 1.00, standEye - 0.19, deg(5.5), deg(-2.5), deg(0.0), -0.01],
      [0.95, 1.00, standEye - 0.06, deg(1.5), deg(-0.8), deg(0.0), 0.00],
      [1.00, 1.00, standEye, 0, 0, 0, 0],
    ];

    let idx = 0;
    while (idx < frames.length - 2 && ct > frames[idx + 1][0]) {
      idx++;
    }

    const f0 = frames[Math.max(0, idx - 1)];
    const f1 = frames[idx];
    const f2 = frames[idx + 1];
    const f3 = frames[Math.min(frames.length - 1, idx + 2)];

    const span = Math.max(0.0001, f2[0] - f1[0]);
    const u = THREE.MathUtils.clamp((ct - f1[0]) / span, 0, 1);

    const env = Math.sin(ct * Math.PI);
    const microWave = Math.sin(ct * 19 + this.varMicroPhase) * env;
    const swayMult = this.varRollSign * this.varSwayScale;

    const zProgress = THREE.MathUtils.clamp(catmullRom(f0[1], f1[1], f2[1], f3[1], u), 0, 1.01);
    const camY =
      catmullRom(f0[2], f1[2], f2[2], f3[2], u) + this.varCrestOffset * env + microWave * 0.004;
    const pitchOff =
      catmullRom(f0[3], f1[3], f2[3], f3[3], u) + this.varPitchBias * env;
    const rollOff =
      catmullRom(f0[4], f1[4], f2[4], f3[4], u) * swayMult + microWave * deg(0.35);
    const yawOff = catmullRom(f0[5], f1[5], f2[5], f3[5], u) * swayMult;
    const xOff = catmullRom(f0[6], f1[6], f2[6], f3[6], u) * swayMult;

    this.vaultCamX = this.vaultAnchorX + xOff * xSign;
    this.vaultCamZ = THREE.MathUtils.lerp(this.vaultStartZ, this.vaultEndZ, zProgress);
    this.vaultCamY = camY;
    this.vaultPitchOffset = pitchOff;
    this.vaultRollOffset = rollOff;
    this.vaultYawOffset = yawOff;

    const vaultFovTarget = CONTROLLER_CONSTANTS.FOV - 2.4 * env;
    state.currentFov = THREE.MathUtils.damp(state.currentFov, vaultFovTarget, 14, dt);
    if (Math.abs(camera.fov - state.currentFov) > 0.005) {
      camera.fov = state.currentFov;
      camera.updateProjectionMatrix();
    }

    if (t >= 1) {
      this.isVaulting = false;
      this.vaultPitchOffset = 0;
      this.vaultYawOffset = 0;
      this.vaultRollOffset = 0;
    }
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    camera.position.set(this.vaultCamX, this.vaultCamY, this.vaultCamZ);
    const clampedPitch = THREE.MathUtils.clamp(
      state.pitch + this.vaultPitchOffset,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    camera.rotation.set(
      clampedPitch,
      state.yaw + this.vaultYawOffset,
      this.vaultRollOffset,
      'YXZ',
    );
  }
}
