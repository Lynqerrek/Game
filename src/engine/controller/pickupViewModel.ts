import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import { PICKUP_RAISE_DURATION, wrapAngleDelta } from './pickupPhysics';
import { PlayerMotionState } from './state';

export class HeldViewModelAnimator {
  private raiseAlpha = 1;
  private tuckAlpha = 0;

  private hasPrevAngles = false;
  private prevYaw = 0;
  private prevPitch = 0;

  private lookTargetX = 0;
  private lookTargetY = 0;
  private lookSwayX = 0;
  private lookSwayY = 0;

  private walkPhase = 0;
  private walkAmp = 0;
  private strafeLag = 0;
  private fwdLag = 0;
  private airLag = 0;

  public startRaise(): void {
    this.raiseAlpha = 0;
    this.tuckAlpha = 0;
    this.resetSway();
  }

  public resetSway(): void {
    this.hasPrevAngles = false;
    this.lookTargetX = 0;
    this.lookTargetY = 0;
    this.lookSwayX = 0;
    this.lookSwayY = 0;
    this.walkPhase = 0;
    this.walkAmp = 0;
    this.strafeLag = 0;
    this.fwdLag = 0;
    this.airLag = 0;
  }

  public update(
    heldPivot: THREE.Group,
    hasHeldItem: boolean,
    dt: number,
    state: PlayerMotionState,
    isConcealed: boolean,
  ): void {
    if (!hasHeldItem) {
      heldPivot.visible = false;
      this.hasPrevAngles = false;
      return;
    }

    if (dt > 0) {
      this.raiseAlpha = Math.min(1, this.raiseAlpha + dt / PICKUP_RAISE_DURATION);
      this.tuckAlpha = THREE.MathUtils.damp(this.tuckAlpha, isConcealed ? 1 : 0, 14, dt);
      if (this.tuckAlpha < 1e-4 && !isConcealed) this.tuckAlpha = 0;

      if (!isConcealed && this.hasPrevAngles) {
        const dYaw = wrapAngleDelta(state.yaw - this.prevYaw);
        const dPitch = state.pitch - this.prevPitch;
        if (Math.abs(dYaw) < 0.65 && Math.abs(dPitch) < 0.65) {
          const squintSwayScale = THREE.MathUtils.lerp(1, 0.55, state.squintAlpha);
          this.lookTargetX = THREE.MathUtils.clamp(
            this.lookTargetX + dYaw * 0.14 * squintSwayScale,
            -0.042,
            0.042,
          );
          this.lookTargetY = THREE.MathUtils.clamp(
            this.lookTargetY - dPitch * 0.13 * squintSwayScale,
            -0.036,
            0.036,
          );
        }
      }

      if (isConcealed) {
        this.hasPrevAngles = false;
        this.lookTargetX = THREE.MathUtils.damp(this.lookTargetX, 0, 12, dt);
        this.lookTargetY = THREE.MathUtils.damp(this.lookTargetY, 0, 12, dt);
      } else {
        this.prevYaw = state.yaw;
        this.prevPitch = state.pitch;
        this.hasPrevAngles = true;
        this.lookTargetX = THREE.MathUtils.damp(this.lookTargetX, 0, 9.5, dt);
        this.lookTargetY = THREE.MathUtils.damp(this.lookTargetY, 0, 9.5, dt);
      }

      this.lookSwayX = THREE.MathUtils.damp(this.lookSwayX, this.lookTargetX, 18, dt);
      this.lookSwayY = THREE.MathUtils.damp(this.lookSwayY, this.lookTargetY, 18, dt);

      const cosYaw = Math.cos(state.yaw);
      const sinYaw = Math.sin(state.yaw);
      const localRight = state.velX * cosYaw - state.velZ * sinYaw;
      const localFwd = -state.velX * sinYaw - state.velZ * cosYaw;
      const horizSpeed = Math.sqrt(state.velX * state.velX + state.velZ * state.velZ);
      const speedNorm = Math.min(1, horizSpeed / CONTROLLER_CONSTANTS.WALK_SPEED);
      const isCrouched = state.currentHeight < CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.12;
      const squintWalkMul = THREE.MathUtils.lerp(1, 0.58, state.squintAlpha);

      const targetWalkAmp =
        !isConcealed && state.isGrounded && horizSpeed > 0.08
          ? speedNorm * (isCrouched ? 0.58 : 1.0) * squintWalkMul
          : 0;
      this.walkAmp = THREE.MathUtils.damp(
        this.walkAmp,
        targetWalkAmp,
        targetWalkAmp > this.walkAmp ? 11 : 7.5,
        dt,
      );

      if (this.walkAmp > 0.003) {
        const strideFreq = isCrouched ? 3.8 : localFwd < -0.25 ? 4.85 : 5.35;
        this.walkPhase =
          (this.walkPhase + dt * strideFreq * (0.38 + 0.62 * speedNorm)) % (Math.PI * 2);
      }

      const targetStrafe = !isConcealed
        ? THREE.MathUtils.clamp(-localRight / CONTROLLER_CONSTANTS.WALK_SPEED, -1, 1) *
          0.017 *
          squintWalkMul
        : 0;
      const targetFwd = !isConcealed
        ? THREE.MathUtils.clamp(-localFwd / CONTROLLER_CONSTANTS.WALK_SPEED, -1, 1) *
          0.012 *
          squintWalkMul
        : 0;
      const targetAir =
        !isConcealed && !state.isGrounded
          ? THREE.MathUtils.clamp(-state.velY * 0.0042, -0.024, 0.032)
          : 0;

      this.strafeLag = THREE.MathUtils.damp(this.strafeLag, targetStrafe, 10, dt);
      this.fwdLag = THREE.MathUtils.damp(this.fwdLag, targetFwd, 10, dt);
      this.airLag = THREE.MathUtils.damp(this.airLag, targetAir, 12, dt);
    }

    const raise = 1 - Math.pow(1 - this.raiseAlpha, 3);
    const raiseRemain = 1 - raise;

    const breathScale = THREE.MathUtils.lerp(1, 0.45, state.squintAlpha);
    const breathX = Math.sin(state.idleBreathPhase * 0.5 + 0.6) * 0.0032 * breathScale;
    const breathY = Math.sin(state.idleBreathPhase) * 0.0045 * breathScale;
    const breathPitch = Math.cos(state.idleBreathPhase - 0.4) * 0.011 * breathScale;
    const breathRoll = Math.sin(state.idleBreathPhase * 0.5) * 0.016 * breathScale;

    const walkSin = Math.sin(this.walkPhase - 0.25);
    const walkCos2 = Math.cos(this.walkPhase * 2 - 0.45);
    const walkSin2 = Math.sin(this.walkPhase * 2 - 0.55);
    const limpScale = state.limpTimer > 0 ? 1.28 : 1.0;

    const swingX = walkSin * 0.017 * this.walkAmp * limpScale;
    const swingY = -walkCos2 * 0.013 * this.walkAmp * limpScale;
    const swingZ = Math.cos(this.walkPhase - 0.2) * 0.006 * this.walkAmp;

    const walkPitch = walkSin2 * 0.032 * this.walkAmp * limpScale;
    const walkYaw = Math.cos(this.walkPhase - 0.3) * 0.036 * this.walkAmp * limpScale;
    const walkRoll = -walkSin * 0.04 * this.walkAmp * limpScale;

    const weightY = this.airLag + state.landingDip * 0.55;
    const weightPitch = state.landingPitch * 0.85 - this.airLag * 0.9;
    const weightRoll = state.landingRoll * 0.8 + this.strafeLag * 2.4;

    heldPivot.position.set(
      0.205 + breathX + swingX + this.strafeLag + this.lookSwayX,
      -0.155 +
        breathY +
        swingY +
        weightY +
        this.lookSwayY -
        0.16 * raiseRemain -
        0.13 * this.tuckAlpha,
      -0.36 + swingZ + this.fwdLag + 0.08 * raiseRemain,
    );
    heldPivot.rotation.set(
      0.2 + breathPitch + walkPitch + weightPitch + this.lookSwayY * 2.1 - 0.35 * raiseRemain,
      -0.48 + walkYaw - this.lookSwayX * 2.3 + state.turnRoll * 0.35,
      0.12 + breathRoll + walkRoll + weightRoll - this.lookSwayX * 1.4,
    );
    heldPivot.visible = this.tuckAlpha < 0.96;
  }
}
