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
  /** Optional wall-clearance hints so scans favor open hallways/doorways over drywall. */
  leftBlocked?: boolean;
  rightBlocked?: boolean;
  /** Optional peripheral suspicion level (0..1) so eyes narrow and double-take before locking chase. */
  awareness?: number;
  /** Optional subtle peripheral target glimpse so eyes flick toward edge movement during buildup. */
  peripheralVisible?: boolean;
  /** Optional exit-lead world point so eyes track slightly past cover when player slips out of sight. */
  hasLeadTarget?: boolean;
  leadX?: number;
  leadZ?: number;
}

export interface GazeResult {
  eyeYawOffset: number;
  eyePitch: number;
  gazeYaw: number;
  eyeBlink: number;
  eyeFocus: number;
  eyeAwareness?: number;
  eyeSpotShock?: number;
  eyeTired?: number;
}

const BLINK_CLOSE_DUR = 0.055;
const BLINK_HOLD_DUR = 0.042;
const BLINK_OPEN_DUR = 0.110;
const BLINK_TOTAL_DUR = BLINK_CLOSE_DUR + BLINK_HOLD_DUR + BLINK_OPEN_DUR;
const POST_BLINK_REFOCUS_DUR = 0.11;
const SECTOR_COUNT = 5;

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
  private eyeYawVel = 0;
  private eyePitchVel = 0;

  private glanceTimer = 0;
  private glanceWorldYaw = 0;
  private glancePitch = 0;

  private blinkCooldown = 3.1;
  private blinkActive = false;
  private blinkTime = 0;
  private doubleBlinkPending = false;
  private lastScanTargetYaw = 0;
  private postBlinkRefocusTimer = 0;
  private spotShock = 0;
  private tiredness = 0;

  // 5 relative yaw-sector ages so patrol/search eyes prioritize unseen open areas
  private readonly sectorAges = new Float32Array(SECTOR_COUNT);
  private lastSeenHoldTimer = 0;
  private lastSeenHoldYaw = 0;
  private lastSeenHoldPitch = 0;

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
    this.eyeYawVel = 0;
    this.eyePitchVel = 0;
    this.glanceTimer = 0;
    this.glanceWorldYaw = 0;
    this.glancePitch = 0;
    this.blinkCooldown = 2.6 + Math.random() * 1.4;
    this.blinkActive = false;
    this.blinkTime = 0;
    this.doubleBlinkPending = false;
    this.lastScanTargetYaw = 0;
    this.postBlinkRefocusTimer = 0;
    this.spotShock = 0;
    this.tiredness = 0;
    this.sectorAges.fill(4.0);
    this.sectorAges[2] = 0;
    this.lastSeenHoldTimer = 0;
    this.lastSeenHoldYaw = 0;
    this.lastSeenHoldPitch = 0;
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

  public clearGlance(): void {
    this.glanceTimer = 0;
  }

  public triggerGlanceToward(
    worldX: number,
    worldZ: number,
    bodyX: number,
    bodyZ: number,
    duration = 0.65,
    pitch = 0,
  ): void {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) return;
    const dx = worldX - bodyX;
    const dz = worldZ - bodyZ;
    if (dx * dx + dz * dz < 0.04) return;
    this.glanceWorldYaw = Math.atan2(dx, dz);
    this.glancePitch = Number.isFinite(pitch) ? clamp(pitch, -0.35, 0.45) : 0;
    this.glanceTimer = Number.isFinite(duration) ? Math.max(0, duration) : 0.65;
    this.saccadeBoost = 1.0;
  }

  public triggerLookBackAt(worldX: number, worldZ: number, bodyX: number, bodyZ: number, pitch = 0.08): void {
    this.triggerGlanceToward(worldX, worldZ, bodyX, bodyZ, 0.85, pitch);
    this.tiredness = Math.min(1, this.tiredness + 0.65);
  }

  public triggerSpotShock(): void {
    this.spotShock = 1.0;
    this.tiredness = 0;
    this.blinkActive = false;
    this.eyeBlink = 0;
  }

  public triggerItemGlance(
    worldX: number,
    worldY: number,
    worldZ: number,
    bodyX: number,
    bodyY: number,
    bodyZ: number,
    eyeHeight: number,
    duration = 0.55,
  ): void {
    const gdx = worldX - bodyX;
    const gdz = worldZ - bodyZ;
    const horiz = Math.max(0.35, Math.sqrt(gdx * gdx + gdz * gdz));
    const pitch = -Math.atan2(worldY - (bodyY + eyeHeight), horiz);
    this.triggerGlanceToward(worldX, worldZ, bodyX, bodyZ, duration, pitch);
  }

  public isRefocusingAfterBlink(): boolean {
    return this.postBlinkRefocusTimer > 0;
  }

  public getSpotShock(): number {
    return this.spotShock;
  }

  public getTiredness(): number {
    return this.tiredness;
  }

  private pickBestSectorSide(
    preferredSign: number,
    leftBlocked: boolean,
    rightBlocked: boolean,
  ): number {
    if (leftBlocked && !rightBlocked) return 1;
    if (rightBlocked && !leftBlocked) return -1;
    // Compare left (bins 0,1) vs right (bins 3,4) staleness to avoid re-scanning the same side
    const leftAge = this.sectorAges[0] + this.sectorAges[1];
    const rightAge = this.sectorAges[3] + this.sectorAges[4];
    if (Math.abs(leftAge - rightAge) > 1.2) {
      return leftAge > rightAge ? -1 : 1;
    }
    return preferredSign;
  }

  private stepBlink(
    dt: number,
    state: EnemyAIState,
    stateChanged: boolean,
    suppressRandomBlink: boolean,
  ): void {
    if (state === 'disabled') {
      this.blinkActive = false;
      this.doubleBlinkPending = false;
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
        // Brief post-blink re-focus window just like real eyes readjusting after reopening
        this.postBlinkRefocusTimer = POST_BLINK_REFOCUS_DUR;
        if (this.doubleBlinkPending) {
          this.doubleBlinkPending = false;
          this.blinkCooldown = 0.11 + Math.random() * 0.05;
        } else {
          // Occasional natural double-blink on patrol (rare on search, never during chase)
          if (state === 'patrol' && !suppressRandomBlink && Math.random() < 0.18) {
            this.doubleBlinkPending = true;
            this.blinkCooldown = 0.12 + Math.random() * 0.06;
          } else {
            this.blinkCooldown =
              state === 'chase'
                ? 6.4 + Math.random() * 3.8
                : state === 'search'
                  ? 3.2 + Math.random() * 2.2
                  : 2.4 + Math.random() * 2.4;
          }
        }
      }
      return;
    }

    this.eyeBlink = 0;
    // Unblinking predatory glare while actively tracking a visible or highly suspicious target
    if (suppressRandomBlink) {
      this.blinkCooldown = Math.max(this.blinkCooldown, 0.35);
      return;
    }
    this.blinkCooldown -= dt;
    if (this.blinkCooldown <= 0) {
      this.triggerBlink();
    }
  }

  public update(input: GazeUpdateInput, out: GazeResult): GazeResult {
    const {
      dt: rawDt,
      state,
      prevState,
      bodyX,
      bodyY,
      bodyZ,
      bodyYaw,
      eyeHeight,
      maxEyeYawRad: rawMaxYaw,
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
      leftBlocked = false,
      rightBlocked = false,
      awareness = 0,
      peripheralVisible = false,
      hasLeadTarget = false,
      leadX = 0,
      leadZ = 0,
    } = input;

    const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.1) : 0;
    const maxEyeYawRad = Number.isFinite(rawMaxYaw) ? Math.max(0, rawMaxYaw) : 0.78;
    const safeAwareness = Number.isFinite(awareness) ? clamp(awareness, 0, 1) : 0;

    if (this.postBlinkRefocusTimer > 0) {
      this.postBlinkRefocusTimer = Math.max(0, this.postBlinkRefocusTimer - dt);
    }
    this.spotShock = Math.max(0, this.spotShock - dt * 2.8);
    this.tiredness =
      state === 'chase' || safeAwareness > 0.25
        ? Math.max(0, this.tiredness - dt * 3.0)
        : Math.max(0, this.tiredness - dt * 0.28);

    // Update relative sector attention memory so patrol/search eyes sweep stale areas first
    const activeBin =
      maxEyeYawRad > 0.05
        ? clamp(Math.floor(((this.eyeYawOffset / maxEyeYawRad) * 0.5 + 0.5) * SECTOR_COUNT), 0, SECTOR_COUNT - 1)
        : 2;
    for (let b = 0; b < SECTOR_COUNT; b++) {
      this.sectorAges[b] = b === activeBin ? 0 : Math.min(12.0, this.sectorAges[b] + dt);
    }

    const stateChanged = state !== prevState;
    if (stateChanged) {
      this.scanTimer = 0.08;
      this.scanStep = 0;
      this.saccadeBoost = 1.0;
    }

    if (visionVisible && hasTarget) {
      this.glanceTimer = 0;
      this.lastSeenHoldTimer = 0.55;
      const dx = targetX - bodyX;
      const dz = targetZ - bodyZ;
      if (dx * dx + dz * dz > 0.04) {
        this.lastSeenHoldYaw = Math.atan2(dx, dz);
        this.lastSeenHoldPitch = clamp(
          -Math.atan2(targetY - (bodyY + eyeHeight), Math.max(0.25, Math.sqrt(dx * dx + dz * dz))),
          -0.52,
          0.55,
        );
      }
    } else if (this.lastSeenHoldTimer > 0) {
      this.lastSeenHoldTimer = Math.max(0, this.lastSeenHoldTimer - dt);
    }

    this.microPhase += dt * (state === 'chase' ? 3.2 : state === 'search' ? 2.1 : 1.35);
    this.saccadeBoost = Math.max(0, this.saccadeBoost - dt * 3.8);
    const suppressRandomBlink = visionVisible || safeAwareness >= 0.45;
    this.stepBlink(dt, state, stateChanged, suppressRandomBlink);

    let desiredOffset = 0;
    let desiredPitch = 0;
    let desiredFocus = 0;
    let turnSpeed = 5.0;

    if (state === 'disabled') {
      desiredOffset = 0;
      desiredPitch = 0;
      desiredFocus = 0;
      turnSpeed = 3.2;
    } else if (this.glanceTimer > 0) {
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
    } else if (peripheralVisible && hasTarget) {
      // Curious peripheral double-take: eyes dart right toward edge movement so the player feels spotted
      const dx = targetX - bodyX;
      const dz = targetZ - bodyZ;
      const horiz = Math.sqrt(dx * dx + dz * dz);
      if (horiz > 0.05) {
        const worldYaw = Math.atan2(dx, dz);
        desiredOffset = clamp(normalizeAngle(worldYaw - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
        const dy = targetY - (bodyY + eyeHeight);
        desiredPitch = clamp(-Math.atan2(dy, Math.max(0.25, horiz)), -0.46, 0.50);
      }
      desiredFocus = 0.48 + safeAwareness * 0.42;
      turnSpeed = 10.2;
    } else if ((state === 'chase' || visionVisible) && hasTarget) {
      // Direct locked pursuit gaze when visible; brief last-movement lead past cover when lost
      if (!visionVisible && hasLeadTarget) {
        const dx = leadX - bodyX;
        const dz = leadZ - bodyZ;
        const horiz = Math.sqrt(dx * dx + dz * dz);
        if (horiz > 0.05) {
          desiredOffset = clamp(normalizeAngle(Math.atan2(dx, dz) - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
          const dy = targetY - (bodyY + eyeHeight);
          desiredPitch = clamp(-Math.atan2(dy, Math.max(0.25, horiz)), -0.52, 0.55);
        }
      } else if (!visionVisible && !hasCornerLookAhead && this.lastSeenHoldTimer > 0) {
        desiredOffset = clamp(normalizeAngle(this.lastSeenHoldYaw - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
        desiredPitch = this.lastSeenHoldPitch;
      } else {
        const aimX = !visionVisible && hasCornerLookAhead ? cornerX : targetX;
        const aimZ = !visionVisible && hasCornerLookAhead ? cornerZ : targetZ;
        const dx = aimX - bodyX;
        const dz = aimZ - bodyZ;
        const horiz = Math.sqrt(dx * dx + dz * dz);
        if (horiz > 0.05) {
          const worldYaw = Math.atan2(dx, dz);
          desiredOffset = clamp(normalizeAngle(worldYaw - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
          const dy = targetY - (bodyY + eyeHeight);
          const tdx = targetX - bodyX;
          const tdz = targetZ - bodyZ;
          desiredPitch = clamp(
            -Math.atan2(dy, Math.max(0.25, Math.sqrt(tdx * tdx + tdz * tdz))),
            -0.52,
            0.55,
          );
        }
      }
      const distNorm =
        Number.isFinite(visionDistance) && sightRangeStand > 0
          ? clamp(1 - visionDistance / sightRangeStand, 0, 1)
          : 0.45;
      desiredFocus = visionVisible ? 0.72 + distNorm * 0.28 : 0.68;
      turnSpeed = visionVisible ? 13.5 : 10.5;
    } else if (state === 'search' && hasTarget && !isSearchArrived) {
      // Eyes track upcoming corner first when rounding doorways, otherwise lock onto noise/last-known spot
      const aimX = hasCornerLookAhead ? cornerX : targetX;
      const aimZ = hasCornerLookAhead ? cornerZ : targetZ;
      const dx = aimX - bodyX;
      const dz = aimZ - bodyZ;
      const horiz = Math.sqrt(dx * dx + dz * dz);
      if (horiz > 0.2) {
        const worldYaw = Math.atan2(dx, dz);
        desiredOffset = clamp(normalizeAngle(worldYaw - bodyYaw), -maxEyeYawRad, maxEyeYawRad);
        const dy = targetY - (bodyY + eyeHeight);
        desiredPitch = clamp(-Math.atan2(dy, horiz), -0.46, 0.42);
      }
      desiredFocus = 0.56;
      turnSpeed = 9.2;
    } else if (state === 'search' && isSearchArrived) {
      // Deliberate saccadic room sweep biased toward unseen clear sectors, floor, and balcony
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        const scale = maxEyeYawRad / 0.78;
        const step = this.scanStep % 5;
        this.scanStep++;
        if (step === 0) {
          const sign = this.pickBestSectorSide(-1, leftBlocked, rightBlocked);
          this.scanTargetYaw = sign * (0.64 + Math.random() * 0.14) * scale;
          this.scanTargetPitch = 0.08;
          this.scanTimer = 0.68 + Math.random() * 0.28;
        } else if (step === 1) {
          const sign = this.pickBestSectorSide(1, leftBlocked, rightBlocked);
          this.scanTargetYaw = sign * (0.64 + Math.random() * 0.14) * scale;
          this.scanTargetPitch = 0.06;
          this.scanTimer = 0.68 + Math.random() * 0.30;
        } else if (step === 2) {
          const sign = this.pickBestSectorSide(Math.random() < 0.5 ? -1 : 1, leftBlocked, rightBlocked);
          this.scanTargetYaw = sign * 0.34 * scale;
          this.scanTargetPitch = 0.22; // checks low under tables/furniture
          this.scanTimer = 0.56 + Math.random() * 0.24;
        } else if (step === 3) {
          const sign = this.pickBestSectorSide(Math.random() < 0.5 ? -1 : 1, leftBlocked, rightBlocked);
          this.scanTargetYaw = sign * 0.28 * scale;
          this.scanTargetPitch = -(0.24 + Math.random() * 0.14); // checks up toward stairs/balcony
          this.scanTimer = 0.62 + Math.random() * 0.28;
        } else {
          this.scanTargetYaw = 0;
          this.scanTargetPitch = 0.02;
          this.scanTimer = 0.52 + Math.random() * 0.24;
        }
        // Natural saccade-linked blink on big rapid gaze shifts (gives player brief fair opening)
        if (
          !suppressRandomBlink &&
          Math.abs(this.scanTargetYaw - this.lastScanTargetYaw) > 0.72 &&
          Math.random() < 0.28
        ) {
          this.triggerBlink();
        }
        this.lastScanTargetYaw = this.scanTargetYaw;
        this.saccadeBoost = 1.0;
      }
      desiredOffset = clamp(this.scanTargetYaw, -maxEyeYawRad, maxEyeYawRad);
      desiredPitch = this.scanTargetPitch;
      desiredFocus = 0.48 + safeAwareness * 0.2;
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
      // Patrol: natural saccade + fixation sequence favoring open/unseen directions and upward glances
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        const maxScan = isPaused ? maxEyeYawRad : maxEyeYawRad * 0.80;
        const minPauseScan = Math.min(0.46, maxScan * 0.65);
        const spanPauseScan = Math.max(0, maxScan - minPauseScan);
        const minWalkScan = Math.min(0.34, maxScan * 0.55);
        const spanWalkScan = Math.max(0, maxScan - minWalkScan);
        const step = this.scanStep % 4;
        this.scanStep++;
        if (isPaused) {
          if (step === 0) {
            const sign = this.pickBestSectorSide(-1, leftBlocked, rightBlocked);
            this.scanTargetYaw = sign * (minPauseScan + Math.random() * spanPauseScan);
            this.scanTargetPitch = 0.04;
            this.scanTimer = 0.62 + Math.random() * 0.32;
          } else if (step === 1) {
            const sign = this.pickBestSectorSide(1, leftBlocked, rightBlocked);
            this.scanTargetYaw = sign * (minPauseScan + Math.random() * spanPauseScan);
            this.scanTargetPitch = 0.06;
            this.scanTimer = 0.62 + Math.random() * 0.32;
          } else if (step === 2) {
            const sign = this.pickBestSectorSide(Math.random() < 0.5 ? -1 : 1, leftBlocked, rightBlocked);
            this.scanTargetYaw = sign * Math.min(0.22, maxScan);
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
            this.scanTargetYaw = (Math.random() - 0.5) * Math.min(0.55, maxScan * 1.1);
            this.scanTargetPitch = -(0.18 + Math.random() * 0.16);
            this.scanTimer = 0.68 + Math.random() * 0.42;
          } else {
            const sign = this.pickBestSectorSide(roll < 0.70 ? -1 : 1, leftBlocked, rightBlocked);
            this.scanTargetYaw = sign * (minWalkScan + Math.random() * spanWalkScan);
            this.scanTargetPitch = 0.02 + Math.random() * 0.05;
            this.scanTimer = 0.78 + Math.random() * 0.60;
          }
        }
        if (
          !suppressRandomBlink &&
          Math.abs(this.scanTargetYaw - this.lastScanTargetYaw) > 0.68 &&
          Math.random() < 0.24
        ) {
          this.triggerBlink();
        }
        this.lastScanTargetYaw = this.scanTargetYaw;
        this.saccadeBoost = 0.9;
      }
      desiredOffset = clamp(this.scanTargetYaw, -maxEyeYawRad, maxEyeYawRad);
      desiredPitch = this.scanTargetPitch;
      desiredFocus = (isPaused ? 0.22 : 0.14) + safeAwareness * 0.35;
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

    // Frame-rate independent smooth eye motion with angular velocity caps so the FOV cone
    // sweeps naturally instead of snapping 15-20 degrees in a single frame.
    const isUrgent = (state === 'chase' && visionVisible) || this.glanceTimer > 0;
    const isPeripheral = Boolean(peripheralVisible && hasTarget);
    const maxYawRate =
      state === 'disabled'
        ? 3.0
        : isUrgent
          ? 8.2
          : isPeripheral
            ? 5.4
            : state === 'search'
              ? 4.6
              : hasCornerLookAhead && !isPaused
                ? 4.8
                : 3.8;
    const maxPitchRate = isUrgent ? 4.2 : isPeripheral ? 3.2 : 2.6;

    const effectiveSpeed = turnSpeed * (1 + this.saccadeBoost * 0.45);
    const lerp = dt > 0 ? 1 - Math.exp(-effectiveSpeed * dt) : 0;
    const maxYawStep = maxYawRate * dt;
    const maxPitchStep = maxPitchRate * dt;

    // Blend damped exponential step clamped by max angular velocity (zero snap, zero overshoot)
    const rawYawDelta = (desiredOffset - this.eyeYawOffset) * lerp;
    const targetYawStep = clamp(rawYawDelta, -maxYawStep, maxYawStep);
    const velRate = isUrgent ? 58 : isPeripheral ? 34 : 22;
    const velAlpha = dt > 0 ? 1 - Math.exp(-velRate * dt) : 0;
    const targetYawVel = dt > 1e-6 ? targetYawStep / dt : 0;
    this.eyeYawVel += (targetYawVel - this.eyeYawVel) * velAlpha;
    const appliedYawDelta = clamp(this.eyeYawVel * dt, -maxYawStep, maxYawStep);
    this.eyeYawOffset = clamp(this.eyeYawOffset + appliedYawDelta, -maxEyeYawRad, maxEyeYawRad);
    if (Math.abs(desiredOffset - this.eyeYawOffset) < 0.0005 && Math.abs(this.eyeYawVel) < 0.05) {
      this.eyeYawOffset = desiredOffset;
      this.eyeYawVel = 0;
    }

    const rawPitchDelta = (desiredPitch - this.eyePitch) * lerp;
    const targetPitchStep = clamp(rawPitchDelta, -maxPitchStep, maxPitchStep);
    const targetPitchVel = dt > 1e-6 ? targetPitchStep / dt : 0;
    this.eyePitchVel += (targetPitchVel - this.eyePitchVel) * velAlpha;
    const appliedPitchDelta = clamp(this.eyePitchVel * dt, -maxPitchStep, maxPitchStep);
    this.eyePitch = clamp(this.eyePitch + appliedPitchDelta, -0.52, 0.55);
    if (Math.abs(desiredPitch - this.eyePitch) < 0.0005 && Math.abs(this.eyePitchVel) < 0.05) {
      this.eyePitch = desiredPitch;
      this.eyePitchVel = 0;
    }

    const focusRate = desiredFocus > this.eyeFocus ? 5.2 : 2.0;
    const focusLerp = dt > 0 ? 1 - Math.exp(-focusRate * dt) : 0;
    this.eyeFocus += (desiredFocus - this.eyeFocus) * focusLerp;

    out.eyeYawOffset = this.eyeYawOffset;
    out.eyePitch = this.eyePitch;
    out.gazeYaw = bodyYaw + this.eyeYawOffset;
    out.eyeBlink = this.eyeBlink;
    out.eyeFocus = this.eyeFocus;
    out.eyeAwareness = safeAwareness;
    out.eyeSpotShock = this.spotShock;
    out.eyeTired = this.tiredness;
    return out;
  }
}
