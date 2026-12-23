import type { OwlAnimationPhase, OwlRenderState } from '../scene/owlMesh';
import type { ColliderBox } from '../types';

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

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Verified flat elevated perches derived from arena.ts, lockerMesh.ts,
 * cabinetMesh.ts, and metricWallMesh.ts top surfaces.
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

// Scaled to OWL_MODEL_SCALE = 0.62 (~0.34m perched height)
const HIT_CENTER_OFFSET_Y = 0.18;
const HIT_RADIUS_PERCHED = 0.27;
const HIT_RADIUS_FLYING = 0.33;

const MAX_HEAD_YAW_RAD = 2.15;
const MAX_HEAD_PITCH_UP = -0.68;
const MAX_HEAD_PITCH_DOWN = 0.88;
const VANISH_DURATION_SEC = 0.28;

// Repositioning & noise reaction thresholds
const PLAYER_FAR_DIST = 9.5;
const REPOSITION_PATIENCE_MIN = 16.0;
const REPOSITION_PATIENCE_RANGE = 8.0;
const LOUD_SOUND_THRESHOLD = 0.48;
const STARTLE_DURATION_SEC = 0.24;
const ALERT_HOLD_SEC = 2.6;
const DEFAULT_HEAR_RADIUS = 16.0;

// Collision-free flight margins (wider than wings/talons so nothing clips)
const FLIGHT_PAD_XZ = 0.35;
const FLIGHT_PAD_Y = 0.24;
const BODY_PUSH_RADIUS_XZ = 0.27;
const BODY_PUSH_HEIGHT = 0.32;
const ARENA_MIN = -14.15;
const ARENA_MAX = 14.15;
const CEILING_MAX_Y = 5.1;
const MIN_FLIGHT_Y = 0.55;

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

function evalCatmullRom(pts: readonly Vec3[], t: number, out: Vec3): void {
  const n = pts.length;
  if (n === 0) return;
  if (n === 1) {
    out.x = pts[0].x;
    out.y = pts[0].y;
    out.z = pts[0].z;
    return;
  }
  const scaled = clamp(t, 0, 1) * (n - 1);
  const seg = Math.min(n - 2, Math.floor(scaled));
  const u = scaled - seg;
  const u2 = u * u;
  const u3 = u2 * u;

  const p0 = pts[Math.max(0, seg - 1)];
  const p1 = pts[seg];
  const p2 = pts[seg + 1];
  const p3 = pts[Math.min(n - 1, seg + 2)];

  out.x =
    0.5 *
    (2 * p1.x +
      (-p0.x + p2.x) * u +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3);
  out.y =
    0.5 *
    (2 * p1.y +
      (-p0.y + p2.y) * u +
      (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 +
      (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3);
  out.z =
    0.5 *
    (2 * p1.z +
      (-p0.z + p2.z) * u +
      (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * u2 +
      (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * u3);
}

function pointHitsCollider(
  x: number,
  y: number,
  z: number,
  colliders: readonly ColliderBox[],
  padXZ: number,
  padY: number,
): boolean {
  if (x < ARENA_MIN || x > ARENA_MAX || z < ARENA_MIN || z > ARENA_MAX || y > CEILING_MAX_Y) {
    return true;
  }
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.maxY <= 0.05) continue;
    if (
      x > b.minX - padXZ &&
      x < b.maxX + padXZ &&
      z > b.minZ - padXZ &&
      z < b.maxZ + padXZ &&
      y > b.minY - padY &&
      y < b.maxY + padY
    ) {
      return true;
    }
  }
  return false;
}

function maxObstacleHeightAlongCorridor(
  a: Vec3,
  b: Vec3,
  colliders: readonly ColliderBox[],
  padXZ: number,
): number {
  let maxY = Math.max(a.y, b.y);
  const steps = 16;
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (box.disabled || box.maxY <= 0.05) continue;
      if (
        x > box.minX - padXZ &&
        x < box.maxX + padXZ &&
        z > box.minZ - padXZ &&
        z < box.maxZ + padXZ
      ) {
        if (box.maxY > maxY) maxY = box.maxY;
      }
    }
  }
  return maxY;
}

function isSplineClear(
  pts: readonly Vec3[],
  colliders: readonly ColliderBox[],
  padXZ: number,
  padY: number,
): boolean {
  if (colliders.length === 0) return true;
  const tmp: Vec3 = { x: 0, y: 0, z: 0 };
  const samples = 40;
  for (let i = 2; i <= samples - 2; i++) {
    evalCatmullRom(pts, i / samples, tmp);
    if (pointHitsCollider(tmp.x, tmp.y, tmp.z, colliders, padXZ, padY)) return false;
  }
  return true;
}

