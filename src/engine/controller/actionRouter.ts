import * as THREE from 'three';
import {
  ClimbLadder,
  ColliderBox,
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
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { InteractTrigger } from './input';
import { LadderHandler } from './ladder';
import { LockerHandler } from './locker';
import { applyCameraZoom, RaySyncState, syncCameraPose } from './math';
import type { LookModifiers } from './modOverrides';
import { PickupHandler } from './pickup';
import { PlayerMotionState } from './state';
import { StunHandler } from './stun';
import { VaultHandler } from './vault';

export { stepActiveScriptedState } from './scriptedStepper';

export interface ControllerSystems {
  vault: VaultHandler;
  stun: StunHandler;
  locker: LockerHandler;
  cabinet: CabinetHandler;
  bed: BedHandler;
  chest: ChestHandler;
  ladder: LadderHandler;
  door: DoorHandler;
  pickup: PickupHandler;
}

export interface ControllerSceneRefs {
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  lockers: HidingLocker[];
  cabinets: HidingCabinet[];
  beds: HidingBed[];
  chests: HidingChest[];
  ladders: ClimbLadder[];
  doors: SceneDoor[];
  pickups: PickupItem[];
}

export function isAnyScriptedActionAnimating(sys: ControllerSystems): boolean {
  return (
    sys.vault.isVaulting ||
    sys.ladder.isClimbing ||
    sys.stun.isStunned ||
    sys.locker.isAnimating() ||
    sys.cabinet.isAnimating() ||
    sys.bed.isAnimating() ||
    sys.chest.isAnimating()
  );
}

export function isInsideAnyHidingSpot(sys: ControllerSystems): boolean {
  return (
    sys.locker.phase !== 'none' ||
    sys.cabinet.phase !== 'none' ||
    sys.bed.phase !== 'none' ||
    sys.chest.phase !== 'none'
  );
}

/**
 * True ONLY once the player has completely settled inside a hiding spot.
 * During 'entering' and 'exiting' animations the player remains visibly detectable.
 */
export function isFullyHiddenInSpot(sys: ControllerSystems): boolean {
  return (
    sys.locker.phase === 'hidden' ||
    sys.cabinet.phase === 'hidden' ||
    sys.bed.phase === 'hidden' ||
    sys.chest.phase === 'hidden'
  );
}

export function routeInteractTrigger(
  trigger: InteractTrigger,
  camera: THREE.PerspectiveCamera,
  raycaster: THREE.Raycaster,
  state: PlayerMotionState,
  sys: ControllerSystems,
  refs: ControllerSceneRefs,
): void {
  const canExitHiding =
    trigger === 'space' || trigger === 'w' || trigger === 'e' || trigger === 'f' || trigger === 'r';
  const canAct = trigger === 'space' || trigger === 'e' || trigger === 'f';

  if (sys.locker.phase === 'hidden') {
    if (canExitHiding) sys.locker.tryExit(state, refs.colliders);
    return;
  }
  if (sys.cabinet.phase === 'hidden') {
    if (canExitHiding) sys.cabinet.tryExit(state, refs.colliders);
    return;
  }
  if (sys.bed.phase === 'hidden') {
    if (canExitHiding) sys.bed.tryExit(state, refs.colliders);
    return;
  }
  if (sys.chest.phase === 'hidden') {
    if (canExitHiding) sys.chest.tryExit(state, refs.colliders);
    return;
  }

  if (trigger === 'r') {
    if (!state.isCrouchBlocked) {
      if (sys.locker.tryEnter(camera, raycaster, state, refs.lockers)) return;
      if (sys.chest.tryEnter(camera, raycaster, state, refs.chests)) return;
    }
    if (sys.cabinet.tryEnter(camera, raycaster, state, refs.cabinets)) return;
    sys.bed.tryEnter(camera, raycaster, state, refs.beds);
    return;
  }

  if (!canAct) return;

  if (sys.pickup.tryInteract(camera, raycaster, refs.pickups)) return;
  if (!state.isCrouchBlocked && sys.vault.tryStart(camera, raycaster, state, refs.vaultWalls)) {
    return;
  }
  if (sys.door.tryToggle(camera, raycaster, refs.doors, state)) return;

  if (!state.isCrouchBlocked) {
    if (sys.ladder.tryStart(camera, raycaster, state, refs.ladders)) return;
    if (sys.locker.tryEnter(camera, raycaster, state, refs.lockers)) return;
    if (sys.chest.tryEnter(camera, raycaster, state, refs.chests)) return;
  }
  if (sys.cabinet.tryEnter(camera, raycaster, state, refs.cabinets)) return;
  sys.bed.tryEnter(camera, raycaster, state, refs.beds);
}

export function routeLookDelta(
  rawDx: number,
  rawDy: number,
  state: PlayerMotionState,
  sys: ControllerSystems,
  lookMods?: LookModifiers,
): void {
  if (!Number.isFinite(rawDx) || !Number.isFinite(rawDy)) return;
  if (lookMods?.lockLook) return;
  const sensScale = lookMods ? lookMods.sensitivityScale : 1;
  const dx = rawDx * (lookMods?.invertX ? -sensScale : sensScale);
  const dy = rawDy * (lookMods?.invertY ? -sensScale : sensScale);

  if (sys.locker.phase === 'hidden' && sys.locker.activeLocker) {
    sys.locker.applyHiddenLookDelta(dx, dy, state);
    return;
  }
  if (sys.cabinet.phase === 'hidden' && sys.cabinet.activeCabinet) {
    sys.cabinet.applyHiddenLookDelta(dx, dy, state);
    return;
  }
  if (sys.bed.phase === 'hidden' && sys.bed.activeBed) {
    sys.bed.applyHiddenLookDelta(dx, dy, state);
    return;
  }
  if (sys.chest.phase === 'hidden' && sys.chest.activeChest) {
    sys.chest.applyHiddenLookDelta(dx, dy, state);
    return;
  }
  if (sys.vault.isVaulting) {
    sys.vault.applyActionLookDelta(dx, dy);
    return;
  }
  if (sys.ladder.isClimbing) {
    sys.ladder.applyActionLookDelta(dx, dy);
    return;
  }
  if (sys.locker.isAnimating()) {
    sys.locker.applyActionLookDelta(dx, dy);
    return;
  }
  if (sys.cabinet.isAnimating()) {
    sys.cabinet.applyActionLookDelta(dx, dy);
    return;
  }
  if (sys.bed.isAnimating()) {
    sys.bed.applyActionLookDelta(dx, dy);
    return;
  }
  if (sys.chest.isAnimating()) {
    sys.chest.applyActionLookDelta(dx, dy);
    return;
  }
  const sens =
    CONTROLLER_CONSTANTS.MOUSE_SENS *
    THREE.MathUtils.lerp(1, CONTROLLER_CONSTANTS.SQUINT_LOOK_SENS_SCALE, state.squintAlpha);
  const maxPitch = lookMods?.maxPitchRad ?? CONTROLLER_CONSTANTS.MAX_PITCH;
  state.yaw -= dx * sens;
  state.pitch = THREE.MathUtils.clamp(
    state.pitch - dy * sens,
    -maxPitch,
    maxPitch,
  );
  const turnRollScale = lookMods ? lookMods.turnRollScale : 1;
  state.turnRollTarget = THREE.MathUtils.clamp(
    state.turnRollTarget - dx * 0.00022 * turnRollScale,
    -0.026 * Math.max(1, turnRollScale),
    0.026 * Math.max(1, turnRollScale),
  );
}

export function routeCameraSync(
  camera: THREE.PerspectiveCamera,
  state: PlayerMotionState,
  sys: ControllerSystems,
): void {
  applyCameraZoom(
    camera,
    THREE.MathUtils.lerp(1, CONTROLLER_CONSTANTS.SQUINT_ZOOM, state.squintAlpha),
  );
  if (sys.locker.isAnimating()) {
    sys.locker.syncAnimatingCamera(camera, state);
    return;
  }
  if (sys.cabinet.isAnimating()) {
    sys.cabinet.syncAnimatingCamera(camera, state);
    return;
  }
  if (sys.bed.isAnimating()) {
    sys.bed.syncAnimatingCamera(camera, state);
    return;
  }
  if (sys.chest.isAnimating()) {
    sys.chest.syncAnimatingCamera(camera, state);
    return;
  }
  if (sys.vault.isVaulting) {
    sys.vault.syncCamera(camera, state);
    return;
  }
  if (sys.ladder.isClimbing) {
    sys.ladder.syncCamera(camera, state);
    return;
  }
  if (sys.stun.isStunned) {
    sys.stun.syncCamera(camera, state);
    return;
  }
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);
  syncCameraPose(
    camera,
    state.posX + rightX * state.bobOffsetX,
    state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip,
    state.posZ + rightZ * state.bobOffsetX,
    state.pitch + state.bobPitch + state.landingPitch + state.airPitch,
    state.yaw + state.limpYaw,
    state.bobRoll + state.landingRoll + state.strafeRoll + state.turnRoll,
  );
}

