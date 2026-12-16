import * as THREE from 'three';
import {
  ClimbLadder,
  ColliderBox,
  ControllerState,
  HidingBed,
  HidingCabinet,
  HidingChest,
  HidingLocker,
  PickupItem,
  SceneDoor,
  VaultWall,
} from '../types';
import { BedHandler } from './bed';
import { CabinetHandler } from './cabinet';
import { ChestHandler } from './chest';
import { collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { ControllerInputHandler, InteractTrigger } from './input';
import { LadderHandler } from './ladder';
import { stepFreeLocomotion } from './locomotion';
import { LockerHandler } from './locker';
import { applyCameraZoom, RaySyncState, syncCameraPose } from './math';
import { PickupHandler } from './pickup';
import {
  createDefaultControllerState,
  createInitialMotionState,
  PlayerMotionState,
} from './state';
import { StunHandler } from './stun';
import { VaultHandler } from './vault';

export class IceScreamController {
  public static readonly FOV = CONTROLLER_CONSTANTS.FOV;

  public readonly camera: THREE.PerspectiveCamera;
  private readonly viewModelCamera: THREE.PerspectiveCamera;

  private readonly colliders: ColliderBox[];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly vaultWalls: VaultWall[];
  private readonly lockers: HidingLocker[];
  private readonly cabinets: HidingCabinet[];
  private readonly beds: HidingBed[];
  private readonly chests: HidingChest[];
  private readonly ladders: ClimbLadder[];
  private readonly doors: SceneDoor[];
  private readonly pickups: PickupItem[];
  private readonly raycaster = new THREE.Raycaster();
  private readonly raySync: RaySyncState = { ready: false };

  private readonly state: PlayerMotionState = createInitialMotionState();
  private readonly publicState: ControllerState = createDefaultControllerState();
  private readonly vault = new VaultHandler();
  private readonly stun = new StunHandler();
  private readonly locker = new LockerHandler();
  private readonly cabinet = new CabinetHandler();
  private readonly bed = new BedHandler();
  private readonly chest = new ChestHandler();
  private readonly ladder = new LadderHandler();
  private readonly door = new DoorHandler();
  private readonly pickup = new PickupHandler();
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
    chests: HidingChest[] = [],
    pickups: PickupItem[] = [],
    viewModelCamera: THREE.PerspectiveCamera = camera,
  ) {
    this.camera = camera;
    this.viewModelCamera = viewModelCamera;
    this.colliders = colliders;
    this.vaultWalls = vaultWalls;
    this.lockers = lockers;
    this.cabinets = cabinets;
    this.beds = beds;
    this.chests = chests;
    this.ladders = ladders;
    this.doors = doors;
    this.pickups = pickups;

    this.camera.fov = CONTROLLER_CONSTANTS.FOV;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();

    const canActFree = () =>
      !this.vault.isVaulting &&
      !this.ladder.isClimbing &&
      !this.stun.isStunned &&
      !this.locker.isAnimating() &&
      !this.cabinet.isAnimating() &&
      !this.bed.isAnimating() &&
      !this.chest.isAnimating();

    this.input = new ControllerInputHandler(domElement, {
      canToggleCrouch: () =>
        !this.vault.isVaulting &&
        !this.ladder.isClimbing &&
        !this.stun.isStunned &&
        this.cabinet.phase === 'none' &&
        this.bed.phase === 'none' &&
        this.chest.phase === 'none' &&
        (this.locker.phase === 'none' || this.locker.phase === 'hidden'),
      onToggleCrouch: () => {
        this.state.wantCrouch = !this.state.wantCrouch;
      },
      canInteract: canActFree,
      onInteract: (trigger) => this.handleInteract(trigger),
      canLook: () => !this.stun.isStunned,
      onLookDelta: (dx, dy) => this.applyLookDelta(dx, dy),
      canDrop: () =>
        canActFree() &&
        this.locker.phase === 'none' &&
        this.cabinet.phase === 'none' &&
        this.bed.phase === 'none' &&
        this.chest.phase === 'none',
      onDrop: () => {
        this.pickup.tryDrop(this.state, this.colliders);
      },
    });

    this.pickup.attachToCamera(this.viewModelCamera);
    this.syncCamera();
  }

  // Note: E / F / Space handle all actions; W also exits hiding spots.
  private handleInteract(trigger: InteractTrigger): void {
    const canExitHiding =
      trigger === 'space' || trigger === 'w' || trigger === 'e' || trigger === 'f';
    const canVault = trigger === 'space' || trigger === 'e' || trigger === 'f';
    const canDoor = trigger === 'space' || trigger === 'e' || trigger === 'f';
    const canPickup = trigger === 'space' || trigger === 'e' || trigger === 'f';
    const canHideOrLadder = trigger === 'space' || trigger === 'e' || trigger === 'f';

    if (this.locker.phase === 'hidden') {
      if (canExitHiding) this.locker.tryExit(this.state);
      return;
    }
    if (this.cabinet.phase === 'hidden') {
      if (canExitHiding) this.cabinet.tryExit(this.state);
      return;
    }
    if (this.bed.phase === 'hidden') {
      if (canExitHiding) this.bed.tryExit(this.state);
      return;
    }
    if (this.chest.phase === 'hidden') {
      if (canExitHiding) this.chest.tryExit(this.state);
      return;
    }

    if (canPickup && this.pickup.tryInteract(this.camera, this.raycaster, this.pickups)) {
      return;
    }
    if (canVault && !this.state.isCrouchBlocked) {
      if (this.vault.tryStart(this.camera, this.raycaster, this.state, this.vaultWalls)) return;
    }
    if (canDoor && this.door.tryToggle(this.camera, this.raycaster, this.doors, this.state)) {
      return;
    }
    if (!canHideOrLadder) return;

    if (!this.state.isCrouchBlocked) {
      if (this.ladder.tryStart(this.camera, this.raycaster, this.state, this.ladders)) return;
      if (this.locker.tryEnter(this.camera, this.raycaster, this.state, this.lockers)) return;
      if (this.chest.tryEnter(this.camera, this.raycaster, this.state, this.chests)) return;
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
    ps.isChestHiding = false;
    ps.isLockerAnimating = false;
    ps.isCabinetAnimating = false;
    ps.isBedAnimating = false;
    ps.isChestAnimating = false;
    ps.canPickup = false;
    ps.hasHeldItem = this.pickup.heldItem !== null;
    ps.canDoorOpen = false;
    ps.canDoorClose = false;
    ps.isDoorAnimating = this.door.isAnyAnimating;
    ps.isSquinting = this.state.wantSquint;
    return ps;
  }

  private finishUpdate(dt: number, ps: ControllerState, isConcealed: boolean): ControllerState {
    this.pickup.updateHeld(dt, this.state, isConcealed);
    ps.hasHeldItem = this.pickup.heldItem !== null;
    return ps;
  }

  public isViewModelVisible(): boolean {
    return this.pickup.heldItem !== null && this.pickup.heldPivot.visible;
  }

  public isItemDropping(): boolean {
    return this.pickup.hasActiveDrops();
  }

  public getItemRecoveryCount(): number {
    return this.pickup.recoveryCount;
  }

  public requestPointerLock(): void {
    this.input.requestPointerLock();
  }

  public dispose(): void {
    this.pickup.dispose();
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
    if (this.chest.phase === 'hidden' && this.chest.activeChest) {
      this.chest.applyHiddenLookDelta(dx, dy, this.state);
      return;
    }
    if (this.vault.isVaulting) {
      this.vault.applyActionLookDelta(dx, dy);
      return;
    }
    if (this.ladder.isClimbing) {
      this.ladder.applyActionLookDelta(dx, dy);
      return;
    }
    if (this.locker.isAnimating()) {
      this.locker.applyActionLookDelta(dx, dy);
      return;
    }
    if (this.cabinet.isAnimating()) {
      this.cabinet.applyActionLookDelta(dx, dy);
      return;
    }
    if (this.bed.isAnimating()) {
      this.bed.applyActionLookDelta(dx, dy);
      return;
    }
    if (this.chest.isAnimating()) {
      this.chest.applyActionLookDelta(dx, dy);
      return;
    }
    const s = this.state;
    const sens =
      CONTROLLER_CONSTANTS.MOUSE_SENS *
      THREE.MathUtils.lerp(1, CONTROLLER_CONSTANTS.SQUINT_LOOK_SENS_SCALE, s.squintAlpha);
    s.yaw -= dx * sens;
    s.pitch = THREE.MathUtils.clamp(
      s.pitch - dy * sens,
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    s.turnRollTarget = THREE.MathUtils.clamp(s.turnRollTarget - dx * 0.00022, -0.026, 0.026);
  }

  private syncCamera(): void {
    applyCameraZoom(
      this.camera,
      THREE.MathUtils.lerp(1, CONTROLLER_CONSTANTS.SQUINT_ZOOM, this.state.squintAlpha),
    );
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
    if (this.chest.isAnimating()) {
      this.chest.syncAnimatingCamera(this.camera, this.state);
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
      s.yaw + s.limpYaw,
      s.bobRoll + s.landingRoll + s.strafeRoll + s.turnRoll,
    );
  }

  private updateCandidates(s: PlayerMotionState): void {
    this.raySync.ready = false;
    this.vault.activeCandidate = null;
    this.door.activeCandidate = null;
    this.pickup.activeCandidate = null;
    this.ladder.activeCandidate = null;
    this.locker.activeCandidate = null;
    this.cabinet.activeCandidate = null;
    this.bed.activeCandidate = null;
    this.chest.activeCandidate = null;

    if ((this.pickup.activeCandidate = this.pickup.findCandidate(this.camera, this.raycaster, this.pickups, this.raySync))) return;
    if ((this.vault.activeCandidate = this.vault.findCandidate(this.camera, this.raycaster, s, this.vaultWalls, this.raySync))) return;
    if ((this.door.activeCandidate = this.door.findCandidate(this.camera, this.raycaster, this.doors, this.raySync))) return;
    if ((this.ladder.activeCandidate = this.ladder.findCandidate(this.camera, this.raycaster, s, this.ladders, this.raySync))) return;
    if ((this.locker.activeCandidate = this.locker.findCandidate(this.camera, this.raycaster, s, this.lockers, this.raySync))) return;
    if ((this.cabinet.activeCandidate = this.cabinet.findCandidate(this.camera, this.raycaster, s, this.cabinets, this.raySync))) return;
    if ((this.bed.activeCandidate = this.bed.findCandidate(this.camera, this.raycaster, s, this.beds, this.raySync))) return;
    this.chest.activeCandidate = this.chest.findCandidate(this.camera, this.raycaster, s, this.chests, this.raySync);
  }

  public update(rawDelta: number): ControllerState {
    const dt = Number.isFinite(rawDelta) ? Math.min(Math.max(rawDelta, 0), 0.05) : 0;
    const s = this.state;

    const allowSquint =
      !this.stun.isStunned &&
      !this.vault.isVaulting &&
      !this.ladder.isClimbing &&
      !this.locker.isAnimating() &&
      !this.cabinet.isAnimating() &&
      !this.bed.isAnimating() &&
      !this.chest.isAnimating();
    s.wantSquint = allowSquint && this.input.isRightMouseDown;
    if (dt > 0) {
      s.squintAlpha = THREE.MathUtils.damp(
        s.squintAlpha,
        s.wantSquint ? 1 : 0,
        s.wantSquint ? 2.0 : 6.5,
        dt,
      );
      if (s.squintAlpha < 1e-4 && !s.wantSquint) s.squintAlpha = 0;
    }

    this.door.update(dt, this.doors, s);
    this.pickup.updateWorldDrops(dt, this.colliders);
    this.pickup.verifyRestingPickups(this.pickups, this.colliders);

    if (this.locker.isAnimating()) {
      const entering = this.locker.phase === 'entering';
      if (entering) this.locker.updateEnter(dt, this.camera, s);
      else this.locker.updateExit(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isHiding = entering;
      ps.isLockerAnimating = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.locker.phase === 'hidden') {
      this.locker.updateHidden(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = s.wantCrouch;
      ps.isHiding = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.cabinet.isAnimating()) {
      const entering = this.cabinet.phase === 'entering';
      if (entering) this.cabinet.updateEnter(dt, this.camera, s);
      else this.cabinet.updateExit(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = entering || this.cabinet.isExitCrouched();
      ps.isHiding = entering;
      ps.isCabinetAnimating = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.cabinet.phase === 'hidden') {
      this.cabinet.updateHidden(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = true;
      ps.isHiding = true;
      return this.finishUpdate(dt, ps, true);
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
      return this.finishUpdate(dt, ps, true);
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
      return this.finishUpdate(dt, ps, true);
    }

    if (this.chest.isAnimating()) {
      const entering = this.chest.phase === 'entering';
      if (entering) this.chest.updateEnter(dt, this.camera, s);
      else this.chest.updateExit(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = entering ? this.chest.isEnterLow() : this.chest.isExitLow();
      ps.isHiding = entering;
      ps.isChestAnimating = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.chest.phase === 'hidden') {
      this.chest.updateHidden(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = true;
      ps.isHiding = true;
      ps.isChestHiding = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.vault.isVaulting) {
      this.vault.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isVaulting = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.ladder.isClimbing) {
      this.ladder.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isClimbing = true;
      return this.finishUpdate(dt, ps, true);
    }

    if (this.stun.isStunned) {
      this.stun.update(dt, this.camera, s);
      this.syncCamera();
      const ps = this.resetPublicState();
      ps.isCrouched = s.wantCrouch || s.isCrouchBlocked;
      ps.isCrouchBlocked = s.isCrouchBlocked;
      ps.isHardLanding = true;
      return this.finishUpdate(dt, ps, true);
    }

    const effectiveCrouch = stepFreeLocomotion(
      dt,
      s,
      this.camera,
      this.input.keys,
      this.colliders,
      this.nearbyColliders,
      this.doors,
      this.door,
      this.stun,
    );

    this.pickup.recordSafeAnchor(s, this.colliders);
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
      this.bed.activeCandidate !== null ||
      this.chest.activeCandidate !== null;
    ps.isFalling =
      !s.isGrounded &&
      s.velY < -CONTROLLER_CONSTANTS.FALL_POSTURE_MIN_SPEED &&
      s.fallPeakY - s.feetY > CONTROLLER_CONSTANTS.FALL_POSTURE_MIN_DROP;
    ps.canClimb = this.ladder.activeCandidate !== null;
    ps.canPickup = this.pickup.activeCandidate !== null;
    ps.canDoorOpen = doorCandidate !== null && !doorCandidate.isOpen;
    ps.canDoorClose = doorCandidate !== null && doorCandidate.isOpen;
    return this.finishUpdate(dt, ps, false);
  }
}
