import * as THREE from 'three';
import { ColliderBox, SceneDoor } from '../types';
import {
  checkOverheadBlocked,
  collectNearbyColliders,
  probeGroundY,
  probeGroundYAt,
  resolveHorizontalCollisions,
  tryStepUp,
} from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { stepLocomotionGaitAndFov } from './locomotionGait';
import { moveTowards } from './math';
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
): boolean {
  const d15 = 1 - Math.exp(-15 * dt);
  const d16 = 1 - Math.exp(-16 * dt);
  const d18 = 1 - Math.exp(-18 * dt);
  const d24 = 1 - Math.exp(-24 * dt);
  const d36 = 1 - Math.exp(-36 * dt);

  const maxFrameTravel = CONTROLLER_CONSTANTS.WALK_SPEED * dt + CONTROLLER_CONSTANTS.RADIUS + 0.3;
  collectNearbyColliders(
    s.posX - maxFrameTravel,
    s.posX + maxFrameTravel,
    s.posZ - maxFrameTravel,
    s.posZ + maxFrameTravel,
    colliders,
    nearbyColliders,
  );

  const currentlyCrouched = s.currentHeight < CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.12;
  s.isCrouchBlocked = !s.wantCrouch && currentlyCrouched && checkOverheadBlocked(s, nearbyColliders);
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

  const baseMaxSpeed =
    (effectiveCrouch ? CONTROLLER_CONSTANTS.CROUCH_SPEED : CONTROLLER_CONSTANTS.WALK_SPEED) *
    dirSpeedScale *
    squintSpeedScale;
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
    const moveDist = moveDx !== 0 || moveDz !== 0 ? Math.hypot(moveDx, moveDz) : 0;
    const steps = moveDist > 0.08 ? Math.min(4, Math.ceil(moveDist / 0.08)) : 1;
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

  const actualMoveSpeed = dt > 1e-4 ? Math.hypot(s.posX - prevPosX, s.posZ - prevPosZ) / dt : 0;
  const horizSpeed = Math.min(Math.hypot(s.velX, s.velZ), actualMoveSpeed);

  const wasGrounded = s.isGrounded;
  const preLandVelY = s.velY;
  const groundY = probeGroundY(s, nearbyColliders);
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
        stun.start(fallHeight, s);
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
      stun.start(fallHeight, s);
    } else if (!wasGrounded && preLandVelY < -1.8) {
      applyLandingImpact(s, preLandVelY, false);
    }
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
  );

  return effectiveCrouch;
}
