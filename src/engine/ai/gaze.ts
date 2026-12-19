import { clamp, normalizeAngle } from './math';
import type { EnemyAIState } from './types';

export interface GazeUpdateInput {
  dt: number;
  elapsed: number;
  state: EnemyAIState;
  prevState: EnemyAIState;
  bodyX: number;
  bodyY: number;
  bodyZ: number;
  bodyYaw: number;
  eyeHeight: number;
  maxEyeYawRad: number;
  isPaused: boolean;
  isSearchArrived: boolean;
  visionVisible: boolean;
  visionDistance: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  hasTarget: boolean;
  hasCornerLookAhead: boolean;
  cornerX: number;
  cornerZ: number;
  sightRangeStand: number;
}

export interface GazeResult {
  eyeYawOffset: number;
  eyePitch: number;
  gazeYaw: number;
  eyeBlink: number;
  eyeFocus: number;
}

const BLINK_CLOSE_DUR = 0.055;
const BLINK_HOLD_DUR = 0.028;
const BLINK_OPEN_DUR = 0.095;
const BLINK_TOTAL_DUR = BLINK_CLOSE_DUR + BLINK_HOLD_DUR + BLINK_OPEN_DUR;

/**
 * Biological & tactical eye/gaze system:
 * - Fast saccades paired with steady fixation holds and subtle organic micro-drift.
 * - Corner look-ahead: peeks into upcoming path turns and doorways BEFORE the body rotates.
 * - Structured 3-beat doorway/room scans when paused or searching (including floor checks).
 * - Over-the-shoulder look-back glance when abandoning a search or unreachable spot.
 * - Smooth pursuit lock-on with vertical pitch toward crouched players during chase.
 * - Natural asymmetric blinking (rare intense stares during chase, reflex blink on alerts).
 * - Focus intensity (0..1) drives dynamic pupil dilation and subtle eyelid narrowing.
 * - `gazeYaw = bodyYaw + eyeYawOffset` keeps the visible FOV cone and `detectPlayer` locked 1:1.
 */
export class EnemyGazeController {
  private eyeYawOffset = 0;
  private eyePitch = 0;
  private eyeFocus = 0;
  private eyeBlink = 0;

  private scanTimer = 0.65;
  private scanTargetYaw = 0;
  private scanTargetPitch = 0.03;
  private scanStep = 0;
  private microPhase = 0;
  private saccadeBoost = 0;

  private glanceTimer = 0;
  private glanceWorldYaw = 0;
  private glancePitch = 0;

  private blinkCooldown = 3.1;
  private blinkActive = false;
  private blinkTime = 0;

  public reset(): void {
    this.eyeYawOffset = 0;
    this.eyePitch = 0;
    this.eyeFocus = 0;
    this.eyeBlink = 0;
    this.scanTimer = 0.65;
    this.scanTargetYaw = 0;
    this.scanTargetPitch = 0.03;
    this.scanStep = 0;
    this.microPhase = 0;
    this.saccadeBoost = 0;
    this.glanceTimer = 0;
    this.glanceWorldYaw = 0;
    this.glancePitch = 0;
    this.blinkCooldown = 2.8 + Math.random() * 1.4;
    this.blinkActive = false;
    this.blinkTime = 0;
  }

  public getEyeYawOffset(): number {
    return this.eyeYawOffset;
  }

  public getEyePitch(): number {
    return this.eyePitch;
  }

  public getEyeBlink(): number {
    return this.eyeBlink;
  }

  public getEyeFocus(): number {
    return this.eyeFocus;
  }

  public getGazeYaw(bodyYaw: number): number {
    return bodyYaw + this.eyeYawOffset;
  }

  public triggerBlink(): void {
    if (this.blinkActive) return;
    this.blinkActive = true;
    this.blinkTime = 0;
  }

