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
import {
  ControllerSceneRefs,
  ControllerSystems,
  isAnyScriptedActionAnimating,
  isFullyHiddenInSpot,
  isInsideAnyHidingSpot,
  routeCameraSync,
  routeInteractTrigger,
  routeLookDelta,
  stepActiveScriptedState,
  updateFreeCandidates,
} from './actionRouter';
import { BedHandler } from './bed';
import { CabinetHandler } from './cabinet';
import { ChestHandler } from './chest';
import { collectNearbyColliders, resolveHorizontalCollisions } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { ControllerInputHandler } from './input';
import { LadderHandler } from './ladder';
import { stepFreeLocomotion } from './locomotion';
import { LockerHandler } from './locker';
import { RaySyncState } from './math';
import { PickupHandler } from './pickup';
import type { DropImpactEvent } from './pickupDrop';
import {
  cloneDefaultWorldConfig,
  KeybindingsConfig,
  ResolvedWorldConfig,
} from '../modding/config';
import type { ControllerModHooks, ModRuntimeContext } from '../modding/registry';
import {
  createDefaultControllerState,
  createInitialMotionState,
  PlayerMotionState,
} from './state';
import { StunHandler } from './stun';
import { VaultHandler } from './vault';

export interface ControllerOptions {
  config?: ResolvedWorldConfig;
  createSystems?: (defaults: ControllerSystems) => ControllerSystems;
  hooks?: ControllerModHooks;
  scene?: THREE.Scene;
}

export class StealthController {
  public static readonly FOV = CONTROLLER_CONSTANTS.FOV;

  public readonly camera: THREE.PerspectiveCamera;
  private readonly viewModelCamera: THREE.PerspectiveCamera;
  private readonly tmpLookDir = new THREE.Vector3();

  private readonly colliders: ColliderBox[];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly refs: ControllerSceneRefs;
  private readonly raycaster = new THREE.Raycaster();
  private readonly raySync: RaySyncState = { ready: false };

