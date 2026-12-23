import type { OwlAnimationPhase, OwlRenderState } from '../scene/owlMesh';

export interface OwlPerch {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface OwlPlayerTarget {
  x: number;
  y: number;
  z: number;
}

export interface OwlShotHit {
  dist: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Verified flat elevated perches derived directly from arena.ts, lockerMesh.ts,
 * cabinetMesh.ts, and metricWallMesh.ts top surfaces so the owl never floats or clips.
 */
export const DEFAULT_OWL_PERCHES: readonly OwlPerch[] = Object.freeze([
  { id: 'vault-left', x: -1.735, y: 2.8, z: 2.225 },
  { id: 'vault-right', x: 1.795, y: 2.8, z: 2.225 },
  { id: 'locker', x: -3.2, y: 2.08, z: 2.2 },
  { id: 'pillar-west', x: -5.0, y: 2.8, z: -2.5 },
  { id: 'pillar-east', x: 5.5, y: 2.8, z: -4.0 },
  { id: 'crouch-arch', x: -5.5, y: 1.68, z: -7.5 },
  { id: 'cabinet-double', x: -8.2, y: 0.935, z: 2.2 },
  { id: 'balcony-north', x: 10.55, y: 3.36, z: -4.8 },
  { id: 'balcony-south', x: 10.55, y: 3.36, z: 1.8 },
  { id: 'metric-wall', x: 0, y: 2.06, z: 11.4 },
]);

const HIT_CENTER_OFFSET_Y = 0.29;
const HIT_RADIUS_PERCHED = 0.38;
const HIT_RADIUS_FLYING = 0.44;
const MAX_HEAD_YAW_RAD = 2.15; // ~123° owl neck rotation
const MAX_HEAD_PITCH_UP = -0.68;
const MAX_HEAD_PITCH_DOWN = 0.88;
const VANISH_DURATION_SEC = 0.28;

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + diff * (1 - Math.exp(-lambda * dt)));
}

/**
 * Autonomous watcher owl AI:
 * - Starts perched visibly overlooking spawn and turns its head to stare at the player.
 * - Periodically takes off along smooth elevated Bezier arcs, flies overhead with
 *   flapping wings and glides, and lands cleanly on another perch near the player.
 * - When shot with the shotgun, it does NOT die/fall — it dissolves straight into black fog.
 */
export class OwlController {
  private readonly perches: readonly OwlPerch[];
  private phase: OwlAnimationPhase = 'perched';
  private currentPerchIndex = 0;
  private targetPerchIndex = 1;
  private vanished = false;
  private vanishProgress = 0;

  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;
  private pitch = 0;
  private roll = 0;

  private headYawOffset = 0;
  private headPitch = 0;
  private headRoll = 0;
  private wingSpread = 0;
  private wingFlapAngle = 0;
  private wingWristFold = 0;
  private tailPitch = 0.25;
  private tailFan = 0.1;
  private legTuck = 0;
  private blink = 0;
  private eyeGlow = 0.45;
  private breath = 0;

  private elapsed = 0;
  private phaseTimer = 0;
  private perchDuration = 6.5;
  private flightDuration = 2.6;
  private wingPhase = 0;
  private blinkTimer = 2.8;
  private blinkProgress = -1;

  // Bezier flight control points
  private flightStartX = 0;
  private flightStartY = 0;
  private flightStartZ = 0;
  private flightCtrlX = 0;
  private flightCtrlY = 0;
  private flightCtrlZ = 0;
  private flightEndX = 0;
  private flightEndY = 0;
  private flightEndZ = 0;
  private prevFlightYaw = 0;

  private readonly state: OwlRenderState;

