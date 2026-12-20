import {
  findEnemySupportY,
  isCircleBlockedForEnemy,
  isSegmentClearForEnemy,
  resolveEnemyCollisions,
} from './collision';
import { DEFAULT_WAYPOINTS, resolveEnemyAIConfig } from './config';
import { tryOpenDoorAhead } from './doorHandler';
import { EnemyGazeController, type GazeResult, type GazeUpdateInput } from './gaze';
import { approachAngle, clamp } from './math';
import { EnemyNavGrid } from './navGrid';
import { evaluateSoundHearing } from './sound';
import {
  applyTraitsToAIOptions,
  type EnemyTraits,
  getActiveTraitFlags,
  hasAnyTrait,
} from './traits';
import type {
  EnemyAIConfig,
  EnemyAIController,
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
import {
  collectVisionBlockersInBox,
  detectPlayer,
  hasLineOfSight3D,
} from './vision';
import type { EnemyMeshHandle, EnemyVisualMood } from '../scene/enemyMesh';
import type { ColliderBox, SceneDoor } from '../types';

export type {
  EnemyAIController,
  EnemyAIPlayerTarget,
  EnemyAISnapshot,
  EnemyAIState,
  EnemyWaypoint,
  SimpleEnemyAIOptions,
} from './types';

const STEER_ANGLE_OFFSETS = [0.52, -0.52, 1.05, -1.05, 1.58, -1.58];
const UNREACHABLE_SPOT_RADIUS_SQ = 1.25 * 1.25;
const UNREACHABLE_PATH_GAP_SQ = 0.85 * 0.85;
const PENDING_NOISE_TTL = 10.0;

/**
 * Modular classic house-horror stealth AI:
 * - Random/recency-weighted waypoint wandering across rooms (no predictable loops).
 * - Fine 0.25m A* grid with doorway portal carving; opens closed doors ahead.
 * - Acoustic hearing with wall muffling & loudness priority. Noises heard during an
 *   active chase are queued and investigated once visual contact breaks / player hides.
 * - Unreachable crouch-spot / under-table de-aggro: if the player is inside an area
 *   the AI cannot physically walk to (table, low crouch gap, sealed ledge), she refuses
 *   to chase indefinitely, loses interest after a short check, puts that spot on cooldown,
 *   and walks away until the player leaves the safe zone.
 * - Hiding memory: remembers whether the player vanished inside her line of sight vs.
 *   out of sight, and never clips into hiding-spot shells (`collisionMask === 'item'`).
 * - Strictly respects her visible FOV cone and exposes passive `canAttack` (`<= 0.7m`)
 *   without executing strikes or audio/animation effects.
 */
export class SimpleEnemyAI implements EnemyAIController {
  private readonly colliders: ColliderBox[];
  private readonly doors: readonly SceneDoor[];
  private readonly doorColliders: Set<ColliderBox>;
  private waypoints: readonly EnemyWaypoint[];
  private waypointLastVisited: number[];
  private readonly mesh?: EnemyMeshHandle;
  private readonly baseConfig: EnemyAIConfig;
  private readonly config: EnemyAIConfig;
  private navGrid: EnemyNavGrid;
  private readonly gaze = new EnemyGazeController();
  private readonly gazeResult: GazeResult = {
    eyeYawOffset: 0,
    eyePitch: 0,
    gazeYaw: 0,
    eyeBlink: 0,
    eyeFocus: 0,
  };
  private readonly gazeInput: GazeUpdateInput = {
    dt: 0,
    elapsed: 0,
    state: 'patrol',
    prevState: 'patrol',
    bodyX: 0,
    bodyY: 0,
    bodyZ: 0,
    bodyYaw: 0,
    eyeHeight: 1.48,
    maxEyeYawRad: 0.78,
    isPaused: false,
    isSearchArrived: false,
    visionVisible: false,
    visionDistance: Infinity,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    hasTarget: false,
    hasCornerLookAhead: false,
    cornerX: 0,
    cornerZ: 0,
    sightRangeStand: 12.2,
    leftBlocked: false,
    rightBlocked: false,
    awareness: 0,
    peripheralVisible: false,
    hasLeadTarget: false,
    leadX: 0,
    leadZ: 0,
  };
  private prevState: EnemyAIState = 'patrol';
  private awareness = 0;
  private peripheralSeen = false;
  private lastGlimpseX = 0;
  private lastGlimpseY = 0;
  private lastGlimpseZ = 0;
  private spotStareTimer = 0;
  private lastSeenLeadTimer = 0;
  private lastSeenLeadX = 0;
  private lastSeenLeadZ = 0;
  private lastCanAttack = false;
  private lastLockedVisible = false;
  private readonly doorPeekScratch = { x: 0, z: 0 };
  private readonly fovRayDists = new Float32Array(129);
  private fovBlockerMinX = new Float32Array(128);
  private fovBlockerMaxX = new Float32Array(128);
  private fovBlockerMinZ = new Float32Array(128);
  private fovBlockerMaxZ = new Float32Array(128);
  private lastFovX = Number.NaN;
  private lastFovY = Number.NaN;
  private lastFovZ = Number.NaN;
  private lastFovYaw = Number.NaN;
  private lastFovStateHash = -1;
  private lastFovPitch = Number.NaN;
  private fovCulled = false;
  private fovDirtyWhileCulled = false;
  private wpScores = new Float32Array(32);
  private wpPool = new Int32Array(32);
  private sideProbeTimer = 0;
  private sideLeftBlocked = false;
  private sideRightBlocked = false;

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

  private id: string;
  private label?: string;
  private traits: EnemyTraits;
  private hasActiveTraits: boolean;
  private activeTraitFlags: string[];
  private enrageTime = 0;
  private isFrozenByGaze = false;
  private homeX = 0;
  private homeY = 0;
  private homeZ = 0;
  private homeYaw = 0;

  private enabled: boolean;
  private ghostMode: boolean;
  private state: EnemyAIState;
  private x = 0;
  private y = 0;
  private visualY = 0;
  private z = 0;
  private yaw = 0;
  private elapsed = 0;

  private waypointIndex = 1;
  private prevWaypointIndex = 0;
  private pauseTimer = 0;
  private pauseBaseYaw = 0;

  private searchTimer = 0;
  private searchArrived = false;
  private searchBaseYaw = 0;
  private searchSubGoal: Vec2 | null = null;
  private searchSubSpotsDone = 0;
  private searchSubPauseTimer = 0;
  private sawPlayerHide = false;

  private lastKnownX = 0;
  private lastKnownY = 0;
  private lastKnownZ = 0;
  private lastPlayerX = 0;
  private lastPlayerZ = 0;
  private lastPlayerValid = false;
  private lastPlayerSeenTime = -999;
  private lastPlayerVelX = 0;
  private lastPlayerVelZ = 0;
  private prevRawPlayerX = 0;
  private prevRawPlayerZ = 0;
  private prevRawPlayerValid = false;
  private timeSinceSeen = 0;

  // Unreachable-spot (under table / crouch area) lose-interest tracking
  private unreachableTimer = 0;
  private ignoredSpotActive = false;
  private ignoredSpotX = 0;
  private ignoredSpotZ = 0;
  private ignoredSpotUntil = -999;

  // Noise debouncing, priority, and queued noise remembered during chase
  private lastNoiseTime = -999;
  private lastNoiseLoudness = 0;
  private lastNoiseX = 0;
  private lastNoiseZ = 0;
  private hasPendingNoise = false;
  private pendingNoiseX = 0;
  private pendingNoiseY = 0;
  private pendingNoiseZ = 0;
  private pendingNoiseLoudness = 0;
  private pendingNoiseTime = -999;

  private pathIndex = 0;
  private pathGoalX = Number.NaN;
  private pathGoalY = Number.NaN;
  private pathGoalZ = Number.NaN;
  private repathTimer = 0;
  private stuckTimer = 0;
  private avoidSide = 1;
  private avoidFlipCooldown = 0;
  private steerOffsetSmoothed = 0;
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
    this.id = options.id ?? 'default';
    this.label = options.label;
    this.traits = options.traits ? { ...options.traits } : {};
    this.hasActiveTraits = hasAnyTrait(this.traits);
    this.activeTraitFlags = getActiveTraitFlags(this.traits);
    this.baseConfig = resolveEnemyAIConfig(options);
    const resolvedOptions = this.hasActiveTraits
      ? applyTraitsToAIOptions(this.baseConfig, this.traits)
      : this.baseConfig;
    this.config = resolveEnemyAIConfig(resolvedOptions);
    this.navGrid = new EnemyNavGrid(
      this.colliders,
      this.config,
      this.doorColliders,
      this.doors,
    );

    this.enabled = options.enabled ?? true;
    this.ghostMode = options.ghostMode ?? false;
    this.state = this.enabled ? 'patrol' : 'disabled';

    this.resetToSpawn(false);
    this.mesh?.setVisible(true);
    if (this.hasActiveTraits && (this.traits.blind || this.traits.hideFov)) {
      this.mesh?.setFovVisible(false);
    }

    this.snapshot = {
      enabled: this.enabled,
      state: this.state,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      gazeYaw: this.yaw,
      eyeYawOffset: 0,
      eyePitch: 0,
      eyeBlink: 0,
      eyeFocus: 0,
      eyeAwareness: 0,
      isSpotStaring: false,
      canAttack: false,
      ghostMode: this.ghostMode,
      distanceToPlayer: Infinity,
    };
  }

  public isGhostMode(): boolean {
    return this.ghostMode;
  }

  public setGhostMode(ghost: boolean): void {
    if (this.ghostMode === ghost) return;
    this.ghostMode = ghost;
    if (ghost) {
      this.visionResult.visible = false;
      this.visionResult.distance = Infinity;
      this.lastLockedVisible = false;
      this.lastCanAttack = false;
      this.lastPlayerValid = false;
      this.lastPlayerVelX = 0;
      this.lastPlayerVelZ = 0;
      if (this.state === 'chase') {
        this.sawPlayerHide = false;
        this.enterSearchState(false);
      }
    }
    this.syncMesh();
  }

  public toggleGhostMode(): boolean {
    this.setGhostMode(!this.ghostMode);
    return this.ghostMode;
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

  public getConfig(): Readonly<EnemyAIConfig> {
    return this.config;
  }

  public getWaypoints(): readonly EnemyWaypoint[] {
    return this.waypoints;
  }

  /** Hot-tune any runtime-updatable AI option, including traits, waypoints, enabled/ghost state, and nav bounds. */
  public applyConfig(overrides: Omit<Partial<SimpleEnemyAIOptions>, 'mesh' | 'doors'>): void {
    if (overrides.id !== undefined) this.id = overrides.id;
    if (overrides.label !== undefined) this.label = overrides.label;

    const prevArenaMin = this.config.arenaMin;
    const prevArenaMax = this.config.arenaMax;
    const prevNavCellSize = this.config.navCellSize;
    const prevNavAgentMargin = this.config.navAgentMargin;
    const prevRadius = this.config.radius;
    const prevHeight = this.config.height;
    const prevStepClearance = this.config.stepClearance;

    const {
      traits: nextTraits,
      id: _id,
      label: _label,
      waypoints: _waypoints,
      enabled: _enabled,
      ghostMode: _ghostMode,
      ...configOverrides
    } = overrides;
    if (nextTraits !== undefined) {
      this.traits = { ...nextTraits };
      this.hasActiveTraits = hasAnyTrait(this.traits);
      this.activeTraitFlags = getActiveTraitFlags(this.traits);
    }

    const updatedBase = resolveEnemyAIConfig({
      ...this.baseConfig,
      ...configOverrides,
    });
    Object.assign(this.baseConfig, updatedBase);

    const traitAdjusted = this.hasActiveTraits
      ? applyTraitsToAIOptions(this.baseConfig, this.traits)
      : this.baseConfig;
    Object.assign(this.config, resolveEnemyAIConfig(traitAdjusted));

    if (overrides.waypoints && overrides.waypoints.length > 0) {
      this.waypoints = overrides.waypoints;
      this.waypointLastVisited = new Array(this.waypoints.length).fill(-999);
      this.prevWaypointIndex = 0;
      this.waypointIndex = this.waypoints.length > 1 ? 1 : 0;
      this.clearPath();
    }

    const navChanged =
      this.config.arenaMin !== prevArenaMin ||
      this.config.arenaMax !== prevArenaMax ||
      this.config.navCellSize !== prevNavCellSize ||
      this.config.navAgentMargin !== prevNavAgentMargin ||
      this.config.radius !== prevRadius ||
      this.config.height !== prevHeight ||
      this.config.stepClearance !== prevStepClearance;
    if (navChanged) {
      this.navGrid = new EnemyNavGrid(
        this.colliders,
        this.config,
        this.doorColliders,
        this.doors,
      );
      this.clearPath();
    }

    if (overrides.ghostMode !== undefined) {
      this.ghostMode = overrides.ghostMode;
      if (this.ghostMode) {
        this.visionResult.visible = false;
        this.visionResult.distance = Infinity;
        this.lastLockedVisible = false;
        this.lastCanAttack = false;
      }
    }

    if (overrides.enabled !== undefined) {
      this.enabled = overrides.enabled;
      if (!this.enabled) {
        this.state = 'disabled';
        this.pauseTimer = 0;
        this.searchTimer = 0;
        this.visionResult.visible = false;
        this.visionResult.distance = Infinity;
        this.lastLockedVisible = false;
        this.lastCanAttack = false;
        this.lastPlayerValid = false;
        this.lastPlayerVelX = 0;
        this.lastPlayerVelZ = 0;
      } else if (this.state === 'disabled') {
        this.state = 'patrol';
        this.clearPath();
      }
    }

    if (overrides.traits !== undefined) {
      this.mesh?.setFovVisible(!(this.traits.blind || this.traits.hideFov));
    }

    this.lastFovStateHash = -1;
    this.syncMesh();
  }

  public getId(): string {
    return this.id;
  }

  public getLabel(): string | undefined {
    return this.label;
  }

  public getTraits(): Readonly<EnemyTraits> {
    return this.traits;
  }

  public isIntangible(): boolean {
    return this.hasActiveTraits && Boolean(this.traits.intangible || this.traits.ghostWalk);
  }

  public isFrozen(): boolean {
    return this.isFrozenByGaze;
  }

  public setTraits(traits: EnemyTraits): void {
    this.applyConfig({ traits });
  }

  public setSpawnPosition(x: number, z: number, yaw?: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let sx = clamp(x, this.config.arenaMin, this.config.arenaMax);
    let sz = clamp(z, this.config.arenaMin, this.config.arenaMax);
    let sy = this.navGrid.resolveGroundY(sx, sz, 0);
    if (!this.navGrid.isWorldWalkable(sx, sz, sy)) {
      const radii = [0.7, 1.4, 2.5, 4.0];
      for (let i = 0; i < radii.length; i++) {
        const near = this.navGrid.findWalkableNear(sx, sz, radii[i], 0, sy);
        if (near) {
          sx = clamp(near.x, this.config.arenaMin, this.config.arenaMax);
          sz = clamp(near.z, this.config.arenaMin, this.config.arenaMax);
          sy = this.navGrid.resolveGroundY(sx, sz, 0);
          if (this.navGrid.isWorldWalkable(sx, sz, sy)) break;
        }
      }
    }
    this.x = sx;
    this.z = sz;
    this.y = sy;
    this.visualY = this.y;
    if (yaw !== undefined && Number.isFinite(yaw)) {
      this.yaw = yaw;
    }
    this.homeX = this.x;
    this.homeY = this.y;
    this.homeZ = this.z;
    this.homeYaw = this.yaw;
    this.lastKnownX = this.x;
    this.lastKnownY = this.y;
    this.lastKnownZ = this.z;
    this.lastFovStateHash = -1;
    this.clearPath();
    this.syncMesh();
  }

  /** Syncs internal pose to match an external scripted animation (e.g. hiding-spot check) without altering home post. */
  public syncPose(x: number, y: number, z: number, yaw: number): void {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(yaw)
    ) {
      return;
    }
    this.x = clamp(x, this.config.arenaMin, this.config.arenaMax);
    this.z = clamp(z, this.config.arenaMin, this.config.arenaMax);
    this.y = y;
    this.visualY = y;
    this.yaw = yaw;
    this.snapshot.x = this.x;
    this.snapshot.y = this.y;
    this.snapshot.z = this.z;
    this.snapshot.yaw = this.yaw;
  }

  /** Ends a non-witnessed hiding-spot check cleanly from the current position so the AI turns and leaves without teleporting. */
  public finishHidingCheck(x: number, y: number, z: number, yaw: number): void {
    this.syncPose(x, y, z, yaw);
    this.sawPlayerHide = false;
    this.searchTimer = 0;
    this.searchArrived = false;
    this.searchSubGoal = null;
    this.searchSubSpotsDone = 0;
    this.searchSubPauseTimer = 0;
    this.pauseTimer = 0;
    this.stuckTimer = 0;
    this.repathTimer = 0;
    this.lastLockedVisible = false;
    this.lastCanAttack = false;
    this.lastFovStateHash = -1;
    this.clearPath();
    if (this.enabled) {
      if (!this.tryPivotToPendingNoise()) {
        this.state = 'patrol';
        this.prevState = 'patrol';
        if (!(this.hasActiveTraits && this.traits.ambusher)) {
          this.waypointIndex = this.pickNextPatrolWaypoint();
        }
      }
    }
    this.fillSnapshot(false, Infinity);
    this.syncMesh();
  }

  public forceState(next: EnemyAIState): void {
    if (next === 'disabled') {
      this.setEnabled(false);
      return;
    }
    this.enabled = true;
    this.state = next;
    this.prevState = next;
    this.clearPath();
    this.syncMesh();
  }

  public setFovCulled(culled: boolean): void {
    if (this.fovCulled === culled) return;
    this.fovCulled = culled;
    if (!culled && this.fovDirtyWhileCulled && this.enabled) {
      this.fovDirtyWhileCulled = false;
      this.updateFovRays();
    }
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.state = 'disabled';
      this.pauseTimer = 0;
      this.searchTimer = 0;
      this.visionResult.visible = false;
      this.visionResult.distance = Infinity;
      this.lastLockedVisible = false;
      this.lastCanAttack = false;
      this.lastPlayerValid = false;
      this.lastPlayerVelX = 0;
      this.lastPlayerVelZ = 0;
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
    if (this.hasActiveTraits && this.traits.deaf) return false;
    if (!Number.isFinite(noiseX) || !Number.isFinite(noiseZ)) return false;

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
    if (this.hasActiveTraits && this.traits.tunnelHearing && event.loudness < 0.72) {
      return false;
    }

    // Never interrupt an active visual chase, but log the latest loud noise
    // so she investigates it right after losing sight or the player hides.
    if (this.state === 'chase') {
      if (
        !this.hasPendingNoise ||
        this.elapsed - this.pendingNoiseTime > 2.5 ||
        event.loudness + 0.1 >= this.pendingNoiseLoudness
      ) {
        this.hasPendingNoise = true;
        this.pendingNoiseX = clamp(noiseX, this.config.arenaMin, this.config.arenaMax);
        this.pendingNoiseY = Number.isFinite(event.y) ? Math.max(0, event.y) : 0;
        this.pendingNoiseZ = clamp(noiseZ, this.config.arenaMin, this.config.arenaMax);
        this.pendingNoiseLoudness = event.loudness;
        this.pendingNoiseTime = this.elapsed;
        if (!this.visionResult.visible) {
          const nPitch = -Math.atan2(
            event.y + 0.35 - (this.y + this.config.eyeHeight),
            Math.max(0.4, Math.hypot(noiseX - this.x, noiseZ - this.z)),
          );
          this.gaze.triggerGlanceToward(noiseX, noiseZ, this.x, this.z, 0.35, nPitch);
        }
      }
      return false;
    }

    // Debounce tiny rapid clatters from the same spot unless the new hit is louder
    const dtNoise = this.elapsed - this.lastNoiseTime;
    const sameSpot = Math.hypot(noiseX - this.lastNoiseX, noiseZ - this.lastNoiseZ) < 0.45;
    if (dtNoise < 0.15 && sameSpot && event.loudness <= this.lastNoiseLoudness) {
      return false;
    }

    // Allow item drops/throws to immediately redirect her (classic distraction baiting),
    // while still preventing quieter ambient noises from overriding a loud active drop.
    const isItemImpact = event.kind === 'item_drop' || event.kind === 'item_wall';
    if (
      !isItemImpact &&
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
    this.hasPendingNoise = false;
    const rawY = Number.isFinite(event.y) ? Math.max(0, event.y) : this.y;
    let targetX = clamp(noiseX, this.config.arenaMin, this.config.arenaMax);
    let targetZ = clamp(noiseZ, this.config.arenaMin, this.config.arenaMax);
    if (this.hasActiveTraits && this.traits.coward) {
      const fdx = this.x - noiseX;
      const fdz = this.z - noiseZ;
      const fLen = Math.hypot(fdx, fdz) || 1;
      targetX = clamp(
        this.x + (fdx / fLen) * 5.5,
        this.config.arenaMin + 0.6,
        this.config.arenaMax - 0.6,
      );
      targetZ = clamp(
        this.z + (fdz / fLen) * 5.5,
        this.config.arenaMin + 0.6,
        this.config.arenaMax - 0.6,
      );
    }
    this.lastKnownX = targetX;
    this.lastKnownY = this.navGrid.resolveGroundY(targetX, targetZ, rawY);
    this.lastKnownZ = targetZ;
    this.sawPlayerHide = false;
    if (isItemImpact) {
      // Look right at the fallen/bounced object before sweeping the room
      this.gaze.triggerItemGlance(
        this.lastKnownX,
        this.lastKnownY + 0.12,
        this.lastKnownZ,
        this.x,
        this.y,
        this.z,
        this.config.eyeHeight,
        0.65,
      );
    } else {
      const noisePitch = -Math.atan2(
        this.lastKnownY + 0.35 - (this.y + this.config.eyeHeight),
        Math.max(0.4, Math.hypot(noiseX - this.x, noiseZ - this.z)),
      );
      this.gaze.triggerGlanceToward(noiseX, noiseZ, this.x, this.z, 0.65, noisePitch);
    }
    this.gaze.triggerBlink();
    this.enterSearchState(false);
    return true;
  }

  public resetToSpawn(keepEnabledState = true): void {
    const start = this.waypoints[0];
    this.x = start.x;
    this.y = 0;
    this.visualY = 0;
    this.z = start.z;
    this.elapsed = 0;
    this.waypointLastVisited.fill(-999);
    this.waypointLastVisited[0] = 0;
    this.prevWaypointIndex = 0;
    this.waypointIndex = this.waypoints.length > 1 ? 1 : 0;
    const next = this.waypoints[this.waypointIndex];
    this.yaw = Math.atan2(next.x - this.x, next.z - this.z);
    this.homeX = this.x;
    this.homeY = this.y;
    this.homeZ = this.z;
    this.homeYaw = this.yaw;
    this.enrageTime = 0;
    this.isFrozenByGaze = false;
    this.pauseTimer = 0;
    this.pauseBaseYaw = this.yaw;
    this.searchTimer = 0;
    this.searchArrived = false;
    this.searchBaseYaw = this.yaw;
    this.searchSubGoal = null;
    this.searchSubSpotsDone = 0;
    this.searchSubPauseTimer = 0;
    this.sawPlayerHide = false;
    this.stuckTimer = 0;
    this.avoidFlipCooldown = 0;
    this.steerOffsetSmoothed = 0;
    this.goalUnwalkable = false;
    this.timeSinceSeen = 0;
    this.lastKnownX = this.x;
    this.lastKnownY = 0;
    this.lastKnownZ = this.z;
    this.lastPlayerValid = false;
    this.lastPlayerSeenTime = -999;
    this.lastPlayerVelX = 0;
    this.lastPlayerVelZ = 0;
    this.prevRawPlayerValid = false;
    this.unreachableTimer = 0;
    this.ignoredSpotActive = false;
    this.ignoredSpotX = 0;
    this.ignoredSpotZ = 0;
    this.ignoredSpotUntil = -999;
    this.lastNoiseTime = -999;
    this.lastNoiseLoudness = 0;
    this.lastNoiseX = 0;
    this.lastNoiseZ = 0;
    this.hasPendingNoise = false;
    this.pendingNoiseX = 0;
    this.pendingNoiseY = 0;
    this.pendingNoiseZ = 0;
    this.pendingNoiseLoudness = 0;
    this.pendingNoiseTime = -999;
    this.clearPath();
    this.gaze.reset();
    this.sideProbeTimer = 0;
    this.sideLeftBlocked = false;
    this.sideRightBlocked = false;
    this.gazeResult.eyeYawOffset = 0;
    this.gazeResult.eyePitch = 0;
    this.gazeResult.gazeYaw = this.yaw;
    this.gazeResult.eyeBlink = 0;
    this.gazeResult.eyeFocus = 0;
    this.gazeResult.eyeAwareness = 0;
    this.gazeResult.eyeSpotShock = 0;
    this.gazeResult.eyeTired = 0;
    this.awareness = 0;
    this.peripheralSeen = false;
    this.lastGlimpseX = this.x;
    this.lastGlimpseY = 0;
    this.lastGlimpseZ = this.z;
    this.spotStareTimer = 0;
    this.lastSeenLeadTimer = 0;
    this.lastSeenLeadX = this.x;
    this.lastSeenLeadZ = this.z;
    this.lastCanAttack = false;
    this.lastLockedVisible = false;
    this.visionResult.visible = false;
    this.visionResult.distance = Infinity;
    this.fovRayDists.fill(this.config.sightRangeStand);
    this.lastFovX = Number.NaN;
    this.lastFovY = Number.NaN;
    this.lastFovZ = Number.NaN;
    this.lastFovYaw = Number.NaN;
    this.lastFovStateHash = -1;
    this.lastFovPitch = Number.NaN;
    if (keepEnabledState) {
      this.state = this.enabled ? 'patrol' : 'disabled';
    }
    this.prevState = this.state;
    this.syncMesh();
  }

  public update(rawDelta: number, player: EnemyAIPlayerTarget): EnemyAISnapshot {
    const dt = Number.isFinite(rawDelta) ? Math.min(Math.max(rawDelta, 0), 0.05) : 0;
    if (!this.enabled) {
      this.state = 'disabled';
      this.prevState = 'disabled';
      this.gazeResult.eyeYawOffset = 0;
      this.gazeResult.eyePitch = 0;
      this.gazeResult.gazeYaw = this.yaw;
      this.gazeResult.eyeBlink = 0;
      this.gazeResult.eyeFocus = 0;
      return this.fillSnapshot(false, Infinity);
    }

    this.elapsed += dt;
    this.repathTimer = Math.max(0, this.repathTimer - dt);
    this.avoidFlipCooldown = Math.max(0, this.avoidFlipCooldown - dt);

    // Clear ignored unreachable spot lazily (only runs full nav check during chase or active ignore)
    let playerReachableChecked = false;
    let playerReachableVal = true;
    const isPlayerReachable = (): boolean => {
      if (!playerReachableChecked) {
        playerReachableChecked = true;
        playerReachableVal =
          Number.isFinite(player.posX) &&
          Number.isFinite(player.posZ) &&
          this.isPlayerSpotReachable(player);
      }
      return playerReachableVal;
    };

    if (this.ignoredSpotActive) {
      const stillNearIgnored =
        Number.isFinite(player.posX) &&
        Number.isFinite(player.posZ) &&
        (player.posX - this.ignoredSpotX) * (player.posX - this.ignoredSpotX) +
          (player.posZ - this.ignoredSpotZ) * (player.posZ - this.ignoredSpotZ) <=
          UNREACHABLE_SPOT_RADIUS_SQ;
      if (this.elapsed >= this.ignoredSpotUntil || (!stillNearIgnored && isPlayerReachable())) {
        this.ignoredSpotActive = false;
      }
    }

    if (this.spotStareTimer > 0) {
      this.spotStareTimer = Math.max(0, this.spotStareTimer - dt);
    }
    if (this.lastSeenLeadTimer > 0) {
      this.lastSeenLeadTimer = Math.max(0, this.lastSeenLeadTimer - dt);
    }

    const isBlind = this.hasActiveTraits && Boolean(this.traits.blind);
    const hasProximitySense =
      this.config.senseRangeStand > 0 || this.config.senseRangeCrouch > 0;
    const blinkBlocked = isBlind
      ? 1.0
      : this.state === 'chase'
        ? 0
        : this.gaze.isRefocusingAfterBlink() || this.gaze.getEyeBlink() > 0.1
          ? 1.0
          : this.gaze.getEyeBlink();
    const vision =
      this.ghostMode || (isBlind && !hasProximitySense)
        ? ((this.visionResult.visible = false),
          (this.visionResult.distance = Infinity),
          this.visionResult)
        : detectPlayer(
            this.x,
            this.y,
            this.z,
            this.gaze.getGazeYaw(this.yaw),
            player,
            this.colliders,
            this.losColliders,
            this.config,
            this.visionResult,
            this.gaze.getEyePitch(),
            blinkBlocked,
            Boolean(this.hasActiveTraits && this.traits.omniVision),
            Boolean(this.hasActiveTraits && this.traits.xrayVision),
            isBlind,
          );

    const playerIgnoredUnreachable =
      this.ignoredSpotActive &&
      (player.posX - this.ignoredSpotX) * (player.posX - this.ignoredSpotX) +
        (player.posZ - this.ignoredSpotZ) * (player.posZ - this.ignoredSpotZ) <=
        UNREACHABLE_SPOT_RADIUS_SQ &&
      !isPlayerReachable();

    const activeSenseRange = player.isCrouched
      ? this.config.senseRangeCrouch
      : this.config.senseRangeStand;
    const inSenseRadius = activeSenseRange > 0 && vision.distance <= activeSenseRange;
    const farBlind =
      this.hasActiveTraits &&
      Boolean(this.traits.farSightOnly) &&
      !inSenseRadius &&
      vision.visible &&
      vision.distance < 2.0;
    const rawPlayerVisible = vision.visible && !playerIgnoredUnreachable && !farBlind;
    let lockedVisible = false;
    this.peripheralSeen = false;

    if (rawPlayerVisible) {
      // Track player velocity ONLY while actually visible so behind-wall movement never leaks into lead/contrast
      if (Number.isFinite(player.posX) && Number.isFinite(player.posZ) && dt > 1e-4) {
        const sinceLastSeen = this.elapsed - this.lastPlayerSeenTime;
        if (this.lastPlayerValid && sinceLastSeen > 1e-4 && sinceLastSeen <= 0.12) {
          this.lastPlayerVelX = (player.posX - this.lastPlayerX) / sinceLastSeen;
          this.lastPlayerVelZ = (player.posZ - this.lastPlayerZ) / sinceLastSeen;
        } else {
          this.lastPlayerVelX = 0;
          this.lastPlayerVelZ = 0;
        }
        this.lastPlayerX = player.posX;
        this.lastPlayerZ = player.posZ;
        this.lastPlayerValid = true;
        this.lastPlayerSeenTime = this.elapsed;
      }
      const playerSpeed = this.lastPlayerValid
        ? Math.hypot(this.lastPlayerVelX, this.lastPlayerVelZ)
        : 0;
      const angleRad = vision.angleRad ?? 0;
      const fovea = vision.foveaFactor ?? 1;
      const exposure = vision.exposureFraction ?? 1;
      const dist = vision.distance;

      // Eye-contact reaction: if the player stares straight back into her eyes from <= 10m
      let eyeContactBoost = 1.0;
      if (Number.isFinite(player.lookYaw) && dist > 0.2 && dist <= 10.0) {
        const toEnemyYaw = Math.atan2(this.x - player.posX, this.z - player.posZ);
        let diff = toEnemyYaw - (player.lookYaw as number);
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) <= 0.36) {
          eyeContactBoost = 1.55;
        }
      }

      // Only instant-lock on full exposure (or while already chasing); partial peeks always scale suspicion
      const instantTrait =
        this.hasActiveTraits && Boolean(this.traits.alertOnSight || this.traits.berserker);
      const isCloseOrFovea =
        instantTrait ||
        this.state === 'chase' ||
        (exposure >= 0.99 &&
          ((!player.isCrouched && dist <= 5.5) ||
            (player.isCrouched && dist <= 3.6) ||
            (this.awareness === 0 && angleRad <= 0.56 && dist <= (player.isCrouched ? 5.2 : 9.0))));

      if (isCloseOrFovea) {
        this.awareness = 1;
        lockedVisible = true;
      } else {
        // Fair peripheral / long-range crouch vision scaled by exposure, angle, distance, motion, and eye contact
        const maxSight = player.isCrouched
          ? Math.max(1, this.config.sightRangeCrouch)
          : Math.max(1, this.config.sightRangeStand);
        const distNorm = clamp(1.18 - dist / maxSight, 0.30, 1.15);
        const angleFactor = 0.48 + fovea * 0.92;
        const postureFactor = player.isCrouched ? 0.58 : 1.0;
        const exposureFactor = 0.38 + 0.62 * clamp(exposure, 0, 1);
        // Motion-vs-stillness contrast: dead-still crouch is forgiving; fast running/vaulting spikes detection
        const moveFactor =
          player.isCrouched && playerSpeed < 0.25
            ? 0.35
            : clamp(0.55 + playerSpeed * 0.45, 0.55, 1.85);
        const paranoidMult = this.hasActiveTraits && this.traits.paranoid ? 2.0 : 1.0;
        const buildRate =
          1.45 *
          distNorm *
          angleFactor *
          postureFactor *
          exposureFactor *
          moveFactor *
          eyeContactBoost *
          paranoidMult;
        if (!(this.hasActiveTraits && this.traits.noPeripheral && exposure < 0.99)) {
          this.awareness = Math.min(1, this.awareness + buildRate * dt);
        }
        this.lastGlimpseX = player.posX;
        this.lastGlimpseY = vision.pointY;
        this.lastGlimpseZ = player.posZ;
        if (this.awareness >= 1) {
          lockedVisible = true;
        } else {
          this.peripheralSeen = !(this.hasActiveTraits && this.traits.noPeripheral);
        }
      }
    } else {
      // If a suspicious glimpse broke line of sight mid-buildup, investigate the spot in search
      if (this.state === 'patrol' && !this.ghostMode && !player.isHidden && this.awareness >= 0.42) {
        this.lastKnownX = this.lastGlimpseX;
        this.lastKnownY = this.navGrid.resolveGroundY(this.lastGlimpseX, this.lastGlimpseZ, this.lastGlimpseY);
        this.lastKnownZ = this.lastGlimpseZ;
        this.sawPlayerHide = false;
        this.enterSearchState(false);
      }
      const decayRate = this.state === 'chase' ? 0.15 : 0.42;
      this.awareness = Math.max(0, this.awareness - decayRate * dt);
    }

    if (lockedVisible) {
      this.lastKnownX = player.posX;
      this.lastKnownY = Number.isFinite(player.feetY) ? Math.max(0, player.feetY) : 0;
      this.lastKnownZ = player.posZ;
      this.timeSinceSeen = 0;
      this.sawPlayerHide = false;
      this.lastSeenLeadTimer = 0;
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.unreachableTimer = 0;
        this.clearPath();
        // Look first, then chase: freeze feet briefly to lock wide eyes onto the player
        const skipStare =
          this.hasActiveTraits && Boolean(this.traits.alertOnSight || this.traits.berserker);
        const longStare = this.hasActiveTraits && Boolean(this.traits.sniperChase);
        this.spotStareTimer = longStare
          ? 1.8
          : skipStare
            ? 0
            : vision.distance <= 1.3
              ? 0.16
              : 0.42;
        this.gaze.triggerSpotShock();
      }
      this.searchTimer = 0;
      this.searchArrived = false;
      this.searchSubGoal = null;
      this.searchSubSpotsDone = 0;
      this.searchSubPauseTimer = 0;
      this.pauseTimer = 0;
    } else if (this.state === 'chase') {
      if (this.timeSinceSeen === 0 && this.lastPlayerValid) {
        // Compute exit-velocity lead point so eyes track slightly past the corner they ran behind
        const spd = Math.hypot(this.lastPlayerVelX, this.lastPlayerVelZ);
        if (spd > 0.35 && spd < 8) {
          this.lastSeenLeadX = clamp(
            this.lastKnownX + (this.lastPlayerVelX / spd) * 1.4,
            this.config.arenaMin,
            this.config.arenaMax,
          );
          this.lastSeenLeadZ = clamp(
            this.lastKnownZ + (this.lastPlayerVelZ / spd) * 1.4,
            this.config.arenaMin,
            this.config.arenaMax,
          );
          this.lastSeenLeadTimer = 0.48;
        }
      }
      this.timeSinceSeen += dt;
      if (this.ghostMode) {
        this.sawPlayerHide = false;
        this.enterSearchState(false);
      } else if (player.isHidden) {
        // Classic hiding rule: remember whether she actually saw you duck into the spot
        this.sawPlayerHide = this.timeSinceSeen <= 0.35;
        this.enterSearchState(false);
      } else if (playerIgnoredUnreachable) {
        if (!this.tryPivotToPendingNoise()) {
          this.enterSearchState(false);
        }
      } else if (this.timeSinceSeen > this.config.loseSightGrace) {
        // Keep hunting while actively detouring around a wall (e.g., vault flanking walls)
        // to the last-known spot; only transition to search once she reaches it or fails out.
        const distToLastKnownSq =
          (this.lastKnownX - this.x) * (this.lastKnownX - this.x) +
          (this.lastKnownZ - this.z) * (this.lastKnownZ - this.z);
        const verticalGap = Math.abs(this.lastKnownY - this.y);
        const reachedLastKnown = distToLastKnownSq <= 0.72 * 0.72 && verticalGap <= 0.85;
        const timedOut = this.timeSinceSeen > 6.5 || this.stuckTimer > 1.8;
        if (reachedLastKnown || timedOut) {
          if (!this.tryPivotToPendingNoise()) {
            this.enterSearchState(!reachedLastKnown && !timedOut);
            if (reachedLastKnown) {
              this.searchArrived = true;
            }
          }
        }
      }
    }

    // Lose-interest logic for unreachable crouch spots / under-table areas:
    // if the player stays somewhere the AI cannot physically walk to, give up
    // and move on rather than staring or camping forever.
    if (this.state === 'chase') {
      if (!player.isHidden && !isPlayerReachable()) {
        const pathTailDistSq =
          this.path.length > 0
            ? (this.path[this.path.length - 1].x - player.posX) *
                (this.path[this.path.length - 1].x - player.posX) +
              (this.path[this.path.length - 1].z - player.posZ) *
                (this.path[this.path.length - 1].z - player.posZ)
            : Infinity;
        const nearUnreachableEdge =
          this.goalUnwalkable || pathTailDistSq > UNREACHABLE_PATH_GAP_SQ;
        if (nearUnreachableEdge) {
          this.unreachableTimer += dt;
          if (this.unreachableTimer >= this.config.unreachableGiveUpTime) {
            this.loseInterestInUnreachableSpot(player.posX, player.posZ);
          }
        }
      } else {
        this.unreachableTimer = 0;
      }
    }

    // Enraged trait ramps speed up during chase and cools down outside chase
    if (this.hasActiveTraits && this.traits.enraged) {
      if (this.state === 'chase') {
        this.enrageTime = Math.min(8, this.enrageTime + dt);
      } else {
        this.enrageTime = Math.max(0, this.enrageTime - dt * 1.4);
      }
    }

    // Weeping-Angel / Shy trait: check if the player is looking directly at this AI with LOS
    let watchedByPlayer = false;
    if (
      this.hasActiveTraits &&
      (this.traits.freezeWhenWatched || this.traits.shy || this.traits.stalkFromBehind) &&
      Number.isFinite(player.lookYaw) &&
      !player.isHidden
    ) {
      const wdx = this.x - player.posX;
      const wdz = this.z - player.posZ;
      const wDistSq = wdx * wdx + wdz * wdz;
      const maxDist = this.traits.watchMaxDist ?? 16;
      if (wDistSq > 0.04 && wDistSq <= maxDist * maxDist) {
        const toEnemyYaw = Math.atan2(wdx, wdz);
        let diff = toEnemyYaw - (player.lookYaw as number);
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const cone = this.traits.watchConeRad ?? 0.48;
        if (Math.abs(diff) <= cone) {
          watchedByPlayer = hasLineOfSight3D(
            player.posX,
            player.feetY + (player.isCrouched ? 0.92 : 1.45),
            player.posZ,
            this.x,
            this.y + this.config.eyeHeight * 0.8,
            this.z,
            this.colliders,
            this.losColliders,
          );
        }
      }
    }

    let rawPlayerSpeed = 0;
    if (Number.isFinite(player.posX) && Number.isFinite(player.posZ) && dt > 1e-4) {
      if (this.prevRawPlayerValid) {
        rawPlayerSpeed = Math.hypot(
          player.posX - this.prevRawPlayerX,
          player.posZ - this.prevRawPlayerZ,
        ) / dt;
      }
      this.prevRawPlayerX = player.posX;
      this.prevRawPlayerZ = player.posZ;
      this.prevRawPlayerValid = true;
    }
    const freezeByStillness =
      this.hasActiveTraits &&
      Boolean(this.traits.stalkerFreeze) &&
      !player.isHidden &&
      this.prevRawPlayerValid &&
      rawPlayerSpeed <= 0.25 &&
      (this.state !== 'patrol' || rawPlayerVisible);
    this.isFrozenByGaze = Boolean(
      (this.hasActiveTraits && this.traits.freezeWhenWatched && watchedByPlayer) ||
        freezeByStillness,
    );
    const backstabMult =
      this.hasActiveTraits && this.traits.stalkFromBehind
        ? watchedByPlayer
          ? 0.35
          : 1.55
        : 1;

    if (this.isFrozenByGaze) {
      // Freeze completely in place — zero movement, zero turning
      this.stuckTimer = 0;
    } else if (this.hasActiveTraits && this.traits.shy && watchedByPlayer) {
      // Retreat slowly away from the player's gaze
      const awayX = this.x + (this.x - player.posX);
      const awayZ = this.z + (this.z - player.posZ);
      this.followPathTo(
        clamp(awayX, this.config.arenaMin + 0.6, this.config.arenaMax - 0.6),
        clamp(awayZ, this.config.arenaMin + 0.6, this.config.arenaMax - 0.6),
        this.y,
        this.config.patrolSpeed * 1.15,
        this.config.turnRateSearch,
        0.35,
        dt,
      );
    } else if (this.state === 'chase') {
      this.updateChase(dt, player, backstabMult);
    } else if (this.state === 'search') {
      this.updateSearch(dt, backstabMult);
    } else {
      this.updatePatrol(dt, backstabMult);
    }

    // Peek into upcoming A* path bends/doorways so eyes check corners before body finishes rotating
    let hasCornerLookAhead = false;
    let cornerX = 0;
    let cornerZ = 0;
    if (this.path.length > 0 && this.pathIndex < this.path.length) {
      for (let i = this.pathIndex; i < Math.min(this.path.length, this.pathIndex + 5); i++) {
        const pt = this.path[i];
        const cdx = pt.x - this.x;
        const cdz = pt.z - this.z;
        const cdistSq = cdx * cdx + cdz * cdz;
        if (cdistSq > 0.35 * 0.35) {
          const dirYaw = Math.atan2(cdx, cdz);
          let diff = dirYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) > 0.22) {
            hasCornerLookAhead = true;
            cornerX = pt.x;
            cornerZ = pt.z;
            break;
          }
        }
      }
    }

    const lockLivePlayer = this.state === 'chase' && lockedVisible;
    const hasGazeTarget =
      lockLivePlayer || this.peripheralSeen || this.state === 'chase' || this.state === 'search';
    const gazeTargetX = lockLivePlayer
      ? player.posX
      : this.peripheralSeen
        ? this.lastGlimpseX
        : this.lastKnownX;
    const gazeTargetZ = lockLivePlayer
      ? player.posZ
      : this.peripheralSeen
        ? this.lastGlimpseZ
        : this.lastKnownZ;
    // Track the exact exposed body point when visible; otherwise look toward the remembered elevation
    // (fixes staring at the ground floor when a target is upstairs on the balcony).
    const gazeTargetY = lockLivePlayer
      ? vision.pointY
      : this.peripheralSeen
        ? this.lastGlimpseY
        : this.lastKnownY + (this.state === 'search' ? 0.65 : 1.1);

    // Throttled zero-alloc side wall probes so patrol/search eye sweeps prefer open rooms/doorways
    const needsSideProbe =
      (this.state === 'patrol' || (this.state === 'search' && this.searchArrived)) &&
      this.colliders.length > 0;
    if (needsSideProbe) {
      this.sideProbeTimer -= dt;
      if (this.sideProbeTimer <= 0) {
        this.sideProbeTimer = 0.22;
        const eyeY = this.y + this.config.eyeHeight;
        const probeDist = 1.55;
        const leftYaw = this.yaw - 0.62;
        const rightYaw = this.yaw + 0.62;
        this.sideLeftBlocked = !hasLineOfSight3D(
          this.x,
          eyeY,
          this.z,
          this.x + Math.sin(leftYaw) * probeDist,
          eyeY,
          this.z + Math.cos(leftYaw) * probeDist,
          this.colliders,
          this.losColliders,
        );
        this.sideRightBlocked = !hasLineOfSight3D(
          this.x,
          eyeY,
          this.z,
          this.x + Math.sin(rightYaw) * probeDist,
          eyeY,
          this.z + Math.cos(rightYaw) * probeDist,
          this.colliders,
          this.losColliders,
        );
      }
    } else {
      this.sideLeftBlocked = false;
      this.sideRightBlocked = false;
    }

    const gi = this.gazeInput;
    gi.dt = dt;
    gi.elapsed = this.elapsed;
    gi.state = this.state;
    gi.prevState = this.prevState;
    gi.bodyX = this.x;
    gi.bodyY = this.y;
    gi.bodyZ = this.z;
    gi.bodyYaw = this.yaw;
    gi.eyeHeight = this.config.eyeHeight;
    gi.maxEyeYawRad = this.config.maxEyeYawRad;
    gi.isPaused = this.pauseTimer > 0;
    gi.isSearchArrived = this.searchArrived;
    gi.visionVisible = lockedVisible;
    gi.visionDistance = vision.distance;
    gi.targetX = gazeTargetX;
    gi.targetY = gazeTargetY;
    gi.targetZ = gazeTargetZ;
    gi.hasTarget = hasGazeTarget;
    gi.hasCornerLookAhead = hasCornerLookAhead;
    gi.cornerX = cornerX;
    gi.cornerZ = cornerZ;
    gi.sightRangeStand = this.config.sightRangeStand;
    gi.leftBlocked = this.sideLeftBlocked;
    gi.rightBlocked = this.sideRightBlocked;
    gi.awareness = this.awareness;
    gi.peripheralVisible = this.peripheralSeen;
    gi.hasLeadTarget = this.lastSeenLeadTimer > 0;
    gi.leadX = this.lastSeenLeadX;
    gi.leadZ = this.lastSeenLeadZ;

    if (!this.isFrozenByGaze) {
      this.gaze.update(gi, this.gazeResult);
    }
    if (this.hasActiveTraits) {
      if (this.traits.blind) {
        this.gazeResult.eyeBlink = 1;
        this.gazeResult.eyeYawOffset = 0;
        this.gazeResult.eyePitch = 0;
        this.gazeResult.gazeYaw = this.yaw;
        this.gazeResult.eyeFocus = 0;
      } else {
        if (this.traits.noBlink || this.traits.deadEyes) {
          this.gazeResult.eyeBlink = 0;
        } else {
          if (this.traits.sleepy) {
            this.gazeResult.eyeBlink = Math.max(this.gazeResult.eyeBlink, 0.28);
          }
          if (this.traits.slowBlink) {
            const slowC = this.elapsed % 4.6;
            if (slowC > 3.7) {
              const p = (slowC - 3.7) / 0.9;
              this.gazeResult.eyeBlink = Math.max(this.gazeResult.eyeBlink, Math.sin(p * Math.PI));
            }
          }
          if (this.traits.rapidBlink) {
            const cycle = this.elapsed % 1.45;
            if (cycle > 1.24) {
              const p = (cycle - 1.24) / 0.21;
              this.gazeResult.eyeBlink = Math.max(this.gazeResult.eyeBlink, Math.sin(p * Math.PI));
            }
          }
        }
        if (this.traits.deadEyes) {
          this.gazeResult.eyeFocus = 0;
          this.gazeResult.eyeYawOffset = 0;
          this.gazeResult.eyePitch = 0;
          this.gazeResult.gazeYaw = this.yaw;
        } else if (this.traits.lockedEyes) {
          this.gazeResult.eyeYawOffset = 0;
          this.gazeResult.gazeYaw = this.yaw;
        }
        if (this.traits.sideEye) {
          this.gazeResult.eyeYawOffset = clamp(this.gazeResult.eyeYawOffset + 0.42, -0.58, 0.58);
        }
        if (this.traits.upwardGaze) {
          this.gazeResult.eyePitch = -0.34;
        } else if (this.traits.downwardGaze) {
          this.gazeResult.eyePitch = 0.34;
        }
        if (this.traits.twitchyEyes) {
          this.gazeResult.eyeYawOffset = clamp(
            this.gazeResult.eyeYawOffset + Math.sin(this.elapsed * 19.3) * 0.22,
            -0.58,
            0.58,
          );
        }
        if (this.traits.sixthSense && Number.isFinite(player.posX) && Number.isFinite(player.posZ)) {
          const sYaw = Math.atan2(player.posX - this.x, player.posZ - this.z);
          let diff = sYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.gazeResult.eyeYawOffset = clamp(diff, -0.56, 0.56);
        }
      }
      if (this.traits.mirrorGaze && this.state !== 'chase' && Number.isFinite(player.lookYaw)) {
        const mdx = player.posX - this.x;
        const mdz = player.posZ - this.z;
        if (mdx * mdx + mdz * mdz <= 8.0 * 8.0) {
          this.yaw = approachAngle(this.yaw, player.lookYaw as number, 6.0 * dt);
        }
      }
      if (this.traits.flicker) {
        const show = Math.sin(this.elapsed * 14.0) + Math.sin(this.elapsed * 31.7) > -0.55;
        this.mesh?.setVisible(show);
      } else {
        this.mesh?.setVisible(true);
      }
    }
    this.prevState = this.state;

    // Apply backstabber multiplier cleanly when not chasing/patrolling at default speed
    void backstabMult;

    let distToPlayer = Infinity;
    if (Number.isFinite(player.posX) && Number.isFinite(player.posZ)) {
      const pdx = player.posX - this.x;
      const pdz = player.posZ - this.z;
      distToPlayer = Math.sqrt(pdx * pdx + pdz * pdz);
    }
    const verticalOverlap =
      Number.isFinite(player.feetY) && Math.abs(player.feetY - this.y) <= 1.25;
    const canAttack =
      this.enabled &&
      !this.ghostMode &&
      !player.isHidden &&
      !(this.hasActiveTraits && this.traits.pacifist) &&
      verticalOverlap &&
      distToPlayer <= this.config.canAttackDistance;
    this.lastCanAttack = canAttack;
    this.lastLockedVisible = lockedVisible;

    // Smooth visual vertical glide over stair risers (capped rate prevents vertical pops)
    const yDiff = this.y - this.visualY;
    if (Math.abs(yDiff) > 1.2) {
      this.visualY = this.y;
    } else {
      const yAlpha = dt > 0 ? 1 - Math.exp(-dt * 10.5) : 0;
      const maxVertStep = Math.max(0.01, 2.2 * dt);
      const stepY = clamp(yDiff * yAlpha, -maxVertStep, maxVertStep);
      this.visualY += stepY;
      if (Math.abs(this.y - this.visualY) < 0.002) {
        this.visualY = this.y;
      }
    }

    this.syncMesh();
    return this.fillSnapshot(canAttack, distToPlayer);
  }

  private isPlayerSpotReachable(player: EnemyAIPlayerTarget): boolean {
    if (!this.navGrid.isWorldWalkable(player.posX, player.posZ, player.feetY)) {
      return false;
    }
    // Check overhead clearance too: crouched under a low table/vent where the enemy's
    // full standing height cannot fit is treated as unreachable.
    if (
      player.isCrouched &&
      isCircleBlockedForEnemy(
        player.posX,
        player.posZ,
        player.feetY,
        this.config.radius,
        this.colliders,
        this.nearbyColliders,
        this.config,
        this.doorColliders,
      )
    ) {
      return false;
    }
    return true;
  }

  private loseInterestInUnreachableSpot(spotX: number, spotZ: number): void {
    this.ignoredSpotActive = true;
    this.ignoredSpotX = spotX;
    this.ignoredSpotZ = spotZ;
    this.ignoredSpotUntil = this.elapsed + this.config.unreachableIgnoreCooldown;
    this.unreachableTimer = 0;
    this.sawPlayerHide = false;
    this.stuckTimer = 0;

    if (!this.tryPivotToPendingNoise()) {
      this.gaze.triggerLookBackAt(spotX, spotZ, this.x, this.z, 0.14);
      this.state = 'patrol';
      this.waypointIndex = this.pickNextPatrolWaypoint();
      this.pauseTimer = 0;
      this.clearPath();
    }
  }

  private tryPivotToPendingNoise(): boolean {
    if (!this.hasPendingNoise) return false;
    const fresh = this.elapsed - this.pendingNoiseTime <= PENDING_NOISE_TTL;
    this.hasPendingNoise = false;
    if (!fresh) return false;

    this.lastKnownX = this.pendingNoiseX;
    this.lastKnownY = this.pendingNoiseY;
    this.lastKnownZ = this.pendingNoiseZ;
    this.lastNoiseX = this.pendingNoiseX;
    this.lastNoiseZ = this.pendingNoiseZ;
    this.lastNoiseLoudness = this.pendingNoiseLoudness;
    this.lastNoiseTime = this.elapsed;
    this.sawPlayerHide = false;
    this.enterSearchState(false);
    return true;
  }

  private enterSearchState(predictDirection: boolean): void {
    this.state = 'search';
    this.searchTimer = 0;
    this.searchArrived = false;
    this.searchBaseYaw = this.yaw;
    this.searchSubGoal = null;
    this.searchSubSpotsDone = 0;
    this.searchSubPauseTimer = 0;
    this.unreachableTimer = 0;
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
        if (this.navGrid.isWorldWalkable(px, pz, this.lastKnownY)) {
          this.lastKnownX = px;
          this.lastKnownZ = pz;
        }
      }
    }

    this.clearPath();
  }

  private updateChase(dt: number, player: EnemyAIPlayerTarget, backstabMult = 1): void {
    const targetX = this.lastLockedVisible ? player.posX : this.lastKnownX;
    const targetY = this.lastLockedVisible
      ? (Number.isFinite(player.feetY) ? Math.max(0, player.feetY) : 0)
      : this.lastKnownY;
    const targetZ = this.lastLockedVisible ? player.posZ : this.lastKnownZ;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const distSq = dx * dx + dz * dz;
    const dyAbs = Math.abs(targetY - this.y);

    // Look-first stare pause: hold ground and lock body/eyes straight onto the target before sprinting
    if (this.spotStareTimer > 0) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw = approachAngle(this.yaw, targetYaw, this.config.turnRateChase * 1.15 * dt);
      this.stuckTimer = 0;
      return;
    }

    if (distSq <= this.config.chaseStopDistance * this.config.chaseStopDistance && dyAbs <= 0.8) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw = approachAngle(this.yaw, targetYaw, this.config.turnRateChase * dt);
      this.stuckTimer = 0;
      return;
    }

    if (this.hasActiveTraits && this.traits.territorial) {
      const tRadius = this.traits.territorialRadius ?? 8.0;
      const hdx = this.x - this.homeX;
      const hdz = this.z - this.homeZ;
      if (hdx * hdx + hdz * hdz > tRadius * tRadius) {
        this.state = 'patrol';
        this.prevState = 'patrol';
        this.lastLockedVisible = false;
        this.lastCanAttack = false;
        this.clearPath();
        return;
      }
    }

    const enrageMult =
      this.hasActiveTraits && this.traits.enraged
        ? 1 + clamp(this.enrageTime / 8, 0, 1) * (this.traits.enrageMaxBonus ?? 0.55)
        : 1;
    const erraticMult =
      this.hasActiveTraits && this.traits.erratic
        ? 0.8 + 0.48 * (0.5 + 0.5 * Math.sin(this.elapsed * 4.3 + Math.sin(this.elapsed * 1.9)))
        : 1;
    const leapMult =
      this.hasActiveTraits && this.traits.leaper && (this.elapsed % 3.2) > 2.65 ? 1.85 : 1;
    let chaseGoalX = targetX;
    let chaseGoalZ = targetZ;
    if (this.hasActiveTraits && this.traits.zigzag && distSq > 2.5 * 2.5) {
      const invD = 1 / Math.max(0.1, Math.sqrt(distSq));
      const perpX = -dz * invD;
      const perpZ = dx * invD;
      const wave = Math.sin(this.elapsed * 4.6) * 1.4;
      chaseGoalX = clamp(targetX + perpX * wave, this.config.arenaMin + 0.5, this.config.arenaMax - 0.5);
      chaseGoalZ = clamp(targetZ + perpZ * wave, this.config.arenaMin + 0.5, this.config.arenaMax - 0.5);
    }
    if (this.hasActiveTraits && this.traits.hitAndRun && distSq < 2.2 * 2.2 && (this.elapsed % 5.0) > 3.2) {
      const invD = 1 / Math.max(0.1, Math.sqrt(distSq));
      chaseGoalX = clamp(this.x - dx * invD * 4.5, this.config.arenaMin + 0.6, this.config.arenaMax - 0.6);
      chaseGoalZ = clamp(this.z - dz * invD * 4.5, this.config.arenaMin + 0.6, this.config.arenaMax - 0.6);
    }
    const reachedEdge = this.followPathTo(
      chaseGoalX,
      chaseGoalZ,
      targetY,
      this.config.chaseSpeed * enrageMult * erraticMult * leapMult * backstabMult,
      this.config.turnRateChase,
      this.config.navRepathChase,
      dt,
    );

    if (reachedEdge && this.goalUnwalkable) {
      const targetYaw = Math.atan2(dx, dz);
      this.yaw = approachAngle(this.yaw, targetYaw, this.config.turnRateChase * dt);
      this.stuckTimer = 0;
    }
  }

  private updateSearch(dt: number, backstabMult = 1): void {
    const waitDuration = this.sawPlayerHide
      ? Math.max(3.8, this.config.searchDuration)
      : this.config.searchDuration;
    const initialSweepDur = this.config.searchSubSpots > 0 ? Math.min(2.0, waitDuration) : waitDuration;

    if (!this.searchArrived) {
      const dx = this.lastKnownX - this.x;
      const dz = this.lastKnownZ - this.z;
      const distSq = dx * dx + dz * dz;
      const dyAbs = Math.abs(this.lastKnownY - this.y);
      // Require vertical arrival within one 0.24m riser so she finishes stepping onto target stairs
      if ((distSq > 0.45 * 0.45 || dyAbs > 0.18) && this.stuckTimer < 2.2) {
        const reachedEdge = this.followPathTo(
          this.lastKnownX,
          this.lastKnownZ,
          this.lastKnownY,
          this.config.searchSpeed * backstabMult,
          this.config.turnRateSearch,
          this.config.navRepathSearch,
          dt,
        );
        if (!reachedEdge) {
          return;
        }
      }
      this.searchArrived = true;
      this.searchBaseYaw = distSq > 0.04 ? Math.atan2(dx, dz) : this.yaw;
      this.searchTimer = 0;
      this.stuckTimer = 0;
      this.clearPath();
    }

    this.searchTimer += dt;

    if (this.searchTimer < initialSweepDur) {
      const sweep = Math.sin((this.searchTimer / initialSweepDur) * Math.PI * 2) * (this.sawPlayerHide ? 0.55 : 1.18);
      this.yaw = approachAngle(
        this.yaw,
        this.searchBaseYaw + sweep,
        this.config.turnRateSearch * dt,
      );
      return;
    }

    if (
      !this.sawPlayerHide &&
      this.searchSubSpotsDone < this.config.searchSubSpots &&
      this.searchTimer < this.config.searchDuration
    ) {
      if (!this.searchSubGoal) {
        const angleHint = this.searchBaseYaw + (this.searchSubSpotsDone % 2 === 0 ? 1.05 : -1.05);
        this.searchSubGoal = this.navGrid.findWalkableNear(
          this.lastKnownX,
          this.lastKnownZ,
          this.config.searchSweepRadius,
          angleHint,
          this.lastKnownY,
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
            this.lastKnownY,
            this.config.searchSpeed * 0.92,
            this.config.turnRateSearch,
            this.config.navRepathSearch,
            dt,
          );
          if (!reached) return;
        }
        this.searchSubPauseTimer += dt;
        const sweep = Math.sin(this.searchSubPauseTimer * 2.8) * 1.05;
        this.yaw = approachAngle(
          this.yaw,
          this.searchBaseYaw + sweep,
          this.config.turnRateSearch * dt,
        );
        if (this.searchSubPauseTimer >= 1.0) {
          this.searchSubSpotsDone++;
          this.searchSubGoal = null;
          this.searchSubPauseTimer = 0;
          this.clearPath();
        }
        return;
      }
      this.searchSubSpotsDone = this.config.searchSubSpots;
    }

    if (this.searchTimer >= waitDuration) {
      this.sawPlayerHide = false;
      if (!this.tryPivotToPendingNoise()) {
        this.gaze.triggerLookBackAt(this.lastKnownX, this.lastKnownZ, this.x, this.z, 0.06);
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
  }

  /**
   * Unpredictable room-roaming selector: picks from the least-recently-visited
   * waypoints (avoiding the current & immediately previous node when possible).
   */
  private pickNextPatrolWaypoint(): number {
    const n = this.waypoints.length;
    if (n <= 1) return 0;
    if (n === 2) return (this.waypointIndex + 1) % 2;

    if (n > this.wpScores.length) {
      this.wpScores = new Float32Array(n);
      this.wpPool = new Int32Array(n);
    }

    let bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      if (i === this.waypointIndex || (i === this.prevWaypointIndex && n > 3)) {
        this.wpScores[i] = -Infinity;
        continue;
      }
      const wp = this.waypoints[i];
      const dist = Math.hypot(wp.x - this.x, wp.z - this.z);
      const age = Math.min(45, this.elapsed - this.waypointLastVisited[i]);
      // Favor unvisited rooms while adding gentle variety so routes aren't predictable loops
      const score = age * 1.4 + (dist > 3.0 ? 4.0 : 0.0) - dist * 0.18;
      this.wpScores[i] = score;
      if (score > bestScore) bestScore = score;
    }

    // Pick among the top candidates near the best score
    let poolCount = 0;
    const minScore = bestScore - 6.0;
    for (let i = 0; i < n; i++) {
      if (this.wpScores[i] >= minScore) {
        this.wpPool[poolCount++] = i;
      }
    }
    if (poolCount === 0) return (this.waypointIndex + 1) % n;
    return this.wpPool[Math.floor(Math.random() * poolCount)];
  }

  private updatePatrol(dt: number, backstabMult = 1): void {
    if (this.hasActiveTraits && this.traits.ambusher) {
      const hdx = this.homeX - this.x;
      const hdz = this.homeZ - this.z;
      if (hdx * hdx + hdz * hdz > 0.45 * 0.45) {
        this.followPathTo(
          this.homeX,
          this.homeZ,
          this.homeY,
          this.config.patrolSpeed,
          this.config.turnRatePatrol,
          this.config.navRepathPatrol,
          dt,
        );
      } else {
        this.yaw = approachAngle(this.yaw, this.homeYaw, this.config.turnRatePatrol * 0.65 * dt);
      }
      return;
    }
    const wp = this.waypoints[this.waypointIndex];
    const wpY = this.navGrid.resolveGroundY(wp.x, wp.z, 0);
    const dx = wp.x - this.x;
    const dz = wp.z - this.z;
    const distSq = dx * dx + dz * dz;

    if (distSq <= 0.44 * 0.44 && Math.abs(wpY - this.y) <= 0.18) {
      const pauseDuration =
        this.hasActiveTraits && (this.traits.tireless || this.traits.hyper)
          ? 0
          : this.hasActiveTraits && this.traits.lazy
            ? Math.max(wp.pause ?? 0, 3.8)
            : (wp.pause ?? 0);
      if (this.pauseTimer < pauseDuration) {
        if (this.pauseTimer === 0) {
          this.pauseBaseYaw = this.yaw;
        }
        this.pauseTimer += dt;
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
      this.prevWaypointIndex = this.waypointIndex;
      this.waypointIndex = this.pickNextPatrolWaypoint();
      this.clearPath();
      return;
    }

    const patrolErraticMult =
      this.hasActiveTraits && this.traits.erratic
        ? 0.78 + 0.45 * (0.5 + 0.5 * Math.sin(this.elapsed * 3.1))
        : 1;
    this.followPathTo(
      wp.x,
      wp.z,
      wpY,
      this.config.patrolSpeed * patrolErraticMult * backstabMult,
      this.config.turnRatePatrol,
      this.config.navRepathPatrol,
      dt,
    );

    if (this.stuckTimer > 0.35 && this.repathTimer > 0.15) {
      this.repathTimer = 0.15;
    }

    if (this.stuckTimer > 1.6) {
      this.stuckTimer = 0;
      this.avoidSide = -this.avoidSide;
      this.waypointLastVisited[this.waypointIndex] = this.elapsed;
      this.prevWaypointIndex = this.waypointIndex;
      this.waypointIndex = this.pickNextPatrolWaypoint();
      this.clearPath();
    }
  }

  private clearPath(): void {
    this.path.length = 0;
    this.pathIndex = 0;
    this.pathGoalX = Number.NaN;
    this.pathGoalY = Number.NaN;
    this.pathGoalZ = Number.NaN;
    this.goalUnwalkable = false;
    this.repathTimer = 0;
  }

  private ensurePath(goalX: number, goalZ: number, goalY: number, repathInterval: number): void {
    const goalShiftSq =
      Number.isFinite(this.pathGoalX) && Number.isFinite(this.pathGoalZ)
        ? (goalX - this.pathGoalX) * (goalX - this.pathGoalX) +
          (goalZ - this.pathGoalZ) * (goalZ - this.pathGoalZ)
        : Infinity;
    const goalDy = Number.isFinite(this.pathGoalY) ? Math.abs(goalY - this.pathGoalY) : Infinity;

    const exhausted = this.pathIndex >= this.path.length;
    if (
      (!exhausted || this.goalUnwalkable) &&
      this.repathTimer > 0 &&
      goalShiftSq < 0.35 * 0.35 &&
      goalDy < 0.25
    ) {
      return;
    }

    const goalWalkableAtY = this.navGrid.isWorldWalkable(goalX, goalZ, goalY);
    const foundPath = this.navGrid.findPath(this.x, this.z, goalX, goalZ, this.y, this.path, goalY);
    let unreachableSurface = !goalWalkableAtY || !foundPath;

    // Vault wall / table tops can bake as isolated walkable islands disconnected from the floor.
    // Never mark them directly walkable or blindly steer into the solid wall face underneath.
    if (foundPath && this.path.length > 0) {
      const last = this.path[this.path.length - 1];
      const lastY = this.navGrid.resolveGroundY(last.x, last.z, this.y);
      if (Math.abs(goalY - lastY) > this.config.stepClearance + 0.18) {
        unreachableSurface = true;
      }
    } else if (!foundPath) {
      const approachAngle = Math.atan2(this.x - goalX, this.z - goalZ);
      const nearFloor = this.navGrid.findWalkableNear(goalX, goalZ, 1.15, approachAngle, this.y);
      if (nearFloor) {
        this.navGrid.findPath(this.x, this.z, nearFloor.x, nearFloor.z, this.y, this.path, this.y);
      }
    }
    this.goalUnwalkable = unreachableSurface;
    this.pathIndex = 0;

    // Skip leading nodes already within arrival reach (never skip hairpin corners through walls/stairs)
    while (this.pathIndex + 1 < this.path.length) {
      const a = this.path[this.pathIndex];
      const dax = a.x - this.x;
      const daz = a.z - this.z;
      if (dax * dax + daz * daz <= 0.34 * 0.34) {
        this.pathIndex++;
        continue;
      }
      break;
    }

    this.pathGoalX = goalX;
    this.pathGoalY = goalY;
    this.pathGoalZ = goalZ;
    this.repathTimer = repathInterval;
  }

  private followPathTo(
    goalX: number,
    goalZ: number,
    goalY: number,
    speed: number,
    turnRate: number,
    repathInterval: number,
    dt: number,
  ): boolean {
    this.ensurePath(goalX, goalZ, goalY, repathInterval);

    while (this.pathIndex < this.path.length) {
      const node = this.path[this.pathIndex];
      const ndx = node.x - this.x;
      const ndz = node.z - this.z;
      const isLast = this.pathIndex === this.path.length - 1;
      const reach = isLast ? (this.goalUnwalkable ? 0.24 : 0.16) : 0.34;
      if (ndx * ndx + ndz * ndz <= reach * reach) {
        this.pathIndex++;
        continue;
      }
      // Smooth corner cut: if the next waypoint ahead is directly reachable along a valid slope,
      // advance early so she rounds doorways, corners, and stair side entrances in one smooth arc.
      if (!isLast && ndx * ndx + ndz * ndz <= 1.25 * 1.25) {
        const nextNode = this.path[this.pathIndex + 1];
        const nextY = this.navGrid.resolveGroundY(nextNode.x, nextNode.z, goalY);
        if (
          Math.abs(nextY - this.y) <= this.config.stepClearance + 0.18 &&
          this.navGrid.isSegmentWalkableSlope(
            this.x,
            this.z,
            this.y,
            nextNode.x,
            nextNode.z,
            nextY,
            this.config.radius + this.config.navAgentMargin,
          )
        ) {
          this.pathIndex++;
          continue;
        }
      }
      break;
    }

    if (this.pathIndex >= this.path.length) {
      if (this.goalUnwalkable || this.path.length === 0) {
        return true;
      }
      this.moveToward(goalX, goalZ, speed, turnRate, dt);
      return false;
    }

    const activeTarget = this.path[this.pathIndex];

    const directClear =
      !this.goalUnwalkable &&
      this.pathIndex < this.path.length - 1 &&
      (Math.abs(goalY - this.y) <= 0.24
        ? isSegmentClearForEnemy(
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
          ) && this.navGrid.isSegmentWalkableSlope(this.x, this.z, this.y, goalX, goalZ, goalY)
        : this.navGrid.isSegmentWalkableSlope(this.x, this.z, this.y, goalX, goalZ, goalY));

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

    if (this.config.autoOpenDoors && this.doors.length > 0) {
      if (
        tryOpenDoorAhead(
          this.x,
          this.z,
          moveAngle,
          this.doors,
          this.config.doorOpenRange,
          this.doorPeekScratch,
        ) &&
        this.state !== 'chase'
      ) {
        // Sightline-aware door peek: pre-aim eyes into the room interior away from the hinge
        this.gaze.triggerGlanceToward(
          this.doorPeekScratch.x,
          this.doorPeekScratch.z,
          this.x,
          this.z,
          0.6,
          0.02,
        );
      }
    }

    // Two-stage slope-aware forward probe:
    // Checks step-up height at 0.30m first so upcoming stair treads are never misread as solid walls.
    const probeDirBlocked = (angle: number): boolean => {
      const sx = Math.sin(angle);
      const sz = Math.cos(angle);
      const nearDist = Math.min(0.32, Math.max(0.20, dist));
      const nx = this.x + sx * nearDist;
      const nz = this.z + sz * nearDist;
      const nearSupportY = findEnemySupportY(
        nx,
        nz,
        this.y,
        this.colliders,
        this.nearbyColliders,
        this.config,
        this.doorColliders,
      );
      if (nearSupportY < this.y - 0.55) return true;
      const stepY = nearSupportY <= this.y + this.config.stepClearance ? Math.max(this.y, nearSupportY) : this.y;
      if (
        isCircleBlockedForEnemy(
          nx,
          nz,
          stepY,
          this.config.radius,
          this.colliders,
          this.nearbyColliders,
          this.config,
          this.doorColliders,
        )
      ) {
        return true;
      }

      const farDist = Math.min(0.58, dist);
      // Skip the extended flat look-ahead probe while actively stepping onto a stair riser
      // so the second riser 0.58m ahead doesn't falsely trigger a sideways steer-away off the stairs.
      const steppingUp = nearSupportY > this.y + 0.05 && nearSupportY <= this.y + this.config.stepClearance;
      if (!steppingUp && farDist > nearDist + 0.08) {
        const fx = this.x + sx * farDist;
        const fz = this.z + sz * farDist;
        const farSupportY = findEnemySupportY(
          fx,
          fz,
          stepY,
          this.colliders,
          this.nearbyColliders,
          this.config,
          this.doorColliders,
        );
        if (farSupportY < stepY - 0.55) return true;
        const farStepY = farSupportY <= stepY + this.config.stepClearance ? Math.max(stepY, farSupportY) : stepY;
        return isCircleBlockedForEnemy(
          fx,
          fz,
          farStepY,
          this.config.radius,
          this.colliders,
          this.nearbyColliders,
          this.config,
          this.doorColliders,
        );
      }
      return false;
    };

    let targetSteerOffset = 0;
    if (probeDirBlocked(moveAngle)) {
      let foundClear = false;
      for (let i = 0; i < STEER_ANGLE_OFFSETS.length; i++) {
        const offset = STEER_ANGLE_OFFSETS[i] * this.avoidSide;
        if (!probeDirBlocked(moveAngle + offset)) {
          targetSteerOffset = offset;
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

    // Damp steering offset smoothly so body yaw and movement never snap back and forth on obstacles/ledges
    const steerLerp = dt > 0 ? 1 - Math.exp(-10 * dt) : 0;
    this.steerOffsetSmoothed += (targetSteerOffset - this.steerOffsetSmoothed) * steerLerp;
    if (Math.abs(this.steerOffsetSmoothed) < 0.01 && targetSteerOffset === 0) {
      this.steerOffsetSmoothed = 0;
    }
    const desiredAngle = moveAngle + this.steerOffsetSmoothed;
    this.yaw = approachAngle(this.yaw, desiredAngle, turnRate * dt);
    if (Math.abs(this.steerOffsetSmoothed) > 0.02) {
      moveAngle += this.steerOffsetSmoothed;
    }

    const step = Math.min(speed * dt, dist);
    const prevX = this.x;
    const prevY = this.y;
    const prevZ = this.z;
    const candX = this.x + Math.sin(moveAngle) * step;
    const candZ = this.z + Math.cos(moveAngle) * step;

    // Pre-sample step height before collision resolution so the capsule clears upcoming stair lips
    // instead of getting shoved sideways/backward on the first frame of a riser.
    const preSupportY = findEnemySupportY(
      candX,
      candZ,
      this.y,
      this.colliders,
      this.nearbyColliders,
      this.config,
      this.doorColliders,
    );
    const resolveY =
      preSupportY >= this.y - 0.55 && preSupportY <= this.y + this.config.stepClearance
        ? Math.max(this.y, preSupportY)
        : this.y;

    this.posScratch.x = candX;
    this.posScratch.y = resolveY;
    this.posScratch.z = candZ;

    const ignoreDoors =
      this.hasActiveTraits && this.traits.ghostWalk ? this.doorColliders : undefined;
    resolveEnemyCollisions(
      this.posScratch,
      this.colliders,
      this.nearbyColliders,
      this.config,
      ignoreDoors,
    );

    // Final support verification after resolution; refuse to step off sheer balcony ledges
    const nextSupportY = findEnemySupportY(
      this.posScratch.x,
      this.posScratch.z,
      this.y,
      this.colliders,
      this.nearbyColliders,
      this.config,
      this.doorColliders,
    );
    if (nextSupportY < this.y - 0.55) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.3) {
        this.repathTimer = 0;
      }
      return 0;
    }

    this.x = this.posScratch.x;
    this.z = this.posScratch.z;
    if (
      nextSupportY < this.y - 0.01 &&
      isCircleBlockedForEnemy(
        this.x,
        this.z,
        nextSupportY,
        this.config.radius,
        this.colliders,
        this.nearbyColliders,
        this.config,
        this.doorColliders,
      )
    ) {
      // Hold current step height until the capsule clears the adjacent stair riser wall
      // so the next frame's collision resolution never violently pops her sideways.
      this.y = prevY;
    } else {
      this.y = nextSupportY;
    }

    const actualDist = Math.hypot(this.x - prevX, this.z - prevZ);
    const movedUpOrDown = Math.abs(this.y - prevY) > 0.05;

    if (!movedUpOrDown && actualDist < step * 0.28) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.45) {
        this.repathTimer = 0;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 0.65);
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
    this.snapshot.gazeYaw = this.gazeResult.gazeYaw;
    this.snapshot.eyeYawOffset = this.gazeResult.eyeYawOffset;
    this.snapshot.eyePitch = this.gazeResult.eyePitch;
    this.snapshot.eyeBlink = this.gazeResult.eyeBlink;
    this.snapshot.eyeFocus = this.gazeResult.eyeFocus;
    this.snapshot.eyeAwareness = this.awareness;
    this.snapshot.isSpotStaring = this.spotStareTimer > 0;
    this.snapshot.sawPlayerHide = this.sawPlayerHide;
    this.snapshot.canAttack = canAttack;
    this.snapshot.ghostMode = this.ghostMode;
    this.snapshot.distanceToPlayer = distanceToPlayer;
    if (this.hasActiveTraits) {
      this.snapshot.id = this.id;
      this.snapshot.frozen = this.isFrozenByGaze;
      this.snapshot.enrageFactor = this.traits.enraged
        ? 1 + clamp(this.enrageTime / 8, 0, 1) * (this.traits.enrageMaxBonus ?? 0.55)
        : 1;
      this.snapshot.traits = this.activeTraitFlags;
    }
    return this.snapshot;
  }

  private computeFovStateHash(): number {
    let hash = this.navGrid.getDynamicHash();
    const doors = this.doors;
    for (let i = 0; i < doors.length; i++) {
      hash = (hash * 31 + (doors[i].closedCollider.disabled ? 1 : 0)) | 0;
    }
    return hash;
  }

  private updateFovRays(): void {
    if (!this.mesh) return;
    if (this.fovCulled) {
      this.fovDirtyWhileCulled = true;
      return;
    }
    this.fovDirtyWhileCulled = false;
    const gazeYaw = this.gaze.getGazeYaw(this.yaw);
    const gazePitch = this.gazeResult.eyePitch;
    const stateHash = this.computeFovStateHash();
    const unchanged =
      stateHash === this.lastFovStateHash &&
      Math.abs(this.x - this.lastFovX) < 1e-4 &&
      Math.abs(this.y - this.lastFovY) < 1e-4 &&
      Math.abs(this.z - this.lastFovZ) < 1e-4 &&
      Math.abs(gazeYaw - this.lastFovYaw) < 1e-4;
    if (unchanged) {
      // Zero raycasts AND zero setFovRays calls when stationary and eye pitch unchanged
      if (Math.abs(gazePitch - this.lastFovPitch) > 1e-4) {
        this.lastFovPitch = gazePitch;
        this.mesh.setFovRays(this.fovRayDists);
      }
      return;
    }
    this.lastFovX = this.x;
    this.lastFovY = this.y;
    this.lastFovZ = this.z;
    this.lastFovYaw = gazeYaw;
    this.lastFovPitch = gazePitch;
    this.lastFovStateHash = stateHash;

    const sightRange = this.config.sightRangeStand;
    const eyeY = this.y + this.config.eyeHeight;
    const halfFov = this.config.fovHalfAngleRad;
    const startAng = gazeYaw - halfFov;
    const endAng = gazeYaw + halfFov;

    // Tight world-space AABB around the actual FOV sector instead of a full 2*R square
    const sStart = Math.sin(startAng);
    const cStart = Math.cos(startAng);
    const sEnd = Math.sin(endAng);
    const cEnd = Math.cos(endAng);
    let minX = this.x;
    let maxX = this.x;
    let minZ = this.z;
    let maxZ = this.z;
    const lx = this.x + sStart * sightRange;
    const lz = this.z + cStart * sightRange;
    const rx = this.x + sEnd * sightRange;
    const rz = this.z + cEnd * sightRange;
    if (lx < minX) minX = lx;
    if (lx > maxX) maxX = lx;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (lz < minZ) minZ = lz;
    if (lz > maxZ) maxZ = lz;
    if (rz < minZ) minZ = rz;
    if (rz > maxZ) maxZ = rz;
    const TWO_PI = Math.PI * 2;
    const angSpan = endAng - startAng;
    const checkCardinal = (cardinal: number, sx: number, cz: number): void => {
      let d = (cardinal - startAng) % TWO_PI;
      if (d < 0) d += TWO_PI;
      if (d <= angSpan) {
        const px = this.x + sx * sightRange;
        const pz = this.z + cz * sightRange;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
    };
    checkCardinal(0, 0, 1);
    checkCardinal(Math.PI * 0.5, 1, 0);
    checkCardinal(Math.PI, 0, -1);
    checkCardinal(-Math.PI * 0.5, -1, 0);

    collectVisionBlockersInBox(
      minX,
      maxX,
      eyeY - 0.01,
      eyeY + 0.01,
      minZ,
      maxZ,
      this.colliders,
      this.losColliders,
    );

    // Pre-shift blocker slabs into contiguous Float32Arrays relative to eye origin (zero derefs per ray)
    let blockerCount = 0;
    const src = this.losColliders;
    const srcLen = src.length;
    if (srcLen > this.fovBlockerMinX.length) {
      const cap = Math.max(srcLen, this.fovBlockerMinX.length * 2);
      this.fovBlockerMinX = new Float32Array(cap);
      this.fovBlockerMaxX = new Float32Array(cap);
      this.fovBlockerMinZ = new Float32Array(cap);
      this.fovBlockerMaxZ = new Float32Array(cap);
    }
    const bMinX = this.fovBlockerMinX;
    const bMaxX = this.fovBlockerMaxX;
    const bMinZ = this.fovBlockerMinZ;
    const bMaxZ = this.fovBlockerMaxZ;
    const ox = this.x;
    const oz = this.z;
    const sightRangeSq = sightRange * sightRange;
    for (let j = 0; j < srcLen; j++) {
      const b = src[j];
      if (eyeY < b.minY || eyeY > b.maxY) continue;
      // Reject blockers in the empty corners of the sector AABB outside the circular sight range
      const cx = ox < b.minX ? b.minX - ox : ox > b.maxX ? ox - b.maxX : 0;
      const cz = oz < b.minZ ? b.minZ - oz : oz > b.maxZ ? oz - b.maxZ : 0;
      if (cx * cx + cz * cz > sightRangeSq) continue;
      bMinX[blockerCount] = b.minX - ox;
      bMaxX[blockerCount] = b.maxX - ox;
      bMinZ[blockerCount] = b.minZ - oz;
      bMaxZ[blockerCount] = b.maxZ - oz;
      blockerCount++;
    }

    if (blockerCount === 0) {
      this.fovRayDists.fill(sightRange);
      this.mesh.setFovRays(this.fovRayDists);
      return;
    }

    // Angle-addition recurrence avoids 256 redundant sin/cos calls per frame
    const dAng = (2 * halfFov) / 128;
    const cosD = Math.cos(dAng);
    const sinD = Math.sin(dAng);
    let dirX = sStart;
    let dirZ = cStart;
    for (let i = 0; i < 129; i++) {
      const invX = Math.abs(dirX) > 1e-8 ? 1 / dirX : 1e12;
      const invZ = Math.abs(dirZ) > 1e-8 ? 1 / dirZ : 1e12;
      let best = sightRange;
      for (let j = 0; j < blockerCount; j++) {
        let tx1 = bMinX[j] * invX;
        let tx2 = bMaxX[j] * invX;
        if (tx1 > tx2) {
          const tmp = tx1;
          tx1 = tx2;
          tx2 = tmp;
        }
        let tz1 = bMinZ[j] * invZ;
        let tz2 = bMaxZ[j] * invZ;
        if (tz1 > tz2) {
          const tmp = tz1;
          tz1 = tz2;
          tz2 = tmp;
        }
        const tEnter = tx1 > tz1 ? tx1 : tz1;
        const tExit = tx2 < tz2 ? tx2 : tz2;
        if (tExit >= 0 && tEnter <= tExit && tEnter >= 0 && tEnter < best) {
          best = tEnter;
        }
      }
      this.fovRayDists[i] = best;
      const nextX = dirX * cosD + dirZ * sinD;
      dirZ = dirZ * cosD - dirX * sinD;
      dirX = nextX;
    }
    this.mesh.setFovRays(this.fovRayDists);
  }

  private syncMesh(): void {
    if (!this.mesh) return;
    const mood: EnemyVisualMood = this.state === 'disabled' ? 'idle' : this.state;
    const hasVisualLock =
      this.enabled && !this.ghostMode && this.state === 'chase' && this.lastLockedVisible;
    const visibleDist = hasVisualLock ? this.visionResult.distance : Infinity;
    const isBlind = this.hasActiveTraits && Boolean(this.traits.blind);
    const deadEyes = this.hasActiveTraits && Boolean(this.traits.deadEyes);
    const wideEyes = this.hasActiveTraits && Boolean(this.traits.wideEyes);
    const crossEyed = this.hasActiveTraits && Boolean(this.traits.crossEyed);
    const convergence =
      crossEyed
        ? 1.0
        : hasVisualLock && Number.isFinite(visibleDist)
          ? clamp(1 - (visibleDist - 0.6) / 1.8, 0, 1)
          : 0;
    const visualCanAttack = (hasVisualLock || (isBlind && this.state !== 'patrol')) && this.lastCanAttack;
    const eyeBlinkOut = isBlind ? 1 : this.gazeResult.eyeBlink;
    const tiredOut =
      this.hasActiveTraits && this.traits.sleepy
        ? Math.max(0.85, this.gaze.getTiredness())
        : this.gaze.getTiredness();
    const shockOut =
      isBlind || deadEyes
        ? 0
        : wideEyes
          ? 1.0
          : this.hasActiveTraits && this.traits.twitchyEyes
            ? Math.abs(Math.sin(this.elapsed * 9.5))
            : this.gaze.getSpotShock();
    const awarenessOut = isBlind || deadEyes ? 0 : this.awareness;
    this.mesh.setPose(
      this.x,
      this.visualY,
      this.z,
      this.yaw,
      mood,
      isBlind ? 0 : this.gazeResult.eyeYawOffset,
      isBlind ? 0 : this.gazeResult.eyePitch,
      eyeBlinkOut,
      isBlind || deadEyes ? 0 : this.gazeResult.eyeFocus,
      awarenessOut,
      shockOut,
      isBlind ? 0 : convergence,
      tiredOut,
      visualCanAttack,
    );
    if (this.enabled && !isBlind) {
      this.updateFovRays();
    }
  }
}
