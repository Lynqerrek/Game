import type { EnemyMeshHandle } from '../scene/enemyMesh';
import type { SceneDoor } from '../types';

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
  canAttack: boolean;
  ghostMode: boolean;
  distanceToPlayer: number;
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
  autoOpenDoors?: boolean;
  ghostMode?: boolean;
  mesh?: EnemyMeshHandle;
}