/**
 * Clean from-scratch Owl State System:
 *
 *   perched  ──(far player patience)──▶ taking_off ─▶ flying ─▶ landing ─▶ perched
 *     │ ▲                                  ▲
 *     │ │ (calm timeout)                   │ (after startle flare)
 *     ▼ │                                  │
 *   alert ──(loud sound)──▶ startled ──────┘ (flees to perch farthest from noise!)
 *
 *   perched/any ──(shot)──▶ vanished (dissolves into black fog)
 */
export class OwlController {
  private readonly perches: readonly OwlPerch[];
  private colliders: readonly ColliderBox[];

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

  // Head tracking & owl mannerisms
  private headYawOffset = 0;
  private headPitch = 0;
  private headRoll = 0;
  private headBobX = 0;
  private headBobY = 0;
  private headTargetYaw = 0;
  private saccadeTimer = 0;

  // Pose channels
  private wingSpread = 0;
  private wingFlapAngle = 0;
  private wingWristFold = 0;
  private wingTwist = 0;
  private wingPuff = 0;
  private tailPitch = 0.25;
  private tailFan = 0.06;
  private legTuck = 0;
  private blink = 0;
  private eyeFocus = 0.35;
  private breath = 0;
  private tuftAlert = 0.72;

  // State machine timers & memory
  private elapsed = 0;
  private phaseTimer = 0;
  private farPatienceTimer = 0;
  private repositionThreshold = REPOSITION_PATIENCE_MIN;
  private alertTimer = 0;
  private lookOverride: Vec3 | null = null;
  private pendingFleeSource: Vec3 | null = null;
  private settleBounce = 0;

  // Blink state
  private blinkTimer = 2.6;
  private blinkProgress = -1;
  private doubleBlinkQueued = false;

  // Flight spline & kinematics
  private flightWaypoints: Vec3[] = [];
  private readonly sampleTmp: Vec3 = { x: 0, y: 0, z: 0 };
  private flightStartY = 0;
  private flightDuration = 3.0;
  private wingPhase = 0;
  private prevFlightYaw = 0;
  private takeoffTargetX = 0;
  private takeoffTargetZ = 0;

  private readonly state: OwlRenderState;