  private readonly config: ResolvedWorldConfig;
  private readonly hooks?: ControllerModHooks;
  private readonly state: PlayerMotionState;
  private readonly publicState: ControllerState = createDefaultControllerState();
  private readonly systems: ControllerSystems;
  private readonly input: ControllerInputHandler;
  private readonly modContext: ModRuntimeContext;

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
    options: ControllerOptions = {},
  ) {
    this.camera = camera;
    this.viewModelCamera = viewModelCamera;
    this.colliders = colliders;
    this.config = options.config ?? cloneDefaultWorldConfig();
    this.hooks = options.hooks;
    this.state = createInitialMotionState(this.config.spawn);
    this.refs = {
      colliders,
      vaultWalls,
      lockers,
      cabinets,
      beds,
      chests,
      ladders,
      doors,
      pickups,
    };

    const defaultSystems: ControllerSystems = {
      vault: new VaultHandler(),
      stun: new StunHandler(),
      locker: new LockerHandler(),
      cabinet: new CabinetHandler(),
      bed: new BedHandler(),
      chest: new ChestHandler(),
      ladder: new LadderHandler(),
      door: new DoorHandler(),
      pickup: new PickupHandler(),
    };
    this.systems = options.createSystems
      ? options.createSystems(defaultSystems)
      : defaultSystems;

    this.modContext = {
      scene: options.scene,
      camera: this.camera,
      viewModelCamera: this.viewModelCamera,
      state: this.state,
      systems: this.systems,
      refs: this.refs,
      config: this.config,
    };

    this.camera.fov = CONTROLLER_CONSTANTS.FOV;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();

    const sys = this.systems;
    const refs = this.refs;

    this.input = new ControllerInputHandler(
      domElement,
      {
        canToggleCrouch: () =>
          !sys.vault.isVaulting &&
          !sys.ladder.isClimbing &&
          !sys.stun.isStunned &&
          sys.cabinet.phase === 'none' &&
          sys.bed.phase === 'none' &&
          sys.chest.phase === 'none' &&
          (sys.locker.phase === 'none' || sys.locker.phase === 'hidden'),
        onToggleCrouch: () => {
          this.state.wantCrouch = !this.state.wantCrouch;
        },
        canInteract: () => !isAnyScriptedActionAnimating(sys),
        onInteract: (trigger) => {
          if (this.hooks?.onInteract?.(trigger, this.modContext) === true) return;
          routeInteractTrigger(trigger, this.camera, this.raycaster, this.state, sys, refs);
        },
        canLook: () => !sys.stun.isStunned,
        onLookDelta: (dx, dy) => routeLookDelta(dx, dy, this.state, sys),
        canDrop: () => !isAnyScriptedActionAnimating(sys) && !isInsideAnyHidingSpot(sys),
        onDrop: () => {
          sys.pickup.tryDrop(this.state, this.colliders);
        },
      },
      this.config.keybindings,
    );

    sys.pickup.attachToCamera(this.viewModelCamera);
    routeCameraSync(this.camera, this.state, sys);
  }

  public getModContext(): ModRuntimeContext {
    return this.modContext;
  }

  public setKeybindings(bindings: Partial<KeybindingsConfig>): void {
    this.config.keybindings = { ...this.config.keybindings, ...bindings };
    this.input.setKeybindings(bindings);
  }

  public setChased(chased: boolean): void {
    this.state.isChased = chased;
  }

  public isChased(): boolean {
    return this.state.isChased;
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
    ps.hasHeldItem = this.systems.pickup.heldItem !== null;
    ps.canDoorOpen = false;
    ps.canDoorClose = false;
    ps.isDoorAnimating = this.systems.door.isAnyAnimating;
    ps.isSquinting = this.state.wantSquint;
    return ps;
  }

  private finishUpdate(dt: number, ps: ControllerState, isConcealed: boolean): ControllerState {
    this.systems.pickup.updateHeld(dt, this.state, isConcealed);
    this.systems.pickup.updateGlow(dt, this.refs.pickups, isConcealed);
    ps.hasHeldItem = this.systems.pickup.heldItem !== null;
    this.hooks?.onAfterUpdate?.(dt, ps, this.modContext);
    return ps;
  }

  public isViewModelVisible(): boolean {
    return this.systems.pickup.heldItem !== null && this.systems.pickup.heldPivot.visible;
  }

  public isItemDropping(): boolean {
    return this.systems.pickup.hasActiveDrops();
  }

  public getItemRecoveryCount(): number {
    return this.systems.pickup.recoveryCount;
  }

  public getDoorRevision(): number {
    return this.systems.door.revision;
  }

  public drainItemImpactEvents(out: DropImpactEvent[]): number {
    return this.systems.pickup.drainImpactEvents(out);
  }

  public getPlayerPose(): {
    posX: number;
    feetY: number;
    posZ: number;
    isCrouched: boolean;
    isHidden: boolean;
    lookYaw: number;
  } {
    const sys = this.systems;
    const fullyHidden = isFullyHiddenInSpot(sys);
    const hideAnimating =
      sys.locker.isAnimating() ||
      sys.cabinet.isAnimating() ||
      sys.bed.isAnimating() ||
      sys.chest.isAnimating();
    const lookDir = this.camera.getWorldDirection(this.tmpLookDir);
    const lookYaw = Math.atan2(lookDir.x, lookDir.z);

    // During vaulting & ladder climbs, track live animated camera position so the AI
    // can spot the player mid-arc over vault walls and climbing rungs.
    if (sys.vault.isVaulting || sys.ladder.isClimbing) {
      const cam = this.camera.position;
      return {
        posX: cam.x,
        feetY: Math.max(0, cam.y - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT),
        posZ: cam.z,
        isCrouched: false,
        isHidden: false,
        lookYaw,
      };
    }

    // During hiding entry/exit animations, keep the player visible at live camera coordinates
    // until completely settled inside the closed hiding spot.
    if (hideAnimating) {
      const cam = this.camera.position;
      const lowCam = cam.y - this.state.feetY < 0.9;
      return {
        posX: cam.x,
        feetY: this.state.feetY,
        posZ: cam.z,
        isCrouched: this.publicState.isCrouched || lowCam,
        isHidden: false,
        lookYaw,
      };
    }

    return {
      posX: this.state.posX,
      feetY: this.state.feetY,
      posZ: this.state.posZ,
      isCrouched: this.publicState.isCrouched,
      isHidden: fullyHidden,
      lookYaw,
    };
  }

  /**
   * Pushes the player outside a solid dynamic cylinder (e.g. enemy AI) so
   * the player cannot walk through the enemy like a ghost, while respecting walls.
   */
  public resolveExternalCircleCollider(
    cx: number,
    cy: number,
    cz: number,
    otherRadius: number,
    otherHeight: number,
  ): void {
    if (
      !Number.isFinite(cx) ||
      !Number.isFinite(cy) ||
      !Number.isFinite(cz) ||
      !Number.isFinite(otherRadius) ||
      !Number.isFinite(otherHeight) ||
      otherRadius <= 0 ||
      otherHeight <= 0
    ) {
      return;
    }
    const sys = this.systems;
    if (isAnyScriptedActionAnimating(sys) || isInsideAnyHidingSpot(sys)) return;
    if (sys.vault.isVaulting || sys.ladder.isClimbing) return;

    const s = this.state;
    const minY = s.feetY;
    const maxY = s.feetY + s.currentHeight;
    if (cy + otherHeight <= minY || cy >= maxY) return;

    const minDist = CONTROLLER_CONSTANTS.RADIUS + otherRadius;
    const dx = s.posX - cx;
    const dz = s.posZ - cz;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) return;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const push = minDist - dist;
      const nx = dx / dist;
      const nz = dz / dist;
      s.posX += nx * push;
      s.posZ += nz * push;
      const vn = s.velX * nx + s.velZ * nz;
      if (vn < 0) {
        s.velX -= vn * nx;
        s.velZ -= vn * nz;
      }
    } else {
      s.posZ += minDist;
    }

    collectNearbyColliders(
      s.posX - CONTROLLER_CONSTANTS.RADIUS - 0.5,
      s.posX + CONTROLLER_CONSTANTS.RADIUS + 0.5,
      s.posZ - CONTROLLER_CONSTANTS.RADIUS - 0.5,
      s.posZ + CONTROLLER_CONSTANTS.RADIUS + 0.5,
      this.colliders,
      this.nearbyColliders,
    );
    resolveHorizontalCollisions(s, this.nearbyColliders);
    routeCameraSync(this.camera, s, sys);
  }

  public requestPointerLock(): void {
    this.input.requestPointerLock();
  }

  public dispose(): void {
    this.hooks?.onDispose?.(this.modContext);
    this.systems.pickup.dispose();
    this.input.dispose();
  }

  public update(rawDelta: number): ControllerState {
    const dt = Number.isFinite(rawDelta) ? Math.min(Math.max(rawDelta, 0), 0.05) : 0;
    const s = this.state;
    const sys = this.systems;
    const refs = this.refs;

    this.hooks?.onBeforeUpdate?.(dt, this.modContext);

    s.wantSquint = !isAnyScriptedActionAnimating(sys) && this.input.isRightMouseDown;
    if (dt > 0) {
      s.squintAlpha = THREE.MathUtils.damp(
        s.squintAlpha,
        s.wantSquint ? 1 : 0,
        s.wantSquint ? 2.0 : 6.5,
        dt,
      );
      if (s.squintAlpha < 1e-4 && !s.wantSquint) s.squintAlpha = 0;
    }

    sys.door.update(dt, refs.doors, s);
    sys.pickup.updateWorldDrops(dt, this.colliders);
    sys.pickup.verifyRestingPickups(refs.pickups, this.colliders, dt, sys.door.revision);

    const ps = this.resetPublicState();
    if (
      stepActiveScriptedState(
        dt,
        this.camera,
        s,
        this.input.keys,
        this.colliders,
        this.nearbyColliders,
        sys,
        ps,
        this.config.keybindings,
      )
    ) {
      routeCameraSync(this.camera, s, sys);
      return this.finishUpdate(dt, ps, true);
    }

    const effectiveCrouch = stepFreeLocomotion(
      dt,
      s,
      this.camera,
      this.input.keys,
      this.colliders,
      this.nearbyColliders,
      refs.doors,
      sys.door,
      sys.stun,
      this.config.keybindings,
    );

    sys.pickup.recordSafeAnchor(s, this.colliders);
    routeCameraSync(this.camera, s, sys);
    updateFreeCandidates(this.camera, this.raycaster, this.raySync, s, sys, refs);

    const doorCandidate = sys.door.activeCandidate;
    ps.isCrouched = effectiveCrouch;
    ps.isCrouchBlocked = s.isCrouchBlocked;
    ps.canVault = sys.vault.activeCandidate !== null;
    ps.canHide =
      sys.locker.activeCandidate !== null ||
      sys.cabinet.activeCandidate !== null ||
      sys.bed.activeCandidate !== null ||
      sys.chest.activeCandidate !== null;
    ps.isFalling =
      !s.isGrounded &&
      s.velY < -CONTROLLER_CONSTANTS.FALL_POSTURE_MIN_SPEED &&
      s.fallPeakY - s.feetY > CONTROLLER_CONSTANTS.FALL_POSTURE_MIN_DROP;
    ps.canClimb = sys.ladder.activeCandidate !== null;
    ps.canPickup = sys.pickup.activeCandidate !== null;
    ps.canDoorOpen = doorCandidate !== null && !doorCandidate.isOpen;
    ps.canDoorClose = doorCandidate !== null && doorCandidate.isOpen;
    return this.finishUpdate(dt, ps, false);
  }
}
