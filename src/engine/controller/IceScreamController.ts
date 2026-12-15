import * as THREE from 'three';
import {
  ClimbLadder,
  ColliderBox,
  ControllerState,
  HidingBed,
  HidingCabinet,
  HidingLocker,
  SceneDoor,
  VaultWall,
} from '../types';
import { BedHandler } from './bed';
import { CabinetHandler } from './cabinet';
import {
  checkOverheadBlocked,
  collectNearbyColliders,
  probeGroundY,
  resolveHorizontalCollisions,
  tryStepUp,
} from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { ControllerInputHandler } from './input';
import { LadderHandler } from './ladder';
import { LockerHandler } from './locker';
import {
  applyCameraFov,
  moveTowards,
  RaySyncState,
  syncCameraPose,
} from './math';
import { createInitialMotionState, PlayerMotionState } from './state';
import { StunHandler } from './stun';
import { VaultHandler } from './vault';

function steerHorizontal(
  s: PlayerMotionState,
  wishVx: number,
  wishVz: number,
  maxDelta: number,
): void {
  const dvX = wishVx - s.velX;
  const dvZ = wishVz - s.velZ;
  const dvLen = Math.hypot(dvX, dvZ);
  if (dvLen <= maxDelta || dvLen < 1e-6) {
    s.velX = wishVx;
    s.velZ = wishVz;
  } else {
    const scale = maxDelta / dvLen;
    s.velX += dvX * scale;
    s.velZ += dvZ * scale;
  }
}

function applyLandingImpact(
  s: PlayerMotionState,
  velY: number,
  withRecovery: boolean,
): void {
  s.landingDipTarget = Math.max(-0.125, velY * 0.013 * s.fallVarScale);
  s.landingPitchTarget = Math.max(-0.068, velY * 0.0065 * s.fallVarScale);
  s.landingRollTarget = s.fallRollBias * Math.min(0.014, -velY * 0.0014);
  if (!withRecovery) return;
  const impactNorm = Math.min(1, Math.max(0, (-velY - 2.0) / 10.0));
  if (impactNorm > 0.12) {
    const dampMul = 1 - 0.45 * impactNorm;
    s.velX *= dampMul;
    s.velZ *= dampMul;
    s.landingRecoveryTimer = 0.15 * impactNorm;
  }
}

export class IceScreamController {
  public static readonly FOV = CONTROLLER_CONSTANTS.FOV;

  public readonly camera: THREE.PerspectiveCamera;

  private readonly colliders: ColliderBox[];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly vaultWalls: VaultWall[];
  private readonly lockers: HidingLocker[];
  private readonly cabinets: HidingCabinet[];
  private readonly beds: HidingBed[];
  private readonly ladders: ClimbLadder[];
  private readonly doors: SceneDoor[];
  private readonly raycaster = new THREE.Raycaster();
  private readonly raySync: RaySyncState = { ready: false };

