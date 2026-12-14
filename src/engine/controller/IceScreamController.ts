import * as THREE from 'three';
import { ColliderBox, ControllerState, HidingLocker, VaultWall } from '../types';
import {
  checkOverheadBlocked,
  collectNearbyColliders,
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
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly vaultWalls: VaultWall[];
  private readonly lockers: HidingLocker[];
  private readonly raycaster = new THREE.Raycaster();

  private readonly state: PlayerMotionState = createInitialMotionState();
  private readonly publicState: ControllerState = {
    isCrouched: false,
    isCrouchBlocked: false,
    isPointerLocked: false,
    canVault: false,
    isVaulting: false,
    canHide: false,
    isHiding: false,
    isLockerAnimating: false,
  };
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
      const ps = this.publicState;
      ps.isCrouched = false;
      ps.isCrouchBlocked = false;
      ps.isPointerLocked = this.input.isPointerLocked;
      ps.canVault = false;
      ps.isVaulting = false;
      ps.canHide = false;
      ps.isHiding = this.locker.phase === 'entering';
      ps.isLockerAnimating = this.locker.phase === 'entering' || this.locker.phase === 'exiting';
      return ps;
    }

    if (this.locker.phase === 'hidden') {
      this.locker.updateHidden(dt, this.camera, s);
      this.syncCamera();
      const ps = this.publicState;
      ps.isCrouched = s.wantCrouch;
      ps.isCrouchBlocked = false;
      ps.isPointerLocked = this.input.isPointerLocked;
      ps.canVault = false;
      ps.isVaulting = false;
      ps.canHide = false;
      ps.isHiding = true;
      ps.isLockerAnimating = false;
      return ps;
    }

    if (this.vault.isVaulting) {
      this.vault.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.publicState;
      ps.isCrouched = false;
      ps.isCrouchBlocked = false;
      ps.isPointerLocked = this.input.isPointerLocked;
      ps.canVault = false;
      ps.isVaulting = true;
      ps.canHide = false;
      ps.isHiding = false;
      ps.isLockerAnimating = false;
      return ps;
    }

    if (this.stun.isStunned) {
      this.stun.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.publicState;
      ps.isCrouched = s.wantCrouch || s.isCrouchBlocked;
      ps.isCrouchBlocked = s.isCrouchBlocked;
      ps.isPointerLocked = this.input.isPointerLocked;
      ps.canVault = false;
      ps.isVaulting = false;
      ps.canHide = false;
      ps.isHiding = false;
      ps.isLockerAnimating = false;
      return ps;
    }

    const d16 = 1 - Math.exp(-16 * dt);
    const d18 = 1 - Math.exp(-18 * dt);
    const d24 = 1 - Math.exp(-24 * dt);
    const d36 = 1 - Math.exp(-36 * dt);

    // 1. Broadphase collider gather + crouch height & overhead clearance check
    const maxFrameTravel = CONTROLLER_CONSTANTS.WALK_SPEED * dt + CONTROLLER_CONSTANTS.RADIUS + 0.3;
    collectNearbyColliders(
      s.posX - maxFrameTravel,
      s.posX + maxFrameTravel,
      s.posZ - maxFrameTravel,
      s.posZ + maxFrameTravel,
      this.colliders,
      this.nearbyColliders,
    );
    const activeColliders = this.nearbyColliders;

    const currentlyCrouched = s.currentHeight < CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.12;
    s.isCrouchBlocked = !s.wantCrouch && currentlyCrouched && checkOverheadBlocked(s, activeColliders);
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
    s.currentEyeHeight += (targetEye - s.currentEyeHeight) * d18;
    s.stepSmoothOffset += -s.stepSmoothOffset * d24;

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

    if (activeColliders.length > 0) {
      for (let i = 0; i < steps; i++) {
        s.posX += moveDx / steps;
        s.posZ += moveDz / steps;
        tryStepUp(s, activeColliders);
        resolveHorizontalCollisions(s, activeColliders);
      }
    } else {
      s.posX += moveDx;
      s.posZ += moveDz;
    }

    const actualMoveSpeed = dt > 1e-4 ? Math.hypot(s.posX - prevPosX, s.posZ - prevPosZ) / dt : 0;
    const horizSpeed = Math.min(Math.hypot(s.velX, s.velZ), actualMoveSpeed);

    // 4. Grounding, step-down snap, falling & impact landing thud
    const wasGrounded = s.isGrounded;
    const preLandVelY = s.velY;
    const groundY = probeGroundY(s, activeColliders);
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
        s.fallVarScale = 0.88 + Math.random() * 0.24;
        s.fallRollBias = (Math.random() < 0.5 ? -1 : 1) * (0.75 + Math.random() * 0.5);
        s.fallAirSwayPhase = Math.random() * Math.PI * 2;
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
          s.landingDipTarget = Math.max(-0.125, impactVelY * 0.013 * s.fallVarScale);
          s.landingPitchTarget = Math.max(-0.068, impactVelY * 0.0065 * s.fallVarScale);
          s.landingRollTarget =
            s.fallRollBias * Math.min(0.014, -impactVelY * 0.0014);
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
        s.landingDipTarget = Math.max(-0.125, preLandVelY * 0.013 * s.fallVarScale);
        s.landingPitchTarget = Math.max(-0.068, preLandVelY * 0.0065 * s.fallVarScale);
        s.landingRollTarget =
          s.fallRollBias * Math.min(0.014, -preLandVelY * 0.0014);
      }
    }

    const d15 = 1 - Math.exp(-15 * dt);
    s.landingDip += (s.landingDipTarget - s.landingDip) * d36;
    s.landingDipTarget += -s.landingDipTarget * d15;
    s.landingPitch += (s.landingPitchTarget - s.landingPitch) * d36;
    s.landingPitchTarget += -s.landingPitchTarget * d16;
    s.landingRoll += (s.landingRollTarget - s.landingRoll) * d36;
    s.landingRollTarget += -s.landingRollTarget * (1 - Math.exp(-17 * dt));

    const airFallNorm = !s.isGrounded ? THREE.MathUtils.clamp((-s.velY - 2.0) / 8.0, 0, 1) : 0;
    const airPitchTarget = !s.isGrounded
      ? -THREE.MathUtils.clamp((-s.velY - 2.0) * 0.0032 * s.fallVarScale, 0, 0.038)
      : 0;
    s.airPitch += (airPitchTarget - s.airPitch) * d15;

    const speedRatio = Math.min(1, horizSpeed / Math.max(0.01, maxSpeed));
    const strafeTarget = s.isGrounded
      ? -inX * 0.015 * speedRatio
      : s.fallRollBias * 0.007 * airFallNorm +
        Math.sin(s.idleBreathPhase * 2.2 + s.fallAirSwayPhase) * 0.0025 * airFallNorm;
    s.strafeRoll += (strafeTarget - s.strafeRoll) * d16;
    s.turnRoll += (s.turnRollTarget - s.turnRoll) * d24;
    s.turnRollTarget += -s.turnRollTarget * d16;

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
      s.bobRoll += (rollTarget - s.bobRoll) * d24;
      s.bobPitch += (pitchTarget - s.bobPitch) * d24;
    } else {
      s.bobPhase = 0;
      const breathAmp = s.isGrounded ? (effectiveCrouch ? 0.0018 : 0.003) : 0;
      const idleVert = Math.sin(s.idleBreathPhase) * breathAmp;
      const idlePitch = Math.cos(s.idleBreathPhase - 0.4) * (breathAmp * 0.42);
      s.bobOffset += (idleVert - s.bobOffset) * d18;
      s.bobOffsetX += -s.bobOffsetX * (1 - Math.exp(-20 * dt));
      s.bobRoll += -s.bobRoll * (1 - Math.exp(-20 * dt));
      s.bobPitch += (idlePitch - s.bobPitch) * d18;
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
    s.currentFov += (targetFov - s.currentFov) * d18;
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

    const ps = this.publicState;
    ps.isCrouched = effectiveCrouch;
    ps.isCrouchBlocked = s.isCrouchBlocked;
    ps.isPointerLocked = this.input.isPointerLocked;
    ps.canVault = this.vault.activeCandidate !== null;
    ps.isVaulting = false;
    ps.canHide = this.locker.activeCandidate !== null;
    ps.isHiding = false;
    ps.isLockerAnimating = false;
    return ps;
  }
}