  constructor(
    perches: readonly OwlPerch[] = DEFAULT_OWL_PERCHES,
    colliders: readonly ColliderBox[] = [],
  ) {
    this.perches = perches.length > 0 ? perches : DEFAULT_OWL_PERCHES;
    this.colliders = colliders;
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
      headBobX: 0,
      headBobY: 0,
      wingSpread: 0,
      wingFlapAngle: 0,
      wingWristFold: 0,
      wingTwist: 0,
      wingPuff: 0,
      tailPitch: 0.25,
      tailFan: 0.06,
      legTuck: 0,
      blink: 0,
      eyeFocus: 0.35,
      breath: 0,
      tuftAlert: 0.72,
      vanishProgress: 0,
      phase: 'perched',
      visible: true,
    };
    this.reset();
  }

  public setColliders(colliders: readonly ColliderBox[]): void {
    this.colliders = colliders;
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
    this.yaw = Math.atan2(0 - this.x, 8 - this.z);
    this.pitch = 0.04;
    this.roll = 0;

    this.headYawOffset = 0;
    this.headPitch = 0.16;
    this.headRoll = 0;
    this.headBobX = 0;
    this.headBobY = 0;
    this.headTargetYaw = 0;
    this.saccadeTimer = 0;

    this.wingSpread = 0;
    this.wingFlapAngle = 0;
    this.wingWristFold = 0;
    this.wingTwist = 0;
    this.wingPuff = 0;
    this.tailPitch = 0.25;
    this.tailFan = 0.06;
    this.legTuck = 0;
    this.blink = 0;
    this.eyeFocus = 0.35;
    this.breath = 0;
    this.tuftAlert = 0.72;

    this.phase = 'perched';
    this.elapsed = 0;
    this.phaseTimer = 0;
    this.farPatienceTimer = 0;
    this.repositionThreshold = REPOSITION_PATIENCE_MIN + Math.random() * REPOSITION_PATIENCE_RANGE;
    this.alertTimer = 0;
    this.lookOverride = null;
    this.pendingFleeSource = null;
    this.settleBounce = 0;

    this.blinkTimer = 2.6;
    this.blinkProgress = -1;
    this.doubleBlinkQueued = false;
    this.flightWaypoints = [];
    this.wingPhase = 0;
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
      radius: this.phase === 'perched' || this.phase === 'alert' || this.phase === 'startled'
        ? HIT_RADIUS_PERCHED
        : HIT_RADIUS_FLYING,
    };
  }

  public getState(): Readonly<OwlRenderState> {
    return this.state;
  }

  /**
   * Notifies the owl of a world sound (item drop, slam, hard landing, shotgun blast, etc.).
   * - Quiet nearby sounds make it snap its head in `alert`.
   * - Loud sounds scare it into `startled`, puffing its feathers and fleeing far away!
   * Returns true if the sound scared the owl into flying away.
   */
  public notifyNoise(
    x: number,
    y: number,
    z: number,
    loudness: number,
    radius = DEFAULT_HEAR_RADIUS,
  ): boolean {
    if (this.vanished) return false;
    if (this.phase === 'taking_off' || this.phase === 'flying' || this.phase === 'landing') {
      return false;
    }
    const dist = Math.hypot(x - this.x, y - this.y, z - this.z);
    const maxHear = Math.max(radius, DEFAULT_HEAR_RADIUS * clamp(loudness, 0.4, 1.5));
    if (dist > maxHear) return false;

    const effectiveIntensity = loudness * (1 - clamp(dist / (maxHear * 1.15), 0, 0.65));
    this.lookOverride = { x, y, z };

    if (loudness >= LOUD_SOUND_THRESHOLD || effectiveIntensity >= 0.36) {
      // Loud sound: scared! Flare wings/tufts briefly then flee farthest from the sound.
      this.phase = 'startled';
      this.phaseTimer = 0;
      this.pendingFleeSource = { x, y, z };
      this.farPatienceTimer = 0;
      this.blinkProgress = -1;
      this.blink = 0;
      this.eyeFocus = 1.0;
      this.syncState();
      return true;
    }

    // Soft sound: briefly become alert and glance toward the sound without leaving perch
    if (this.phase === 'perched') {
      this.phase = 'alert';
      this.phaseTimer = 0;
    }
    this.alertTimer = ALERT_HOLD_SEC;
    this.syncState();
    return false;
  }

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
    const hit = this.getHitCenter();
    const fx = ox - hit.x;
    const fy = oy - hit.y;
    const fz = oz - hit.z;
    const a = dx * dx + dy * dy + dz * dz;
    if (a < 1e-8) return null;
    const b = 2 * (fx * dx + fy * dy + fz * dz);
    const c = fx * fx + fy * fy + fz * fz - hit.radius * hit.radius;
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

  public vanishIntoBlackFog(): boolean {
    if (this.vanished) return false;
    this.vanished = true;
    this.vanishProgress = 0;
    this.phase = 'vanished';
    this.phaseTimer = 0;
    this.eyeFocus = 1.0;
    this.syncState();
    return true;
  }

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

  /** Picks a vantage perch nearer the player when relocating calmly. */
  private pickPerchNearPlayer(player: OwlPlayerTarget): number {
    if (this.perches.length <= 1) return this.currentPerchIndex;
    let bestIdx = (this.currentPerchIndex + 1) % this.perches.length;
    let bestScore = -Infinity;

    for (let i = 0; i < this.perches.length; i++) {
      if (i === this.currentPerchIndex) continue;
      const p = this.perches[i];
      const distPlayer = Math.hypot(p.x - player.x, p.z - player.z);
      const distSelf = Math.hypot(p.x - this.x, p.z - this.z);
      // Strongly prefer closer elevated vantages (~4.5–7m away)
      const nearScore = -Math.abs(distPlayer - 5.5) * 1.15;
      const hopScore = distSelf >= 2.0 ? 1.5 : -2.0;
      const heightBonus = p.y * 0.4;
      const jitter = Math.random() * 1.2;
      const score = nearScore + hopScore + heightBonus + jitter;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /** Picks the safest elevated perch FARTHEST away from a scary loud sound. */
  private pickPerchAwayFrom(source: Vec3): number {
    if (this.perches.length <= 1) return this.currentPerchIndex;
    let bestIdx = (this.currentPerchIndex + 1) % this.perches.length;
    let bestScore = -Infinity;

    for (let i = 0; i < this.perches.length; i++) {
      if (i === this.currentPerchIndex) continue;
      const p = this.perches[i];
      const distSound = Math.hypot(p.x - source.x, p.z - source.z);
      const heightBonus = p.y * 0.85; // owls flee to higher safer perches
      const score = distSound + heightBonus + Math.random() * 0.8;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private planFlightPath(start: Vec3, dest: Vec3): Vec3[] {
    const startClear: Vec3 = {
      x: start.x,
      y: Math.min(CEILING_MAX_Y - 0.15, start.y + 0.36),
      z: start.z,
    };
    const destClear: Vec3 = {
      x: dest.x,
      y: Math.min(CEILING_MAX_Y - 0.15, dest.y + 0.34),
      z: dest.z,
    };

    const dx = destClear.x - startClear.x;
    const dz = destClear.z - startClear.z;
    const dist = Math.hypot(dx, dz);
    const perpX = dist > 0.01 ? -dz / dist : 0;
    const perpZ = dist > 0.01 ? dx / dist : 1;
    const midX = (startClear.x + destClear.x) * 0.5;
    const midZ = (startClear.z + destClear.z) * 0.5;

    const maxObsY = maxObstacleHeightAlongCorridor(
      startClear,
      destClear,
      this.colliders,
      FLIGHT_PAD_XZ,
    );
    const safeOverY = clamp(
      maxObsY + 0.62,
      Math.max(startClear.y, destClear.y) + 0.72,
      CEILING_MAX_Y - 0.18,
    );
    const approachFrac = dist > 2.4 ? 0.78 : 0.65;
    const approachBaseY = Math.max(MIN_FLIGHT_Y + 0.2, dest.y - 0.36);

    const makeRoute = (sideBias: number, cruiseY: number, includeDip: boolean): Vec3[] => {
      const mx = clamp(midX + perpX * sideBias, ARENA_MIN + 0.5, ARENA_MAX - 0.5);
      const mz = clamp(midZ + perpZ * sideBias, ARENA_MIN + 0.5, ARENA_MAX - 0.5);
      if (includeDip) {
        const ax = clamp(
          startClear.x + dx * approachFrac + perpX * sideBias * 0.35,
          ARENA_MIN + 0.5,
          ARENA_MAX - 0.5,
        );
        const az = clamp(
          startClear.z + dz * approachFrac + perpZ * sideBias * 0.35,
          ARENA_MIN + 0.5,
          ARENA_MAX - 0.5,
        );
        return [
          startClear,
          { x: mx, y: cruiseY, z: mz },
          { x: ax, y: approachBaseY, z: az },
          destClear,
        ];
      }
      return [startClear, { x: mx, y: cruiseY, z: mz }, destClear];
    };

    const prefSide = (Math.random() < 0.5 ? 1 : -1) * Math.min(2.2, dist * 0.24);
    const candidates: Vec3[][] = [
      makeRoute(prefSide * 0.65, safeOverY, true),
      makeRoute(0, safeOverY, false),
      makeRoute(0, CEILING_MAX_Y - 0.24, false),
      makeRoute(prefSide, safeOverY, false),
      makeRoute(-prefSide, safeOverY, false),
      makeRoute(2.6, safeOverY, false),
      makeRoute(-2.6, safeOverY, false),
      makeRoute(4.2, safeOverY, false),
      makeRoute(-4.2, safeOverY, false),
    ];

    for (let i = 0; i < candidates.length; i++) {
      if (isSplineClear(candidates[i], this.colliders, FLIGHT_PAD_XZ, FLIGHT_PAD_Y)) {
        return candidates[i];
      }
    }

    const highY = CEILING_MAX_Y - 0.22;
    return [
      startClear,
      { x: startClear.x, y: highY, z: startClear.z },
      { x: midX, y: highY, z: midZ },
      { x: destClear.x, y: highY, z: destClear.z },
      destClear,
    ];
  }

  private pushOutOfColliders(): void {
    if (this.colliders.length === 0) return;
    this.x = clamp(this.x, ARENA_MIN, ARENA_MAX);
    this.z = clamp(this.z, ARENA_MIN, ARENA_MAX);
    if (this.y + BODY_PUSH_HEIGHT > CEILING_MAX_Y) {
      this.y = CEILING_MAX_Y - BODY_PUSH_HEIGHT;
    }

    const bodyCenterY = this.y + BODY_PUSH_HEIGHT * 0.55;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.disabled || b.maxY <= 0.05) continue;
      if (
        this.x > b.minX - BODY_PUSH_RADIUS_XZ &&
        this.x < b.maxX + BODY_PUSH_RADIUS_XZ &&
        this.z > b.minZ - BODY_PUSH_RADIUS_XZ &&
        this.z < b.maxZ + BODY_PUSH_RADIUS_XZ &&
        bodyCenterY > b.minY - BODY_PUSH_HEIGHT * 0.48 &&
        bodyCenterY < b.maxY + BODY_PUSH_HEIGHT * 0.48
      ) {
        const pushUp = b.maxY + 0.02 - this.y;
        const pushLeft = b.minX - BODY_PUSH_RADIUS_XZ - this.x;
        const pushRight = b.maxX + BODY_PUSH_RADIUS_XZ - this.x;
        const pushFront = b.maxZ + BODY_PUSH_RADIUS_XZ - this.z;
        const pushBack = b.minZ - BODY_PUSH_RADIUS_XZ - this.z;

        const candidates = [
          { axis: 'y' as const, d: pushUp },
          { axis: 'x' as const, d: pushLeft },
          { axis: 'x' as const, d: pushRight },
          { axis: 'z' as const, d: pushFront },
          { axis: 'z' as const, d: pushBack },
        ];
        let best = candidates[0];
        let bestCost = Math.abs(best.d) * 0.72;
        for (let c = 1; c < candidates.length; c++) {
          const cost = Math.abs(candidates[c].d);
          if (cost < bestCost) {
            bestCost = cost;
            best = candidates[c];
          }
        }
        if (best.axis === 'y') {
          this.y = Math.min(CEILING_MAX_Y - BODY_PUSH_HEIGHT, this.y + best.d);
        } else if (best.axis === 'x') {
          this.x = clamp(this.x + best.d, ARENA_MIN, ARENA_MAX);
        } else {
          this.z = clamp(this.z + best.d, ARENA_MIN, ARENA_MAX);
        }
      }
    }
  }

  private beginTakeoff(nextIdx: number, fastFlee = false): void {
    const start = { x: this.x, y: this.y, z: this.z };
    const dest = this.perches[nextIdx];
    this.targetPerchIndex = nextIdx;
    this.flightStartY = this.y;
    this.takeoffTargetX = dest.x;
    this.takeoffTargetZ = dest.z;
    this.flightWaypoints = this.planFlightPath(start, dest);

    const dist = Math.hypot(dest.x - start.x, dest.z - start.z);
    // Scared escape flight is brisker (~4.8 m/s); calm relocation is serene (~3.5 m/s)
    const speedFactor = fastFlee ? 0.21 : 0.29;
    this.flightDuration = clamp((fastFlee ? 1.35 : 1.8) + dist * speedFactor, 1.5, 4.9);
    this.prevFlightYaw = this.yaw;
    this.farPatienceTimer = 0;
    this.lookOverride = null;
    this.phase = 'taking_off';
    this.phaseTimer = 0;
  }

  private updateBlink(dt: number): void {
    if (this.vanished || this.phase === 'startled') return;
    if (this.blinkProgress >= 0) {
      this.blinkProgress += dt / 0.16;
      if (this.blinkProgress >= 1) {
        this.blink = 0;
        this.blinkProgress = -1;
        if (this.doubleBlinkQueued) {
          this.doubleBlinkQueued = false;
          this.blinkTimer = 0.14;
        } else {
          this.blinkTimer = 2.6 + Math.random() * 4.2;
          this.doubleBlinkQueued = Math.random() < 0.25;
        }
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

  private updateHeadTracking(dt: number, target: Vec3, strength: number, snapSpeed = 12): void {
    const headY = this.y + 0.29;
    const dx = target.x - this.x;
    const dy = target.y - headY;
    const dz = target.z - this.z;
    const horizDist = Math.hypot(dx, dz);

    const worldTargetYaw = horizDist > 0.05 ? Math.atan2(dx, dz) : this.yaw;
    const relYaw = wrapAngle(worldTargetYaw - this.yaw);
    const desiredHeadYaw = clamp(relYaw * strength, -MAX_HEAD_YAW_RAD, MAX_HEAD_YAW_RAD);

    this.saccadeTimer -= dt;
    const yawDiff = Math.abs(desiredHeadYaw - this.headTargetYaw);
    const isStatic =
      this.phase === 'perched' || this.phase === 'alert' || this.phase === 'startled';
    if (this.saccadeTimer <= 0 || yawDiff > 0.18 || !isStatic) {
      this.headTargetYaw = desiredHeadYaw;
      this.saccadeTimer = isStatic ? 0.18 + Math.random() * 0.2 : 0;
    }

    const desiredHeadPitch = clamp(
      -Math.atan2(dy, Math.max(0.25, horizDist)) * strength,
      MAX_HEAD_PITCH_UP,
      MAX_HEAD_PITCH_DOWN,
    );
    const nearFactor = clamp(1 - horizDist / 8.5, 0, 1);
    const bobAmp = this.phase === 'alert' ? 1.4 : this.phase === 'startled' ? 0.2 : 1.0;

    const desiredRoll = isStatic
      ? Math.sin(this.elapsed * 0.72) * 0.13 * nearFactor * bobAmp +
        clamp(relYaw * 0.08, -0.14, 0.14)
      : 0;
    const desiredBobX = isStatic
      ? Math.sin(this.elapsed * 1.1) * 0.017 * nearFactor * bobAmp
      : 0;
    const desiredBobY = isStatic
      ? Math.sin(this.elapsed * 2.2) * 0.007 * nearFactor * bobAmp + this.settleBounce
      : 0;

    this.headYawOffset = damp(this.headYawOffset, this.headTargetYaw, snapSpeed, dt);
    this.headPitch = damp(this.headPitch, desiredHeadPitch, 9.5, dt);
    this.headRoll = damp(this.headRoll, desiredRoll, 5.5, dt);
    this.headBobX = damp(this.headBobX, desiredBobX, 7.0, dt);
    this.headBobY = damp(this.headBobY, desiredBobY, 10.0, dt);

    const aligned = Math.abs(relYaw) < 2.2 ? 1 : 0.35;
    const nearBoost = clamp(1 - horizDist / 12.0, 0, 1) * aligned;
    const focusBoost = this.phase === 'startled' ? 1.0 : this.phase === 'alert' ? 0.85 : 0.3 + nearBoost * 0.65;
    this.eyeFocus = damp(this.eyeFocus, clamp(focusBoost, 0.2, 1), 5.0, dt);

    if (isStatic && Math.abs(relYaw) > 1.72) {
      this.yaw = dampAngle(this.yaw, worldTargetYaw, 2.6, dt);
    }
  }

  private applyOwlWingbeat(phaseRad: number, amplitude: number): void {
    const s = Math.sin(phaseRad);
    const c = Math.cos(phaseRad);
    const flap = Math.sign(s) * Math.pow(Math.abs(s), 0.85) * amplitude + 0.06;
    const upstroke = Math.max(0, c);
    this.wingFlapAngle = flap;
    this.wingWristFold = upstroke * 0.66;
    this.wingTwist = c < 0 ? 0.24 * -c : -0.18 * c;
  }

  public update(rawDt: number, player: OwlPlayerTarget): Readonly<OwlRenderState> {
    const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
    this.elapsed += dt;
    this.phaseTimer += dt;
    this.settleBounce *= Math.exp(-9.0 * dt);
    this.updateBlink(dt);

    if (this.vanished) {
      this.vanishProgress = Math.min(1, this.phaseTimer / VANISH_DURATION_SEC);
      this.y += dt * (1 - this.vanishProgress) * 0.24;
      this.wingSpread = damp(this.wingSpread, 1.0, 12.0, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0.32, 10.0, dt);
      this.wingPuff = damp(this.wingPuff, 0, 8.0, dt);
      this.tuftAlert = 1;
      this.eyeFocus = 1;
      this.breath = 0;
      this.syncState();
      return this.state;
    }

    const playerDist = Math.hypot(player.x - this.x, player.z - this.z);
    const gazeTarget = this.lookOverride ?? player;

    if (this.phase === 'perched') {
      this.breath = Math.sin(this.elapsed * 1.9);
      this.pitch = damp(this.pitch, 0.04, 6.0, dt);
      this.roll = damp(this.roll, 0, 6.0, dt);
      this.wingSpread = damp(this.wingSpread, 0, 8.0, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0, 8.0, dt);
      this.wingWristFold = damp(this.wingWristFold, 0, 8.0, dt);
      this.wingTwist = damp(this.wingTwist, 0, 8.0, dt);
      this.wingPuff = damp(this.wingPuff, 0, 7.0, dt);
      this.tailPitch = damp(this.tailPitch, 0.25 + Math.sin(this.elapsed * 1.3) * 0.025, 6.0, dt);
      this.tailFan = damp(this.tailFan, 0.06, 6.0, dt);
      this.legTuck = damp(this.legTuck, 0, 9.0, dt);
      this.tuftAlert = damp(this.tuftAlert, playerDist < 6.0 ? 0.92 : 0.72, 5.0, dt);

      this.updateHeadTracking(dt, gazeTarget, 1.0, 12.0);

      // Mostly stay put! Only slowly build patience to relocate when the player is FAR away.
      if (playerDist > PLAYER_FAR_DIST) {
        this.farPatienceTimer += dt;
        if (this.farPatienceTimer >= this.repositionThreshold) {
          this.repositionThreshold =
            REPOSITION_PATIENCE_MIN + Math.random() * REPOSITION_PATIENCE_RANGE;
          this.beginTakeoff(this.pickPerchNearPlayer(player), false);
        }
      } else {
        // Player is nearby — happily stay perched and watch!
        this.farPatienceTimer = Math.max(0, this.farPatienceTimer - dt * 0.6);
      }
    } else if (this.phase === 'alert') {
      this.alertTimer -= dt;
      this.breath = Math.sin(this.elapsed * 2.8) * 1.15;
      this.pitch = damp(this.pitch, 0.09, 8.0, dt);
      this.roll = damp(this.roll, 0, 8.0, dt);
      this.wingSpread = damp(this.wingSpread, 0.04, 8.0, dt);
      this.wingPuff = damp(this.wingPuff, 0.14, 8.0, dt);
      this.tailPitch = damp(this.tailPitch, 0.22, 7.0, dt);
      this.tailFan = damp(this.tailFan, 0.16, 7.0, dt);
      this.tuftAlert = damp(this.tuftAlert, 1.0, 10.0, dt);

      this.updateHeadTracking(dt, gazeTarget, 1.0, 16.0);

      if (this.alertTimer <= 0) {
        this.lookOverride = null;
        this.phase = 'perched';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'startled') {
      // Brief defensive puff & flare before bolting away from the loud sound!
      this.breath = 0;
      this.pitch = damp(this.pitch, 0.26, 16.0, dt);
      this.wingPuff = damp(this.wingPuff, 0.92, 18.0, dt);
      this.wingSpread = damp(this.wingSpread, 0.52, 14.0, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0.48, 16.0, dt);
      this.wingWristFold = damp(this.wingWristFold, 0.22, 14.0, dt);
      this.tailFan = damp(this.tailFan, 0.72, 14.0, dt);
      this.tailPitch = damp(this.tailPitch, -0.1, 14.0, dt);
      this.tuftAlert = 1.0;

      this.updateHeadTracking(dt, this.pendingFleeSource ?? player, 1.0, 22.0);

      if (this.phaseTimer >= STARTLE_DURATION_SEC) {
        const fleeSrc = this.pendingFleeSource ?? player;
        this.pendingFleeSource = null;
        this.beginTakeoff(this.pickPerchAwayFrom(fleeSrc), true);
      }
    } else if (this.phase === 'taking_off') {
      const takeoffDur = 0.4;
      const t = Math.min(1, this.phaseTimer / takeoffDur);
      this.breath = 0;
      this.wingPuff = damp(this.wingPuff, 0, 12.0, dt);
      if (t < 0.26) {
        const ct = t / 0.26;
        this.pitch = damp(this.pitch, 0.34, 14.0, dt);
        this.headBobY = damp(this.headBobY, -0.042 * Math.sin(ct * Math.PI * 0.5), 14.0, dt);
        this.wingSpread = damp(this.wingSpread, 0.52, 10.0, dt);
        this.wingFlapAngle = damp(this.wingFlapAngle, 0.44, 12.0, dt);
        this.wingWristFold = damp(this.wingWristFold, 0.32, 10.0, dt);
        this.tuftAlert = damp(this.tuftAlert, 0.12, 10.0, dt);
      } else {
        const lt = (t - 0.26) / 0.74;
        this.wingPhase += dt * 15.2;
        this.wingSpread = damp(this.wingSpread, 1.0, 14.0, dt);
        this.applyOwlWingbeat(this.wingPhase, 0.76);
        this.legTuck = damp(this.legTuck, 0.86, 8.5, dt);
        this.tailPitch = damp(this.tailPitch, -0.08, 8.0, dt);
        this.tailFan = damp(this.tailFan, 0.82, 8.0, dt);
        this.tuftAlert = damp(this.tuftAlert, 0.0, 12.0, dt);

        const takeoffYaw = Math.atan2(this.takeoffTargetX - this.x, this.takeoffTargetZ - this.z);
        this.yaw = dampAngle(this.yaw, takeoffYaw, 6.8, dt);
        this.pitch = damp(this.pitch, 0.28, 7.5, dt);
        this.y = this.flightStartY + lt * lt * 0.36;
        this.headBobY = damp(this.headBobY, 0, 10.0, dt);
      }
      this.updateHeadTracking(dt, player, 0.5, 9.0);

      if (this.phaseTimer >= takeoffDur) {
        this.phase = 'flying';
        this.phaseTimer = 0;
        this.prevFlightYaw = this.yaw;
      }
    } else if (this.phase === 'flying') {
      const t = Math.min(1, this.phaseTimer / this.flightDuration);
      evalCatmullRom(this.flightWaypoints, t, this.sampleTmp);

      const vx = this.sampleTmp.x - this.x;
      const vy = this.sampleTmp.y - this.y;
      const vz = this.sampleTmp.z - this.z;
      this.x = this.sampleTmp.x;
      this.y = this.sampleTmp.y;
      this.z = this.sampleTmp.z;
      this.pushOutOfColliders();

      const horizSpd = Math.hypot(vx, vz);
      if (horizSpd > 0.0005) {
        const flightYaw = Math.atan2(vx, vz);
        const turnRate = dt > 1e-4 ? wrapAngle(flightYaw - this.prevFlightYaw) / dt : 0;
        this.prevFlightYaw = flightYaw;
        this.yaw = dampAngle(this.yaw, flightYaw, 8.5, dt);
        this.roll = damp(this.roll, clamp(-turnRate * 0.26, -0.56, 0.56), 6.0, dt);
      }

      const isFlapBurst = t < 0.34 || t > 0.74 || vy > 0.012;
      if (!isFlapBurst) {
        this.wingFlapAngle = damp(
          this.wingFlapAngle,
          0.14 + Math.sin(this.elapsed * 2.4) * 0.035,
          5.5,
          dt,
        );
        this.wingWristFold = damp(this.wingWristFold, 0.04, 6.0, dt);
        this.wingTwist = damp(this.wingTwist, 0.04, 6.0, dt);
      } else {
        const beatRate = t > 0.78 ? 14.8 : 11.4;
        this.wingPhase += dt * beatRate;
        this.applyOwlWingbeat(this.wingPhase, t > 0.78 ? 0.68 : 0.72);
      }

      const slopePitch = -Math.atan2(vy, Math.max(0.01, horizSpd));
      const flare = t > 0.76 ? (t - 0.76) / 0.24 : 0;
      this.pitch = damp(
        this.pitch,
        clamp(0.5 + slopePitch * 0.42 - flare * 0.58, -0.18, 0.9),
        6.5,
        dt,
      );

      this.wingSpread = damp(this.wingSpread, 1.0, 10.0, dt);
      this.wingPuff = damp(this.wingPuff, 0, 10.0, dt);
      this.tailPitch = damp(this.tailPitch, flare > 0.1 ? -0.45 * flare - 0.1 : -0.05, 6.5, dt);
      this.tailFan = damp(this.tailFan, flare > 0.1 ? 0.45 + flare * 0.55 : 0.36, 7.0, dt);
      this.legTuck = damp(this.legTuck, flare > 0.15 ? (1 - flare) * 0.55 : 0.96, 8.0, dt);
      this.tuftAlert = damp(this.tuftAlert, 0.0, 10.0, dt);
      this.breath = 0;

      this.updateHeadTracking(dt, player, 0.6, 8.5);

      if (t >= 1) {
        this.currentPerchIndex = this.targetPerchIndex;
        this.phase = 'landing';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'landing') {
      const landDur = 0.46;
      const t = Math.min(1, this.phaseTimer / landDur);
      const dest = this.perches[this.currentPerchIndex];
      this.x = dest.x;
      this.y = dest.y + (1 - t) * (1 - t) * 0.09;
      this.z = dest.z;

      const facePlayerYaw = Math.atan2(player.x - this.x, player.z - this.z);
      this.yaw = dampAngle(this.yaw, facePlayerYaw, 6.8, dt);
      this.pitch = damp(this.pitch, 0.04, 9.5, dt);
      this.roll = damp(this.roll, 0, 10.0, dt);
      this.wingSpread = damp(this.wingSpread, 0, 9.5, dt);
      this.wingFlapAngle = damp(this.wingFlapAngle, 0.22 * (1 - t), 9.0, dt);
      this.wingWristFold = damp(this.wingWristFold, 0.24 * (1 - t), 9.0, dt);
      this.wingTwist = damp(this.wingTwist, 0, 9.0, dt);
      this.wingPuff = damp(this.wingPuff, 0, 10.0, dt);
      this.tailPitch = damp(this.tailPitch, 0.25, 7.5, dt);
      this.tailFan = damp(this.tailFan, 0.08, 7.5, dt);
      this.legTuck = damp(this.legTuck, 0, 14.0, dt);
      this.tuftAlert = damp(this.tuftAlert, 0.85, 5.5, dt);
      this.breath = 0;

      this.updateHeadTracking(dt, player, 0.95, 11.0);

      if (this.phaseTimer >= landDur) {
        this.y = dest.y;
        this.settleBounce = -0.02;
        this.phase = 'perched';
        this.phaseTimer = 0;
        this.farPatienceTimer = 0;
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
    this.state.headBobX = this.headBobX;
    this.state.headBobY = this.headBobY;
    this.state.wingSpread = this.wingSpread;
    this.state.wingFlapAngle = this.wingFlapAngle;
    this.state.wingWristFold = this.wingWristFold;
    this.state.wingTwist = this.wingTwist;
    this.state.wingPuff = this.wingPuff;
    this.state.tailPitch = this.tailPitch;
    this.state.tailFan = this.tailFan;
    this.state.legTuck = this.legTuck;
    this.state.blink = this.blink;
    this.state.eyeFocus = this.eyeFocus;
    this.state.breath = this.breath;
    this.state.tuftAlert = this.tuftAlert;
    this.state.vanishProgress = this.vanishProgress;
    this.state.phase = this.phase;
    this.state.visible = !(this.vanished && this.vanishProgress >= 1);
  }
}
