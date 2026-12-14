import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import { evalMonotoneHermite } from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

export class StunHandler {
  public isStunned = false;

  private stunTimer = 0;
  private stunHoldDuration: number = CONTROLLER_CONSTANTS.STUN_MIN_HOLD;
  private stunRecovering = false;
  private stunRecSide = 0;
  private stunRecEye = 0;
  private stunRecPitch = 0;
  private stunRecYaw = 0;
  private stunRecRoll = 0;
  private stunRecFov = 0;
  private stunBaseEye: number = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
  private stunStartPitch = 0;
  private stunSideOffset = 0;
  private stunEyeOffset = 0;
  private stunPitchOffset = 0;
  private stunYawOffset = 0;
  private stunRollOffset = 0;
  private stunFovOffset = 0;
  private stunDropScale = 1;

  public start(fallHeight: number, state: PlayerMotionState): void {
    const heightNorm = THREE.MathUtils.clamp(
      (fallHeight - CONTROLLER_CONSTANTS.STUN_MIN_HEIGHT) / 2.6,
      0,
      1,
    );
    this.stunHoldDuration = THREE.MathUtils.lerp(
      CONTROLLER_CONSTANTS.STUN_MIN_HOLD,
      CONTROLLER_CONSTANTS.STUN_MAX_HOLD,
      heightNorm,
    );
    const severity = THREE.MathUtils.lerp(0.84, 1.0, heightNorm);

    this.isStunned = true;
    this.stunTimer = 0;
    this.stunRecovering = false;
    this.stunBaseEye =
      state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.stunStartPitch = state.pitch;

    state.velX = 0;
    state.velZ = 0;
    resetMotionCameraOffsets(state);
    this.stunSideOffset = 0;
    this.stunEyeOffset = 0;
    this.stunPitchOffset = 0;
    this.stunYawOffset = 0;
    this.stunRollOffset = 0;
    this.stunFovOffset = 0;

    const maxSafeDrop = Math.max(0.24, state.currentEyeHeight - 0.30);
    this.stunDropScale = Math.min(1, maxSafeDrop / 0.90) * severity;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    this.stunTimer += dt;
    const deg = THREE.MathUtils.degToRad;

    const collapseTime = 0.22;
    const recoveryStart = collapseTime + this.stunHoldDuration;
    const recoverTime = 0.44;

    const alignP = Math.min(1, this.stunTimer / 0.12);
    const alignSmooth = alignP * (2 - alignP);
    state.pitch = THREE.MathUtils.lerp(this.stunStartPitch, 0, alignSmooth);

    if (this.stunTimer < recoveryStart) {
      const slamTime = 0.12;
      if (this.stunTimer < slamTime) {
        // Accelerate directly into the floor with no cushion/ease-out before impact
        const p = this.stunTimer / slamTime;
        const dropCurve = p * (0.35 + 0.65 * p);
        this.stunEyeOffset = -0.90 * dropCurve * this.stunDropScale;
        this.stunPitchOffset = deg(-33.0) * dropCurve;
        this.stunRollOffset = deg(-17.5) * dropCurve;
        this.stunYawOffset = deg(6.6) * dropCurve;
        this.stunSideOffset = -0.092 * dropCurve;
        this.stunFovOffset = -5.8 * dropCurve;
      } else {
        const frames: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
          [0.12, -0.90,  deg(-33.0), deg(-17.5), deg(6.6), -0.092, -5.8], // Hard floor contact
          [0.34, -0.90,  deg(-32.0), deg(-16.8), deg(6.5), -0.090, -4.8], // Heavy dead-weight rest on floor
          [0.68, -0.70,  deg(-16.5), deg(-9.0),  deg(-3.6), -0.045, -3.0], // Groggy head lift & glance right
          [1.04, -0.54,  deg(-19.5), deg(5.2),   deg(-4.8),  0.042, -2.2], // Plant hand & shift weight
          [1.38, -0.40,  deg(-10.5), deg(5.6),   deg(1.8),   0.030, -1.2], // Heave onto knees
          [1.68, -0.30,  deg(-7.0),  deg(1.8),   deg(0.6),   0.010, -0.6], // Poised to push upright
        ];

        const ct = Math.min(this.stunTimer, frames[frames.length - 1][0]);
        let idx = 0;
        while (idx < frames.length - 2 && ct > frames[idx + 1][0]) {
          idx++;
        }

        // Crisp rotational impact shockwave right at floor slam (no vertical double-hit bounce)
        const sinceSlam = this.stunTimer - slamTime;
        const shockEnv =
          sinceSlam < 0.16
            ? Math.min(1, sinceSlam / 0.015) * Math.exp(-sinceSlam * 28)
            : 0;
        const shakePitch = shockEnv * Math.cos(sinceSlam * 75) * deg(3.6);
        const shakeRoll = shockEnv * Math.sin(sinceSlam * 65) * deg(2.8);

        this.stunEyeOffset = evalMonotoneHermite(frames, idx, 1, ct) * this.stunDropScale;
        this.stunPitchOffset = evalMonotoneHermite(frames, idx, 2, ct) + shakePitch;
        this.stunRollOffset = evalMonotoneHermite(frames, idx, 3, ct) + shakeRoll;
        this.stunYawOffset = evalMonotoneHermite(frames, idx, 4, ct);
        this.stunSideOffset = evalMonotoneHermite(frames, idx, 5, ct);
        this.stunFovOffset = evalMonotoneHermite(frames, idx, 6, ct);
      }
    } else {
      if (!this.stunRecovering) {
        this.stunRecovering = true;
        this.stunRecSide = this.stunSideOffset;
        this.stunRecEye = this.stunEyeOffset;
        this.stunRecPitch = this.stunPitchOffset;
        this.stunRecRoll = this.stunRollOffset;
        this.stunRecYaw = this.stunYawOffset;
        this.stunRecFov = this.stunFovOffset;
      }
      const p = Math.min(1, (this.stunTimer - recoveryStart) / recoverTime);
      const s = p * p * (3 - 2 * p);
      const braceArc = Math.sin(p * Math.PI);

      this.stunSideOffset = THREE.MathUtils.lerp(this.stunRecSide, 0, s);
      this.stunEyeOffset = THREE.MathUtils.lerp(this.stunRecEye, 0, s);
      this.stunPitchOffset = THREE.MathUtils.lerp(this.stunRecPitch, 0, s) - deg(2.4) * braceArc;
      this.stunRollOffset = THREE.MathUtils.lerp(this.stunRecRoll, 0, s) - deg(1.5) * braceArc;
      this.stunYawOffset = THREE.MathUtils.lerp(this.stunRecYaw, 0, s);
      this.stunFovOffset = THREE.MathUtils.lerp(this.stunRecFov, 0, s);

      if (p >= 1) {
        this.isStunned = false;
        state.pitch = 0;
        this.stunSideOffset = 0;
        this.stunEyeOffset = 0;
        this.stunPitchOffset = 0;
        this.stunYawOffset = 0;
        this.stunRollOffset = 0;
        this.stunFovOffset = 0;
      }
    }

    const targetFov =
      CONTROLLER_CONSTANTS.FOV +
      (state.wantCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0) +
      this.stunFovOffset;
    state.currentFov = THREE.MathUtils.damp(state.currentFov, targetFov, 24, dt);
    if (Math.abs(camera.fov - state.currentFov) > 0.005) {
      camera.fov = state.currentFov;
      camera.updateProjectionMatrix();
    }
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);
    camera.position.set(
      state.posX + rightX * this.stunSideOffset,
      state.feetY + this.stunBaseEye + this.stunEyeOffset,
      state.posZ + rightZ * this.stunSideOffset,
    );
    const clampedPitch = THREE.MathUtils.clamp(
      state.pitch + this.stunPitchOffset,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    camera.rotation.set(
      clampedPitch,
      state.yaw + this.stunYawOffset,
      this.stunRollOffset,
      'YXZ',
    );
  }
}
