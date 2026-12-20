import * as THREE from 'three';
import { DEFAULT_KEYBINDINGS, hasAnyKey, KeybindingsConfig } from '../modding/config';
import { ColliderBox, SceneDoor } from '../types';
import {
  checkOverheadBlocked,
  collectNearbyColliders,
  probeGroundYAt,
  resolveHorizontalCollisions,
  tryStepUp,
} from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { stepLocomotionGaitAndFov } from './locomotionGait';
import { stepVerticalMotion } from './locomotionVertical';
import { moveTowards } from './math';
import type { MovementModifiers } from './modOverrides';
import { PlayerMotionState } from './state';
import { StunHandler } from './stun';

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

function advanceAxisWithEdgeBrake(
  pos: number,
  delta: number,
  otherPos: number,
  isX: boolean,
  feetY: number,
  colliders: ColliderBox[],
): { pos: number; braked: boolean } {
  if (delta === 0) return { pos, braked: false };
  const fullPos = pos + delta;
  const fullGround = isX
    ? probeGroundYAt(fullPos, feetY, otherPos, colliders)
    : probeGroundYAt(otherPos, feetY, fullPos, colliders);
  if (feetY - fullGround <= CONTROLLER_CONSTANTS.STEP_OFFSET) {
    return { pos: fullPos, braked: false };
  }

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 4; i++) {
    const mid = (lo + hi) * 0.5;
    const testPos = pos + delta * mid;
    const g = isX
      ? probeGroundYAt(testPos, feetY, otherPos, colliders)
      : probeGroundYAt(otherPos, feetY, testPos, colliders);
    if (feetY - g <= CONTROLLER_CONSTANTS.STEP_OFFSET) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return { pos: pos + delta * lo, braked: true };
}

