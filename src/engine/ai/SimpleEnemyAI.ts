import { isCircleBlockedForEnemy, isSegmentClearForEnemy, resolveEnemyCollisions } from './collision';
import { DEFAULT_WAYPOINTS, resolveEnemyAIConfig } from './config';
import { tryOpenDoorAhead } from './doorHandler';
import { approachAngle, clamp } from './math';
import { EnemyNavGrid } from './navGrid';
import { evaluateSoundHearing } from './sound';
import type {
  EnemyAIConfig,
  EnemyAIPlayerTarget,
  EnemyAISnapshot,
  EnemyAIState,
  EnemyNoiseOptions,
  EnemySoundEvent,
  EnemyVisionResult,
  EnemyWaypoint,
  SimpleEnemyAIOptions,
  Vec2,
} from './types';
import { detectPlayer } from './vision';
import type { EnemyMeshHandle, EnemyVisualMood } from '../scene/enemyMesh';
import type { ColliderBox, SceneDoor } from '../types';

export type {
  EnemyAIPlayerTarget,
  EnemyAISnapshot,
  EnemyAIState,
  EnemyWaypoint,
  SimpleEnemyAIOptions,
} from './types';

const STEER_ANGLE_OFFSETS = [0.52, -0.52, 1.05, -1.05, 1.58, -1.58];

/**
 * Modular stealth-horror stalker AI (patrol -> chase -> methodical search).
 * - Fine 0.25m A* grid with doorway portal carving & string-pulling smoothing
 *   so she smoothly curves around corners, tables, and straight through doors.
 * - Opens closed doors ahead during patrol, search, and chase.
 * - Treats hiding-spot solid shells (`collisionMask === 'item'`) as impassable
 *   so she can never enter lockers, cabinets, chests, or under beds.
 * - Strictly respects her visible FOV cone (walking behind her stays unseen),
 *   while multi-point LOS spots you standing behind tables or low ledges.
 * - Uses recency-aware patrol and multi-spot investigation when losing sight,
 *   plus a passive `canAttack` range check (`<= 0.7m`) without striking.
 */
export class SimpleEnemyAI {
  private readonly colliders: ColliderBox[];
  private readonly doors: readonly SceneDoor[];
  private readonly doorColliders: Set<ColliderBox>;
  private readonly waypoints: readonly EnemyWaypoint[];
  private readonly waypointLastVisited: number[];
  private readonly mesh?: EnemyMeshHandle;
  private readonly config: EnemyAIConfig;
  private readonly navGrid: EnemyNavGrid;

  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly losColliders: ColliderBox[] = [];
  private readonly path: Vec2[] = [];
  private readonly visionResult: EnemyVisionResult = {
    visible: false,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    distance: Infinity,
  };
  private readonly posScratch = { x: 0, y: 0, z: 0 };

  private enabled: boolean;
  private state: EnemyAIState;
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;
  private elapsed = 0;
  private gaitPhase = 0;
  private currentSpeed = 0;

  private waypointIndex = 1;
  private pauseTimer = 0;
  private pauseBaseYaw = 0;

  private searchTimer = 0;
  private searchArrived = false;
  private searchBaseYaw = 0;
  private searchSubGoal: Vec2 | null = null;
  private searchSubSpotsDone = 0;
  private searchSubPauseTimer = 0;

  private lastKnownX = 0;
  private lastKnownZ = 0;
  private lastPlayerX = 0;
  private lastPlayerZ = 0;
  private lastPlayerValid = false;
  private lastPlayerVelX = 0;
  private lastPlayerVelZ = 0;
  private timeSinceSeen = 0;
  private lastNoiseTime = -999;
  private lastNoiseLoudness = 0;
  private lastNoiseX = 0;
  private lastNoiseZ = 0;

  private pathIndex = 0;
  private pathGoalX = Number.NaN;
  private pathGoalZ = Number.NaN;
  private repathTimer = 0;
  private stuckTimer = 0;
  private avoidSide = 1;
  private avoidFlipCooldown = 0;
  private goalUnwalkable = false;

  private readonly snapshot: EnemyAISnapshot;

  constructor(colliders: ColliderBox[], options: SimpleEnemyAIOptions = {}) {
    this.colliders = colliders;
    this.doors = options.doors ?? [];
    this.doorColliders = new Set();
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      this.doorColliders.add(d.closedCollider);
      this.doorColliders.add(d.openPosCollider);
      this.doorColliders.add(d.openNegCollider);
    }