interface CandidateCache {
  valid: boolean;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  isGrounded: boolean;
  doorRev: number;
  doorAnimating: boolean;
  hasActiveDrops: boolean;
  heldItem: PickupItem | null;
  pickupCount: number;
  pickupCoords: number[];
  pickup: PickupItem | null;
  vault: VaultWall | null;
  door: SceneDoor | null;
  ladder: ClimbLadder | null;
  locker: HidingLocker | null;
  cabinet: HidingCabinet | null;
  bed: HidingBed | null;
  chest: HidingChest | null;
}

const candidateCaches = new WeakMap<RaySyncState, CandidateCache>();

function pickupsMatchCache(pickups: PickupItem[], cache: CandidateCache): boolean {
  const len = pickups.length;
  if (cache.pickupCount !== len) return false;
  const coords = cache.pickupCoords;
  for (let i = 0; i < len; i++) {
    const p = pickups[i];
    const base = i * 4;
    const held = p.isHeld ? 1 : 0;
    if (
      coords[base] !== held ||
      coords[base + 1] !== p.centerX ||
      coords[base + 2] !== p.centerY ||
      coords[base + 3] !== p.centerZ
    ) {
      return false;
    }
  }
  return true;
}

function storePickupsInCache(pickups: PickupItem[], cache: CandidateCache): void {
  const len = pickups.length;
  cache.pickupCount = len;
  const coords = cache.pickupCoords;
  coords.length = len * 4;
  for (let i = 0; i < len; i++) {
    const p = pickups[i];
    const base = i * 4;
    coords[base] = p.isHeld ? 1 : 0;
    coords[base + 1] = p.centerX;
    coords[base + 2] = p.centerY;
    coords[base + 3] = p.centerZ;
  }
}