  private readonly state: PlayerMotionState = createInitialMotionState();
  private readonly publicState: ControllerState = {
    isCrouched: false,
    isFalling: false,
    isHardLanding: false,
    isCrouchBlocked: false,
    isPointerLocked: false,
    canVault: false,
    isVaulting: false,
    canClimb: false,
    isClimbing: false,
    canHide: false,
    isHiding: false,
    isBedHiding: false,
    isLockerAnimating: false,
    isCabinetAnimating: false,
    isBedAnimating: false,
    canDoorOpen: false,
    canDoorClose: false,
    isDoorAnimating: false,
  };
  private readonly vault = new VaultHandler();
  private readonly stun = new StunHandler();
  private readonly locker = new LockerHandler();
  private readonly cabinet = new CabinetHandler();
  private readonly bed = new BedHandler();
  private readonly ladder = new LadderHandler();
  private readonly door = new DoorHandler();
  private readonly input: ControllerInputHandler;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    colliders: ColliderBox[],
    vaultWalls: VaultWall[],
    lockers: HidingLocker[],
    cabinets: HidingCabinet[],
    beds: HidingBed[],
    ladders: ClimbLadder[],
    doors: SceneDoor[],
  ) {
    this.camera = camera;
    this.colliders = colliders;
    this.vaultWalls = vaultWalls;
    this.lockers = lockers;
    this.cabinets = cabinets;
    this.beds = beds;
    this.ladders = ladders;
    this.doors = doors;

    this.camera.fov = CONTROLLER_CONSTANTS.FOV;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();

    const canActFree = () =>
      !this.vault.isVaulting &&
      !this.ladder.isClimbing &&
      !this.stun.isStunned &&
      !this.locker.isAnimating() &&
      !this.cabinet.isAnimating() &&
      !this.bed.isAnimating();

    this.input = new ControllerInputHandler(domElement, {
      canToggleCrouch: () =>
        !this.vault.isVaulting &&
        !this.ladder.isClimbing &&
        !this.stun.isStunned &&
        this.cabinet.phase === 'none' &&
        this.bed.phase === 'none' &&
        (this.locker.phase === 'none' || this.locker.phase === 'hidden'),
      onToggleCrouch: () => {
        this.state.wantCrouch = !this.state.wantCrouch;
      },
      canInteract: canActFree,
      onInteract: (isEKey) => this.handleInteract(isEKey),
      canLook: canActFree,
      onLookDelta: (dx, dy) => this.applyLookDelta(dx, dy),
    });

    this.syncCamera();
  }

  private handleInteract(isEKey: boolean): void {
    if (this.locker.phase === 'hidden') {
      this.locker.tryExit(this.state);
      return;
    }
    if (this.cabinet.phase === 'hidden') {
      this.cabinet.tryExit(this.state);
      return;
    }
    if (this.bed.phase === 'hidden') {
      this.bed.tryExit(this.state);
      return;
    }
    if (isEKey && this.door.tryToggle(this.camera, this.raycaster, this.doors, this.state)) return;
    if (!this.state.isCrouchBlocked) {
      if (this.vault.tryStart(this.camera, this.raycaster, this.state, this.vaultWalls)) return;
      if (this.ladder.tryStart(this.camera, this.raycaster, this.state, this.ladders)) return;
      if (this.locker.tryEnter(this.camera, this.raycaster, this.state, this.lockers)) return;
    }
    if (this.cabinet.tryEnter(this.camera, this.raycaster, this.state, this.cabinets)) return;
    this.bed.tryEnter(this.camera, this.raycaster, this.state, this.beds);
  }

  private resetPublicState(): ControllerState {
    const ps = this.publicState;
    ps.isCrouched = false;
    ps.isFalling = false;
    ps.isHardLanding = false;
    ps.isCrouchBlocked = false;
    ps.isPointerLocked = this.input.isPointerLocked;
    ps.canVault = false;
    ps.isVaulting = false;
    ps.canClimb = false;
    ps.isClimbing = false;
    ps.canHide = false;
    ps.isHiding = false;
    ps.isBedHiding = false;
    ps.isLockerAnimating = false;
    ps.isCabinetAnimating = false;
    ps.isBedAnimating = false;
    ps.canDoorOpen = false;
    ps.canDoorClose = false;
    ps.isDoorAnimating = this.door.isAnyAnimating;
    return ps;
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
    if (this.cabinet.phase === 'hidden' && this.cabinet.activeCabinet) {
      this.cabinet.applyHiddenLookDelta(dx, dy, this.state);
      return;
    }
    if (this.bed.phase === 'hidden' && this.bed.activeBed) {
      this.bed.applyHiddenLookDelta(dx, dy, this.state);
      return;
    }
    const s = this.state;
    s.yaw -= dx * CONTROLLER_CONSTANTS.MOUSE_SENS;
    s.pitch = THREE.MathUtils.clamp(
      s.pitch - dy * CONTROLLER_CONSTANTS.MOUSE_SENS,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    s.turnRollTarget = THREE.MathUtils.clamp(s.turnRollTarget - dx * 0.00022, -0.026, 0.026);
  }

  private syncCamera(): void {
    if (this.locker.isAnimating()) {
      this.locker.syncAnimatingCamera(this.camera, this.state);
      return;
    }
    if (this.cabinet.isAnimating()) {
      this.cabinet.syncAnimatingCamera(this.camera, this.state);
      return;
    }
    if (this.bed.isAnimating()) {
      this.bed.syncAnimatingCamera(this.camera, this.state);
      return;
    }
    if (this.vault.isVaulting) {
      this.vault.syncCamera(this.camera, this.state);
      return;
    }
    if (this.ladder.isClimbing) {
      this.ladder.syncCamera(this.camera, this.state);
      return;
    }
    if (this.stun.isStunned) {
      this.stun.syncCamera(this.camera, this.state);
      return;
    }
    const s = this.state;
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);
    syncCameraPose(
      this.camera,
      s.posX + rightX * s.bobOffsetX,
      s.feetY + s.currentEyeHeight + s.stepSmoothOffset + s.bobOffset + s.landingDip,
      s.posZ + rightZ * s.bobOffsetX,
      s.pitch + s.bobPitch + s.landingPitch + s.airPitch,
      s.yaw,
      s.bobRoll + s.landingRoll + s.strafeRoll + s.turnRoll,
    );
  }

  private updateCandidates(s: PlayerMotionState): void {
    this.raySync.ready = false;

    const vaultHit = this.vault.findCandidate(this.camera, this.raycaster, s, this.vaultWalls, this.raySync);
    this.vault.activeCandidate = vaultHit;
    if (vaultHit) {
      this.door.activeCandidate = null;
      this.ladder.activeCandidate = null;
      this.locker.activeCandidate = null;
      this.cabinet.activeCandidate = null;
      this.bed.activeCandidate = null;
      return;
    }

    const doorHit = this.door.findCandidate(this.camera, this.raycaster, this.doors, this.raySync);
    this.door.activeCandidate = doorHit;
    if (doorHit) {
      this.ladder.activeCandidate = null;
      this.locker.activeCandidate = null;
      this.cabinet.activeCandidate = null;
      this.bed.activeCandidate = null;
      return;
    }

    const ladderHit = this.ladder.findCandidate(this.camera, this.raycaster, s, this.ladders, this.raySync);
    this.ladder.activeCandidate = ladderHit;
    if (ladderHit) {
      this.locker.activeCandidate = null;
      this.cabinet.activeCandidate = null;
      this.bed.activeCandidate = null;
      return;
    }

    const lockerHit = this.locker.findCandidate(this.camera, this.raycaster, s, this.lockers, this.raySync);
    this.locker.activeCandidate = lockerHit;
    if (lockerHit) {
      this.cabinet.activeCandidate = null;
      this.bed.activeCandidate = null;
      return;
    }

    const cabinetHit = this.cabinet.findCandidate(this.camera, this.raycaster, s, this.cabinets, this.raySync);
    this.cabinet.activeCandidate = cabinetHit;
    if (cabinetHit) {
      this.bed.activeCandidate = null;
      return;
    }

    this.bed.activeCandidate = this.bed.findCandidate(this.camera, this.raycaster, s, this.beds, this.raySync);
  }

  public update(rawDelta: number): ControllerState {
    const dt = Number.isFinite(rawDelta) ? Math.min(Math.max(rawDelta, 0), 0.05) : 0;
    const s = this.state;

    this.door.update(dt, this.doors, s);

    if (this.locker.isAnimating()) {
      const entering = this.locker.phase === 'entering';
      if (entering) this.locker.updateEnter(dt, this.camera, s);
      else this.locker.updateExit(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isHiding = entering;
      ps.isLockerAnimating = true;
      return ps;
    }

    if (this.locker.phase === 'hidden') {
      this.locker.updateHidden(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = s.wantCrouch;
      ps.isHiding = true;
      return ps;
    }

    if (this.cabinet.isAnimating()) {
      const entering = this.cabinet.phase === 'entering';
      if (entering) this.cabinet.updateEnter(dt, this.camera, s);
      else this.cabinet.updateExit(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = entering;
      ps.isHiding = entering;
      ps.isCabinetAnimating = true;
      return ps;
    }

    if (this.cabinet.phase === 'hidden') {
      this.cabinet.updateHidden(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = true;
      ps.isHiding = true;
      return ps;
    }

    if (this.bed.isAnimating()) {
      const entering = this.bed.phase === 'entering';
      if (entering) this.bed.updateEnter(dt, this.camera, s);
      else this.bed.updateExit(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = true;
      ps.isHiding = entering;
      ps.isBedAnimating = true;
      return ps;
    }

    if (this.bed.phase === 'hidden') {
      const keys = this.input.keys;
      const bedInX =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      collectNearbyColliders(
        s.posX - 1.6,
        s.posX + 1.6,
        s.posZ - 1.6,
        s.posZ + 1.6,
        this.colliders,
        this.nearbyColliders,
      );
      this.bed.updateHidden(dt, this.camera, s, bedInX, this.nearbyColliders);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = true;
      ps.isHiding = true;
      ps.isBedHiding = true;
      return ps;
    }

    if (this.vault.isVaulting) {
      this.vault.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isVaulting = true;
      return ps;
    }

    if (this.ladder.isClimbing) {
      this.ladder.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isClimbing = true;
      return ps;
    }

    if (this.stun.isStunned) {
      this.stun.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = s.wantCrouch || s.isCrouchBlocked;
      ps.isCrouchBlocked = s.isCrouchBlocked;
      ps.isHardLanding = true;
      return ps;
    }

    const d15 = 1 - Math.exp(-15 * dt);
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
    const maxSpeed = baseMaxSpeed * (1 - 0.35 * Math.min(1, s.landingRecoveryTimer / 0.15));

    const sinYaw = Math.sin(s.yaw);
    const cosYaw = Math.cos(s.yaw);
    const wishVx = (-sinYaw * inZ + cosYaw * inX) * maxSpeed;
    const wishVz = (-cosYaw * inZ - sinYaw * inX) * maxSpeed;

    if (len > 0) {
      const rate = s.isGrounded
        ? CONTROLLER_CONSTANTS.ACCEL_RATE
        : CONTROLLER_CONSTANTS.AIR_ACCEL_RATE;
      steerHorizontal(s, wishVx, wishVz, rate * dt);
    } else if (s.isGrounded) {
      s.velX = 0;
      s.velZ = 0;
    } else {
      const drag = Math.exp(-CONTROLLER_CONSTANTS.AIR_DRAG * dt);
      s.velX *= drag;
      s.velZ *= drag;
    }

    // 3. Substepped movement + step-up + smooth wall slide
    const prevPosX = s.posX;
    const prevPosZ = s.posZ;
    const moveDx = s.velX * dt;
    const moveDz = s.velZ * dt;

    if (activeColliders.length > 0) {
      const moveDist = moveDx !== 0 || moveDz !== 0 ? Math.hypot(moveDx, moveDz) : 0;
      const steps = moveDist > 0.08 ? Math.min(4, Math.ceil(moveDist / 0.08)) : 1;
      const stepDx = moveDx / steps;
      const stepDz = moveDz / steps;
      for (let i = 0; i < steps; i++) {
        s.posX += stepDx;
        s.posZ += stepDz;
        tryStepUp(s, activeColliders);
        resolveHorizontalCollisions(s, activeColliders);
      }
    } else {
      s.posX += moveDx;
      s.posZ += moveDz;
    }

    this.door.resolveSoftPush(dt, this.doors, s, activeColliders);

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
          applyLandingImpact(s, impactVelY, true);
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
        applyLandingImpact(s, preLandVelY, false);
      }
    }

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
    s.idleBreathPhase += dt * 1.65;

    if (horizSpeed > 0.12 && s.isGrounded) {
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
      const d20 = 1 - Math.exp(-20 * dt);
      const breathAmp = s.isGrounded ? (effectiveCrouch ? 0.0018 : 0.003) : 0;
      const idleVert = Math.sin(s.idleBreathPhase) * breathAmp;
      const idlePitch = Math.cos(s.idleBreathPhase - 0.4) * (breathAmp * 0.42);
      s.bobOffset += (idleVert - s.bobOffset) * d18;
      s.bobOffsetX += -s.bobOffsetX * d20;
      s.bobRoll += -s.bobRoll * d20;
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
    applyCameraFov(this.camera, s, s.currentFov + (targetFov - s.currentFov) * d18);

    this.syncCamera();
    this.updateCandidates(s);

    const doorCandidate = this.door.activeCandidate;
    const ps = this.resetPublicState();
    ps.isCrouched = effectiveCrouch;
    ps.isCrouchBlocked = s.isCrouchBlocked;
    ps.canVault = this.vault.activeCandidate !== null;
    ps.canHide =
      this.locker.activeCandidate !== null ||
      this.cabinet.activeCandidate !== null ||
      this.bed.activeCandidate !== null;
    ps.isFalling =
      !s.isGrounded &&
      s.velY < -CONTROLLER_CONSTANTS.FALL_POSTURE_MIN_SPEED &&
      s.fallPeakY - s.feetY > CONTROLLER_CONSTANTS.FALL_POSTURE_MIN_DROP;
    ps.canClimb = this.ladder.activeCandidate !== null;
    ps.canDoorOpen = doorCandidate !== null && !doorCandidate.isOpen;
    ps.canDoorClose = doorCandidate !== null && doorCandidate.isOpen;
    return ps;
  }
}