    this.waypoints =
      options.waypoints && options.waypoints.length > 0
        ? options.waypoints
        : DEFAULT_WAYPOINTS;
    this.waypointLastVisited = new Array(this.waypoints.length).fill(-999);
    this.mesh = options.mesh;
    this.config = resolveEnemyAIConfig(options);
    this.navGrid = new EnemyNavGrid(
      this.colliders,
      this.config,
      this.doorColliders,
      this.doors,
    );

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
      canAttack: false,
      distanceToPlayer: Infinity,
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

  public getRadius(): number {
    return this.config.radius;
  }

  public getHeight(): number {
    return this.config.height;
  }

  public getFovConfig(): {
    fovHalfAngleRad: number;
    sightRangeStand: number;
    sightRangeCrouch: number;
  } {
    return {
      fovHalfAngleRad: this.config.fovHalfAngleRad,
      sightRangeStand: this.config.sightRangeStand,
      sightRangeCrouch: this.config.sightRangeCrouch,
    };
  }

  public getActivePath(): readonly Vec2[] {
    return this.path;
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.state = 'disabled';
      this.pauseTimer = 0;
      this.searchTimer = 0;
      this.currentSpeed = 0;
      this.syncMesh();
    } else {
      if (this.state === 'disabled') {
        this.state = 'patrol';
        this.clearPath();
      }
      this.syncMesh();
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public alertToNoise(
    noiseX: number,
    noiseZ: number,
    options?: EnemyNoiseOptions,
  ): boolean {
    if (!this.enabled) return false;
    if (!Number.isFinite(noiseX) || !Number.isFinite(noiseZ)) return false;
    if (this.state === 'chase') return false;

    const event: EnemySoundEvent = {
      x: noiseX,
      y: Number.isFinite(options?.y) ? (options!.y as number) : this.y,
      z: noiseZ,
      radius: Number.isFinite(options?.radius) ? (options!.radius as number) : 16.0,
      loudness: Number.isFinite(options?.loudness) ? (options!.loudness as number) : 0.9,
      kind: options?.kind ?? 'custom',
    };

    const hearing = evaluateSoundHearing(
      this.x,
      this.y,
      this.z,
      event,
      this.colliders,
      this.losColliders,
      this.config,
    );
    if (!hearing.heard) return false;

    // Debounce tiny rapid clatters from the same spot unless the new hit is louder
    const dtNoise = this.elapsed - this.lastNoiseTime;
    const sameSpot = Math.hypot(noiseX - this.lastNoiseX, noiseZ - this.lastNoiseZ) < 0.45;
    if (dtNoise < 0.15 && sameSpot && event.loudness <= this.lastNoiseLoudness) {
      return false;
    }

    // Do not let a quieter sound distract while actively heading to a louder recent noise
    if (
      this.state === 'search' &&
      !this.searchArrived &&
      dtNoise < 1.8 &&
      event.loudness + 0.15 < this.lastNoiseLoudness
    ) {
      return false;
    }

    this.lastNoiseTime = this.elapsed;
    this.lastNoiseLoudness = event.loudness;
    this.lastNoiseX = noiseX;
    this.lastNoiseZ = noiseZ;
    this.lastKnownX = clamp(noiseX, this.config.arenaMin, this.config.arenaMax);
    this.lastKnownZ = clamp(noiseZ, this.config.arenaMin, this.config.arenaMax);
    this.enterSearchState(false);
    return true;
  }

  public resetToSpawn(keepEnabledState = true): void {
    const start = this.waypoints[0];
    this.x = start.x;
    this.y = 0;
    this.z = start.z;
    this.elapsed = 0;
    this.gaitPhase = 0;
    this.currentSpeed = 0;
    this.waypointLastVisited.fill(-999);
    this.waypointLastVisited[0] = 0;
    this.waypointIndex = this.waypoints.length > 1 ? 1 : 0;
    const next = this.waypoints[this.waypointIndex];
    this.yaw = Math.atan2(next.x - this.x, next.z - this.z);
    this.pauseTimer = 0;
    this.pauseBaseYaw = this.yaw;
    this.searchTimer = 0;
    this.searchArrived = false;
    this.searchBaseYaw = this.yaw;
    this.searchSubGoal = null;
    this.searchSubSpotsDone = 0;
    this.searchSubPauseTimer = 0;
    this.stuckTimer = 0;
    this.avoidFlipCooldown = 0;
    this.goalUnwalkable = false;
    this.timeSinceSeen = 0;
    this.lastKnownX = this.x;
    this.lastKnownZ = this.z;
    this.lastPlayerValid = false;
    this.lastPlayerVelX = 0;
    this.lastPlayerVelZ = 0;
    this.lastNoiseTime = -999;
    this.lastNoiseLoudness = 0;
    this.lastNoiseX = 0;
    this.lastNoiseZ = 0;
    this.clearPath();
    if (keepEnabledState) {
      this.state = this.enabled ? 'patrol' : 'disabled';
    }
    this.syncMesh();
  }

  public update(rawDelta: number, player: EnemyAIPlayerTarget): EnemyAISnapshot {
    const dt = Number.isFinite(rawDelta) ? Math.min(Math.max(rawDelta, 0), 0.05) : 0;
    if (!this.enabled) {
      this.state = 'disabled';
      this.currentSpeed = 0;
      return this.fillSnapshot(false, Infinity);
    }

    this.elapsed += dt;
    this.repathTimer = Math.max(0, this.repathTimer - dt);
    this.avoidFlipCooldown = Math.max(0, this.avoidFlipCooldown - dt);
    this.currentSpeed = 0;

    // Track player velocity briefly so losing sight predicts direction through doorways/corners
    if (
      !player.isHidden &&
      Number.isFinite(player.posX) &&
      Number.isFinite(player.posZ) &&
      dt > 1e-4
    ) {
      if (this.lastPlayerValid) {
        const vx = (player.posX - this.lastPlayerX) / dt;
        const vz = (player.posZ - this.lastPlayerZ) / dt;
        this.lastPlayerVelX = vx;
        this.lastPlayerVelZ = vz;
      }
      this.lastPlayerX = player.posX;
      this.lastPlayerZ = player.posZ;
      this.lastPlayerValid = true;
    }

    const vision = detectPlayer(
      this.x,
      this.y,
      this.z,
      this.yaw,
      player,
      this.colliders,
      this.losColliders,
      this.config,
      this.visionResult,
    );

    if (vision.visible) {
      this.lastKnownX = player.posX;
      this.lastKnownZ = player.posZ;
      this.timeSinceSeen = 0;
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.clearPath();
      }
      this.searchTimer = 0;
      this.searchArrived = false;
      this.searchSubGoal = null;
      this.searchSubSpotsDone = 0;
      this.searchSubPauseTimer = 0;
      this.pauseTimer = 0;
    } else if (this.state === 'chase') {
      this.timeSinceSeen += dt;
      // Immediately switch to search when player hides; otherwise keep chasing briefly around corners
      if (player.isHidden || this.timeSinceSeen > this.config.loseSightGrace) {
        this.enterSearchState(!player.isHidden);
      }
    }

    if (this.state === 'chase') {
      this.updateChase(dt, player);
    } else if (this.state === 'search') {
      this.updateSearch(dt);
    } else {
      this.updatePatrol(dt);
    }

    if (this.currentSpeed > 0.05) {
      this.gaitPhase += dt * (2.6 + this.currentSpeed * 2.1);
    }

    const distToPlayer =
      Number.isFinite(player.posX) && Number.isFinite(player.posZ)
        ? Math.hypot(player.posX - this.x, player.posZ - this.z)
        : Infinity;
    const verticalOverlap =
      Number.isFinite(player.feetY) && Math.abs(player.feetY - this.y) <= 1.25;
    const canAttack =
      this.enabled &&
      !player.isHidden &&
      verticalOverlap &&
      distToPlayer <= this.config.canAttackDistance;

    this.syncMesh();
    return this.fillSnapshot(canAttack, distToPlayer);
  }

