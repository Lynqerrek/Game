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
import { InteractTrigger } from './input';
import { LadderHandler } from './ladder';
import { LockerHandler } from './locker';
import { applyCameraZoom, RaySyncState, syncCameraPose } from './math';
import { PickupHandler } from './pickup';
import { PlayerMotionState } from './state';
import { StunHandler } from './stun';
import { VaultHandler } from './vault';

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
    if (canExitHiding) sys.locker.tryExit(state);
    return;
  }
  if (sys.cabinet.phase === 'hidden') {
    if (canExitHiding) sys.cabinet.tryExit(state);
    return;
  }
  if (sys.bed.phase === 'hidden') {
    if (canExitHiding) sys.bed.tryExit(state);
    return;
  }
  if (sys.chest.phase === 'hidden') {
    if (canExitHiding) sys.chest.tryExit(state);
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
): void {
  if (!Number.isFinite(rawDx) || !Number.isFinite(rawDy)) return;
  const dx = rawDx;
  const dy = rawDy;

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
  state.yaw -= dx * sens;
  state.pitch = THREE.MathUtils.clamp(
    state.pitch - dy * sens,
    -CONTROLLER_CONSTANTS.MAX_PITCH,
    CONTROLLER_CONSTANTS.MAX_PITCH,
  );
  state.turnRollTarget = THREE.MathUtils.clamp(state.turnRollTarget - dx * 0.00022, -0.026, 0.026);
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

export function stepActiveScriptedState(
  dt: number,
  camera: THREE.PerspectiveCamera,
  state: PlayerMotionState,
  keys: Set<string>,
  colliders: ColliderBox[],
  nearbyColliders: ColliderBox[],
  sys: ControllerSystems,
  ps: ControllerState,
): boolean {
  if (sys.locker.isAnimating()) {
    const entering = sys.locker.phase === 'entering';
    if (entering) sys.locker.updateEnter(dt, camera, state);
    else sys.locker.updateExit(dt, camera, state);
    ps.isHiding = entering;
    ps.isLockerAnimating = true;
    return true;
  }

  if (sys.locker.phase === 'hidden') {
    sys.locker.updateHidden(dt, camera, state);
    ps.isCrouched = state.wantCrouch;
    ps.isHiding = true;
    return true;
  }

  if (sys.cabinet.isAnimating()) {
    const entering = sys.cabinet.phase === 'entering';
    if (entering) sys.cabinet.updateEnter(dt, camera, state);
    else sys.cabinet.updateExit(dt, camera, state);
    ps.isCrouched = entering || sys.cabinet.isExitCrouched();
    ps.isHiding = entering;
    ps.isCabinetAnimating = true;
    return true;
  }

  if (sys.cabinet.phase === 'hidden') {
    sys.cabinet.updateHidden(dt, camera, state);
    ps.isCrouched = true;
    ps.isHiding = true;
    return true;
  }

  if (sys.bed.isAnimating()) {
    const entering = sys.bed.phase === 'entering';
    if (entering) sys.bed.updateEnter(dt, camera, state);
    else sys.bed.updateExit(dt, camera, state);
    ps.isCrouched = true;
    ps.isHiding = entering;
    ps.isBedAnimating = true;
    return true;
  }

  if (sys.bed.phase === 'hidden') {
    const bedInX =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    collectNearbyColliders(
      state.posX - 1.6,
      state.posX + 1.6,
      state.posZ - 1.6,
      state.posZ + 1.6,
      colliders,
      nearbyColliders,
    );
    sys.bed.updateHidden(dt, camera, state, bedInX, nearbyColliders);
    ps.isCrouched = true;
    ps.isHiding = true;
    ps.isBedHiding = true;
    return true;
  }

  if (sys.chest.isAnimating()) {
    const entering = sys.chest.phase === 'entering';
    if (entering) sys.chest.updateEnter(dt, camera, state);
    else sys.chest.updateExit(dt, camera, state);
    ps.isCrouched = entering ? sys.chest.isEnterLow() : sys.chest.isExitLow();
    ps.isHiding = entering;
    ps.isChestAnimating = true;
    return true;
  }

  if (sys.chest.phase === 'hidden') {
    sys.chest.updateHidden(dt, camera, state);
    ps.isCrouched = true;
    ps.isHiding = true;
    ps.isChestHiding = true;
    return true;
  }

  if (sys.vault.isVaulting) {
    sys.vault.update(dt, camera, state);
    ps.isVaulting = true;
    return true;
  }

  if (sys.ladder.isClimbing) {
    sys.ladder.update(dt, camera, state);
    ps.isClimbing = true;
    return true;
  }

  if (sys.stun.isStunned) {
    sys.stun.update(dt, camera, state);
    ps.isCrouched = state.wantCrouch || state.isCrouchBlocked;
    ps.isCrouchBlocked = state.isCrouchBlocked;
    ps.isHardLanding = true;
    return true;
  }

  return false;
}

export function updateFreeCandidates(
  camera: THREE.PerspectiveCamera,
  raycaster: THREE.Raycaster,
  raySync: RaySyncState,
  state: PlayerMotionState,
  sys: ControllerSystems,
  refs: ControllerSceneRefs,
): void {
  raySync.ready = false;
  sys.vault.activeCandidate = null;
  sys.door.activeCandidate = null;
  sys.pickup.activeCandidate = null;
  sys.ladder.activeCandidate = null;
  sys.locker.activeCandidate = null;
  sys.cabinet.activeCandidate = null;
  sys.bed.activeCandidate = null;
  sys.chest.activeCandidate = null;

  if ((sys.pickup.activeCandidate = sys.pickup.findCandidate(camera, raycaster, refs.pickups, raySync))) return;
  if ((sys.vault.activeCandidate = sys.vault.findCandidate(camera, raycaster, state, refs.vaultWalls, raySync))) return;
  if ((sys.door.activeCandidate = sys.door.findCandidate(camera, raycaster, refs.doors, raySync))) return;
  if ((sys.ladder.activeCandidate = sys.ladder.findCandidate(camera, raycaster, state, refs.ladders, raySync))) return;
  if ((sys.locker.activeCandidate = sys.locker.findCandidate(camera, raycaster, state, refs.lockers, raySync))) return;
  if ((sys.cabinet.activeCandidate = sys.cabinet.findCandidate(camera, raycaster, state, refs.cabinets, raySync))) return;
  if ((sys.bed.activeCandidate = sys.bed.findCandidate(camera, raycaster, state, refs.beds, raySync))) return;
  sys.chest.activeCandidate = sys.chest.findCandidate(camera, raycaster, state, refs.chests, raySync);
}
