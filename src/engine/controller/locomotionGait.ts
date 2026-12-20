import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from './constants';
import { applyCameraFov } from './math';
import { PlayerMotionState } from './state';

export function stepLocomotionGaitAndFov(
  dt: number,
  s: PlayerMotionState,
  camera: THREE.PerspectiveCamera,
  effectiveCrouch: boolean,
  inX: number,
  backWeight: number,
  horizSpeed: number,
  maxSpeed: number,
  d15: number,
  d16: number,
  d18: number,
  d24: number,
  d36: number,
  bobScale = 1,
  fovDynamicScale = 1,
): void {
  s.landingDip += (s.landingDipTarget - s.landingDip) * d36;
  s.landingDipTarget += -s.landingDipTarget * d15;
  s.landingPitch += (s.landingPitchTarget - s.landingPitch) * d36;
  s.landingPitchTarget += -s.landingPitchTarget * d16;
  s.landingRoll += (s.landingRollTarget - s.landingRoll) * d36;
  s.landingRollTarget += -s.landingRollTarget * (1 - Math.exp(-17 * dt));

  const airFallNorm = !s.isGrounded ? THREE.MathUtils.clamp((-s.velY - 2.0) / 8.0, 0, 1) : 0;
  const airPitchTarget = !s.isGrounded
    ? -THREE.MathUtils.clamp((-s.velY - 2.0) * 0.0032 * s.fallVarScale, 0, 0.038) * bobScale
    : 0;
  s.airPitch += (airPitchTarget - s.airPitch) * d15;

  const speedRatio = Math.min(1, horizSpeed / Math.max(0.01, maxSpeed));
  const strafeTarget = (s.isGrounded
    ? -inX * 0.015 * speedRatio
    : s.fallRollBias * 0.007 * airFallNorm +
      Math.sin(s.idleBreathPhase * 2.2 + s.fallAirSwayPhase) * 0.0025 * airFallNorm) * bobScale;
  s.strafeRoll += (strafeTarget - s.strafeRoll) * d16;
  s.turnRoll += (s.turnRollTarget - s.turnRoll) * d24;
  s.turnRollTarget += -s.turnRollTarget * d16;

  s.idleBreathPhase += dt * 1.65;
  if (s.limpTimer > 0) {
    s.limpTimer = Math.max(0, s.limpTimer - dt);
  }
  const limpProgress =
    s.limpTimer > 0 && s.limpDuration > 0.01
      ? Math.min(1, s.limpTimer / s.limpDuration)
      : 0;
  const limpAlpha =
    s.limpTimer > 0
      ? THREE.MathUtils.smoothstep(Math.min(1, s.limpTimer / 2.0), 0, 1) *
        (0.78 + 0.22 * limpProgress)
      : 0;
  let limpFovShift = 0;

  if (horizSpeed > 0.12 && s.isGrounded) {
    const baseFreq = effectiveCrouch ? 3.7 : backWeight > 0.35 ? 4.85 : 5.3;
    const limpFreq = effectiveCrouch ? 3.35 : 4.65;
    const strideFreq = THREE.MathUtils.lerp(baseFreq, limpFreq, limpAlpha);
    s.bobPhase += dt * strideFreq * (0.35 + 0.65 * speedRatio);

    const squintBobMul = THREE.MathUtils.lerp(1, 0.65, s.squintAlpha);
    const baseAmp = (effectiveCrouch ? 0.52 : 1.0) * speedRatio * squintBobMul * bobScale;
    const normVert =
      (Math.sin(s.bobPhase * 2) - 0.18 * Math.sin(s.bobPhase * 4)) * 0.019 * baseAmp;
    const normHoriz = Math.sin(s.bobPhase) * 0.013 * baseAmp;
    const normRoll = Math.sin(s.bobPhase - 0.35) * 0.0085 * baseAmp;
    const backPitchBias = -0.0095 * backWeight * speedRatio * bobScale;
    const normPitch = Math.cos(s.bobPhase * 2 + 0.25) * 0.0048 * baseAmp + backPitchBias;

    let vertTarget = normVert;
    let horizTarget = normHoriz;
    let rollTarget = normRoll;
    let pitchTarget = normPitch;
    let yawTarget = 0;

    if (limpAlpha > 0) {
      const cycle = Math.floor(s.bobPhase / (Math.PI * 2));
      if (cycle !== s.limpPrevCycle) {
        s.limpPrevCycle = cycle;
        s.limpStepVar = 0.90 + Math.random() * 0.22;
      }

      const w = s.bobPhase + 0.30 * Math.sin(s.bobPhase);
      const injuredPulse = 0.5 + 0.5 * Math.sin(w - 0.15);
      const injuredWeight = injuredPulse * injuredPulse;
      const limpAmp =
        (effectiveCrouch ? 0.55 : 1.0) * speedRatio * 1.45 * s.limpStepVar * bobScale;
      const side = s.limpSide;

      const limpVert =
        (-0.55 * Math.sin(w - 0.25) + 0.48 * Math.cos(2 * w - 0.35) - 0.14 * Math.sin(3 * w)) *
        0.036 *
        limpAmp;
      const limpHoriz =
        side * (Math.sin(w - 0.2) * 0.017 + 0.011 * injuredWeight) * limpAmp;
      const limpRoll =
        side * (-0.032 * injuredWeight + 0.009 * Math.sin(w - 0.35)) * limpAmp;
      const limpPitch =
        (-0.018 * injuredWeight + 0.0065 * Math.cos(2 * w + 0.2)) * limpAmp + backPitchBias;
      const limpYawVal =
        -side * (0.014 * injuredWeight - 0.004 * Math.sin(w - 0.3)) * limpAmp;

      vertTarget = THREE.MathUtils.lerp(normVert, limpVert, limpAlpha);
      horizTarget = THREE.MathUtils.lerp(normHoriz, limpHoriz, limpAlpha);
      rollTarget = THREE.MathUtils.lerp(normRoll, limpRoll, limpAlpha);
      pitchTarget = THREE.MathUtils.lerp(normPitch, limpPitch, limpAlpha);
      yawTarget = limpYawVal * limpAlpha;
      limpFovShift = -0.55 * injuredWeight * limpAmp * limpAlpha;
    }

    s.bobOffset = THREE.MathUtils.damp(s.bobOffset, vertTarget, 28, dt);
    s.bobOffsetX = THREE.MathUtils.damp(s.bobOffsetX, horizTarget, 26, dt);
    s.bobRoll += (rollTarget - s.bobRoll) * d24;
    s.bobPitch += (pitchTarget - s.bobPitch) * d24;
    s.limpYaw += (yawTarget - s.limpYaw) * d24;
  } else {
    s.bobPhase = 0;
    s.limpPrevCycle = 0;
    const d20 = 1 - Math.exp(-20 * dt);
    const breathAmp =
      (s.isGrounded ? (effectiveCrouch ? 0.0018 : 0.003) : 0) *
      THREE.MathUtils.lerp(1, 0.6, s.squintAlpha) *
      bobScale;
    const idleVert = Math.sin(s.idleBreathPhase) * breathAmp;
    const idlePitch = Math.cos(s.idleBreathPhase - 0.4) * (breathAmp * 0.42);
    s.bobOffset += (idleVert - s.bobOffset) * d18;
    s.bobOffsetX += -s.bobOffsetX * d20;
    s.bobRoll += -s.bobRoll * d20;
    s.bobPitch += (idlePitch - s.bobPitch) * d18;
    s.limpYaw += -s.limpYaw * d20;
  }

  const speedNorm = Math.min(1.5, horizSpeed / CONTROLLER_CONSTANTS.WALK_SPEED);
  const fallFovShift = !s.isGrounded
    ? -THREE.MathUtils.clamp((-s.velY - 2.2) * 0.18, 0, 1.5)
    : 0;
  const dynamicShift =
    (Math.min(1, speedNorm) * CONTROLLER_CONSTANTS.FOV_WALK_BOOST +
      (effectiveCrouch ? CONTROLLER_CONSTANTS.FOV_CROUCH_SHIFT : 0) +
      fallFovShift +
      limpFovShift) *
    fovDynamicScale;
  const targetFov = CONTROLLER_CONSTANTS.FOV + dynamicShift;
  applyCameraFov(camera, s, s.currentFov + (targetFov - s.currentFov) * d18);
}