  constructor(perches: readonly OwlPerch[] = DEFAULT_OWL_PERCHES) {
    this.perches = perches.length > 0 ? perches : DEFAULT_OWL_PERCHES;
    this.state = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      headYawOffset: 0,
      headPitch: 0,
      headRoll: 0,
      wingSpread: 0,
      wingFlapAngle: 0,
      wingWristFold: 0,
      tailPitch: 0.25,
      tailFan: 0.1,
      legTuck: 0,
      blink: 0,
      eyeGlow: 0.45,
      breath: 0,
      vanishProgress: 0,
      phase: 'perched',
      visible: true,
    };
    this.reset();
  }

  public reset(): void {
    this.vanished = false;
    this.vanishProgress = 0;
    this.currentPerchIndex = 0;
    this.targetPerchIndex = this.perches.length > 1 ? 1 : 0;
    const start = this.perches[this.currentPerchIndex];
    this.x = start.x;
    this.y = start.y;
    this.z = start.z;
    // Face toward the player spawn / center of the arena
    this.yaw = Math.atan2(0 - this.x, 8 - this.z);
    this.pitch = 0;
    this.roll = 0;
    this.headYawOffset = 0;
    this.headPitch = 0.2;
    this.headRoll = 0;
    this.wingSpread = 0;
    this.wingFlapAngle = 0;
    this.wingWristFold = 0;
    this.tailPitch = 0.28;
    this.tailFan = 0.08;
    this.legTuck = 0;
    this.blink = 0;
    this.eyeGlow = 0.45;
    this.breath = 0;
    this.phase = 'perched';
    this.phaseTimer = 0;
    this.perchDuration = 6.0;
    this.flightDuration = 2.6;
    this.wingPhase = 0;
    this.blinkTimer = 2.8;
    this.blinkProgress = -1;
    this.elapsed = 0;
    this.syncState();
  }

  public isVanished(): boolean {
    return this.vanished;
  }

  public getPhase(): OwlAnimationPhase {
    return this.phase;
  }

  public getPerches(): readonly OwlPerch[] {
    return this.perches;
  }

  public getCurrentPerch(): OwlPerch {
    return this.perches[this.currentPerchIndex];
  }

  public getPosition(): { x: number; y: number; z: number } {
    return { x: this.x, y: this.y, z: this.z };
  }

  public getHitCenter(): { x: number; y: number; z: number; radius: number } {
    return {
      x: this.x,
      y: this.y + HIT_CENTER_OFFSET_Y,
      z: this.z,
      radius: this.phase === 'perched' ? HIT_RADIUS_PERCHED : HIT_RADIUS_FLYING,
    };
  }

  public getState(): Readonly<OwlRenderState> {
    return this.state;
  }

  /**
   * Analytic ray-sphere hit test against the owl's live body center.
   * Returns null if already vanished, behind the ray origin, or beyond maxRange.
   */
  public testRayHit(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxRange: number,
  ): OwlShotHit | null {
    if (this.vanished) return null;
    const cx = this.x;
    const cy = this.y + HIT_CENTER_OFFSET_Y;
    const cz = this.z;
    const r = this.phase === 'perched' ? HIT_RADIUS_PERCHED : HIT_RADIUS_FLYING;

    const fx = ox - cx;
    const fy = oy - cy;
    const fz = oz - cz;
    const a = dx * dx + dy * dy + dz * dz;
    if (a < 1e-8) return null;
    const b = 2 * (fx * dx + fy * dy + fz * dz);
    const c = fx * fx + fy * fy + fz * fz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const t0 = (-b - sqrtDisc) / (2 * a);
    const t1 = (-b + sqrtDisc) / (2 * a);
    const t = t0 >= 0 ? t0 : t1 >= 0 ? 0 : -1;
    if (t < 0 || t > maxRange) return null;

    return {
      dist: t,
      x: ox + dx * t,
      y: oy + dy * t,
      z: oz + dz * t,
    };
  }

  /**
   * Dissolves the owl into swirling black fog instead of killing it on the floor.
   * Returns true if this call newly vanished the owl.
   */
  public vanishIntoBlackFog(): boolean {
    if (this.vanished) return false;
    this.vanished = true;
    this.vanishProgress = 0;
    this.phase = 'vanished';
    this.phaseTimer = 0;
    this.eyeGlow = 1.0;
    this.syncState();
    return true;
  }

  /** Forces the owl to immediately take off toward a chosen (or best next) perch. */
  public triggerFlightTo(perchIndex?: number): void {
    if (this.vanished || this.perches.length < 2) return;
    let nextIdx = perchIndex;
    if (
      nextIdx === undefined ||
      nextIdx === this.currentPerchIndex ||
      nextIdx < 0 ||
      nextIdx >= this.perches.length
    ) {
      nextIdx = (this.currentPerchIndex + 1) % this.perches.length;
    }
    this.beginTakeoff(nextIdx);
  }

  private pickNextPerch(player: OwlPlayerTarget): number {
    if (this.perches.length <= 1) return this.currentPerchIndex;
    let bestIdx = (this.currentPerchIndex + 1) % this.perches.length;
    let bestScore = -Infinity;

    for (let i = 0; i < this.perches.length; i++) {
      if (i === this.currentPerchIndex) continue;
      const p = this.perches[i];
      const distPlayer = Math.hypot(p.x - player.x, p.z - player.z);
      const distSelf = Math.hypot(p.x - this.x, p.z - this.z);
      const idealDistScore = -Math.abs(distPlayer - 6.2) * 0.8;
      const hopScore = distSelf >= 2.2 && distSelf <= 14.0 ? 2.0 : -1.0;
      const heightBonus = p.y * 0.45;
      const jitter = Math.random() * 2.6;
      const score = idealDistScore + hopScore + heightBonus + jitter;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private beginTakeoff(nextIdx: number): void {
    const dest = this.perches[nextIdx];
    this.targetPerchIndex = nextIdx;
    this.flightStartX = this.x;
    this.flightStartY = this.y;
    this.flightStartZ = this.z;
    this.flightEndX = dest.x;
    this.flightEndY = dest.y;
    this.flightEndZ = dest.z;

    const midX = (this.flightStartX + this.flightEndX) * 0.5;
    const midZ = (this.flightStartZ + this.flightEndZ) * 0.5;
    const dist = Math.hypot(this.flightEndX - this.flightStartX, this.flightEndZ - this.flightStartZ);

    const perpX = dist > 0.01 ? -(this.flightEndZ - this.flightStartZ) / dist : 0;
    const perpZ = dist > 0.01 ? (this.flightEndX - this.flightStartX) / dist : 0;
    const curveOffset = (Math.random() - 0.5) * Math.min(3.2, dist * 0.35);

    this.flightCtrlX = clamp(midX + perpX * curveOffset, -13.0, 13.0);
    this.flightCtrlZ = clamp(midZ + perpZ * curveOffset, -13.0, 13.0);
    this.flightCtrlY = Math.min(
      5.05,
      Math.max(this.flightStartY, this.flightEndY) + 1.45 + Math.min(1.2, dist * 0.14),
    );

    this.flightDuration = clamp(1.35 + dist * 0.24, 1.5, 4.2);
    this.prevFlightYaw = this.yaw;
    this.phase = 'taking_off';
    this.phaseTimer = 0;
  }

  private updateBlink(dt: number): void {
    if (this.vanished) return;
    if (this.blinkProgress >= 0) {
      this.blinkProgress += dt / 0.19;
      if (this.blinkProgress >= 1) {
        this.blink = 0;
        this.blinkProgress = -1;
        this.blinkTimer = 2.6 + Math.random() * 3.8;
      } else {
        this.blink = Math.sin(this.blinkProgress * Math.PI);
      }
      return;
    }
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkProgress = 0;
    }
  }

  private updateHeadTracking(dt: number, player: OwlPlayerTarget, strength: number): void {
    const headY = this.y + 0.44;
    const dx = player.x - this.x;
    const dy = player.y - headY;
    const dz = player.z - this.z;
    const horizDist = Math.hypot(dx, dz);

    const worldTargetYaw = horizDist > 0.05 ? Math.atan2(dx, dz) : this.yaw;
    const relYaw = wrapAngle(worldTargetYaw - this.yaw);
    const desiredHeadYaw = clamp(relYaw * strength, -MAX_HEAD_YAW_RAD, MAX_HEAD_YAW_RAD);
    const desiredHeadPitch = clamp(
      -Math.atan2(dy, Math.max(0.25, horizDist)) * strength,
      MAX_HEAD_PITCH_UP,
      MAX_HEAD_PITCH_DOWN,
    );
    const tiltFactor = clamp(1 - horizDist / 9.0, 0, 1);
    const desiredHeadRoll =
      this.phase === 'perched'
        ? Math.sin(this.elapsed * 0.65) * 0.12 * tiltFactor + clamp(relYaw * 0.1, -0.14, 0.14)
        : 0;

    this.headYawOffset = damp(this.headYawOffset, desiredHeadYaw, 7.5, dt);
    this.headPitch = damp(this.headPitch, desiredHeadPitch, 7.5, dt);
    this.headRoll = damp(this.headRoll, desiredHeadRoll, 4.5, dt);

    const aligned = Math.abs(relYaw) < 2.2 ? 1 : 0.35;
    const nearBoost = clamp(1 - horizDist / 12.0, 0, 1) * aligned;
    const targetGlow =
      0.35 +
      nearBoost * 0.65 +
      (this.phase === 'perched' ? Math.sin(this.elapsed * 2.2) * 0.08 : 0.12);
    this.eyeGlow = damp(this.eyeGlow, clamp(targetGlow, 0.25, 1), 4.0, dt);

    if (this.phase === 'perched' && Math.abs(relYaw) > 1.75) {
      this.yaw = dampAngle(this.yaw, worldTargetYaw, 2.2, dt);
    }
  }

  public update(rawDt: number, player: OwlPlayerTarget): Readonly<OwlRenderState> {
    const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
    this.elapsed += dt;
    this.phaseTimer += dt;
    this.updateBlink(dt);

    if (this.vanished) {
      this.vanishProgress = Math.min(1, this.phaseTimer / VANISH_DURATION_SEC);
      // Rise slightly as it dissolves into the swirling black smoke
      this.y += dt * (1 - this.vanishProgress) * 0.35;
      this.wingSpread = damp(this.wingSpread, 1.0, 12.0, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0.45, 10.0, dt);
      this.eyeGlow = 1.0;
      this.breath = 0;
      this.syncState();
      return this.state;
    }

    const playerDist = Math.hypot(player.x - this.x, player.z - this.z);

    if (this.phase === 'perched') {
      this.breath = Math.sin(this.elapsed * 2.1);
      this.pitch = damp(this.pitch, 0.03, 6.0, dt);
      this.roll = damp(this.roll, 0, 6.0, dt);
      this.wingSpread = damp(this.wingSpread, 0, 7.5, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0, 7.5, dt);
      this.wingWristFold = damp(this.wingWristFold, 0, 7.5, dt);
      this.tailPitch = damp(this.tailPitch, 0.28, 6.0, dt);
      this.tailFan = damp(this.tailFan, 0.08, 6.0, dt);
      this.legTuck = damp(this.legTuck, 0, 8.0, dt);

      this.updateHeadTracking(dt, player, 1.0);

      const spooked = playerDist < 2.15 && Math.abs(player.y - this.y) < 3.0 && this.phaseTimer > 1.8;
      if (spooked || this.phaseTimer >= this.perchDuration) {
        this.beginTakeoff(this.pickNextPerch(player));
      }
    } else if (this.phase === 'taking_off') {
      const takeoffDur = 0.34;
      const t = Math.min(1, this.phaseTimer / takeoffDur);
      this.breath = 0;
      this.wingPhase += dt * 19.5;
      this.wingSpread = damp(this.wingSpread, 1.0, 14.0, dt);
      this.wingFlapAngle = Math.sin(this.wingPhase) * 0.78 + 0.14;
      this.wingWristFold = Math.max(0, Math.cos(this.wingPhase)) * 0.55;
      this.legTuck = damp(this.legTuck, 0.75, 10.0, dt);
      this.tailPitch = damp(this.tailPitch, -0.1, 8.0, dt);
      this.tailFan = damp(this.tailFan, 0.85, 8.0, dt);

      const takeoffYaw = Math.atan2(this.flightEndX - this.x, this.flightEndZ - this.z);
      this.yaw = dampAngle(this.yaw, takeoffYaw, 6.5, dt);
      this.pitch = damp(this.pitch, 0.28, 8.0, dt);
      this.y = this.flightStartY + t * t * 0.35;
      this.updateHeadTracking(dt, player, 0.55);

      if (this.phaseTimer >= takeoffDur) {
        this.phase = 'flying';
        this.phaseTimer = 0;
        this.flightStartY = this.y;
        this.prevFlightYaw = this.yaw;
      }
    } else if (this.phase === 'flying') {
      const t = Math.min(1, this.phaseTimer / this.flightDuration);
      const u = 1 - t;
      const nextX =
        u * u * this.flightStartX + 2 * u * t * this.flightCtrlX + t * t * this.flightEndX;
      const nextY =
        u * u * this.flightStartY + 2 * u * t * this.flightCtrlY + t * t * this.flightEndY;
      const nextZ =
        u * u * this.flightStartZ + 2 * u * t * this.flightCtrlZ + t * t * this.flightEndZ;

      const vx = nextX - this.x;
      const vy = nextY - this.y;
      const vz = nextZ - this.z;
      this.x = nextX;
      this.y = nextY;
      this.z = nextZ;

      const horizSpd = Math.hypot(vx, vz);
      if (horizSpd > 0.0005) {
        const flightYaw = Math.atan2(vx, vz);
        const turnRate = dt > 1e-4 ? wrapAngle(flightYaw - this.prevFlightYaw) / dt : 0;
        this.prevFlightYaw = flightYaw;
        this.yaw = dampAngle(this.yaw, flightYaw, 9.0, dt);
        this.roll = damp(this.roll, clamp(-turnRate * 0.22, -0.52, 0.52), 6.0, dt);
      }

      const slopePitch = -Math.atan2(vy, Math.max(0.01, horizSpd));
      this.pitch = damp(this.pitch, clamp(0.45 + slopePitch * 0.45, -0.1, 0.95), 6.0, dt);

      const isGliding = t > 0.36 && t < 0.72 && vy <= 0.005;
      if (isGliding) {
        this.wingFlapAngle = damp(
          this.wingFlapAngle,
          0.16 + Math.sin(this.elapsed * 3.0) * 0.05,
          6.0,
          dt,
        );
        this.wingWristFold = damp(this.wingWristFold, 0.05, 6.0, dt);
      } else {
        this.wingPhase += dt * (t > 0.76 ? 18.0 : 14.5);
        this.wingFlapAngle = Math.sin(this.wingPhase) * 0.68 + 0.08;
        this.wingWristFold = Math.max(0, Math.cos(this.wingPhase)) * 0.52;
      }
      this.wingSpread = damp(this.wingSpread, 1.0, 10.0, dt);
      this.tailPitch = damp(this.tailPitch, t > 0.7 ? -0.35 : -0.05, 6.0, dt);
      this.tailFan = damp(this.tailFan, t > 0.7 ? 0.92 : 0.42, 6.0, dt);
      this.legTuck = damp(this.legTuck, t > 0.78 ? 0.25 : 0.95, 7.0, dt);
      this.breath = 0;

      this.updateHeadTracking(dt, player, 0.65);

      if (t >= 1) {
        this.currentPerchIndex = this.targetPerchIndex;
        this.phase = 'landing';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'landing') {
      const landDur = 0.42;
      const t = Math.min(1, this.phaseTimer / landDur);
      const dest = this.perches[this.currentPerchIndex];
      this.x = dest.x;
      this.y = dest.y + (1 - t) * (1 - t) * 0.06;
      this.z = dest.z;

      const facePlayerYaw = Math.atan2(player.x - this.x, player.z - this.z);
      this.yaw = dampAngle(this.yaw, facePlayerYaw, 6.5, dt);
      this.pitch = damp(this.pitch, 0.02, 10.0, dt);
      this.roll = damp(this.roll, 0, 10.0, dt);
      this.wingSpread = damp(this.wingSpread, 0, 10.5, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0.15 * (1 - t), 10.0, dt);
      this.wingWristFold = damp(this.wingWristFold, 0.2 * (1 - t), 10.0, dt);
      this.tailPitch = damp(this.tailPitch, 0.28, 8.0, dt);
      this.tailFan = damp(this.tailFan, 0.12, 8.0, dt);
      this.legTuck = damp(this.legTuck, 0, 14.0, dt);
      this.breath = 0;

      this.updateHeadTracking(dt, player, 0.95);

      if (this.phaseTimer >= landDur) {
        this.y = dest.y;
        this.phase = 'perched';
        this.phaseTimer = 0;
        this.perchDuration = 5.0 + Math.random() * 5.0;
      }
    }

    this.syncState();
    return this.state;
  }

  private syncState(): void {
    this.state.x = this.x;
    this.state.y = this.y;
    this.state.z = this.z;
    this.state.yaw = this.yaw;
    this.state.pitch = this.pitch;
    this.state.roll = this.roll;
    this.state.headYawOffset = this.headYawOffset;
    this.state.headPitch = this.headPitch;
    this.state.headRoll = this.headRoll;
    this.state.wingSpread = this.wingSpread;
    this.state.wingFlapAngle = this.wingFlapAngle;
    this.state.wingWristFold = this.wingWristFold;
    this.state.tailPitch = this.tailPitch;
    this.state.tailFan = this.tailFan;
    this.state.legTuck = this.legTuck;
    this.state.blink = this.blink;
    this.state.eyeGlow = this.eyeGlow;
    this.state.breath = this.breath;
    this.state.vanishProgress = this.vanishProgress;
    this.state.phase = this.phase;
    this.state.visible = !(this.vanished && this.vanishProgress >= 1);
  }
}
