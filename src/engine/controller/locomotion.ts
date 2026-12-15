import * as THREE from 'three';
import { ColliderBox, SceneDoor } from '../types';
import {
  checkOverheadBlocked,
  collectNearbyColliders,
  probeGroundY,
  resolveHorizontalCollisions,
  tryStepUp,
} from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DoorHandler } from './door';
import { applyCameraFov, moveTowards } from './math';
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

  // 1. Broadphase collider gather + crouch height & overhead clearance check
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

  // 2. Circular-normalized WASD + fast accel on start, zero decel on release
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

  if (nearbyColliders.length > 0) {
    const moveDist = moveDx !== 0 || moveDz !== 0 ? Math.hypot(moveDx, moveDz) : 0;
    const steps = moveDist > 0.08 ? Math.min(4, Math.ceil(moveDist / 0.08)) : 1;
    const stepDx = moveDx / steps;
    const stepDz = moveDz / steps;
    for (let i = 0; i < steps; i++) {
      s.posX += stepDx;
      s.posZ += stepDz;
      tryStepUp(s, nearbyColliders);
      resolveHorizontalCollisions(s, nearbyColliders);
    }
  } else {
    s.posX += moveDx;
    s.posZ += moveDz;
  }

  door.resolveSoftPush(dt, doors, s, nearbyColliders);

  const actualMoveSpeed = dt > 1e-4 ? Math.hypot(s.posX - prevPosX, s.posZ - prevPosZ) / dt : 0;
  const horizSpeed = Math.min(Math.hypot(s.velX, s.velZ), actualMoveSpeed);

  // 4. Grounding, step-down snap, falling & impact landing thud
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
  applyCameraFov(camera, s, s.currentFov + (targetFov - s.currentFov) * d18);

  return effectiveCrouch;
}
