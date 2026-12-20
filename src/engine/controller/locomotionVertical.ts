import { ColliderBox } from '../types';
import { probeGroundY } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { PlayerMotionState } from './state';
import { StunHandler } from './stun';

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

export function stepVerticalMotion(
  dt: number,
  s: PlayerMotionState,
  nearbyColliders: ColliderBox[],
  stun: StunHandler,
  gravityScale = 1,
): void {
  const wasGrounded = s.isGrounded;
  const preLandVelY = s.velY;
  const groundY = probeGroundY(s, nearbyColliders);
  const dropGap = s.feetY - groundY;
  const effectiveGravity = CONTROLLER_CONSTANTS.GRAVITY * gravityScale;

  if (s.velY > 0 || (gravityScale < 0 && dropGap <= 0.004)) {
    if (wasGrounded) {
      s.fallPeakY = s.feetY;
    } else {
      s.fallPeakY = Math.max(s.fallPeakY, s.feetY);
    }
    s.velY = Math.max(
      CONTROLLER_CONSTANTS.TERMINAL_FALL_SPEED,
      Math.min(40, s.velY - effectiveGravity * dt),
    );
    s.feetY += s.velY * dt;
    if (s.feetY <= groundY) {
      s.feetY = groundY;
      s.velY = 0;
      s.isGrounded = true;
      s.fallPeakY = groundY;
    } else {
      s.isGrounded = false;
    }
    return;
  }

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
      Math.min(40, s.velY - effectiveGravity * dt),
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
}
