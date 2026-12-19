import {
  circleIntersectsAABBSq,
  collectNearbyColliders,
} from '../controller/collision';
import type { EnemyMeshHandle, EnemyVisualMood } from '../scene/enemyMesh';
import { ColliderBox } from '../types';

export type EnemyAIState = 'disabled' | 'patrol' | 'search' | 'chase';

export interface EnemyWaypoint {
  readonly x: number;
  readonly z: number;
  readonly pause?: number;
}

export interface EnemyAIPlayerTarget {
  posX: number;
  feetY: number;
  posZ: number;
  isCrouched: boolean;
  isHidden: boolean;
}

export interface EnemyAISnapshot {
  enabled: boolean;
  state: EnemyAIState;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface SimpleEnemyAIOptions {
  enabled?: boolean;
  waypoints?: readonly EnemyWaypoint[];
  patrolSpeed?: number;
  chaseSpeed?: number;
  searchSpeed?: number;
  sightRangeStand?: number;
  sightRangeCrouch?: number;
  senseRangeStand?: number;
  senseRangeCrouch?: number;
  fovHalfAngleRad?: number;
  chaseStopDistance?: number;
  searchDuration?: number;
  radius?: number;
  height?: number;
  mesh?: EnemyMeshHandle;
}

const DEFAULT_WAYPOINTS: readonly EnemyWaypoint[] = Object.freeze([
  { x: 4.8, z: -1.4, pause: 0.4 },
  { x: 0.0, z: -1.4, pause: 1.1 },
  { x: -2.6, z: -1.0, pause: 0.5 },
  { x: -2.6, z: 0.7, pause: 0.4 },
  { x: 2.2, z: 0.7, pause: 0.5 },
  { x: 5.0, z: -0.9 },
  { x: 8.6, z: -1.4, pause: 0.4 },
  { x: 8.6, z: -7.0, pause: 0.6 },
  { x: 0.4, z: -7.2, pause: 1.0 },
  { x: 8.6, z: -7.0 },
  { x: 8.6, z: -1.4 },
]);

const TWO_PI = Math.PI * 2;
const ARENA_MIN = -14.1;
const ARENA_MAX = 14.1;
const EYE_HEIGHT = 1.46;
const STEP_CLEARANCE = 0.34;
const STEER_ANGLE_LEFT = 0.62;
const STEER_ANGLE_RIGHT = -0.62;
const STEER_ANGLE_SHARP = 1.18;

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= TWO_PI;
  while (a < -Math.PI) a += TWO_PI;
  return a;
}

function approachAngle(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

function segmentIntersectsAABB(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: ColliderBox,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  let tMin = 0;
  let tMax = 1;

  // X slab
  if (Math.abs(dx) < 1e-8) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ax) * inv;
    let t2 = (box.maxX - ax) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  // Y slab
  if (Math.abs(dy) < 1e-8) {
    if (ay < box.minY || ay > box.maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - ay) * inv;
    let t2 = (box.maxY - ay) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  // Z slab
  if (Math.abs(dz) < 1e-8) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - az) * inv;
    let t2 = (box.maxZ - az) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMin < tMax && tMax > 0 && tMin < 1;
}

/**
 * Simple classic stealth-horror enemy AI (patrol -> chase -> search).
 * Does not kill/reset the player — moves, chases, and stops at a standoff distance.
 * Disabling freezes him in place while keeping him visible in the scene.
 */
export class SimpleEnemyAI {
  private readonly colliders: ColliderBox[];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly losColliders: ColliderBox[] = [];
  private readonly waypoints: readonly EnemyWaypoint[];
  private readonly mesh?: EnemyMeshHandle;

  private readonly patrolSpeed: number;
  private readonly chaseSpeed: number;
  private readonly searchSpeed: number;
  private readonly sightRangeStand: number;
  private readonly sightRangeCrouch: number;
  private readonly senseRangeStand: number;
  private readonly senseRangeCrouch: number;
  private readonly cosHalfFov: number;
  private readonly chaseStopDistance: number;
  private readonly searchDuration: number;
  private readonly radius: number;
  private readonly radiusSq: number;
  private readonly height: number;