  private enterSearchState(predictDirection: boolean): void {
    this.state = 'search';
    this.searchTimer = 0;
    this.searchArrived = false;
    this.searchBaseYaw = this.yaw;
    this.searchSubGoal = null;
    this.searchSubSpotsDone = 0;
    this.searchSubPauseTimer = 0;
    this.stuckTimer = 0;

    if (predictDirection && this.lastPlayerValid) {
      const speed = Math.hypot(this.lastPlayerVelX, this.lastPlayerVelZ);
      if (speed > 0.35 && speed < 8) {
        const px = clamp(
          this.lastKnownX + (this.lastPlayerVelX / speed) * 1.65,
          this.config.arenaMin + 0.5,
          this.config.arenaMax - 0.5,
        );
        const pz = clamp(
          this.lastKnownZ + (this.lastPlayerVelZ / speed) * 1.65,
          this.config.arenaMin + 0.5,
          this.config.arenaMax - 0.5,
        );
        if (this.navGrid.isWorldWalkable(px, pz)) {
          this.lastKnownX = px;
          this.lastKnownZ = pz;
        }
      }
    }

    this.clearPath();
  }

  private updateChase(dt: number, player: EnemyAIPlayerTarget): void {
    const targetX = this.visionResult.visible ? player.posX : this.lastKnownX;
    const targetZ = this.visionResult.visible ? player.posZ : this.lastKnownZ;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const distSq = dx * dx + dz * dz;

    if (distSq <= this.config.chaseStopDistance * this.config.chaseStopDistance) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw = approachAngle(this.yaw, targetYaw, this.config.turnRateChase * dt);
      this.stuckTimer = 0;
      return;
    }