export function updateFreeCandidates(
  camera: THREE.PerspectiveCamera,
  raycaster: THREE.Raycaster,
  raySync: RaySyncState,
  state: PlayerMotionState,
  sys: ControllerSystems,
  refs: ControllerSceneRefs,
): void {
  const px = camera.position.x;
  const py = camera.position.y;
  const pz = camera.position.z;
  const qx = camera.quaternion.x;
  const qy = camera.quaternion.y;
  const qz = camera.quaternion.z;
  const qw = camera.quaternion.w;
  const doorRev = sys.door.revision;
  const doorAnimating = sys.door.isAnyAnimating;
  const hasActiveDrops = sys.pickup.hasActiveDrops();
  const heldItem = sys.pickup.heldItem;

  let cache = candidateCaches.get(raySync);
  if (
    cache &&
    cache.valid &&
    !doorAnimating &&
    !hasActiveDrops &&
    cache.px === px &&
    cache.py === py &&
    cache.pz === pz &&
    cache.qx === qx &&
    cache.qy === qy &&
    cache.qz === qz &&
    cache.qw === qw &&
    cache.isGrounded === state.isGrounded &&
    cache.doorRev === doorRev &&
    cache.heldItem === heldItem &&
    pickupsMatchCache(refs.pickups, cache)
  ) {
    sys.pickup.activeCandidate = cache.pickup;
    sys.vault.activeCandidate = cache.vault;
    sys.door.activeCandidate = cache.door;
    sys.ladder.activeCandidate = cache.ladder;
    sys.locker.activeCandidate = cache.locker;
    sys.cabinet.activeCandidate = cache.cabinet;
    sys.bed.activeCandidate = cache.bed;
    sys.chest.activeCandidate = cache.chest;
    return;
  }

  raySync.ready = false;
  camera.updateMatrixWorld();
  sys.vault.activeCandidate = null;
  sys.door.activeCandidate = null;
  sys.pickup.activeCandidate = null;
  sys.ladder.activeCandidate = null;
  sys.locker.activeCandidate = null;
  sys.cabinet.activeCandidate = null;
  sys.bed.activeCandidate = null;
  sys.chest.activeCandidate = null;

  if ((sys.pickup.activeCandidate = sys.pickup.findCandidate(camera, raycaster, refs.pickups, raySync))) {
    // matched pickup
  } else if ((sys.vault.activeCandidate = sys.vault.findCandidate(camera, raycaster, state, refs.vaultWalls, raySync))) {
    // matched vault
  } else if ((sys.door.activeCandidate = sys.door.findCandidate(camera, raycaster, refs.doors, raySync))) {
    // matched door
  } else if ((sys.ladder.activeCandidate = sys.ladder.findCandidate(camera, raycaster, state, refs.ladders, raySync))) {
    // matched ladder
  } else if ((sys.locker.activeCandidate = sys.locker.findCandidate(camera, raycaster, state, refs.lockers, raySync))) {
    // matched locker
  } else if ((sys.cabinet.activeCandidate = sys.cabinet.findCandidate(camera, raycaster, state, refs.cabinets, raySync))) {
    // matched cabinet
  } else if ((sys.bed.activeCandidate = sys.bed.findCandidate(camera, raycaster, state, refs.beds, raySync))) {
    // matched bed
  } else {
    sys.chest.activeCandidate = sys.chest.findCandidate(camera, raycaster, state, refs.chests, raySync);
  }

  if (!cache) {
    cache = {
      valid: !doorAnimating && !hasActiveDrops,
      px,
      py,
      pz,
      qx,
      qy,
      qz,
      qw,
      isGrounded: state.isGrounded,
      doorRev,
      doorAnimating,
      hasActiveDrops,
      heldItem,
      pickupCount: 0,
      pickupCoords: [],
      pickup: sys.pickup.activeCandidate,
      vault: sys.vault.activeCandidate,
      door: sys.door.activeCandidate,
      ladder: sys.ladder.activeCandidate,
      locker: sys.locker.activeCandidate,
      cabinet: sys.cabinet.activeCandidate,
      bed: sys.bed.activeCandidate,
      chest: sys.chest.activeCandidate,
    };
    storePickupsInCache(refs.pickups, cache);
    candidateCaches.set(raySync, cache);
  } else {
    cache.valid = !doorAnimating && !hasActiveDrops;
    cache.px = px;
    cache.py = py;
    cache.pz = pz;
    cache.qx = qx;
    cache.qy = qy;
    cache.qz = qz;
    cache.qw = qw;
    cache.isGrounded = state.isGrounded;
    cache.doorRev = doorRev;
    cache.doorAnimating = doorAnimating;
    cache.hasActiveDrops = hasActiveDrops;
    cache.heldItem = heldItem;
    storePickupsInCache(refs.pickups, cache);
    cache.pickup = sys.pickup.activeCandidate;
    cache.vault = sys.vault.activeCandidate;
    cache.door = sys.door.activeCandidate;
    cache.ladder = sys.ladder.activeCandidate;
    cache.locker = sys.locker.activeCandidate;
    cache.cabinet = sys.cabinet.activeCandidate;
    cache.bed = sys.bed.activeCandidate;
    cache.chest = sys.chest.activeCandidate;
  }
}