  public triggerGlanceToward(
    worldX: number,
    worldZ: number,
    bodyX: number,
    bodyZ: number,
    duration = 0.65,
    pitch = 0,
  ): void {
    const dx = worldX - bodyX;
    const dz = worldZ - bodyZ;
    if (dx * dx + dz * dz < 0.04) return;
    this.glanceWorldYaw = Math.atan2(dx, dz);
    this.glancePitch = clamp(pitch, -0.35, 0.45);
    this.glanceTimer = duration;
    this.saccadeBoost = 1.0;
  }

  public triggerLookBackAt(worldX: number, worldZ: number, bodyX: number, bodyZ: number, pitch = 0.08): void {
    this.triggerGlanceToward(worldX, worldZ, bodyX, bodyZ, 0.85, pitch);
  }

  private stepBlink(dt: number, state: EnemyAIState, stateChanged: boolean): void {
    if (state === 'disabled') {
      this.blinkActive = false;
      this.eyeBlink = 0;
      return;
    }

    if (stateChanged && (state === 'search' || state === 'chase') && this.blinkCooldown > 0.4) {
      this.triggerBlink();
    }

    if (this.blinkActive) {
      this.blinkTime += dt;
      if (this.blinkTime < BLINK_CLOSE_DUR) {
        this.eyeBlink = clamp(this.blinkTime / BLINK_CLOSE_DUR, 0, 1);
      } else if (this.blinkTime < BLINK_CLOSE_DUR + BLINK_HOLD_DUR) {
        this.eyeBlink = 1;
      } else if (this.blinkTime < BLINK_TOTAL_DUR) {
        const t = (this.blinkTime - BLINK_CLOSE_DUR - BLINK_HOLD_DUR) / BLINK_OPEN_DUR;
        this.eyeBlink = clamp(1 - t * t, 0, 1);
      } else {
        this.blinkActive = false;
        this.blinkTime = 0;
        this.eyeBlink = 0;
        this.blinkCooldown =
          state === 'chase'
            ? 6.2 + Math.random() * 3.8
            : state === 'search'
              ? 3.4 + Math.random() * 2.4
              : 2.6 + Math.random() * 2.6;
      }
      return;
    }

    this.eyeBlink = 0;
    this.blinkCooldown -= dt;
    if (this.blinkCooldown <= 0) {
      this.triggerBlink();
    }
  }