export function stepFreeLocomotion(
  dt: number,
  s: PlayerMotionState,
  camera: THREE.PerspectiveCamera,
  keys: Set<string>,
  colliders: ColliderBox[],
  nearbyColliders: ColliderBox[],
  doors: SceneDoor[],
  door: DoorHandler,
  stun: StunHandler,
  bindings: KeybindingsConfig = DEFAULT_KEYBINDINGS,
  cheats?: { noclip?: boolean; speedHack?: number; noFallStun?: boolean },
  moveMods?: MovementModifiers,
): boolean {
  if (moveMods?.frozen) {
    s.velX = 0;
    s.velY = 0;
    s.velZ = 0;
    return s.wantCrouch || s.isCrouchBlocked;
  }
  const baseSpeedHack =
    cheats?.speedHack !== undefined && Number.isFinite(cheats.speedHack)
      ? Math.max(0.1, Math.min(10, cheats.speedHack))
      : 1;
  const extraSpeedScale = moveMods ? moveMods.speedScale : 1;
  const sprintActive =
    Boolean(moveMods?.sprintEnabled) &&
    keys.has(moveMods!.sprintKey) &&
    !s.wantCrouch;
  const sprintMult = sprintActive ? moveMods!.sprintMultiplier : 1;
  const speedMult = baseSpeedHack * extraSpeedScale * sprintMult;
  if (cheats?.noclip) {
    let inZ =
      (hasAnyKey(keys, bindings.moveForward) ? 1 : 0) -
      (hasAnyKey(keys, bindings.moveBackward) ? 1 : 0);
    let inX =
      (hasAnyKey(keys, bindings.moveRight) ? 1 : 0) -
      (hasAnyKey(keys, bindings.moveLeft) ? 1 : 0);
    if (moveMods?.invertMoveX) inX = -inX;
    if (moveMods?.invertMoveZ) inZ = -inZ;
    const inY =
      (hasAnyKey(keys, bindings.interactPrimary) ? 1 : 0) -
      (hasAnyKey(keys, bindings.crouch) ? 1 : 0);
    const len = Math.hypot(inX, inZ);
    if (len > 1) {
      inX /= len;
      inZ /= len;
    }
    const flySpeed = CONTROLLER_CONSTANTS.WALK_SPEED * 2.4 * speedMult;
    const sinYaw = Math.sin(s.yaw);
    const cosYaw = Math.cos(s.yaw);
    s.velX = (-sinYaw * inZ + cosYaw * inX) * flySpeed;
    s.velZ = (-cosYaw * inZ - sinYaw * inX) * flySpeed;
    s.velY = inY * flySpeed;
    s.posX += s.velX * dt;
    s.posZ += s.velZ * dt;
    s.feetY += s.velY * dt;
    s.fallPeakY = s.feetY;
    s.isGrounded = false;
    s.isCrouchBlocked = false;
    s.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
    s.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    s.bobOffset = 0;
    s.bobOffsetX = 0;
    s.bobPitch = 0;
    s.bobRoll = 0;
    s.landingDip = 0;
    s.landingPitch = 0;
    s.landingRoll = 0;
    s.airPitch = 0;
    s.limpYaw = 0;
    stun.reset();
    return false;
  }
  const d15 = 1 - Math.exp(-15 * dt);
  const d16 = 1 - Math.exp(-16 * dt);
  const d18 = 1 - Math.exp(-18 * dt);
  const d24 = 1 - Math.exp(-24 * dt);
  const d36 = 1 - Math.exp(-36 * dt);

  const maxFrameTravel = CONTROLLER_CONSTANTS.WALK_SPEED * speedMult * dt + CONTROLLER_CONSTANTS.RADIUS + 0.3;
  collectNearbyColliders(
    s.posX - maxFrameTravel,
    s.posX + maxFrameTravel,
    s.posZ - maxFrameTravel,
    s.posZ + maxFrameTravel,
    colliders,
    nearbyColliders,
  );

  const wantCrouchEffective =
    moveMods && moveMods.forceCrouch !== null ? moveMods.forceCrouch : s.wantCrouch;
  const currentlyCrouched = s.currentHeight < CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.12;
  s.isCrouchBlocked =
    !wantCrouchEffective && currentlyCrouched && checkOverheadBlocked(s, nearbyColliders);
  const effectiveCrouch = wantCrouchEffective || s.isCrouchBlocked;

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

  let inZ =
    (hasAnyKey(keys, bindings.moveForward) ? 1 : 0) -
    (hasAnyKey(keys, bindings.moveBackward) ? 1 : 0);
  let inX =
    (hasAnyKey(keys, bindings.moveRight) ? 1 : 0) -
    (hasAnyKey(keys, bindings.moveLeft) ? 1 : 0);
  if (moveMods?.invertMoveX) inX = -inX;
  if (moveMods?.invertMoveZ) inZ = -inZ;

  const lenSq = inX * inX + inZ * inZ;
  if (lenSq > 1) {
    const invLen = 1 / Math.sqrt(lenSq);
    inX *= invLen;
    inZ *= invLen;
  }

  if (s.landingRecoveryTimer > 0) {
    s.landingRecoveryTimer = Math.max(0, s.landingRecoveryTimer - dt);
  }

  const fwdWeight = Math.max(0, inZ);
  const backWeight = Math.max(0, -inZ);
  const wSum = inX * inX + inZ * inZ;
  const dirSpeedScale =
    wSum > 1e-6
      ? (fwdWeight * fwdWeight +
          backWeight * backWeight * CONTROLLER_CONSTANTS.BACKWARD_SPEED_SCALE +
          inX * inX * CONTROLLER_CONSTANTS.STRAFE_SPEED_SCALE) /
        wSum
      : 1;
  const squintSpeedScale = THREE.MathUtils.lerp(
    1,
    CONTROLLER_CONSTANTS.SQUINT_SPEED_SCALE,
    s.squintAlpha,
  );

  const crouchMul = effectiveCrouch && moveMods ? moveMods.crouchSpeedScale : 1;
  const baseMaxSpeed =
    (effectiveCrouch ? CONTROLLER_CONSTANTS.CROUCH_SPEED : CONTROLLER_CONSTANTS.WALK_SPEED) *
    crouchMul *
    dirSpeedScale *
    squintSpeedScale *
    speedMult;
  const maxSpeed = baseMaxSpeed * (1 - 0.35 * Math.min(1, s.landingRecoveryTimer / 0.15));

  const accelScale = moveMods ? moveMods.accelScale : 1;
  const frictionScale = moveMods ? moveMods.frictionScale : 1;
  const airControlScale = moveMods ? moveMods.airControlScale : 1;
  const airDragScale = moveMods ? moveMods.airDragScale : 1;

  if (lenSq > 0) {
    const sinYaw = Math.sin(s.yaw);
    const cosYaw = Math.cos(s.yaw);
    const wishVx = (-sinYaw * inZ + cosYaw * inX) * maxSpeed;
    const wishVz = (-cosYaw * inZ - sinYaw * inX) * maxSpeed;
    const rate =
      (s.isGrounded
        ? CONTROLLER_CONSTANTS.ACCEL_RATE * accelScale
        : CONTROLLER_CONSTANTS.AIR_ACCEL_RATE * airControlScale) *
      Math.max(1, speedMult);
    steerHorizontal(s, wishVx, wishVz, rate * dt);
  } else if (s.isGrounded) {
    if (frictionScale < 1) {
      const decel = Math.exp(-12 * frictionScale * dt);
      s.velX *= decel;
      s.velZ *= decel;
      if (Math.abs(s.velX) < 0.005) s.velX = 0;
      if (Math.abs(s.velZ) < 0.005) s.velZ = 0;
    } else {
      s.velX = 0;
      s.velZ = 0;
    }
  } else {
    const drag = Math.exp(-CONTROLLER_CONSTANTS.AIR_DRAG * airDragScale * dt);
    s.velX *= drag;
    s.velZ *= drag;
  }

  const prevPosX = s.posX;
  const prevPosZ = s.posZ;
  const moveDx = s.velX * dt;
  const moveDz = s.velZ * dt;
  const edgeBrakeActive =
    effectiveCrouch &&
    s.isGrounded &&
    s.feetY - probeGroundYAt(s.posX, s.feetY, s.posZ, nearbyColliders) <=
      CONTROLLER_CONSTANTS.STEP_OFFSET;

  if (nearbyColliders.length > 0 || edgeBrakeActive) {
    const moveDistSq = moveDx * moveDx + moveDz * moveDz;
    const steps = moveDistSq > 0.0064 ? Math.min(4, Math.ceil(Math.sqrt(moveDistSq) / 0.08)) : 1;
    const stepDx = moveDx / steps;
    const stepDz = moveDz / steps;
    for (let i = 0; i < steps; i++) {
      if (edgeBrakeActive) {
        const resX = advanceAxisWithEdgeBrake(s.posX, stepDx, s.posZ, true, s.feetY, nearbyColliders);
        s.posX = resX.pos;
        if (resX.braked) s.velX = 0;

        const resZ = advanceAxisWithEdgeBrake(s.posZ, stepDz, s.posX, false, s.feetY, nearbyColliders);
        s.posZ = resZ.pos;
        if (resZ.braked) s.velZ = 0;
      } else {
        s.posX += stepDx;
        s.posZ += stepDz;
      }
      if (nearbyColliders.length > 0) {
        tryStepUp(s, nearbyColliders);
        resolveHorizontalCollisions(s, nearbyColliders);
      }
    }
  } else {
    s.posX += moveDx;
    s.posZ += moveDz;
  }

  door.resolveSoftPush(dt, doors, s, nearbyColliders);

  const actualDx = s.posX - prevPosX;
  const actualDz = s.posZ - prevPosZ;
  const velSq = s.velX * s.velX + s.velZ * s.velZ;
  const actualSpeedSq = dt > 1e-4 ? (actualDx * actualDx + actualDz * actualDz) / (dt * dt) : 0;
  const horizSpeed = velSq === 0 || actualSpeedSq === 0 ? 0 : Math.sqrt(Math.min(velSq, actualSpeedSq));

  if (cheats?.noFallStun) {
    s.fallPeakY = s.feetY;
  }
  stepVerticalMotion(dt, s, nearbyColliders, stun, moveMods ? moveMods.gravityScale : 1);
  if (cheats?.noFallStun) {
    stun.reset();
    s.limpTimer = 0;
    s.limpYaw = 0;
  }

  stepLocomotionGaitAndFov(
    dt,
    s,
    camera,
    effectiveCrouch,
    inX,
    backWeight,
    horizSpeed,
    maxSpeed,
    d15,
    d16,
    d18,
    d24,
    d36,
    moveMods ? moveMods.bobScale : 1,
    moveMods ? moveMods.fovDynamicScale : 1,
  );

  return effectiveCrouch;
}