  private enabled: boolean;
  private state: EnemyAIState;
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;
  private waypointIndex = 1;
  private pauseTimer = 0;
  private searchTimer = 0;
  private lastKnownX = 0;
  private lastKnownZ = 0;
  private stuckTimer = 0;
  private avoidSide = 1;

  private readonly snapshot: EnemyAISnapshot;

  constructor(colliders: ColliderBox[], options: SimpleEnemyAIOptions = {}) {
    this.colliders = colliders;
    this.waypoints =
      options.waypoints && options.waypoints.length > 0
        ? options.waypoints
        : DEFAULT_WAYPOINTS;
    this.mesh = options.mesh;

    this.patrolSpeed = options.patrolSpeed ?? 1.32;
    this.chaseSpeed = options.chaseSpeed ?? 2.38;
    this.searchSpeed = options.searchSpeed ?? 1.55;
    this.sightRangeStand = options.sightRangeStand ?? 9.5;
    this.sightRangeCrouch = options.sightRangeCrouch ?? 6.2;
    this.senseRangeStand = options.senseRangeStand ?? 2.35;
    this.senseRangeCrouch = options.senseRangeCrouch ?? 1.4;
    this.cosHalfFov = Math.cos(options.fovHalfAngleRad ?? 1.02); // ~117 deg cone
    this.chaseStopDistance = options.chaseStopDistance ?? 0.95;
    this.searchDuration = options.searchDuration ?? 3.2;
    this.radius = options.radius ?? 0.30;
    this.radiusSq = this.radius * this.radius;
    this.height = options.height ?? 1.66;

    this.enabled = options.enabled ?? true;
    this.state = this.enabled ? 'patrol' : 'disabled';

    this.resetToSpawn(false);
    this.mesh?.setVisible(true);

    this.snapshot = {
      enabled: this.enabled,
      state: this.state,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
    };
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getState(): EnemyAIState {
    return this.state;
  }

  public getPosition(): { x: number; y: number; z: number; yaw: number } {
    return { x: this.x, y: this.y, z: this.z, yaw: this.yaw };
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.state = 'disabled';
      this.pauseTimer = 0;
      this.searchTimer = 0;
      this.syncMesh();
    } else {
      if (this.state === 'disabled') {
        this.state = 'patrol';
      }
      this.syncMesh();
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public resetToSpawn(keepEnabledState = true): void {
    const start = this.waypoints[0];
    this.x = start.x;
    this.y = 0;
    this.z = start.z;
    this.waypointIndex = this.waypoints.length > 1 ? 1 : 0;
    const next = this.waypoints[this.waypointIndex];
    this.yaw = Math.atan2(next.x - this.x, next.z - this.z);
    this.pauseTimer = 0;
    this.searchTimer = 0;
    this.stuckTimer = 0;
    this.lastKnownX = this.x;
    this.lastKnownZ = this.z;
    if (keepEnabledState) {
      this.state = this.enabled ? 'patrol' : 'disabled';
    }
    this.syncMesh();
  }

  public update(rawDelta: number, player: EnemyAIPlayerTarget): EnemyAISnapshot {
    const dt = Number.isFinite(rawDelta) ? Math.min(Math.max(rawDelta, 0), 0.05) : 0;
    if (!this.enabled) {
      this.state = 'disabled';
      return this.fillSnapshot();
    }

    const canSee = this.canDetectPlayer(player);
    if (canSee) {
      this.lastKnownX = player.posX;
      this.lastKnownZ = player.posZ;
      this.state = 'chase';
      this.searchTimer = 0;
      this.pauseTimer = 0;
    } else if (this.state === 'chase') {
      this.state = 'search';
      this.searchTimer = 0;
    }

    let movedDist = 0;

    if (this.state === 'chase') {
      const dx = player.posX - this.x;
      const dz = player.posZ - this.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > this.chaseStopDistance * this.chaseStopDistance) {
        this.moveToward(player.posX, player.posZ, this.chaseSpeed, dt);
      } else {
        const targetYaw = Math.atan2(dx, dz);
        this.yaw = approachAngle(this.yaw, targetYaw, dt * 6.8);
      }
    } else if (this.state === 'search') {
      const dx = this.lastKnownX - this.x;
      const dz = this.lastKnownZ - this.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 0.35 * 0.35 && this.searchTimer < 0.01) {
        movedDist = this.moveToward(this.lastKnownX, this.lastKnownZ, this.searchSpeed, dt);
        if (movedDist < 0.004 * dt * 60 && this.stuckTimer > 0.75) {
          this.searchTimer += dt;
        }
      } else {
        this.searchTimer += dt;
        if (this.searchTimer >= this.searchDuration) {
          this.state = 'patrol';
          this.searchTimer = 0;
          this.stuckTimer = 0;
        }
      }
    } else {
      // Patrol
      const wp = this.waypoints[this.waypointIndex];
      const dx = wp.x - this.x;
      const dz = wp.z - this.z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= 0.32 * 0.32) {
        if (this.pauseTimer < (wp.pause ?? 0)) {
          this.pauseTimer += dt;
        } else {
          this.pauseTimer = 0;
          this.stuckTimer = 0;
          this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length;
        }
      } else {
        this.moveToward(wp.x, wp.z, this.patrolSpeed, dt);
        if (this.stuckTimer > 1.2) {
          this.stuckTimer = 0;
          this.avoidSide = -this.avoidSide;
          this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length;
        }
      }
    }