    const reachedEdge = this.followPathTo(
      targetX,
      targetZ,
      this.config.chaseSpeed,
      this.config.turnRateChase,
      this.config.navRepathChase,
      dt,
    );

    // If player is tucked inside an unwalkable obstacle (e.g. under a table)
    // and the enemy has reached the closest walkable edge, hold still and stare smoothly.
    if (reachedEdge && this.goalUnwalkable) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw = approachAngle(this.yaw, targetYaw, this.config.turnRateChase * dt);
      this.stuckTimer = 0;
    }
  }

  private updateSearch(dt: number): void {
    const initialSweepDur = 1.9;

    if (!this.searchArrived) {
      const dx = this.lastKnownX - this.x;
      const dz = this.lastKnownZ - this.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 0.45 * 0.45 && this.stuckTimer < 1.1) {
        const reachedEdge = this.followPathTo(
          this.lastKnownX,
          this.lastKnownZ,
          this.config.searchSpeed,
          this.config.turnRateSearch,
          this.config.navRepathSearch,
          dt,
        );
        if (!reachedEdge) {
          return;
        }
      }
      this.searchArrived = true;
      this.searchBaseYaw = this.yaw;
      this.searchTimer = 0;
      this.stuckTimer = 0;
      this.clearPath();
    }

    this.searchTimer += dt;

    // Slow, eerie left-right head/body sweep at the last known spot
    if (this.searchTimer < initialSweepDur) {
      const sweep = Math.sin((this.searchTimer / initialSweepDur) * Math.PI * 2) * 1.18;
      this.yaw = approachAngle(
        this.yaw,
        this.searchBaseYaw + sweep,
        this.config.turnRateSearch * dt,
      );
      return;
    }

    // Methodically check nearby walkable spots (around corners, tables, doorways)
    if (this.searchSubSpotsDone < this.config.searchSubSpots && this.searchTimer < this.config.searchDuration) {
      if (!this.searchSubGoal) {
        const angleHint = this.searchBaseYaw + (this.searchSubSpotsDone % 2 === 0 ? 1.05 : -1.05);
        this.searchSubGoal = this.navGrid.findWalkableNear(
          this.lastKnownX,
          this.lastKnownZ,
          this.config.searchSweepRadius,
          angleHint,
        );
        this.searchSubPauseTimer = 0;
        this.stuckTimer = 0;
        this.clearPath();
      }

      if (this.searchSubGoal) {
        const sdx = this.searchSubGoal.x - this.x;
        const sdz = this.searchSubGoal.z - this.z;
        if (sdx * sdx + sdz * sdz > 0.45 * 0.45 && this.stuckTimer < 0.9 && this.searchSubPauseTimer === 0) {
          const reached = this.followPathTo(
            this.searchSubGoal.x,
            this.searchSubGoal.z,
            this.config.searchSpeed * 0.92,
            this.config.turnRateSearch,
            this.config.navRepathSearch,
            dt,
          );
          if (!reached) return;
        }
        // Pause & glance around at each checked corner
        this.searchSubPauseTimer += dt;
        const sweep = Math.sin(this.searchSubPauseTimer * 2.8) * 1.05;
        this.yaw = approachAngle(
          this.yaw,
          this.searchBaseYaw + sweep,
          this.config.turnRateSearch * dt,
        );
        if (this.searchSubPauseTimer >= 1.1) {
          this.searchSubSpotsDone++;
          this.searchSubGoal = null;
          this.searchSubPauseTimer = 0;
          this.clearPath();
        }
        return;
      }
      this.searchSubSpotsDone = this.config.searchSubSpots;
    }

    if (this.searchTimer >= this.config.searchDuration) {
      this.state = 'patrol';
      this.searchTimer = 0;
      this.searchArrived = false;
      this.searchSubGoal = null;
      this.searchSubSpotsDone = 0;
      this.searchSubPauseTimer = 0;
      this.stuckTimer = 0;
      this.waypointIndex = this.pickNextPatrolWaypoint();
      this.clearPath();
    }
  }

  private pickNextPatrolWaypoint(): number {
    if (this.waypoints.length <= 1) return 0;
    // Prefer unvisited or long-unvisited waypoints while favoring reasonable distance
    let bestIdx = (this.waypointIndex + 1) % this.waypoints.length;
    let bestScore = -Infinity;
    for (let i = 0; i < this.waypoints.length; i++) {
      if (i === this.waypointIndex) continue;
      const wp = this.waypoints[i];
      const dist = Math.hypot(wp.x - this.x, wp.z - this.z);
      const age = this.elapsed - this.waypointLastVisited[i];
      const score = age * 2.2 - dist * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private updatePatrol(dt: number): void {
    const wp = this.waypoints[this.waypointIndex];
    const dx = wp.x - this.x;
    const dz = wp.z - this.z;
    const distSq = dx * dx + dz * dz;

    if (distSq <= 0.44 * 0.44) {
      const pauseDuration = wp.pause ?? 0;
      if (this.pauseTimer < pauseDuration) {
        if (this.pauseTimer === 0) {
          this.pauseBaseYaw = this.yaw;
        }
        this.pauseTimer += dt;
        // Subtle eerie glance left/right when pausing at waypoints
        const glance = Math.sin((this.pauseTimer / Math.max(0.4, pauseDuration)) * Math.PI * 2) * 0.65;
        this.yaw = approachAngle(
          this.yaw,
          this.pauseBaseYaw + glance,
          this.config.turnRatePatrol * 0.78 * dt,
        );
        return;
      }
      this.pauseTimer = 0;
      this.stuckTimer = 0;
      this.waypointLastVisited[this.waypointIndex] = this.elapsed;
      this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length;
      this.clearPath();
      return;
    }

    this.followPathTo(
      wp.x,
      wp.z,
      this.config.patrolSpeed,
      this.config.turnRatePatrol,
      this.config.navRepathPatrol,
      dt,
    );

    if (this.stuckTimer > 1.6) {
      this.stuckTimer = 0;
      this.avoidSide = -this.avoidSide;
      this.waypointLastVisited[this.waypointIndex] = this.elapsed;
      this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length;
      this.clearPath();
    }
  }

  private clearPath(): void {
    this.path.length = 0;
    this.pathIndex = 0;
    this.pathGoalX = Number.NaN;
    this.pathGoalZ = Number.NaN;
    this.goalUnwalkable = false;
    this.repathTimer = 0;
  }

  private ensurePath(goalX: number, goalZ: number, repathInterval: number): void {
    const goalShiftSq =
      Number.isFinite(this.pathGoalX) && Number.isFinite(this.pathGoalZ)
        ? (goalX - this.pathGoalX) * (goalX - this.pathGoalX) +
          (goalZ - this.pathGoalZ) * (goalZ - this.pathGoalZ)
        : Infinity;

    const exhausted = this.pathIndex >= this.path.length;
    if ((!exhausted || this.goalUnwalkable) && this.repathTimer > 0 && goalShiftSq < 0.35 * 0.35) {
      return;
    }

    this.goalUnwalkable = !this.navGrid.isWorldWalkable(goalX, goalZ);
    this.navGrid.findPath(this.x, this.z, goalX, goalZ, this.y, this.path);
    this.pathIndex = 0;
    this.pathGoalX = goalX;
    this.pathGoalZ = goalZ;
    this.repathTimer = repathInterval;
  }

  private followPathTo(
    goalX: number,
    goalZ: number,
    speed: number,
    turnRate: number,
    repathInterval: number,
    dt: number,
  ): boolean {
    this.ensurePath(goalX, goalZ, repathInterval);

    while (this.pathIndex < this.path.length) {
      const node = this.path[this.pathIndex];
      const ndx = node.x - this.x;
      const ndz = node.z - this.z;
      const isLast = this.pathIndex === this.path.length - 1;
      const reach = isLast ? (this.goalUnwalkable ? 0.24 : 0.14) : 0.32;
      if (ndx * ndx + ndz * ndz <= reach * reach) {
        this.pathIndex++;
      } else {
        break;
      }
    }

    if (this.pathIndex >= this.path.length) {
      if (this.goalUnwalkable) {
        return true;
      }
      this.moveToward(goalX, goalZ, speed, turnRate, dt);
      return false;
    }

    const activeTarget = this.path[this.pathIndex];

    // Smooth lookahead: skip straight to final goal if corridor is fully unobstructed
    const directClear =
      !this.goalUnwalkable &&
      this.pathIndex < this.path.length - 1 &&
      isSegmentClearForEnemy(
        this.x,
        this.z,
        goalX,
        goalZ,
        this.y,
        this.config.radius + this.config.navAgentMargin,
        this.colliders,
        this.nearbyColliders,
        this.config,
        this.doorColliders,
      );

    const tx = directClear ? goalX : activeTarget.x;
    const tz = directClear ? goalZ : activeTarget.z;
    this.moveToward(tx, tz, speed, turnRate, dt);
    return false;
  }

  private moveToward(
    targetX: number,
    targetZ: number,
    speed: number,
    turnRate: number,
    dt: number,
  ): number {
    if (dt <= 0) return 0;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return 0;

    let moveAngle = Math.atan2(dx, dz);

    // Open closed doors ahead so the enemy flows cleanly room-to-room
    if (this.config.autoOpenDoors && this.doors.length > 0) {
      tryOpenDoorAhead(this.x, this.z, moveAngle, this.doors, this.config.doorOpenRange);
    }

    const probeDist = Math.min(0.62, Math.max(0.30, dist));
    const fwdX = Math.sin(moveAngle);
    const fwdZ = Math.cos(moveAngle);

    if (
      isCircleBlockedForEnemy(
        this.x + fwdX * probeDist,
        this.z + fwdZ * probeDist,
        this.y,
        this.config.radius,
        this.colliders,
        this.nearbyColliders,
        this.config,
        this.doorColliders,
      )
    ) {
      let foundClear = false;
      for (let i = 0; i < STEER_ANGLE_OFFSETS.length; i++) {
        const cand = moveAngle + STEER_ANGLE_OFFSETS[i] * this.avoidSide;
        if (
          !isCircleBlockedForEnemy(
            this.x + Math.sin(cand) * probeDist,
            this.z + Math.cos(cand) * probeDist,
            this.y,
            this.config.radius,
            this.colliders,
            this.nearbyColliders,
            this.config,
            this.doorColliders,
          )
        ) {
          moveAngle = cand;
          foundClear = true;
          break;
        }
      }
      if (!foundClear && this.avoidFlipCooldown <= 0) {
        this.avoidSide = -this.avoidSide;
        this.avoidFlipCooldown = 0.75;
        this.repathTimer = 0;
      }
    }

    this.yaw = approachAngle(this.yaw, moveAngle, turnRate * dt);

    const step = Math.min(speed * dt, dist);
    const prevX = this.x;
    const prevZ = this.z;
    this.posScratch.x = this.x + Math.sin(moveAngle) * step;
    this.posScratch.y = this.y;
    this.posScratch.z = this.z + Math.cos(moveAngle) * step;

    resolveEnemyCollisions(this.posScratch, this.colliders, this.nearbyColliders, this.config);
    this.x = this.posScratch.x;
    this.z = this.posScratch.z;

    const actualDist = Math.hypot(this.x - prevX, this.z - prevZ);
    this.currentSpeed = dt > 1e-4 ? actualDist / dt : 0;

    if (actualDist < step * 0.28) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.45) {
        this.repathTimer = 0;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 0.6);
    }
    return actualDist;
  }

  private fillSnapshot(canAttack: boolean, distanceToPlayer: number): EnemyAISnapshot {
    this.snapshot.enabled = this.enabled;
    this.snapshot.state = this.state;
    this.snapshot.x = this.x;
    this.snapshot.y = this.y;
    this.snapshot.z = this.z;
    this.snapshot.yaw = this.yaw;
    this.snapshot.canAttack = canAttack;
    this.snapshot.distanceToPlayer = distanceToPlayer;
    return this.snapshot;
  }

  private syncMesh(): void {
    if (!this.mesh) return;
    const mood: EnemyVisualMood = this.state === 'disabled' ? 'idle' : this.state;
    this.mesh.setPose(this.x, this.y, this.z, this.yaw, mood, this.gaitPhase, this.currentSpeed);
  }
}
