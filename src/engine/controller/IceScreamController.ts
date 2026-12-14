import * as THREE from 'three';
import { ColliderBox, ControllerState, HidingLocker, VaultWall } from '../types';
import {
  checkOverheadBlocked,
  probeGroundY,
  resolveHorizontalCollisions,
  tryStepUp,
} from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { ControllerInputHandler } from './input';
import { LockerHandler } from './locker';
import { moveTowards } from './math';
import { createInitialMotionState, PlayerMotionState } from './state';
import { StunHandler } from './stun';
import { VaultHandler } from './vault';

export class IceScreamController {
  public static readonly FOV = CONTROLLER_CONSTANTS.FOV;

  public readonly camera: THREE.PerspectiveCamera;

  private readonly colliders: ColliderBox[];
  private readonly vaultWalls: VaultWall[];
  private readonly lockers: HidingLocker[];
  private readonly raycaster = new THREE.Raycaster();

  private readonly state: PlayerMotionState = createInitialMotionState();
  private readonly vault = new VaultHandler();
  private readonly stun = new StunHandler();
  private readonly locker = new LockerHandler();
  private readonly input: ControllerInputHandler;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    colliders: ColliderBox[],
    vaultWalls: VaultWall[],
    lockers: HidingLocker[],
  ) {
    this.camera = camera;
    this.colliders = colliders;
    this.vaultWalls = vaultWalls;
    this.lockers = lockers;

    this.camera.fov = CONTROLLER_CONSTANTS.FOV;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();

    this.input = new ControllerInputHandler(domElement, {
      canToggleCrouch: () =>
        !this.vault.isVaulting &&
        !this.stun.isStunned &&
        (this.locker.phase === 'none' || this.locker.phase === 'hidden'),
      onToggleCrouch: () => {
        this.state.wantCrouch = !this.state.wantCrouch;
      },
      canInteract: () =>
        !this.vault.isVaulting &&
        !this.stun.isStunned &&
        this.locker.phase !== 'entering' &&
        this.locker.phase !== 'exiting',
      onInteract: () => {
        if (this.locker.phase === 'hidden') {
          this.locker.tryExit(this.state);
        } else if (!this.vault.tryStart(this.camera, this.raycaster, this.state, this.vaultWalls)) {
          this.locker.tryEnter(this.camera, this.raycaster, this.state, this.lockers);
        }
      },
      canLook: () =>
        !this.vault.isVaulting &&
        !this.stun.isStunned &&
        this.locker.phase !== 'entering' &&
        this.locker.phase !== 'exiting',
      onLookDelta: (dx, dy) => this.applyLookDelta(dx, dy),
    });

    this.syncCamera();
  }

  public requestPointerLock(): void {
    this.input.requestPointerLock();
  }

  public dispose(): void {
    this.input.dispose();
  }

  private applyLookDelta(dx: number, dy: number): void {
    if (this.locker.phase === 'hidden' && this.locker.activeLocker) {
      this.locker.applyHiddenLookDelta(dx, dy, this.state);
      return;
    }

    this.state.yaw -= dx * CONTROLLER_CONSTANTS.MOUSE_SENS;
    this.state.pitch = THREE.MathUtils.clamp(
      this.state.pitch - dy * CONTROLLER_CONSTANTS.MOUSE_SENS,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    this.state.turnRollTarget = THREE.MathUtils.clamp(
      this.state.turnRollTarget - dx * 0.00022,
      -0.026,
      0.026,
    );
  }

  private syncCamera(): void {
    if (this.locker.phase === 'entering' || this.locker.phase === 'exiting') {
      this.locker.syncAnimatingCamera(this.camera, this.state);
      return;
    }

    if (this.vault.isVaulting) {
      this.vault.syncCamera(this.camera, this.state);
      return;
    }

    if (this.stun.isStunned) {
      this.stun.syncCamera(this.camera, this.state);
      return;
    }

    const s = this.state;
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);
    this.camera.position.set(
      s.posX + rightX * s.bobOffsetX,
      s.feetY + s.currentEyeHeight + s.stepSmoothOffset + s.bobOffset + s.landingDip,
      s.posZ + rightZ * s.bobOffsetX,
    );
    const finalPitch = THREE.MathUtils.clamp(
      s.pitch + s.bobPitch + s.landingPitch + s.airPitch,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    this.camera.rotation.set(
      finalPitch,
      s.yaw,
      s.bobRoll + s.landingRoll + s.strafeRoll + s.turnRoll,
      'YXZ',
    );
  }

  public update(rawDelta: number): ControllerState {
    const dt = Math.min(rawDelta, 0.05);
    const s = this.state;

    if (this.locker.phase === 'entering' || this.locker.phase === 'exiting') {
      if (this.locker.phase === 'entering') {
        this.locker.updateEnter(dt, this.camera, s);
      } else {
        this.locker.updateExit(dt, this.camera, s);
      }
      this.syncCamera();
      return {
        isCrouched: false,
        isCrouchBlocked: false,
        isPointerLocked: this.input.isPointerLocked,
        canVault: false,
        isVaulting: false,
        canHide: false,
        isHiding: this.locker.phase === 'entering',
        isLockerAnimating: this.locker.phase === 'entering' || this.locker.phase === 'exiting',
      };
    }

    if (this.locker.phase === 'hidden') {
      this.locker.updateHidden(dt, this.camera, s);
      this.syncCamera();
      return {
        isCrouched: s.wantCrouch,
        isCrouchBlocked: false,
        isPointerLocked: this.input.isPointerLocked,
        canVault: false,
        isVaulting: false,
        canHide: false,
        isHiding: true,
        isLockerAnimating: false,
      };
    }

    if (this.vault.isVaulting) {
      this.vault.update(dt, this.camera, s);
      this.syncCamera();
      return {
        isCrouched: false,
        isCrouchBlocked: false,
        isPointerLocked: this.input.isPointerLocked,
        canVault: false,
        isVaulting: true,
        canHide: false,
        isHiding: false,
        isLockerAnimating: false,
      };
    }

    if (this.stun.isStunned) {
      this.stun.update(dt, this.camera, s);
      this.syncCamera();
      return {
        isCrouched: s.wantCrouch || s.isCrouchBlocked,
        isCrouchBlocked: s.isCrouchBlocked,
        isPointerLocked: this.input.isPointerLocked,
        canVault: false,
        isVaulting: false,
        canHide: false,
        isHiding: false,
        isLockerAnimating: false,
      };
    }

    // 1. Crouch height & overhead clearance check
    const currentlyCrouched = s.currentHeight < CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.12;
    s.isCrouchBlocked = !s.wantCrouch && currentlyCrouched && checkOverheadBlocked(s, this.colliders);
    const effectiveCrouch = s.wantCrouch || s.isCrouchBlocked;

    const targetHeight = effectiveCrouch
      ? CONTROLLER_CONSTANTS.CROUCH_HEIGHT
      : CONTROLLER_CONSTANTS.STAND_HEIGHT;
    const targetEye = effectiveCrouch
      ? CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT
      : CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;

    s.currentHeight = moveTowards(
      s.currentHeight,
      targetHeight,
      CONTROLLER_CONSTANTS.CROUCH_LINEAR_RATE * dt,
    );
    s.currentEyeHeight = THREE.MathUtils.damp(s.currentEyeHeight, targetEye, 18, dt);
    s.stepSmoothOffset = THREE.MathUtils.damp(s.stepSmoothOffset, 0, 24, dt);

    // 2. Circular-normalized WASD + fast accel on start, zero decel on release
    const keys = this.input.keys;
    let inZ =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    let inX =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

    const len = Math.hypot(inX, inZ);
    if (len > 1) {
      inX /= len;
      inZ /= len;
    }

    if (s.landingRecoveryTimer > 0) {
      s.landingRecoveryTimer = Math.max(0, s.landingRecoveryTimer - dt);
    }

    const baseMaxSpeed = effectiveCrouch
      ? CONTROLLER_CONSTANTS.CROUCH_SPEED
      : CONTROLLER_CONSTANTS.WALK_SPEED;
    const recoveryPenalty = 1 - 0.35 * Math.min(1, s.landingRecoveryTimer / 0.15);
    const maxSpeed = baseMaxSpeed * recoveryPenalty;

    const forwardX = -Math.sin(s.yaw);
    const forwardZ = -Math.cos(s.yaw);
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);

    const wishVx = (forwardX * inZ + rightX * inX) * maxSpeed;
    const wishVz = (forwardZ * inZ + rightZ * inX) * maxSpeed;

    if (s.isGrounded) {
      if (len > 0) {
        const dvX = wishVx - s.velX;
        const dvZ = wishVz - s.velZ;
        const dvLen = Math.hypot(dvX, dvZ);
        const maxDelta = CONTROLLER_CONSTANTS.ACCEL_RATE * dt;

        if (dvLen <= maxDelta || dvLen < 1e-6) {
          s.velX = wishVx;
          s.velZ = wishVz;
        } else {
          s.velX += (dvX / dvLen) * maxDelta;
          s.velZ += (dvZ / dvLen) * maxDelta;
        }
      } else {
        s.velX = 0;
        s.velZ = 0;
      }
    } else {
      if (len > 0) {
        const dvX = wishVx - s.velX;
        const dvZ = wishVz - s.velZ;
        const dvLen = Math.hypot(dvX, dvZ);
        const airDelta = CONTROLLER_CONSTANTS.AIR_ACCEL_RATE * dt;
        if (dvLen <= airDelta || dvLen < 1e-6) {
          s.velX = wishVx;
          s.velZ = wishVz;
        } else {
          s.velX += (dvX / dvLen) * airDelta;
          s.velZ += (dvZ / dvLen) * airDelta;
        }
      } else {
        const drag = Math.exp(-CONTROLLER_CONSTANTS.AIR_DRAG * dt);
        s.velX *= drag;
        s.velZ *= drag;
      }
    }

    // 3. Substepped movement + step-up + smooth wall slide
    const prevPosX = s.posX;
    const prevPosZ = s.posZ;
    const moveDx = s.velX * dt;
    const moveDz = s.velZ * dt;
    const steps = Math.max(1, Math.min(4, Math.ceil(Math.hypot(moveDx, moveDz) / 0.08)));

    for (let i = 0; i < steps; i++) {
      s.posX += moveDx / steps;
      s.posZ += moveDz / steps;
      tryStepUp(s, this.colliders);
      resolveHorizontalCollisions(s, this.colliders);
    }

    const actualMoveSpeed = dt > 1e-4 ? Math.hypot(s.posX - prevPosX, s.posZ - prevPosZ) / dt : 0;
    const horizSpeed = Math.min(Math.hypot(s.velX, s.velZ), actualMoveSpeed);

    // 4. Grounding, step-down snap, falling & impact landing thud
    const wasGrounded = s.isGrounded;
    const preLandVelY = s.velY;
    const groundY = probeGroundY(s, this.colliders);
    const dropGap = s.feetY - groundY;

    if (wasGrounded && dropGap > 0.002 && dropGap <= CONTROLLER_CONSTANTS.STEP_OFFSET) {
      s.feetY = groundY;
      s.velY = 0;
      s.isGrounded = true;
      s.fallPeakY = groundY;
      s.stepSmoothOffset += dropGap;
      s.landingDipTarget = Math.max(s.landingDipTarget - dropGap * 0.08, -0.025);
    } else if (dropGap > 0.004) {
      if (wasGrounded) {
        s.velY = Math.min(s.velY, CONTROLLER_CONSTANTS.LEDGE_INITIAL_PULL);
        s.fallPeakY = s.feetY;
      } else {
        s.fallPeakY = Math.max(s.fallPeakY, s.feetY);
      }
      s.velY = Math.max(
        CONTROLLER_CONSTANTS.TERMINAL_FALL_SPEED,
        s.velY - CONTROLLER_CONSTANTS.GRAVITY * dt,
      );
      s.feetY += s.velY * dt;
      if (s.feetY <= groundY) {
        s.feetY = groundY;
        const impactVelY = s.velY;
        const fallHeight = Math.max(0, s.fallPeakY - groundY);
        s.velY = 0;
        s.isGrounded = true;
        s.fallPeakY = groundY;
        if (!wasGrounded && fallHeight >= CONTROLLER_CONSTANTS.STUN_MIN_HEIGHT) {
          this.stun.start(fallHeight, s);
        } else if (!wasGrounded && impactVelY < -1.8) {
          const impactNorm = Math.min(1, Math.max(0, (-impactVelY - 2.0) / 10.0));
          s.landingDipTarget = Math.max(-0.12, impactVelY * 0.013);
          s.landingPitchTarget = Math.max(-0.065, impactVelY * 0.0065);
          s.landingRollTarget =
            (Math.random() < 0.5 ? -1 : 1) * Math.min(0.014, -impactVelY * 0.0014);
          if (impactNorm > 0.12) {
            const dampMul = 1 - 0.45 * impactNorm;
            s.velX *= dampMul;
            s.velZ *= dampMul;
            s.landingRecoveryTimer = 0.15 * impactNorm;
          }
        }
      } else {
        s.isGrounded = false;
      }
    } else {
      const fallHeight = Math.max(0, s.fallPeakY - groundY);
      s.feetY = groundY;
      s.velY = 0;
      s.isGrounded = true;
      s.fallPeakY = groundY;
      if (!wasGrounded && fallHeight >= CONTROLLER_CONSTANTS.STUN_MIN_HEIGHT) {
        this.stun.start(fallHeight, s);
      } else if (!wasGrounded && preLandVelY < -1.8) {
        s.landingDipTarget = Math.max(-0.12, preLandVelY * 0.013);
        s.landingPitchTarget = Math.max(-0.065, preLandVelY * 0.0065);
      }
    }

    s.landingDip = THREE.MathUtils.damp(s.landingDip, s.landingDipTarget, 36, dt);
    s.landingDipTarget = THREE.MathUtils.damp(s.landingDipTarget, 0, 15, dt);
    s.landingPitch = THREE.MathUtils.damp(s.landingPitch, s.landingPitchTarget, 36, dt);
    s.landingPitchTarget = THREE.MathUtils.damp(s.landingPitchTarget, 0, 16, dt);
    s.landingRoll = THREE.MathUtils.damp(s.landingRoll, s.landingRollTarget, 36, dt);
    s.landingRollTarget = THREE.MathUtils.damp(s.landingRollTarget, 0, 17, dt);

    const airPitchTarget = !s.isGrounded
      ? -THREE.MathUtils.clamp((-s.velY - 2.0) * 0.0032, 0, 0.036)
      : 0;
    s.airPitch = THREE.MathUtils.damp(s.airPitch, airPitchTarget, 15, dt);

    const speedRatio = Math.min(1, horizSpeed / Math.max(0.01, maxSpeed));
    const strafeTarget = s.isGrounded ? -inX * 0.015 * speedRatio : 0;
    s.strafeRoll = THREE.MathUtils.damp(s.strafeRoll, strafeTarget, 16, dt);
    s.turnRoll = THREE.MathUtils.damp(s.turnRoll, s.turnRollTarget, 24, dt);
    s.turnRollTarget = THREE.MathUtils.damp(s.turnRollTarget, 0, 16, dt);

    // 5. Multi-axis figure-8 headbobbing & idle breathing (driven by actual post-collision speed)
    const isMoving = horizSpeed > 0.12 && s.isGrounded;

    s.idleBreathPhase += dt * 1.65;

    if (isMoving) {
      const strideFreq = effectiveCrouch ? 3.7 : 5.3;
      s.bobPhase += dt * strideFreq * (0.35 + 0.65 * speedRatio);

      const ampScale = (effectiveCrouch ? 0.52 : 1.0) * speedRatio;
      const vertTarget =
        (Math.sin(s.bobPhase * 2) - 0.18 * Math.sin(s.bobPhase * 4)) * 0.019 * ampScale;
      const horizTarget = Math.sin(s.bobPhase) * 0.013 * ampScale;
      const rollTarget = Math.sin(s.bobPhase - 0.35) * 0.0085 * ampScale;
      const pitchTarget = Math.cos(s.bobPhase * 2 + 0.25) * 0.0048 * ampScale;

      s.bobOffset = THREE.MathUtils.damp(s.bobOffset, vertTarget, 28, dt);
      s.bobOffsetX = THREE.MathUtils.damp(s.bobOffsetX, horizTarget, 26, dt);
      s.bobRoll = THREE.MathUtils.damp(s.bobRoll, rollTarget, 24, dt);
      s.bobPitch = THREE.MathUtils.damp(s.bobPitch, pitchTarget, 24, dt);
    } else {
      s.bobPhase = 0;
      const breathAmp = s.isGrounded ? (effectiveCrouch ? 0.0018 : 0.003) : 0;
      const idleVert = Math.sin(s.idleBreathPhase) * breathAmp;
      const idlePitch = Math.cos(s.idleBreathPhase - 0.4) * (breathAmp * 0.42);
      s.bobOffset = THREE.MathUtils.damp(s.bobOffset, idleVert, 18, dt);
      s.bobOffsetX = THREE.MathUtils.damp(s.bobOffsetX, 0, 20, dt);
      s.bobRoll = THREE.MathUtils.damp(s.bobRoll, 0, 20, dt);
      s.bobPitch = THREE.MathUtils.damp(s.bobPitch, idlePitch, 18, dt);
    }

    const speedNorm = Math.min(1, horizSpeed / CONTROLLER_CONSTANTS.WALK_SPEED);
    const fallFovShift = !s.isGrounded
      ? -THREE.MathUtils.clamp((-s.velY - 2.2) * 0.18, 0, 1.5)
      : 0;
    const targetFov =
      CONTROLLER_CONSTANTS.FOV +
      speedNorm * CONTROLLER_CONSTANTS.FOV_WALK_BOOST +
      (effectiveCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0) +
      fallFovShift;
    s.currentFov = THREE.MathUtils.damp(s.currentFov, targetFov, 18, dt);
    if (Math.abs(this.camera.fov - s.currentFov) > 0.005) {
      this.camera.fov = s.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.syncCamera();
    this.vault.activeCandidate = this.vault.findCandidate(
      this.camera,
      this.raycaster,
      s,
      this.vaultWalls,
    );
    this.locker.activeCandidate = this.vault.activeCandidate
      ? null
      : this.locker.findCandidate(this.camera, this.raycaster, s, this.lockers);

    return {
      isCrouched: effectiveCrouch,
      isCrouchBlocked: s.isCrouchBlocked,
      isPointerLocked: this.input.isPointerLocked,
      canVault: this.vault.activeCandidate !== null,
      isVaulting: false,
      canHide: this.locker.activeCandidate !== null,
      isHiding: false,
      isLockerAnimating: false,
    };
  }
}
