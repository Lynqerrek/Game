import { type AwarenessStepResult, evaluateVisibleAwareness } from './awareness';
import {
  findEnemySupportY,
  isCircleBlockedForEnemy,
  isSegmentClearForEnemy,
  resolveEnemyCollisions,
} from './collision';
import { DEFAULT_WAYPOINTS, resolveEnemyAIConfig } from './config';
import { findClosedDoorAhead, tryOpenDoorAhead } from './doorHandler';
import { EnemyEscalationSystem } from './escalation';
import { EnemyFovRaycaster } from './fovRays';
import { EnemyGazeController, type GazeResult, type GazeUpdateInput } from './gaze';
import { approachAngle, clamp } from './math';
import { EnemyNavGrid } from './navGrid';
import { evaluateSoundHearing } from './sound';
import { pickClearSteerOffset } from './steering';
import {
  applyTraitGazeOverrides,
  type ChaseTraitGoal,
  computeChaseTraitGoal,
  isWatchedByPlayer,
} from './traitGaze';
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
import { detectPlayer, hasLineOfSight3D } from './vision';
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
    sightRangeStand: 19.5,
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
  private readonly fovRaycaster = new EnemyFovRaycaster();
  private readonly awarenessResult: AwarenessStepResult = {
    awareness: 0,
    lockedVisible: false,
    peripheralSeen: false,
    glimpseUpdated: false,
  };
  private readonly chaseGoalScratch: ChaseTraitGoal = {
    goalX: 0,
    goalZ: 0,
    speedMult: 1,
  };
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
  private cachedWpIndex = -1;
  private cachedWpBakeVer = -1;
  private cachedWpY = 0;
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
  private readonly reachCheckScratch: Vec2 = { x: 0, z: 0 };

  // Door-opening delay state
  private doorWaitingTarget: SceneDoor | null = null;
  private doorWaitTimer = 0;

  // Escalation meter
  private readonly escalation = new EnemyEscalationSystem();

  // Bear trap placement state
  private trapCooldownTimer = 14;
  private failedSearchTrapCooldown = 0;
  private trapPlaceTimer = 0;
  private isPlacingTrap = false;
  private pendingTrap: { x: number; y: number; z: number } | null = null;

  // Subtle vertical awareness cooldown for glancing up the stairwell
  private balconyGlanceCooldown = 0;

  // Pepper spray (4s stun -> 25s blind) and Cursed Item rage state
  private stunTimer = 0;
  private blindTimer = 0;
  private smokeBlinded = false;
  private cursedRage = false;
  private omniTrack = false;
  private stunVisualMood: EnemyVisualMood | null = null;
  private stunVisualEscalation: number | null = null;

  private readonly snapshot: EnemyAISnapshot;

  constructor(colliders: ColliderBox[], options: SimpleEnemyAIOptions = {}) {
    this.colliders = colliders;
    this.doors = options.doors ?? [];
    this.doorColliders = new Set();
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.isCabinetDoor) continue;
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

    this.fovRaycaster.invalidate();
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
    this.fovRaycaster.invalidate();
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
    this.fovRaycaster.invalidate();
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

  public isStunned(): boolean {
    return !this.cursedRage && this.stunTimer > 0;
  }

  public isBlinded(): boolean {
    return !this.cursedRage && this.stunTimer <= 0 && (this.blindTimer > 0 || this.smokeBlinded);
  }

  public setSmokeBlinded(blinded: boolean): void {
    this.smokeBlinded = Boolean(blinded);
  }

  public getStunRemaining(): number {
    return this.cursedRage ? 0 : this.stunTimer;
  }

  public getBlindRemaining(): number {
    return this.cursedRage ? 0 : this.blindTimer;
  }

  public isCursedRaged(): boolean {
    return this.cursedRage;
  }

  public isOmniTracking(): boolean {
    return this.omniTrack;
  }

  /**
   * Pepper spray effect (Granny-style):
   * Stuns the enemy completely in place for `stunSec` (default 4s), then blinds her
   * for `blindSec` (default 25s) with zero vision while keeping hearing active.
   */
  public applyPepperSpray(stunSec = 4.0, blindSec = 25.0): void {
    if (!this.enabled || this.cursedRage) return;
    this.stunVisualMood = this.state === 'disabled' ? 'idle' : this.state;
    this.stunVisualEscalation = this.escalation.getLevel();
    this.stunTimer = Math.max(0, Number.isFinite(stunSec) ? stunSec : 4.0);
    this.blindTimer = Math.max(0, Number.isFinite(blindSec) ? blindSec : 25.0);
    this.state = 'patrol';
    this.prevState = 'patrol';
    this.awareness = 0;
    this.peripheralSeen = false;
    this.spotStareTimer = 0;
    this.lastSeenLeadTimer = 0;
    this.lastLockedVisible = false;
    this.lastCanAttack = false;
    this.sawPlayerHide = false;
    this.visionResult.visible = false;
    this.visionResult.distance = Infinity;
    this.isPlacingTrap = false;
    this.trapPlaceTimer = 0;
    this.doorWaitingTarget = null;
    this.doorWaitTimer = 0;
    this.searchTimer = 0;
    this.searchArrived = false;
    this.searchSubGoal = null;
    this.searchSubSpotsDone = 0;
    this.searchSubPauseTimer = 0;
    this.unreachableTimer = 0;
    this.stuckTimer = 0;
    this.clearPath();
    this.syncMesh();
  }

  /**
   * Cursed Item rage mode (Granny Teddy Bear mechanic):
   * While active, the enemy tracks the player's position globally with boosted speed
   * and crimson rage visuals until the cursed item is dropped.
   */
  public setCursedRage(active: boolean): void {
    const next = Boolean(active);
    if (this.cursedRage === next) return;
    this.cursedRage = next;
    if (!next && this.enabled) {
      if (this.stunTimer > 0) {
        // Stun resumes immediately with whatever duration remained after cursed rage ends
        this.state = 'patrol';
        this.prevState = 'patrol';
        this.awareness = 0;
        this.peripheralSeen = false;
        this.spotStareTimer = 0;
        this.lastLockedVisible = false;
        this.lastCanAttack = false;
        this.visionResult.visible = false;
        this.visionResult.distance = Infinity;
        this.clearPath();
      } else if (this.blindTimer > 0) {
        // Blind resumes immediately without retaining cursed-rage wallhack lock
        this.lastLockedVisible = false;
        this.visionResult.visible = false;
        this.visionResult.distance = Infinity;
        if (this.state === 'chase') {
          this.enterSearchState(false);
        }
      } else if (this.state === 'chase' && !this.lastLockedVisible) {
        this.enterSearchState(false);
      }
    }
    this.syncMesh();
  }

  /**
   * Non-raged omniscient tracking (owl vanished into black fog):
   * The enemy always knows the player's location even through walls or while hiding,
   * but moves at normal speed, shows no rage visuals/escalation boost, and can still
   * be stunned and blinded by pepper spray or the shotgun.
   */
  public setOmniTrack(active: boolean): void {
    const next = Boolean(active);
    if (this.omniTrack === next) return;
    this.omniTrack = next;
    if (!next && this.enabled && !this.cursedRage && this.state === 'chase' && !this.lastLockedVisible) {
      this.enterSearchState(false);
    }
    this.syncMesh();
  }

  public recordTrapSnap(): void {
    if (!this.enabled) return;
    this.escalation.onTrapSnap();
  }

  public coolEscalation(dt: number, rate = 0.06): EnemyAISnapshot {
    if (this.enabled) {
      this.escalation.coolDown(dt, rate);
    }
    this.snapshot.escalationLevel = this.escalation.getLevel();
    this.snapshot.escalationTier = this.escalation.getTier();
    this.snapshot.escalationQuietProgress = this.escalation.getQuietHoldProgress();
    this.snapshot.escalationQuietRemainingSec = this.escalation.getQuietHoldRemainingSec();
    this.snapshot.escalationCooling = this.escalation.isCoolingDown();
    return this.snapshot;
  }

  public alertToNoise(
    noiseX: number,
    noiseZ: number,
    options?: EnemyNoiseOptions,
  ): boolean {
    if (!this.enabled) return false;
    if (!this.cursedRage && this.stunTimer > 0) return false;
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
      this.escalation.getModifiers().hearingMult,
    );
    if (!hearing.heard) return false;
    if (this.hasActiveTraits && this.traits.tunnelHearing && event.loudness < 0.72) {
      return false;
    }

    const isTrapSnapEvent = event.kind === 'custom' && event.loudness >= 0.95;
    const isCreakEvent = event.kind === 'footstep' && event.loudness >= 0.78;
    const enemyFloor = this.getFloorTier(this.y);
    const eventFloor = this.getFloorTier(event.y);
    const crossFloor = enemyFloor !== eventFloor;

    // Never interrupt an active visual chase, but log the latest loud noise
    // so she investigates it right after losing sight or the player hides.
    if (this.state === 'chase') {
      if (!options?.skipEscalation) {
        if (isTrapSnapEvent) {
          this.escalation.onTrapSnap();
        } else if (isCreakEvent) {
          this.escalation.onCreak();
        } else {
          this.escalation.onNoise(event.loudness);
        }
      }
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
          const rawNPitch = -Math.atan2(
            event.y + 0.35 - (this.y + this.config.eyeHeight),
            Math.max(0.4, Math.hypot(noiseX - this.x, noiseZ - this.z)),
          );
          const nPitch = clamp(rawNPitch, -0.35, 0.35);
          this.gaze.triggerGlanceToward(
            noiseX,
            noiseZ,
            this.x,
            this.z,
            crossFloor ? 0.55 : 0.35,
            nPitch,
          );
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
    this.isPlacingTrap = false;
    this.trapPlaceTimer = 0;

    if (!options?.skipEscalation) {
      if (isTrapSnapEvent) {
        this.escalation.onTrapSnap();
      } else if (isCreakEvent) {
        this.escalation.onCreak();
      } else {
        this.escalation.onNoise(event.loudness);
      }
    }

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
        crossFloor ? 0.95 : 0.65,
      );
    } else {
      const rawNoisePitch = -Math.atan2(
        this.lastKnownY + (crossFloor ? 0.5 : 0.35) - (this.y + this.config.eyeHeight),
        Math.max(0.4, Math.hypot(noiseX - this.x, noiseZ - this.z)),
      );
      const noisePitch = clamp(rawNoisePitch, -0.35, 0.35);
      this.gaze.triggerGlanceToward(
        noiseX,
        noiseZ,
        this.x,
        this.z,
        crossFloor ? 0.85 : 0.65,
        noisePitch,
      );
    }
    this.gaze.triggerBlink();
    this.enterSearchState(false);
    return true;
  }

  public drainPendingTrapPlacement(): { x: number; y: number; z: number } | null {
    const trap = this.pendingTrap;
    this.pendingTrap = null;
    return trap;
  }

  private getFloorTier(y: number): 0 | 1 {
    return y >= 1.8 ? 1 : 0;
  }

  private canPlaceTrapHere(): boolean {
    if (this.ghostMode || this.isFrozenByGaze) return false;
    if (this.hasActiveTraits && this.traits.pacifist) return false;
    // Only place traps on flat walkable ground (main floor or upper balcony)
    const onFlatFloor = Math.abs(this.y) <= 0.08 || this.y >= 3.3;
    if (!onFlatFloor) return false;
    if (
      Math.abs(this.x) >= this.config.arenaMax - 1.1 ||
      Math.abs(this.z) >= this.config.arenaMax - 1.1
    ) {
      return false;
    }
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      const dx = d.centerX - this.x;
      const dz = d.centerZ - this.z;
      if (dx * dx + dz * dz < 1.25 * 1.25) return false;
    }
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
    this.doorWaitingTarget = null;
    this.doorWaitTimer = 0;
    this.escalation.reset();
    this.trapCooldownTimer = 14;
    this.failedSearchTrapCooldown = 0;
    this.trapPlaceTimer = 0;
    this.isPlacingTrap = false;
    this.pendingTrap = null;
    this.balconyGlanceCooldown = 0;
    this.stunTimer = 0;
    this.blindTimer = 0;
    this.smokeBlinded = false;
    this.cursedRage = false;
    this.omniTrack = false;
    this.stunVisualMood = null;
    this.stunVisualEscalation = null;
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
    this.fovRaycaster.reset(this.config.sightRangeStand);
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

    this.navGrid.beginTick();
    try {
    this.elapsed += dt;
    this.repathTimer = Math.max(0, this.repathTimer - dt);
    this.avoidFlipCooldown = Math.max(0, this.avoidFlipCooldown - dt);
    this.failedSearchTrapCooldown = Math.max(0, this.failedSearchTrapCooldown - dt);
    this.balconyGlanceCooldown = Math.max(0, this.balconyGlanceCooldown - dt);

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
      // Always stop ignoring the instant the player stands up in a reachable spot (e.g. after a fall/stun)
      const stoodUpReachable = !player.isCrouched && isPlayerReachable();
      if (
        this.elapsed >= this.ignoredSpotUntil ||
        stoodUpReachable ||
        (!stillNearIgnored && isPlayerReachable())
      ) {
        this.ignoredSpotActive = false;
      }
    }

    if (this.spotStareTimer > 0) {
      this.spotStareTimer = Math.max(0, this.spotStareTimer - dt);
    }
    if (this.lastSeenLeadTimer > 0) {
      this.lastSeenLeadTimer = Math.max(0, this.lastSeenLeadTimer - dt);
    }

    // Tick stun/blind countdowns even during cursed rage so effects resume with elapsed time deducted
    if (this.cursedRage) {
      if (this.stunTimer > 0) {
        this.stunTimer = Math.max(0, this.stunTimer - dt);
        if (this.stunTimer <= 0) {
          this.stunVisualMood = null;
          this.stunVisualEscalation = null;
        }
      } else if (this.blindTimer > 0) {
        this.blindTimer = Math.max(0, this.blindTimer - dt);
      }
    } else if (this.stunTimer > 0) {
      // Handle pepper spray / shotgun stun (escalation cools down immediately while incapacitated)
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      if (this.stunTimer <= 0) {
        this.stunVisualMood = null;
        this.stunVisualEscalation = null;
      }
      this.escalation.updateStunned(dt);
      this.awareness = 0;
      this.peripheralSeen = false;
      this.spotStareTimer = 0;
      this.visionResult.visible = false;
      this.visionResult.distance = Infinity;
      this.lastLockedVisible = false;
      this.lastCanAttack = false;
      this.stuckTimer = 0;
      this.gazeResult.eyeBlink = 1;
      this.gazeResult.eyeFocus = 0;
      this.gazeResult.eyeYawOffset = 0;
      this.gazeResult.eyePitch = 0;
      this.gazeResult.gazeYaw = this.yaw;

      let stunDist = Infinity;
      if (Number.isFinite(player.posX) && Number.isFinite(player.posZ)) {
        stunDist = Math.hypot(player.posX - this.x, player.posZ - this.z);
      }
      // Smooth visual vertical settle if stunned mid-step
      const yDiffStun = this.y - this.visualY;
      if (Math.abs(yDiffStun) > 1.2) {
        this.visualY = this.y;
      } else if (Math.abs(yDiffStun) > 0.002) {
        this.visualY += clamp(yDiffStun * (dt > 0 ? 1 - Math.exp(-dt * 10.5) : 0), -2.2 * dt, 2.2 * dt);
      }
      this.syncMesh();
      return this.fillSnapshot(false, stunDist);
    } else if (this.blindTimer > 0) {
      this.blindTimer = Math.max(0, this.blindTimer - dt);
    }

    const isTempBlinded = !this.cursedRage && (this.blindTimer > 0 || this.smokeBlinded);
    const isBlind = (!this.cursedRage && this.hasActiveTraits && Boolean(this.traits.blind)) || isTempBlinded;
    const hasProximitySense =
      !isTempBlinded && (this.config.senseRangeStand > 0 || this.config.senseRangeCrouch > 0);
    const inActiveChase = this.state === 'chase';
    const inAlertSearch = this.state === 'search';
    // Keep natural blink refocus in calm patrol, but never blink-blind during active chase or alert search
    const blinkBlocked = isBlind
      ? 1.0
      : inActiveChase || inAlertSearch
        ? 0
        : this.gaze.isRefocusingAfterBlink() || this.gaze.getEyeBlink() > 0.1
          ? 1.0
          : this.gaze.getEyeBlink();
    const escModsFrame = this.escalation.getModifiers();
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
            inActiveChase,
            inAlertSearch,
            escModsFrame.sightRangeMult,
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
      // Track smoothed player velocity ONLY while actually visible so behind-wall movement never leaks
      if (Number.isFinite(player.posX) && Number.isFinite(player.posZ) && dt > 1e-4) {
        const sinceLastSeen = this.elapsed - this.lastPlayerSeenTime;
        if (this.lastPlayerValid && sinceLastSeen > 1e-4 && sinceLastSeen <= 0.28) {
          const instVx = clamp((player.posX - this.lastPlayerX) / sinceLastSeen, -7, 7);
          const instVz = clamp((player.posZ - this.lastPlayerZ) / sinceLastSeen, -7, 7);
          const smooth = 1 - Math.exp(-sinceLastSeen * 12);
          this.lastPlayerVelX += (instVx - this.lastPlayerVelX) * smooth;
          this.lastPlayerVelZ += (instVz - this.lastPlayerVelZ) * smooth;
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
        ? Math.sqrt(this.lastPlayerVelX * this.lastPlayerVelX + this.lastPlayerVelZ * this.lastPlayerVelZ)
        : 0;
      const escMods = this.escalation.getModifiers();
      evaluateVisibleAwareness(
        this.awarenessResult,
        this.x,
        this.z,
        this.state,
        this.awareness,
        vision,
        player,
        playerSpeed,
        this.config,
        this.hasActiveTraits,
        this.traits,
        dt,
        escMods.awarenessRateMult,
      );
      this.awareness = this.awarenessResult.awareness;
      lockedVisible = this.awarenessResult.lockedVisible;
      this.peripheralSeen = this.awarenessResult.peripheralSeen;
      if (this.awarenessResult.glimpseUpdated) {
        this.lastGlimpseX = player.posX;
        this.lastGlimpseY = vision.pointY;
        this.lastGlimpseZ = player.posZ;
      }
    } else {
      // If a suspicious glimpse broke line of sight mid-buildup, investigate the spot in search
      if (this.state === 'patrol' && !this.ghostMode && !player.isHidden && this.awareness >= 0.30) {
        this.lastKnownX = this.lastGlimpseX;
        this.lastKnownY = this.navGrid.resolveGroundY(this.lastGlimpseX, this.lastGlimpseZ, this.lastGlimpseY);
        this.lastKnownZ = this.lastGlimpseZ;
        this.sawPlayerHide = false;
        this.enterSearchState(false);
      } else if (this.state === 'patrol' && !this.ghostMode && !player.isHidden && this.awareness >= 0.16) {
        // Brief curious glance toward where movement flickered out of view
        this.gaze.triggerGlanceToward(this.lastGlimpseX, this.lastGlimpseZ, this.x, this.z, 0.45, 0.04);
      }
      const decayRate = this.state === 'chase' ? 0.12 : this.state === 'search' ? 0.22 : 0.34;
      this.awareness = Math.max(0, this.awareness - decayRate * dt);
    }

    // Cursed item rage mode OR non-raged owl omni-tracking:
    // Both let the enemy know your exact location globally. Unlike cursedRage,
    // omniTrack still honors stun and blindness and does NOT boost rage speed/escalation.
    if (
      (this.cursedRage || this.omniTrack) &&
      !this.ghostMode &&
      !isTempBlinded &&
      Number.isFinite(player.posX) &&
      Number.isFinite(player.posZ)
    ) {
      lockedVisible = true;
      this.awareness = 1;
      if (this.cursedRage) {
        this.escalation.onSight(dt * 2.5);
      }
    }

    if (lockedVisible) {
      this.lastKnownX = player.posX;
      this.lastKnownY = Number.isFinite(player.feetY) ? Math.max(0, player.feetY) : 0;
      this.lastKnownZ = player.posZ;
      this.timeSinceSeen = 0;
      this.sawPlayerHide = false;
      this.lastSeenLeadTimer = 0;
      this.isPlacingTrap = false;
      this.trapPlaceTimer = 0;
      this.escalation.onSight(dt);
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.unreachableTimer = 0;
        this.clearPath();
        this.escalation.onSpotLock();
        const spotStareScale = this.escalation.getModifiers().spotStareMult;
        // Look first, then chase: freeze feet briefly to lock wide eyes onto the player
        const skipStare =
          this.hasActiveTraits && Boolean(this.traits.alertOnSight || this.traits.berserker);
        const longStare = this.hasActiveTraits && Boolean(this.traits.sniperChase);
        const baseStare = longStare
          ? 1.8
          : skipStare || this.cursedRage
            ? 0
            : vision.distance <= 1.3
              ? 0.16
              : 0.42;
        this.spotStareTimer = skipStare || this.cursedRage ? 0 : baseStare * spotStareScale;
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
        // Compute exit-velocity lead point so eyes track well past the corner they ran behind
        const spd = Math.sqrt(this.lastPlayerVelX * this.lastPlayerVelX + this.lastPlayerVelZ * this.lastPlayerVelZ);
        if (spd > 0.35 && spd < 8) {
          this.lastSeenLeadX = clamp(
            this.lastKnownX + (this.lastPlayerVelX / spd) * 2.1,
            this.config.arenaMin,
            this.config.arenaMax,
          );
          this.lastSeenLeadZ = clamp(
            this.lastKnownZ + (this.lastPlayerVelZ / spd) * 2.1,
            this.config.arenaMin,
            this.config.arenaMax,
          );
          this.lastSeenLeadTimer = 0.85;
        }
      }
      this.timeSinceSeen += dt;
      if (this.ghostMode) {
        this.sawPlayerHide = false;
        this.enterSearchState(false);
      } else if (player.isHidden && !this.cursedRage && !this.omniTrack) {
        // Classic hiding rule: remember whether she actually saw you duck into the spot
        this.sawPlayerHide = this.timeSinceSeen <= 0.45;
        if (this.sawPlayerHide) {
          this.escalation.onWitnessHide();
        }
        this.enterSearchState(false);
      } else if (playerIgnoredUnreachable) {
        if (!this.tryPivotToPendingNoise()) {
          this.enterSearchState(false);
        }
      } else if (this.timeSinceSeen > this.config.loseSightGrace * escModsFrame.loseSightGraceMult) {
        // Keep hunting while actively detouring around a wall/corner to the last-known spot;
        // only transition to search once she actually arrives or genuinely times out.
        const distToLastKnownSq =
          (this.lastKnownX - this.x) * (this.lastKnownX - this.x) +
          (this.lastKnownZ - this.z) * (this.lastKnownZ - this.z);
        const verticalGap = Math.abs(this.lastKnownY - this.y);
        const reachThreshold = Math.max(0.75, this.config.chaseStopDistance + 0.14);
        const reachedLastKnown =
          distToLastKnownSq <= reachThreshold * reachThreshold && verticalGap <= 0.85;
        const timedOut = this.timeSinceSeen > 9.0 || this.stuckTimer > 2.4;
        if (reachedLastKnown || timedOut) {
          if (!this.tryPivotToPendingNoise()) {
            // Only project forward if she timed out before reaching the corner;
            // once she actually reaches lastKnown, let her sweep naturally and pick sub-spot 0 forward.
            this.enterSearchState(!reachedLastKnown);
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
    // Wait until she is actually near the unreachable edge (or blocked), never while still running over
    // or right during a player's fall-stun recovery.
    if (this.state === 'chase') {
      const pdx = player.posX - this.x;
      const pdz = player.posZ - this.z;
      const directReach = Math.max(this.config.canAttackDistance, this.config.chaseStopDistance) + 0.15;
      const inDirectArmReach =
        !player.isHidden &&
        Number.isFinite(player.posX) &&
        Number.isFinite(player.posZ) &&
        pdx * pdx + pdz * pdz <= directReach * directReach &&
        Math.abs((Number.isFinite(player.feetY) ? player.feetY : 0) - this.y) <= 0.8 &&
        !(player.isCrouched && this.hasOverheadBlocker(player.posX, player.feetY, player.posZ));
      if (!player.isHidden && !inDirectArmReach && !isPlayerReachable()) {
        const tailPt = this.path.length > 0 ? this.path[this.path.length - 1] : null;
        const pathTailDistSq = tailPt
          ? (tailPt.x - player.posX) * (tailPt.x - player.posX) +
            (tailPt.z - player.posZ) * (tailPt.z - player.posZ)
          : Infinity;
        const enemyNearTailSq = tailPt
          ? (tailPt.x - this.x) * (tailPt.x - this.x) +
            (tailPt.z - this.z) * (tailPt.z - this.z)
          : 0;
        const nearUnreachableEdge =
          this.spotStareTimer <= 0 &&
          ((this.goalUnwalkable && (this.path.length === 0 || enemyNearTailSq <= 1.6 * 1.6)) ||
            (pathTailDistSq > UNREACHABLE_PATH_GAP_SQ && enemyNearTailSq <= 1.6 * 1.6));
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
    const watchedByPlayer = this.hasActiveTraits
      ? isWatchedByPlayer(
          this.x,
          this.y,
          this.z,
          this.config.eyeHeight,
          this.traits,
          player,
          this.colliders,
          this.losColliders,
        )
      : false;

    let rawPlayerSpeed = 0;
    if (Number.isFinite(player.posX) && Number.isFinite(player.posZ) && dt > 1e-4) {
      if (this.prevRawPlayerValid) {
        const rdx = player.posX - this.prevRawPlayerX;
        const rdz = player.posZ - this.prevRawPlayerZ;
        rawPlayerSpeed = Math.sqrt(rdx * rdx + rdz * rdz) / dt;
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

    this.escalation.update(dt, this.state === 'patrol' && !rawPlayerVisible && !this.cursedRage);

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
      this.yaw = applyTraitGazeOverrides(
        this.traits,
        this.gazeResult,
        this.x,
        this.z,
        this.yaw,
        this.state,
        this.elapsed,
        dt,
        player,
        this.mesh,
      );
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
      (this.cursedRage || this.stunTimer <= 0) &&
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
    } finally {
      this.navGrid.endTick();
    }
  }

  private hasOverheadBlocker(x: number, y: number, z: number): boolean {
    const minOverhangY = y + 0.5;
    const maxOverhangY = y + this.config.height;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.disabled || b.collisionMask === 'item' || this.doorColliders.has(b)) continue;
      if (b.minY <= minOverhangY || b.minY >= maxOverhangY) continue;
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        return true;
      }
    }
    return false;
  }

  private isPlayerSpotReachable(player: EnemyAIPlayerTarget): boolean {
    const feetY = Number.isFinite(player.feetY) ? player.feetY : 0;
    // Overhead clearance: crouched directly under a low table/vent/shelf where standing height cannot fit.
    if (player.isCrouched && this.hasOverheadBlocker(player.posX, feetY, player.posZ)) {
      return false;
    }

    if (this.navGrid.isWorldWalkable(player.posX, player.posZ, feetY)) {
      if (
        player.isCrouched &&
        isCircleBlockedForEnemy(
          player.posX,
          player.posZ,
          feetY,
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

    // The nav grid inflates obstacles by radius + margin (~0.32m) and quantizes to 0.25m cells,
    // so standing flush against a wall, vault wall, table edge, or stair/balcony rim lands in an
    // unwalkable rim cell even though the player is in the open and directly reachable.
    const foundEdgeCell = this.navGrid.findClosestWalkableAtSameElevation(
      player.posX,
      player.posZ,
      feetY,
      0.48,
      this.reachCheckScratch,
    );
    if (!foundEdgeCell) {
      return false;
    }
    if (this.hasOverheadBlocker(player.posX, feetY, player.posZ)) {
      return false;
    }
    const checkY = feetY + 0.45;
    return hasLineOfSight3D(
      this.reachCheckScratch.x,
      checkY,
      this.reachCheckScratch.z,
      player.posX,
      checkY,
      player.posZ,
      this.colliders,
      this.losColliders,
    );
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
      const speed = Math.sqrt(this.lastPlayerVelX * this.lastPlayerVelX + this.lastPlayerVelZ * this.lastPlayerVelZ);
      if (speed > 0.35 && speed < 8) {
        const vx = this.lastPlayerVelX / speed;
        const vz = this.lastPlayerVelZ / speed;
        // Moderate single-step projection along the last-seen exit heading so she flows smoothly around corners
        const projDists = [1.5, 1.0];
        for (let i = 0; i < projDists.length; i++) {
          const px = clamp(
            this.lastKnownX + vx * projDists[i],
            this.config.arenaMin + 0.5,
            this.config.arenaMax - 0.5,
          );
          const pz = clamp(
            this.lastKnownZ + vz * projDists[i],
            this.config.arenaMin + 0.5,
            this.config.arenaMax - 0.5,
          );
          if (this.navGrid.isWorldWalkable(px, pz, this.lastKnownY)) {
            this.lastKnownX = px;
            this.lastKnownZ = pz;
            break;
          }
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

    computeChaseTraitGoal(
      this.chaseGoalScratch,
      this.hasActiveTraits,
      this.traits,
      this.x,
      this.z,
      targetX,
      targetZ,
      dx,
      dz,
      distSq,
      this.enrageTime,
      this.elapsed,
      this.config.arenaMin,
      this.config.arenaMax,
    );
    const escMods = this.escalation.getModifiers();
    const rageSpeedMult = this.cursedRage ? 1.24 : 1;
    const rawChaseSpeed =
      this.config.chaseSpeed *
      this.chaseGoalScratch.speedMult *
      backstabMult *
      escMods.chaseSpeedMult *
      rageSpeedMult;
    const chaseSpeed = escMods.tier === 'paranoid' || this.cursedRage ? Math.max(2.25, rawChaseSpeed) : rawChaseSpeed;
    const reachedEdge = this.followPathTo(
      this.chaseGoalScratch.goalX,
      this.chaseGoalScratch.goalZ,
      targetY,
      chaseSpeed,
      this.config.turnRateChase * Math.min(1.45, escMods.turnRateMult) * (this.cursedRage ? 1.2 : 1),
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
    const escMods = this.escalation.getModifiers();
    const effectiveSearchDuration = this.config.searchDuration * escMods.searchDurationMult;
    const effectiveSubSpots =
      this.config.searchSubSpots > 0
        ? this.config.searchSubSpots + escMods.extraSearchSubSpots
        : 0;
    const waitDuration = this.sawPlayerHide
      ? Math.max(3.8 * escMods.searchDurationMult, effectiveSearchDuration)
      : effectiveSearchDuration;
    const initialSweepDur = effectiveSubSpots > 0 ? Math.min(2.0, waitDuration) : waitDuration;

    if (!this.searchArrived) {
      const dx = this.lastKnownX - this.x;
      const dz = this.lastKnownZ - this.z;
      const distSq = dx * dx + dz * dz;
      const dyAbs = Math.abs(this.lastKnownY - this.y);
      // Require vertical arrival within one 0.24m riser so she finishes stepping onto target stairs
      if ((distSq > 0.45 * 0.45 || dyAbs > 0.18) && this.stuckTimer < 2.2) {
        const rawSearchSpeed = this.config.searchSpeed * backstabMult * escMods.searchSpeedMult;
        const searchSpeed = escMods.tier === 'paranoid' ? Math.max(2.2, rawSearchSpeed) : rawSearchSpeed;
        const reachedEdge = this.followPathTo(
          this.lastKnownX,
          this.lastKnownZ,
          this.lastKnownY,
          searchSpeed,
          this.config.turnRateSearch * escMods.turnRateMult,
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
      const sweep =
        Math.sin((this.searchTimer / initialSweepDur) * Math.PI * 2 * Math.min(1.8, escMods.sweepRateMult)) *
        (this.sawPlayerHide ? 0.62 : 1.24);
      this.yaw = approachAngle(
        this.yaw,
        this.searchBaseYaw + sweep,
        this.config.turnRateSearch * escMods.turnRateMult * dt,
      );
      return;
    }

    if (
      !this.sawPlayerHide &&
      this.searchSubSpotsDone < effectiveSubSpots &&
      this.searchTimer < effectiveSearchDuration
    ) {
      if (!this.searchSubGoal) {
        // Sub-spot 0: check ahead along last-seen travel heading;
        // subsequent spots sweep flanks so agitated/deranged enemies comb the area relentlessly.
        const velSpeed = this.lastPlayerValid
          ? Math.sqrt(this.lastPlayerVelX * this.lastPlayerVelX + this.lastPlayerVelZ * this.lastPlayerVelZ)
          : 0;
        const travelYaw =
          velSpeed > 0.35 && this.elapsed - this.lastPlayerSeenTime <= 10.0
            ? Math.atan2(this.lastPlayerVelX, this.lastPlayerVelZ)
            : this.searchBaseYaw;
        const flankAngles = [0, 1.15, -1.15, 2.25, -2.25];
        const angleHint =
          travelYaw + flankAngles[this.searchSubSpotsDone % flankAngles.length];
        this.searchSubGoal = this.navGrid.findWalkableNear(
          this.lastKnownX,
          this.lastKnownZ,
          this.config.searchSweepRadius * (1 + Math.min(0.25, (escMods.searchDurationMult - 1) * 0.45)),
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
          const rawSubSpeed = this.config.searchSpeed * 0.92 * backstabMult * escMods.searchSpeedMult;
          const subSpeed = escMods.tier === 'paranoid' ? Math.max(2.2, rawSubSpeed) : rawSubSpeed;
          const reached = this.followPathTo(
            this.searchSubGoal.x,
            this.searchSubGoal.z,
            this.lastKnownY,
            subSpeed,
            this.config.turnRateSearch * escMods.turnRateMult,
            this.config.navRepathSearch,
            dt,
          );
          if (!reached) return;
        }
        this.searchSubPauseTimer += dt;
        const sweep = Math.sin(this.searchSubPauseTimer * 2.8 * escMods.sweepRateMult) * 1.12;
        this.yaw = approachAngle(
          this.yaw,
          this.searchBaseYaw + sweep,
          this.config.turnRateSearch * escMods.turnRateMult * dt,
        );
        if (this.searchSubPauseTimer >= Math.max(0.55, 1.0 * (1 / Math.min(1.5, escMods.sweepRateMult * 0.85)))) {
          this.searchSubSpotsDone++;
          this.searchSubGoal = null;
          this.searchSubPauseTimer = 0;
          this.clearPath();
        }
        return;
      }
      this.searchSubSpotsDone = effectiveSubSpots;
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
        if (
          this.failedSearchTrapCooldown <= 0 &&
          !this.doorWaitingTarget &&
          this.canPlaceTrapHere()
        ) {
          this.isPlacingTrap = true;
          this.trapPlaceTimer = 0;
          this.failedSearchTrapCooldown = 10 * escMods.trapCooldownMult;
          this.gaze.triggerGlanceToward(
            this.x + Math.sin(this.yaw) * 1.4,
            this.z + Math.cos(this.yaw) * 1.4,
            this.x,
            this.z,
            0.85,
            0.22,
          );
        }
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

    // Bias patrol slightly toward the last-seen exit heading for a short window after a missed chase
    // (uses ONLY remembered sight direction, never the player's live position).
    const exitSpeed =
      this.lastPlayerValid && this.elapsed - this.lastPlayerSeenTime <= 16.0
        ? Math.sqrt(this.lastPlayerVelX * this.lastPlayerVelX + this.lastPlayerVelZ * this.lastPlayerVelZ)
        : 0;
    const useExitBias = exitSpeed > 0.35;
    const exitDirX = useExitBias ? this.lastPlayerVelX / exitSpeed : 0;
    const exitDirZ = useExitBias ? this.lastPlayerVelZ / exitSpeed : 0;

    let bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      if (i === this.waypointIndex || (i === this.prevWaypointIndex && n > 3)) {
        this.wpScores[i] = -Infinity;
        continue;
      }
      const wp = this.waypoints[i];
      const wx = wp.x - this.x;
      const wz = wp.z - this.z;
      const dist = Math.sqrt(wx * wx + wz * wz);
      const age = Math.min(45, this.elapsed - this.waypointLastVisited[i]);
      let exitBonus = 0;
      if (useExitBias && dist > 0.5) {
        const align = (wx * exitDirX + wz * exitDirZ) / dist;
        exitBonus = align * 6.5;
      }
      const score = age * 1.4 + (dist > 3.0 ? 4.0 : 0.0) - dist * 0.18 + exitBonus;
      this.wpScores[i] = score;
      if (score > bestScore) bestScore = score;
    }

    // Pick among a broad top-candidate pool so cold rooms still get visited naturally
    let poolCount = 0;
    const minScore = bestScore - 7.5;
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
    const escMods = this.escalation.getModifiers();

    // Subtle multi-floor awareness: glance up toward the balcony when passing the stair foot while escalated
    if (
      this.balconyGlanceCooldown <= 0 &&
      escMods.level >= 0.25 &&
      this.y < 1.0 &&
      this.x > 8.5 &&
      this.z > 1.5 &&
      this.z < 11.5
    ) {
      this.balconyGlanceCooldown = 6.5;
      const bdx = 12.0 - this.x;
      const bdz = -1.6 - this.z;
      const rawBPitch = -Math.atan2(4.1 - (this.y + this.config.eyeHeight), Math.max(1, Math.sqrt(bdx * bdx + bdz * bdz)));
      this.gaze.triggerGlanceToward(12.0, -1.6, this.x, this.z, 0.75, clamp(rawBPitch, -0.32, 0.1));
    }

    // Periodic bear trap placement pause during patrol (arms faster at higher escalation)
    if (this.isPlacingTrap) {
      this.trapPlaceTimer += dt;
      this.stuckTimer = 0;
      if (this.trapPlaceTimer >= 0.85 * escMods.trapArmMult) {
        const fx = this.x + Math.sin(this.yaw) * 0.48;
        const fz = this.z + Math.cos(this.yaw) * 0.48;
        this.pendingTrap = {
          x: clamp(fx, this.config.arenaMin + 0.6, this.config.arenaMax - 0.6),
          y: this.y,
          z: clamp(fz, this.config.arenaMin + 0.6, this.config.arenaMax - 0.6),
        };
        this.isPlacingTrap = false;
        this.trapPlaceTimer = 0;
        this.trapCooldownTimer = (18 + Math.random() * 8) * escMods.trapCooldownMult;
      }
      return;
    }

    if (!this.doorWaitingTarget) {
      this.trapCooldownTimer -= dt;
      if (this.trapCooldownTimer <= 0 && this.canPlaceTrapHere()) {
        this.isPlacingTrap = true;
        this.trapPlaceTimer = 0;
        this.gaze.triggerGlanceToward(
          this.x + Math.sin(this.yaw) * 1.4,
          this.z + Math.cos(this.yaw) * 1.4,
          this.x,
          this.z,
          0.85,
          0.22,
        );
        return;
      }
    }

    const wp = this.waypoints[this.waypointIndex];
    if (
      this.cachedWpIndex !== this.waypointIndex ||
      this.cachedWpBakeVer !== this.navGrid.bakeVersion
    ) {
      this.cachedWpY = this.navGrid.resolveGroundY(wp.x, wp.z, 0);
      this.cachedWpIndex = this.waypointIndex;
      this.cachedWpBakeVer = this.navGrid.bakeVersion;
    }
    const wpY = this.cachedWpY;
    const dx = wp.x - this.x;
    const dz = wp.z - this.z;
    const distSq = dx * dx + dz * dz;

    if (distSq <= 0.44 * 0.44 && Math.abs(wpY - this.y) <= 0.18) {
      const basePause =
        this.hasActiveTraits && (this.traits.tireless || this.traits.hyper)
          ? 0
          : this.hasActiveTraits && this.traits.lazy
            ? Math.max(wp.pause ?? 0, 3.8)
            : (wp.pause ?? 0);
      const pauseDuration = basePause * escMods.pauseMult;
      if (this.pauseTimer < pauseDuration) {
        if (this.pauseTimer === 0) {
          this.pauseBaseYaw = this.yaw;
        }
        this.pauseTimer += dt;
        const glance =
          Math.sin((this.pauseTimer / Math.max(0.4, pauseDuration)) * Math.PI * 2 * Math.min(1.6, escMods.sweepRateMult)) *
          (0.65 + escMods.patrolErraticAmp * 0.8);
        this.yaw = approachAngle(
          this.yaw,
          this.pauseBaseYaw + glance,
          this.config.turnRatePatrol * 0.78 * escMods.turnRateMult * dt,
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

    const baseErraticMult =
      this.hasActiveTraits && this.traits.erratic
        ? 0.78 + 0.45 * (0.5 + 0.5 * Math.sin(this.elapsed * 3.1))
        : 1;
    const escalationSurge =
      escMods.patrolErraticAmp > 0
        ? 1 + escMods.patrolErraticAmp * Math.sin(this.elapsed * 3.6 + 0.7 * Math.sin(this.elapsed * 1.9))
        : 1;
    const rawPatrolSpeed =
      this.config.patrolSpeed * baseErraticMult * escalationSurge * backstabMult * escMods.patrolSpeedMult;
    const patrolSpeed = escMods.tier === 'paranoid' ? Math.max(2.2, rawPatrolSpeed) : rawPatrolSpeed;
    this.followPathTo(
      wp.x,
      wp.z,
      wpY,
      patrolSpeed,
      this.config.turnRatePatrol * escMods.turnRateMult,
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

    // Skip leading nodes already within arrival reach on the same elevation (never skip past a step transition)
    while (this.pathIndex + 1 < this.path.length) {
      const a = this.path[this.pathIndex];
      const aY = this.navGrid.resolveGroundY(a.x, a.z, this.y);
      const dax = a.x - this.x;
      const daz = a.z - this.z;
      if (Math.abs(aY - this.y) <= 0.12 && dax * dax + daz * daz <= 0.34 * 0.34) {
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
      const nodeY = this.navGrid.resolveGroundY(node.x, node.z, this.y);
      const needsStepTransition = !isLast && Math.abs(nodeY - this.y) > 0.12;
      const reach = isLast
        ? this.goalUnwalkable
          ? 0.24
          : 0.16
        : needsStepTransition
          ? 0.14
          : 0.34;
      if (ndx * ndx + ndz * ndz <= reach * reach && !needsStepTransition) {
        this.pathIndex++;
        continue;
      }
      // Smooth corner cut: only cut ahead when we are already on the current node's elevation
      // so we never dive straight into the side riser of a staircase before stepping onto it.
      if (!isLast && !needsStepTransition && ndx * ndx + ndz * ndz <= 1.25 * 1.25) {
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
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < 1e-4) return 0;

    let moveAngle = Math.atan2(dx, dz);

    if (this.config.autoOpenDoors && this.doors.length > 0) {
      const escMods = this.escalation.getModifiers();
      // State-aware door urgency: slam doors open fast during active chase, briskly in search
      const stateDoorDelay =
        this.state === 'chase' || this.cursedRage
          ? Math.min(this.config.doorOpenDelay, this.cursedRage ? 0.16 : 0.22)
          : this.state === 'search'
            ? Math.min(this.config.doorOpenDelay, 0.45)
            : this.config.doorOpenDelay;
      const effectiveDoorDelay = Math.max(0, stateDoorDelay * escMods.doorDelayMult);
      if (effectiveDoorDelay > 0.01) {
        const closedAhead = findClosedDoorAhead(
          this.x,
          this.z,
          moveAngle,
          this.doors,
          this.config.doorOpenRange,
        );
        if (closedAhead) {
          if (this.doorWaitingTarget !== closedAhead) {
            this.doorWaitingTarget = closedAhead;
            this.doorWaitTimer = 0;
          }
          this.doorWaitTimer += dt;
          const doorYaw = Math.atan2(closedAhead.centerX - this.x, closedAhead.centerZ - this.z);
          this.yaw = approachAngle(this.yaw, doorYaw, turnRate * dt);
          this.gaze.triggerGlanceToward(
            closedAhead.centerX,
            closedAhead.centerZ,
            this.x,
            this.z,
            0.25,
            0.03,
          );
          if (this.doorWaitTimer < effectiveDoorDelay) {
            this.stuckTimer = 0;
            return 0;
          }
          this.doorWaitingTarget = null;
          this.doorWaitTimer = 0;
        } else if (this.doorWaitingTarget !== null) {
          this.doorWaitingTarget = null;
          this.doorWaitTimer = 0;
        }
      }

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
    } else if (this.doorWaitingTarget !== null) {
      this.doorWaitingTarget = null;
      this.doorWaitTimer = 0;
    }

    // Two-stage slope-aware forward probe via single-broadphase steering fan
    let targetSteerOffset = 0;
    const steer = pickClearSteerOffset(
      this.x,
      this.y,
      dist,
      this.z,
      moveAngle,
      this.avoidSide,
      this.colliders,
      this.nearbyColliders,
      this.config,
      this.doorColliders,
    );
    if (steer.blocked) {
      if (steer.foundClear) {
        targetSteerOffset = steer.offset;
      } else if (this.avoidFlipCooldown <= 0) {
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

    const adx = this.x - prevX;
    const adz = this.z - prevZ;
    const actualDist = Math.sqrt(adx * adx + adz * adz);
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
    this.snapshot.escalationLevel = this.escalation.getLevel();
    this.snapshot.escalationTier = this.escalation.getTier();
    this.snapshot.escalationQuietProgress = this.escalation.getQuietHoldProgress();
    this.snapshot.escalationQuietRemainingSec = this.escalation.getQuietHoldRemainingSec();
    this.snapshot.escalationCooling = this.escalation.isCoolingDown();
    const isStunnedSnap = !this.cursedRage && this.stunTimer > 0;
    const isBlindedSnap =
      !this.cursedRage && this.stunTimer <= 0 && (this.blindTimer > 0 || this.smokeBlinded);
    this.snapshot.isStunned = isStunnedSnap;
    this.snapshot.isBlinded = isBlindedSnap;
    this.snapshot.stunRemainingSec = isStunnedSnap ? this.stunTimer : 0;
    this.snapshot.blindRemainingSec = isBlindedSnap ? this.blindTimer : 0;
    this.snapshot.isCursedRaged = this.cursedRage;
    this.snapshot.isOmniTracking = this.omniTrack;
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

  private updateFovRays(): void {
    if (!this.mesh) return;
    if (this.fovCulled) {
      this.fovDirtyWhileCulled = true;
      return;
    }
    this.fovDirtyWhileCulled = false;
    const stateHash = this.fovRaycaster.computeStateHash(
      this.navGrid.getDynamicHash(),
      this.doors,
    );
    const dirty = this.fovRaycaster.update(
      this.x,
      this.y,
      this.z,
      this.gaze.getGazeYaw(this.yaw),
      this.gazeResult.eyePitch,
      this.config.sightRangeStand * this.escalation.getModifiers().sightRangeMult,
      this.config.eyeHeight,
      this.config.fovHalfAngleRad,
      stateHash,
      this.colliders,
      this.losColliders,
    );
    if (dirty) {
      this.mesh.setFovRays(this.fovRaycaster.rayDists);
    }
  }

  private syncMesh(): void {
    if (!this.mesh) return;
    const isStunnedNow = !this.cursedRage && this.stunTimer > 0;
    const isTempBlinded = !this.cursedRage && (this.blindTimer > 0 || this.smokeBlinded);
    const mood: EnemyVisualMood =
      this.state === 'disabled'
        ? 'idle'
        : isStunnedNow && this.stunVisualMood
          ? this.stunVisualMood
          : this.state;
    const hasVisualLock =
      this.enabled &&
      !this.ghostMode &&
      !isStunnedNow &&
      !isTempBlinded &&
      this.state === 'chase' &&
      this.lastLockedVisible;
    const visibleDist = hasVisualLock ? this.visionResult.distance : Infinity;
    const isTraitBlind = !this.cursedRage && this.hasActiveTraits && Boolean(this.traits.blind);
    const isBlind = isTraitBlind || isStunnedNow || isTempBlinded;
    const deadEyes = this.hasActiveTraits && Boolean(this.traits.deadEyes);
    const wideEyes = this.hasActiveTraits && Boolean(this.traits.wideEyes);
    const crossEyed = this.hasActiveTraits && Boolean(this.traits.crossEyed);
    const convergence =
      crossEyed
        ? 1.0
        : hasVisualLock && Number.isFinite(visibleDist)
          ? clamp(1 - (visibleDist - 0.6) / 1.8, 0, 1)
          : 0;
    const visualCanAttack =
      !isStunnedNow && (hasVisualLock || (isTraitBlind && this.state !== 'patrol')) && this.lastCanAttack;
    const eyeBlinkOut = isBlind ? 1 : this.gazeResult.eyeBlink;
    const tiredOut =
      isTempBlinded && !isStunnedNow
        ? 0.9
        : this.hasActiveTraits && this.traits.sleepy
          ? Math.max(0.85, this.gaze.getTiredness())
          : this.gaze.getTiredness();
    const shockOut =
      isBlind || deadEyes
        ? 0
        : wideEyes || this.cursedRage
          ? 1.0
          : this.hasActiveTraits && this.traits.twitchyEyes
            ? Math.abs(Math.sin(this.elapsed * 9.5))
            : this.gaze.getSpotShock();
    const awarenessOut = isBlind || deadEyes ? 0 : this.awareness;
    const visualEscalation = isStunnedNow && this.stunVisualEscalation !== null
      ? this.stunVisualEscalation
      : this.cursedRage
        ? Math.max(this.escalation.getLevel(), 0.92)
        : this.escalation.getLevel();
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
      visualEscalation,
    );
    this.mesh.setFovVisible(
      this.enabled && !isBlind && !(this.hasActiveTraits && this.traits.hideFov),
    );
    if (this.enabled && !isBlind) {
      this.updateFovRays();
    }
  }
}
