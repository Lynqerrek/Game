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
import { setCabinetDoorAngles } from './cabinetFrames';
import { ChestHandler } from './chest';
import { collectNearbyColliders, resolveHorizontalCollisions } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { ControllerInputHandler } from './input';
import { LadderHandler } from './ladder';
import { stepFreeLocomotion } from './locomotion';
import { LockerHandler } from './locker';
import { RaySyncState } from './math';
import {
  applyLookModifiersPatch,
  applyMovementModifiersPatch,
  createDefaultLookModifiers,
  createDefaultMovementModifiers,
  type LookModifiers,
  type MovementModifiers,
} from './modOverrides';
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
  private readonly runtimeCheats: {
    noclip: boolean;
    speedHack: number;
    noFallStun: boolean;
  };
  private readonly moveMods: MovementModifiers = createDefaultMovementModifiers();
  private readonly lookMods: LookModifiers = createDefaultLookModifiers();
  private airJumpsUsed = 0;
  private jumpKeyWasDown = false;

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
    this.runtimeCheats = {
      noclip: this.config.cheats.noclip,
      speedHack: this.config.cheats.speedHack,
      noFallStun: this.config.cheats.noFallStun,
    };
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
          this.moveMods.allowCrouch &&
          this.moveMods.forceCrouch === null &&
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
          const prevDoorRev = sys.door.revision;
          const prevHasHeld = sys.pickup.heldItem !== null;
          routeInteractTrigger(trigger, this.camera, this.raycaster, this.state, sys, refs);
          if (
            trigger === 'space' &&
            this.moveMods.jumpEnabled &&
            this.moveMods.jumpKey === 'Space' &&
            !this.moveMods.frozen &&
            !isAnyScriptedActionAnimating(sys) &&
            !isInsideAnyHidingSpot(sys) &&
            sys.door.revision === prevDoorRev &&
            (sys.pickup.heldItem !== null) === prevHasHeld
          ) {
            this.jump();
          }
        },
        canLook: () => !sys.stun.isStunned && !this.lookMods.lockLook,
        onLookDelta: (dx, dy) => routeLookDelta(dx, dy, this.state, sys, this.lookMods),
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

  public setCheats(patch: {
    noclip?: boolean;
    speedHack?: number;
    noFallStun?: boolean;
  }): void {
    if (patch.noclip !== undefined) {
      this.runtimeCheats.noclip = Boolean(patch.noclip);
      if (this.runtimeCheats.noclip) {
        this.systems.stun.reset();
      }
    }
    if (patch.speedHack !== undefined && Number.isFinite(patch.speedHack)) {
      this.runtimeCheats.speedHack = Math.max(0.1, Math.min(10, patch.speedHack));
    }
    if (patch.noFallStun !== undefined) {
      this.runtimeCheats.noFallStun = Boolean(patch.noFallStun);
      if (this.runtimeCheats.noFallStun) {
        this.systems.stun.reset();
        this.state.fallPeakY = this.state.feetY;
      }
    }
  }

  public getCheats(): Readonly<{ noclip: boolean; speedHack: number; noFallStun: boolean }> {
    return this.runtimeCheats;
  }

  public getMovementModifiers(): Readonly<MovementModifiers> {
    return { ...this.moveMods };
  }

  public setMovementModifiers(patch: Partial<MovementModifiers>): void {
    applyMovementModifiersPatch(this.moveMods, patch);
    if (patch.forceCrouch === true) {
      this.state.wantCrouch = true;
    } else if (patch.forceCrouch === false) {
      this.state.wantCrouch = false;
    }
  }

  public resetMovementModifiers(): void {
    Object.assign(this.moveMods, createDefaultMovementModifiers());
    this.airJumpsUsed = 0;
  }

  public getLookModifiers(): Readonly<LookModifiers> {
    return { ...this.lookMods };
  }

  public setLookModifiers(patch: Partial<LookModifiers>): void {
    applyLookModifiersPatch(this.lookMods, patch);
  }

  public resetLookModifiers(): void {
    Object.assign(this.lookMods, createDefaultLookModifiers());
  }

  public getLookAngles(): { yaw: number; pitch: number } {
    return { yaw: this.state.yaw, pitch: this.state.pitch };
  }

  public setLookAngles(yaw?: number, pitch?: number): void {
    const maxPitch = this.lookMods.maxPitchRad ?? CONTROLLER_CONSTANTS.MAX_PITCH;
    if (typeof yaw === 'number' && Number.isFinite(yaw)) {
      this.state.yaw = yaw;
    }
    if (typeof pitch === 'number' && Number.isFinite(pitch)) {
      this.state.pitch = THREE.MathUtils.clamp(pitch, -maxPitch, maxPitch);
    }
    routeCameraSync(this.camera, this.state, this.systems);
  }

  public setVelocity(vx?: number, vy?: number, vz?: number): void {
    if (typeof vx === 'number' && Number.isFinite(vx)) this.state.velX = vx;
    if (typeof vy === 'number' && Number.isFinite(vy)) {
      this.state.velY = Math.max(CONTROLLER_CONSTANTS.TERMINAL_FALL_SPEED, Math.min(40, vy));
      if (vy > 0) this.state.isGrounded = false;
    }
    if (typeof vz === 'number' && Number.isFinite(vz)) this.state.velZ = vz;
  }

  public addVelocity(dvx: number, dvy: number, dvz: number): void {
    if (Number.isFinite(dvx)) this.state.velX += dvx;
    if (Number.isFinite(dvy)) {
      this.state.velY = Math.max(
        CONTROLLER_CONSTANTS.TERMINAL_FALL_SPEED,
        Math.min(40, this.state.velY + dvy),
      );
      if (dvy > 0) this.state.isGrounded = false;
    }
    if (Number.isFinite(dvz)) this.state.velZ += dvz;
  }

  public isGrounded(): boolean {
    return this.state.isGrounded;
  }

  public getHeldKeys(): ReadonlySet<string> {
    return this.input.keys;
  }

  public jump(strength?: number): boolean {
    if (
      this.moveMods.frozen ||
      isAnyScriptedActionAnimating(this.systems) ||
      isInsideAnyHidingSpot(this.systems)
    ) {
      return false;
    }
    const power =
      typeof strength === 'number' && Number.isFinite(strength)
        ? Math.max(0, Math.min(40, strength))
        : this.moveMods.jumpStrength;
    if (this.state.isGrounded) {
      this.state.velY = power;
      this.state.isGrounded = false;
      this.state.fallPeakY = this.state.feetY;
      this.airJumpsUsed = 0;
      return true;
    }
    if (this.moveMods.airJumpEnabled && this.airJumpsUsed < this.moveMods.maxAirJumps) {
      this.state.velY = power;
      this.state.fallPeakY = this.state.feetY;
      this.airJumpsUsed++;
      return true;
    }
    return false;
  }

  public setForceCrouch(crouch: boolean | null): void {
    this.moveMods.forceCrouch = crouch;
    if (crouch === true) this.state.wantCrouch = true;
    else if (crouch === false) this.state.wantCrouch = false;
  }

  public setMovementFrozen(frozen: boolean): void {
    this.moveMods.frozen = Boolean(frozen);
    if (frozen) {
      this.state.velX = 0;
      this.state.velY = 0;
      this.state.velZ = 0;
    }
  }

  public teleportTo(x: number, y: number, z: number, yaw?: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const sys = this.systems;
    // Release any active hiding spot safely
    if (sys.locker.phase !== 'none') {
      if (sys.locker.activeLocker) sys.locker.activeLocker.doorCollider.disabled = true;
      sys.locker.phase = 'none';
      sys.locker.activeLocker = null;
    }
    if (sys.cabinet.phase !== 'none') {
      if (sys.cabinet.activeCabinet) sys.cabinet.activeCabinet.doorCollider.disabled = true;
      sys.cabinet.phase = 'none';
      sys.cabinet.activeCabinet = null;
    }
    if (sys.chest.phase !== 'none') {
      if (sys.chest.activeChest) sys.chest.activeChest.lidCollider.disabled = true;
      sys.chest.phase = 'none';
      sys.chest.activeChest = null;
    }
    if (sys.bed.phase !== 'none') {
      sys.bed.phase = 'none';
      sys.bed.activeBed = null;
    }
    sys.stun.reset();
    this.state.posX = x;
    this.state.feetY = y;
    this.state.posZ = z;
    if (yaw !== undefined && Number.isFinite(yaw)) this.state.yaw = yaw;
    this.state.velX = 0;
    this.state.velY = 0;
    this.state.velZ = 0;
    this.state.fallPeakY = y;
    this.state.limpTimer = 0;
    this.state.limpYaw = 0;
    routeCameraSync(this.camera, this.state, sys);
  }

  public clearStun(): void {
    this.systems.stun.reset();
    this.state.limpTimer = 0;
    this.state.limpYaw = 0;
  }

  public getHorizontalSpeed(): number {
    return Math.hypot(this.state.velX, this.state.velZ);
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
   * Returns active bed geometry when the player is fully hidden under a bed.
   */
  public getActiveBedInfo(): {
    centerX: number;
    centerZ: number;
    sideX: number;
    sideZ: number;
    frontOffset: number;
    floorY: number;
  } | null {
    const sys = this.systems;
    if (sys.bed.phase !== 'hidden' || !sys.bed.activeBed) return null;
    const b = sys.bed.activeBed;
    return {
      centerX: b.centerX,
      centerZ: b.centerZ,
      sideX: b.sideX,
      sideZ: b.sideZ,
      frontOffset: b.frontOffset,
      floorY: b.floorY,
    };
  }

  /**
   * Returns the exact standing position right in front of the player's active hiding spot
   * (locker/cabinet/chest door or bed edge) so the AI can visibly stop and stand there.
   */
  public getActiveHideSpotInfo(
    attackerX: number,
    attackerZ: number,
    playerX: number,
    playerZ: number,
    includeAnimating = false,
  ): {
    kind: 'locker' | 'cabinet' | 'chest' | 'bed';
    standX: number;
    standZ: number;
    faceX: number;
    faceZ: number;
    outX: number;
    outZ: number;
    floorY: number;
  } | null {
    const sys = this.systems;
    const matchPhase = (p: string) =>
      p === 'hidden' || (includeAnimating && (p === 'entering' || p === 'exiting'));

    if (matchPhase(sys.locker.phase) && sys.locker.activeLocker) {
      const l = sys.locker.activeLocker;
      const floorBaseY = l.floorY > 0.1 ? l.floorY - 0.04 : 0;
      const standDist = Math.max(0.76, l.frontAnchorDist - 0.22);
      return {
        kind: 'locker',
        standX: l.centerX + l.outX * standDist,
        standZ: l.centerZ + l.outZ * standDist,
        faceX: l.centerX,
        faceZ: l.centerZ,
        outX: l.outX,
        outZ: l.outZ,
        floorY: floorBaseY,
      };
    }
    if (matchPhase(sys.cabinet.phase) && sys.cabinet.activeCabinet) {
      const c = sys.cabinet.activeCabinet;
      const floorBaseY = c.floorY > 0.1 ? c.floorY - 0.06 : 0;
      const standDist = Math.max(0.76, c.frontAnchorDist - 0.22);
      return {
        kind: 'cabinet',
        standX: c.centerX + c.outX * standDist,
        standZ: c.centerZ + c.outZ * standDist,
        faceX: c.centerX,
        faceZ: c.centerZ,
        outX: c.outX,
        outZ: c.outZ,
        floorY: floorBaseY,
      };
    }
    if (matchPhase(sys.chest.phase) && sys.chest.activeChest) {
      const c = sys.chest.activeChest;
      const standDist = Math.max(0.72, c.frontAnchorDist + 0.04);
      return {
        kind: 'chest',
        standX: c.centerX + c.outX * standDist,
        standZ: c.centerZ + c.outZ * standDist,
        faceX: c.centerX,
        faceZ: c.centerZ,
        outX: c.outX,
        outZ: c.outZ,
        floorY: c.floorY,
      };
    }
    if (matchPhase(sys.bed.phase) && sys.bed.activeBed) {
      const b = sys.bed.activeBed;
      const toAttackerSide = (attackerX - b.centerX) * b.sideX + (attackerZ - b.centerZ) * b.sideZ;
      const sideSign = toAttackerSide >= 0 ? 1 : -1;
      const bedFwdX = -b.sideZ;
      const bedFwdZ = b.sideX;
      const alongPlayer = (playerX - b.centerX) * bedFwdX + (playerZ - b.centerZ) * bedFwdZ;
      const edgeDist = Math.max(b.frontOffset - 0.04, 0.96);
      const outX = b.sideX * sideSign;
      const outZ = b.sideZ * sideSign;
      return {
        kind: 'bed',
        standX: b.centerX + outX * edgeDist + bedFwdX * alongPlayer,
        standZ: b.centerZ + outZ * edgeDist + bedFwdZ * alongPlayer,
        faceX: playerX,
        faceZ: playerZ,
        outX,
        outZ,
        floorY: b.floorY,
      };
    }
    return null;
  }

  /**
   * Releases an active hiding spot (hidden, entering, OR exiting) so WorldRenderer can
   * smoothly animate the lid/door opening and physically pull the player out BEFORE
   * transitioning into the attack swing.
   */
  public beginPullOutFromHiding(
    attackerX: number,
    attackerZ: number,
  ): {
    kind: 'locker' | 'cabinet' | 'chest' | 'bed';
    centerX: number;
    centerZ: number;
    outX: number;
    outZ: number;
    floorY: number;
    startCamX: number;
    startCamY: number;
    startCamZ: number;
    endX: number;
    endY: number;
    endZ: number;
    peakY: number;
    attackerTargetX: number;
    attackerTargetZ: number;
    startDoorAngle: number;
    targetDoorAngle: number;
    startDoorRightDeg: number;
    locker: HidingLocker | null;
    cabinet: HidingCabinet | null;
    chest: HidingChest | null;
    bed: HidingBed | null;
  } | null {
    const sys = this.systems;
    const s = this.state;
    const startCamX = this.camera.position.x;
    const startCamY = this.camera.position.y;
    const startCamZ = this.camera.position.z;

    if (sys.locker.phase !== 'none' && sys.locker.activeLocker) {
      const l = sys.locker.activeLocker;
      const floorBaseY = l.floorY > 0.1 ? l.floorY - 0.04 : 0;
      const startDoorAngle = l.doorPivot.rotation.y;
      l.doorCollider.disabled = true;
      sys.locker.phase = 'none';
      sys.locker.activeLocker = null;
      const endX = l.centerX + l.outX * (l.frontAnchorDist - 0.06);
      const endZ = l.centerZ + l.outZ * (l.frontAnchorDist - 0.06);
      const endY = floorBaseY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.posX = endX;
      s.posZ = endZ;
      s.feetY = floorBaseY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.yaw = l.outYaw;
      s.pitch = 0;
      return {
        kind: 'locker',
        centerX: l.centerX,
        centerZ: l.centerZ,
        outX: l.outX,
        outZ: l.outZ,
        floorY: floorBaseY,
        startCamX,
        startCamY,
        startCamZ,
        endX,
        endY,
        endZ,
        peakY: Math.max(startCamY, endY) + 0.04,
        attackerTargetX: endX + l.outX * 0.96,
        attackerTargetZ: endZ + l.outZ * 0.96,
        startDoorAngle,
        targetDoorAngle: -1.82,
        startDoorRightDeg: 0,
        locker: l,
        cabinet: null,
        chest: null,
        bed: null,
      };
    }

    if (sys.cabinet.phase !== 'none' && sys.cabinet.activeCabinet) {
      const c = sys.cabinet.activeCabinet;
      const floorBaseY = c.floorY > 0.1 ? c.floorY - 0.06 : 0;
      const startLeftDeg = Math.abs(THREE.MathUtils.radToDeg(c.leftDoorPivot.rotation.y));
      const startRightDeg = c.rightDoorPivot ? Math.abs(THREE.MathUtils.radToDeg(c.rightDoorPivot.rotation.y)) : 0;
      c.doorCollider.disabled = true;
      sys.cabinet.phase = 'none';
      sys.cabinet.activeCabinet = null;
      const endX = c.centerX + c.outX * (c.frontAnchorDist - 0.02);
      const endZ = c.centerZ + c.outZ * (c.frontAnchorDist - 0.02);
      const endY = floorBaseY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.posX = endX;
      s.posZ = endZ;
      s.feetY = floorBaseY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.yaw = c.outYaw;
      s.pitch = 0.08;
      return {
        kind: 'cabinet',
        centerX: c.centerX,
        centerZ: c.centerZ,
        outX: c.outX,
        outZ: c.outZ,
        floorY: floorBaseY,
        startCamX,
        startCamY,
        startCamZ,
        endX,
        endY,
        endZ,
        peakY: Math.max(startCamY, endY) + 0.06,
        attackerTargetX: endX + c.outX * 0.96,
        attackerTargetZ: endZ + c.outZ * 0.96,
        startDoorAngle: Math.abs(startLeftDeg),
        targetDoorAngle: 104,
        startDoorRightDeg: startRightDeg,
        locker: null,
        cabinet: c,
        chest: null,
        bed: null,
      };
    }

    if (sys.chest.phase !== 'none' && sys.chest.activeChest) {
      const c = sys.chest.activeChest;
      const startLidAngle = c.lidPivot.rotation.x;
      c.lidCollider.disabled = true;
      sys.chest.phase = 'none';
      sys.chest.activeChest = null;
      const endX = c.centerX + c.outX * c.frontAnchorDist;
      const endZ = c.centerZ + c.outZ * c.frontAnchorDist;
      const endY = c.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      const rimPeakY = Math.max(startCamY, endY, c.floorY + c.boxTopY + 0.68);
      s.posX = endX;
      s.posZ = endZ;
      s.feetY = c.floorY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.yaw = c.outYaw;
      s.pitch = 0.06;
      return {
        kind: 'chest',
        centerX: c.centerX,
        centerZ: c.centerZ,
        outX: c.outX,
        outZ: c.outZ,
        floorY: c.floorY,
        startCamX,
        startCamY,
        startCamZ,
        endX,
        endY,
        endZ,
        peakY: rimPeakY,
        attackerTargetX: endX + c.outX * 0.98,
        attackerTargetZ: endZ + c.outZ * 0.98,
        startDoorAngle: startLidAngle,
        targetDoorAngle: -1.86,
        startDoorRightDeg: 0,
        locker: null,
        cabinet: null,
        chest: c,
        bed: null,
      };
    }

    if (sys.bed.phase !== 'none' && sys.bed.activeBed) {
      const b = sys.bed.activeBed;
      const toAttackerSide = (attackerX - b.centerX) * b.sideX + (attackerZ - b.centerZ) * b.sideZ;
      const pullSide = toAttackerSide >= 0 ? 1 : -1;
      const outX = b.sideX * pullSide;
      const outZ = b.sideZ * pullSide;
      const endX = b.centerX + outX * b.frontOffset;
      const endZ = b.centerZ + outZ * b.frontOffset;
      const endY = b.floorY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      sys.bed.phase = 'none';
      sys.bed.activeBed = null;
      s.posX = endX;
      s.posZ = endZ;
      s.feetY = b.floorY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.yaw = Math.atan2(-(attackerX - s.posX), -(attackerZ - s.posZ));
      s.pitch = 0.08;
      return {
        kind: 'bed',
        centerX: b.centerX,
        centerZ: b.centerZ,
        outX,
        outZ,
        floorY: b.floorY,
        startCamX,
        startCamY,
        startCamZ,
        endX,
        endY,
        endZ,
        peakY: Math.max(startCamY, endY),
        attackerTargetX: endX + outX * 0.98,
        attackerTargetZ: endZ + outZ * 0.98,
        startDoorAngle: 0,
        targetDoorAngle: 0,
        startDoorRightDeg: 0,
        locker: null,
        cabinet: null,
        chest: null,
        bed: b,
      };
    }

    return null;
  }

  /**
   * Forces the player out of an active hiding spot when the AI saw them hide,
   * swinging the door/lid open and placing the player right in front of the spot.
   */
  public forcePullOutOfHiding(attackerX: number, attackerZ: number): boolean {
    const sys = this.systems;
    const s = this.state;

    if (sys.locker.phase === 'hidden' && sys.locker.activeLocker) {
      const l = sys.locker.activeLocker;
      const floorBaseY = l.floorY > 0.1 ? l.floorY - 0.04 : 0;
      l.doorPivot.rotation.y = -1.78;
      l.doorCollider.disabled = true;
      sys.locker.phase = 'none';
      sys.locker.activeLocker = null;
      s.posX = l.centerX + l.outX * l.frontAnchorDist;
      s.posZ = l.centerZ + l.outZ * l.frontAnchorDist;
      s.feetY = floorBaseY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      s.yaw = l.outYaw;
      s.pitch = 0;
      routeCameraSync(this.camera, s, sys);
      return true;
    }

    if (sys.cabinet.phase === 'hidden' && sys.cabinet.activeCabinet) {
      const c = sys.cabinet.activeCabinet;
      const floorBaseY = c.floorY > 0.1 ? c.floorY - 0.06 : 0;
      setCabinetDoorAngles(c, 102, 102);
      c.doorCollider.disabled = true;
      sys.cabinet.phase = 'none';
      sys.cabinet.activeCabinet = null;
      s.posX = c.centerX + c.outX * c.frontAnchorDist;
      s.posZ = c.centerZ + c.outZ * c.frontAnchorDist;
      s.feetY = floorBaseY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.CABINET_EYE_HEIGHT + 0.16;
      s.yaw = c.outYaw;
      s.pitch = 0.25;
      routeCameraSync(this.camera, s, sys);
      return true;
    }

    if (sys.chest.phase === 'hidden' && sys.chest.activeChest) {
      const c = sys.chest.activeChest;
      c.lidPivot.rotation.x = -1.82;
      c.lidCollider.disabled = true;
      sys.chest.phase = 'none';
      sys.chest.activeChest = null;
      s.posX = c.centerX + c.outX * c.frontAnchorDist;
      s.posZ = c.centerZ + c.outZ * c.frontAnchorDist;
      s.feetY = c.floorY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT - 0.18;
      s.yaw = c.outYaw;
      s.pitch = 0.15;
      routeCameraSync(this.camera, s, sys);
      return true;
    }

    if (sys.bed.phase === 'hidden' && sys.bed.activeBed) {
      const b = sys.bed.activeBed;
      const toAttackerSide = (attackerX - b.centerX) * b.sideX + (attackerZ - b.centerZ) * b.sideZ;
      const pullSide = toAttackerSide >= 0 ? 1 : -1;
      sys.bed.phase = 'none';
      sys.bed.activeBed = null;
      s.posX = b.centerX + b.sideX * (pullSide * b.frontOffset);
      s.posZ = b.centerZ + b.sideZ * (pullSide * b.frontOffset);
      s.feetY = b.floorY;
      s.velX = 0;
      s.velY = 0;
      s.velZ = 0;
      s.wantCrouch = false;
      s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
      s.currentEyeHeight = CONTROLLER_CONSTANTS.BED_EYE_HEIGHT + 0.18;
      s.yaw = Math.atan2(-(attackerX - s.posX), -(attackerZ - s.posZ));
      s.pitch = 0.45;
      routeCameraSync(this.camera, s, sys);
      return true;
    }

    return false;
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

    if (s.isGrounded) this.airJumpsUsed = 0;
    if (this.moveMods.jumpEnabled && !this.moveMods.frozen) {
      const jumpDown = this.input.keys.has(this.moveMods.jumpKey);
      if (this.moveMods.autoBunnyHop && jumpDown && s.isGrounded) {
        this.jump();
      } else if (this.moveMods.jumpKey !== 'Space' && jumpDown && !this.jumpKeyWasDown) {
        this.jump();
      }
      this.jumpKeyWasDown = jumpDown;
    } else {
      this.jumpKeyWasDown = false;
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
      this.runtimeCheats,
      this.moveMods,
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