    this.syncMesh();
    return this.fillSnapshot();
  }

  private fillSnapshot(): EnemyAISnapshot {
    this.snapshot.enabled = this.enabled;
    this.snapshot.state = this.state;
    this.snapshot.x = this.x;
    this.snapshot.y = this.y;
    this.snapshot.z = this.z;
    this.snapshot.yaw = this.yaw;
    return this.snapshot;
  }

  private syncMesh(): void {
    if (!this.mesh) return;
    const mood: EnemyVisualMood =
      this.state === 'disabled' ? 'idle' : this.state;
    this.mesh.setPose(this.x, this.y, this.z, this.yaw, mood);
  }

  private canDetectPlayer(player: EnemyAIPlayerTarget): boolean {
    if (player.isHidden) return false;
    if (!Number.isFinite(player.posX) || !Number.isFinite(player.posZ) || !Number.isFinite(player.feetY)) {
      return false;
    }
    const dy = player.feetY - this.y;
    if (dy > 2.4 || dy < -1.5) return false;

    const dx = player.posX - this.x;
    const dz = player.posZ - this.z;
    const distSq = dx * dx + dz * dz;
    const maxSight = player.isCrouched ? this.sightRangeCrouch : this.sightRangeStand;
    if (distSq > maxSight * maxSight) return false;

    const dist = Math.sqrt(distSq);
    const senseRange = player.isCrouched ? this.senseRangeCrouch : this.senseRangeStand;
    if (dist > senseRange && dist > 1e-4) {
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const dot = (dx * fwdX + dz * fwdZ) / dist;
      if (dot < this.cosHalfFov) return false;
    }

    const eyeY = this.y + EYE_HEIGHT;
    const targetY = player.feetY + (player.isCrouched ? 0.5 : 1.25);
    return this.hasLineOfSight(this.x, eyeY, this.z, player.posX, targetY, player.posZ);
  }

  private hasLineOfSight(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): boolean {
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz);
    const maxZ = Math.max(az, bz);
    collectNearbyColliders(minX, maxX, minZ, maxZ, this.colliders, this.losColliders);
    for (let i = 0; i < this.losColliders.length; i++) {
      const b = this.losColliders[i];
      if (b.disabled || b.collisionMask === 'item') continue;
      if (segmentIntersectsAABB(ax, ay, az, bx, by, bz, b)) {
        return false;
      }
    }
    return true;
  }

  private isDirectionBlocked(nx: number, nz: number, probeDist: number): boolean {
    const px = this.x + nx * probeDist;
    const pz = this.z + nz * probeDist;
    if (px < ARENA_MIN || px > ARENA_MAX || pz < ARENA_MIN || pz > ARENA_MAX) {
      return true;
    }
    collectNearbyColliders(
      px - this.radius - 0.1,
      px + this.radius + 0.1,
      pz - this.radius - 0.1,
      pz + this.radius + 0.1,
      this.colliders,
      this.nearbyColliders,
    );
    const minY = this.y + STEP_CLEARANCE;
    const maxY = this.y + this.height;
    for (let i = 0; i < this.nearbyColliders.length; i++) {
      const b = this.nearbyColliders[i];
      if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
      if (circleIntersectsAABBSq(px, pz, this.radiusSq, b)) {
        return true;
      }
    }
    return false;
  }

  private moveToward(targetX: number, targetZ: number, speed: number, dt: number): number {
    if (dt <= 0) return 0;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return 0;

    let moveAngle = Math.atan2(dx, dz);
    const fwdX = Math.sin(moveAngle);
    const fwdZ = Math.cos(moveAngle);
    const probeDist = Math.min(0.65, Math.max(0.32, dist));

    if (this.isDirectionBlocked(fwdX, fwdZ, probeDist)) {
      const a1 = moveAngle + STEER_ANGLE_LEFT * this.avoidSide;
      const a2 = moveAngle + STEER_ANGLE_RIGHT * this.avoidSide;
      const a3 = moveAngle + STEER_ANGLE_SHARP * this.avoidSide;
      if (!this.isDirectionBlocked(Math.sin(a1), Math.cos(a1), probeDist)) {
        moveAngle = a1;
      } else if (!this.isDirectionBlocked(Math.sin(a2), Math.cos(a2), probeDist)) {
        moveAngle = a2;
      } else if (!this.isDirectionBlocked(Math.sin(a3), Math.cos(a3), probeDist)) {
        moveAngle = a3;
      } else {
        this.avoidSide = -this.avoidSide;
      }
    }

    const turnRate = this.state === 'chase' ? 6.8 : 4.2;
    this.yaw = approachAngle(this.yaw, moveAngle, turnRate * dt);

    const step = Math.min(speed * dt, dist);
    const prevX = this.x;
    const prevZ = this.z;
    this.x += Math.sin(moveAngle) * step;
    this.z += Math.cos(moveAngle) * step;

    this.resolveCollisions();

    if (this.x < ARENA_MIN) this.x = ARENA_MIN;
    else if (this.x > ARENA_MAX) this.x = ARENA_MAX;
    if (this.z < ARENA_MIN) this.z = ARENA_MIN;
    else if (this.z > ARENA_MAX) this.z = ARENA_MAX;

    const actualDist = Math.hypot(this.x - prevX, this.z - prevZ);
    if (actualDist < step * 0.25) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 0.5);
    }
    return actualDist;
  }

  private resolveCollisions(): void {
    collectNearbyColliders(
      this.x - this.radius - 0.5,
      this.x + this.radius + 0.5,
      this.z - this.radius - 0.5,
      this.z + this.radius + 0.5,
      this.colliders,
      this.nearbyColliders,
    );
    const len = this.nearbyColliders.length;
    if (len === 0) return;

    const minY = this.y + STEP_CLEARANCE;
    const maxY = this.y + this.height;

    for (let pass = 0; pass < 3; pass++) {
      let resolvedAny = false;
      for (let i = 0; i < len; i++) {
        const b = this.nearbyColliders[i];
        if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) {
          continue;
        }
        const closestX = this.x < b.minX ? b.minX : this.x > b.maxX ? b.maxX : this.x;
        const closestZ = this.z < b.minZ ? b.minZ : this.z > b.maxZ ? b.maxZ : this.z;
        const dx = this.x - closestX;
        const dz = this.z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq >= this.radiusSq) continue;

        resolvedAny = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = this.radius - dist;
          this.x += (dx / dist) * push;
          this.z += (dz / dist) * push;
        } else {
          const pL = Math.abs(this.x - b.minX);
          const pR = Math.abs(b.maxX - this.x);
          const pF = Math.abs(this.z - b.minZ);
          const pB = Math.abs(b.maxZ - this.z);
          const m = Math.min(pL, pR, pF, pB);
          if (m === pL) this.x = b.minX - this.radius;
          else if (m === pR) this.x = b.maxX + this.radius;
          else if (m === pF) this.z = b.minZ - this.radius;
          else this.z = b.maxZ + this.radius;
        }
      }
      if (!resolvedAny) break;
    }
  }
}