  public update(input: GazeUpdateInput, out: GazeResult): GazeResult {
    const {
      dt,
      state,
      prevState,
      bodyX,
      bodyY,
      bodyZ,
      bodyYaw,
      eyeHeight,
      maxEyeYawRad,
      isPaused,
      isSearchArrived,
      visionVisible,
      visionDistance,
      targetX,
      targetY,
      targetZ,
      hasTarget,
      hasCornerLookAhead,
      cornerX,
      cornerZ,
      sightRangeStand,
    } = input;

    const stateChanged = state !== prevState;
    if (stateChanged) {
      this.scanTimer = 0.08;
      this.scanStep = 0;
      this.saccadeBoost = 1.0;
    }

    this.microPhase += dt * (state === 'chase' ? 3.2 : state === 'search' ? 2.1 : 1.35);
    this.saccadeBoost = Math.max(0, this.saccadeBoost - dt * 3.8);
    this.stepBlink(dt, state, stateChanged);

    let desiredOffset = 0;
    let desiredPitch = 0;
    let desiredFocus = 0;
    let turnSpeed = 5.0;

    if (state === 'disabled') {
      desiredOffset = 0;
      desiredPitch = 0;
      desiredFocus = 0;
      turnSpeed = 3.2;
    } else if (this.glanceTimer > 0 && !(state === 'chase' && visionVisible)) {
      // Crisp ear-to-eye reflex flick toward noise or brief over-the-shoulder look-back
      this.glanceTimer = Math.max(0, this.glanceTimer - dt);
      desiredOffset = clamp(
        normalizeAngle(this.glanceWorldYaw - bodyYaw),
        -maxEyeYawRad,
        maxEyeYawRad,
      );
      desiredPitch = this.glancePitch;
      desiredFocus = state === 'chase' ? 0.85 : 0.65;
      turnSpeed = 12.5;
    } else if ((state === 'chase' || visionVisible) && hasTarget) {
      // Direct locked pursuit gaze with distance-scaled intensity and vertical crouch pitch
      const dx = targetX - bodyX;
      const dz = targetZ - bodyZ;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 0.05) {
        const worldYaw = Math.atan2(dx, dz);
        desiredOffset = clamp(normalizeAngle(worldYaw - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
        const dy = targetY - (bodyY + eyeHeight);
        desiredPitch = clamp(-Math.atan2(dy, horiz), -0.52, 0.55);
      }
      const distNorm =
        Number.isFinite(visionDistance) && sightRangeStand > 0
          ? clamp(1 - visionDistance / sightRangeStand, 0, 1)
          : 0.45;
      desiredFocus = visionVisible ? 0.72 + distNorm * 0.28 : 0.68;
      turnSpeed = 13.5;
    } else if (state === 'search' && hasTarget && !isSearchArrived) {
      // Eyes track upcoming corner first when rounding doorways, otherwise lock onto noise/last-known spot
      const aimX = hasCornerLookAhead ? cornerX : targetX;
      const aimZ = hasCornerLookAhead ? cornerZ : targetZ;
      const dx = aimX - bodyX;
      const dz = aimZ - bodyZ;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 0.2) {
        const worldYaw = Math.atan2(dx, dz);
        desiredOffset = clamp(normalizeAngle(worldYaw - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
        const dy = targetY - (bodyY + eyeHeight);
        desiredPitch = clamp(-Math.atan2(dy, horiz), -0.46, 0.42);
      }
      desiredFocus = 0.56;
      turnSpeed = 9.2;
    } else if (state === 'search' && isSearchArrived) {
      // Deliberate saccadic room sweep including low floor glances AND upward balcony/ceiling checks
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        const scale = maxEyeYawRad / 0.78;
        const step = this.scanStep % 5;
        this.scanStep++;
        if (step === 0) {
          this.scanTargetYaw = -(0.64 + Math.random() * 0.14) * scale;
          this.scanTargetPitch = 0.08;
          this.scanTimer = 0.68 + Math.random() * 0.28;
        } else if (step === 1) {
          this.scanTargetYaw = (0.64 + Math.random() * 0.14) * scale;
          this.scanTargetPitch = 0.06;
          this.scanTimer = 0.68 + Math.random() * 0.30;
        } else if (step === 2) {
          this.scanTargetYaw = (Math.random() < 0.5 ? -1 : 1) * 0.34 * scale;
          this.scanTargetPitch = 0.22; // checks low under tables/furniture
          this.scanTimer = 0.56 + Math.random() * 0.24;
        } else if (step === 3) {
          this.scanTargetYaw = (Math.random() < 0.5 ? -1 : 1) * 0.28 * scale;
          this.scanTargetPitch = -(0.24 + Math.random() * 0.14); // checks up toward stairs/balcony
          this.scanTimer = 0.62 + Math.random() * 0.28;
        } else {
          this.scanTargetYaw = 0;
          this.scanTargetPitch = 0.02;
          this.scanTimer = 0.52 + Math.random() * 0.24;
        }
        this.saccadeBoost = 1.0;
      }
      desiredOffset = clamp(this.scanTargetYaw, -maxEyeYawRad, maxEyeYawRad);
      desiredPitch = this.scanTargetPitch;
      desiredFocus = 0.48;
      turnSpeed = 7.4;
    } else if (hasCornerLookAhead && !isPaused) {
      // Peek ahead into an approaching doorway or turn BEFORE the body finishes turning
      const dx = cornerX - bodyX;
      const dz = cornerZ - bodyZ;
      if (dx * dx + dz * dz > 0.09) {
        const cornerYaw = Math.atan2(dx, dz);
        desiredOffset = clamp(
          normalizeAngle(cornerYaw - bodyYaw),
          -maxEyeYawRad * 0.85,
          maxEyeYawRad * 0.85,
        );
      }
      desiredPitch = 0.03;
      desiredFocus = 0.28;
      turnSpeed = 7.8;
    } else {
      // Patrol: natural saccade + fixation sequence including occasional upward glances
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        const maxScan = isPaused ? maxEyeYawRad : maxEyeYawRad * 0.80;
        const step = this.scanStep % 4;
        this.scanStep++;
        if (isPaused) {
          if (step === 0) {
            this.scanTargetYaw = -(0.46 + Math.random() * (maxScan - 0.46));
            this.scanTargetPitch = 0.04;
            this.scanTimer = 0.62 + Math.random() * 0.32;
          } else if (step === 1) {
            this.scanTargetYaw = 0.46 + Math.random() * (maxScan - 0.46);
            this.scanTargetPitch = 0.06;
            this.scanTimer = 0.62 + Math.random() * 0.32;
          } else if (step === 2) {
            this.scanTargetYaw = (Math.random() < 0.5 ? -1 : 1) * 0.22;
            this.scanTargetPitch = -(0.20 + Math.random() * 0.14); // upward glance
            this.scanTimer = 0.60 + Math.random() * 0.30;
          } else {
            this.scanTargetYaw = 0;
            this.scanTargetPitch = 0.02;
            this.scanTimer = 0.55 + Math.random() * 0.35;
          }
        } else {
          const roll = Math.random();
          if (roll < 0.22) {
            this.scanTargetYaw = 0;
            this.scanTargetPitch = 0.02;
            this.scanTimer = 0.68 + Math.random() * 0.50;
          } else if (roll < 0.40) {
            // Look up slightly toward higher landings/upper rooms while walking
            this.scanTargetYaw = (Math.random() - 0.5) * 0.55;
            this.scanTargetPitch = -(0.18 + Math.random() * 0.16);
            this.scanTimer = 0.68 + Math.random() * 0.42;
          } else if (roll < 0.70) {
            this.scanTargetYaw = -(0.34 + Math.random() * (maxScan - 0.34));
            this.scanTargetPitch = 0.02 + Math.random() * 0.05;
            this.scanTimer = 0.78 + Math.random() * 0.60;
          } else {
            this.scanTargetYaw = 0.34 + Math.random() * (maxScan - 0.34);
            this.scanTargetPitch = 0.02 + Math.random() * 0.05;
            this.scanTimer = 0.78 + Math.random() * 0.60;
          }
        }
        this.saccadeBoost = 0.9;
      }
      desiredOffset = clamp(this.scanTargetYaw, -maxEyeYawRad, maxEyeYawRad);
      desiredPitch = this.scanTargetPitch;
      desiredFocus = isPaused ? 0.22 : 0.14;
      turnSpeed = isPaused ? 6.2 : 6.0;
    }

    // Tiny biological micro-drift while holding fixation (suppressed in disabled state)
    if (state !== 'disabled') {
      const microScale = state === 'chase' && visionVisible ? 0.004 : 0.012;
      desiredOffset = clamp(
        desiredOffset + Math.sin(this.microPhase * 2.3) * microScale,
        -maxEyeYawRad,
        maxEyeYawRad,
      );
      desiredPitch = clamp(
        desiredPitch + Math.cos(this.microPhase * 1.7) * (microScale * 0.55),
        -0.45,
        0.55,
      );
    }

    // Saccade speed boost snaps eyes swiftly onto new targets, then holds cleanly
    const effectiveSpeed = turnSpeed * (1 + this.saccadeBoost * 0.9);
    const lerp = Math.min(1, Math.max(0, dt * effectiveSpeed));
    this.eyeYawOffset += (desiredOffset - this.eyeYawOffset) * lerp;
    this.eyePitch += (desiredPitch - this.eyePitch) * lerp;

    const focusRate = desiredFocus > this.eyeFocus ? 6.5 : 2.2;
    this.eyeFocus += (desiredFocus - this.eyeFocus) * Math.min(1, Math.max(0, dt * focusRate));

    out.eyeYawOffset = this.eyeYawOffset;
    out.eyePitch = this.eyePitch;
    out.gazeYaw = bodyYaw + this.eyeYawOffset;
    out.eyeBlink = this.eyeBlink;
    out.eyeFocus = this.eyeFocus;
    return out;
  }
}
