import * as THREE from 'three';
import { DEFAULT_KEYBINDINGS, hasAnyKey, KeybindingsConfig } from '../config';
import { ColliderBox, ControllerState } from '../types';
import type { ControllerSystems } from './actionRouter';
import { collectNearbyColliders } from './collision';
import { PlayerMotionState } from './state';

export function stepActiveScriptedState(
  dt: number,
  camera: THREE.PerspectiveCamera,
  state: PlayerMotionState,
  keys: Set<string>,
  colliders: ColliderBox[],
  nearbyColliders: ColliderBox[],
  sys: ControllerSystems,
  ps: ControllerState,
  bindings: KeybindingsConfig = DEFAULT_KEYBINDINGS,
  moveX = 0,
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
    const bedInX = Math.max(
      -1,
      Math.min(
        1,
        (hasAnyKey(keys, bindings.moveRight) ? 1 : 0) -
          (hasAnyKey(keys, bindings.moveLeft) ? 1 : 0) +
          moveX,
      ),
    );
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
