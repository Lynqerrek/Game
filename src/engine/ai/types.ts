import type { EnemyMeshHandle } from '../scene/enemyMesh';
import type { SceneDoor } from '../types';
import type { EnemyTraits } from './traits';

export type EnemyAIState = 'disabled' | 'patrol' | 'search' | 'chase';

export type SoundEventKind = 'item_drop' | 'item_wall' | 'door' | 'footstep' | 'custom';

export interface EnemySoundEvent {
  x: number;
  y: number;
  z: number;
  radius: number;
  loudness: number;
  kind: SoundEventKind;
}

export interface EnemyNoiseOptions {
  y?: number;
  radius?: number;
  loudness?: number;
  kind?: SoundEventKind;
  skipEscalation?: boolean;
}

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
  lookYaw?: number;
}

export interface EnemyAISnapshot {
  enabled: boolean;
  state: EnemyAIState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  gazeYaw: number;
  eyeYawOffset: number;
  eyePitch: number;
  eyeBlink: number;
  eyeFocus: number;
  eyeAwareness?: number;
  isSpotStaring?: boolean;
  sawPlayerHide?: boolean;
  canAttack: boolean;
  ghostMode: boolean;
  distanceToPlayer: number;
  id?: string;
  frozen?: boolean;
  enrageFactor?: number;
  escalationLevel?: number;
  escalationTier?: string;
  escalationQuietProgress?: number;
  escalationQuietRemainingSec?: number;
  escalationCooling?: boolean;
  traits?: readonly string[];
  isStunned?: boolean;
  isBlinded?: boolean;
  stunRemainingSec?: number;
  blindRemainingSec?: number;
  isCursedRaged?: boolean;
  isOmniTracking?: boolean;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface EnemyVisionResult {
  visible: boolean;
  pointX: number;
  pointY: number;
  pointZ: number;
  distance: number;
  angleRad?: number;
  foveaFactor?: number;
  exposureFraction?: number;
}

export interface EnemyAIConfig {
  patrolSpeed: number;
  searchSpeed: number;
  chaseSpeed: number;
  turnRatePatrol: number;
  turnRateSearch: number;
  turnRateChase: number;
  sightRangeStand: number;
  sightRangeCrouch: number;
  senseRangeStand: number;
  senseRangeCrouch: number;
  hearingMultiplier: number;
  fovHalfAngleRad: number;
  cosHalfFov: number;
  maxEyeYawRad: number;
  eyeHeight: number;
  chaseStopDistance: number;
  canAttackDistance: number;
  searchDuration: number;
  searchSweepRadius: number;
  searchSubSpots: number;
  loseSightGrace: number;
  unreachableGiveUpTime: number;
  unreachableIgnoreCooldown: number;
  radius: number;
  radiusSq: number;
  height: number;
  stepClearance: number;
  arenaMin: number;
  arenaMax: number;
  navCellSize: number;
  navAgentMargin: number;
  navRepathChase: number;
  navRepathSearch: number;
  navRepathPatrol: number;
  doorOpenRange: number;
  doorOpenDelay: number;
  autoOpenDoors: boolean;
}

export interface SimpleEnemyAIOptions {
  enabled?: boolean;
  waypoints?: readonly EnemyWaypoint[];
  doors?: SceneDoor[];
  patrolSpeed?: number;
  chaseSpeed?: number;
  searchSpeed?: number;
  turnRatePatrol?: number;
  turnRateSearch?: number;
  turnRateChase?: number;
  sightRangeStand?: number;
  sightRangeCrouch?: number;
  senseRangeStand?: number;
  senseRangeCrouch?: number;
  hearingMultiplier?: number;
  fovHalfAngleRad?: number;
  maxEyeYawRad?: number;
  eyeHeight?: number;
  chaseStopDistance?: number;
  canAttackDistance?: number;
  searchDuration?: number;
  searchSweepRadius?: number;
  searchSubSpots?: number;
  loseSightGrace?: number;
  unreachableGiveUpTime?: number;
  unreachableIgnoreCooldown?: number;
  radius?: number;
  height?: number;
  stepClearance?: number;
  arenaMin?: number;
  arenaMax?: number;
  navCellSize?: number;
  navAgentMargin?: number;
  navRepathChase?: number;
  navRepathSearch?: number;
  navRepathPatrol?: number;
  doorOpenRange?: number;
  doorOpenDelay?: number;
  autoOpenDoors?: boolean;
  ghostMode?: boolean;
  mesh?: EnemyMeshHandle;
  id?: string;
  label?: string;
  traits?: EnemyTraits;
}

/**
 * Minimal interchangeable contract satisfied by SimpleEnemyAI and any custom
 * mod-supplied AI class or object returned from `createEnemyAI`.
 */
export interface EnemyAIController {
  getId(): string;
  getLabel(): string | undefined;
  getState(): EnemyAIState;
  getPosition(): { x: number; y: number; z: number; yaw: number };
  getRadius(): number;
  getHeight(): number;
  getConfig(): Readonly<EnemyAIConfig>;
  getTraits(): Readonly<EnemyTraits>;
  getWaypoints?(): readonly EnemyWaypoint[];
  isEnabled(): boolean;
  isGhostMode(): boolean;
  isIntangible(): boolean;
  setEnabled(enabled: boolean): void;
  toggle(): boolean;
  setGhostMode(ghost: boolean): void;
  toggleGhostMode(): boolean;
  setFovCulled(culled: boolean): void;
  alertToNoise(x: number, z: number, options?: EnemyNoiseOptions): boolean;
  update(dt: number, player: EnemyAIPlayerTarget): EnemyAISnapshot;
  applyConfig?(overrides: Omit<Partial<SimpleEnemyAIOptions>, 'mesh' | 'doors'>): void;
  forceState?(next: EnemyAIState): void;
  setTraits?(traits: EnemyTraits): void;
  setSpawnPosition?(x: number, z: number, yaw?: number): void;
  resetToSpawn?(keepEnabledState?: boolean): void;
  syncPose?(x: number, y: number, z: number, yaw: number): void;
  finishHidingCheck?(x: number, y: number, z: number, yaw: number): void;
  drainPendingTrapPlacement?(): { x: number; y: number; z: number } | null;
  applyPepperSpray?(stunSec?: number, blindSec?: number): void;
  setCursedRage?(active: boolean): void;
  setOmniTrack?(active: boolean): void;
  isStunned?(): boolean;
  isBlinded?(): boolean;
  getStunRemaining?(): number;
  getBlindRemaining?(): number;
  isCursedRaged?(): boolean;
  isOmniTracking?(): boolean;
}
