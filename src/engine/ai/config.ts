import type { EnemyAIConfig, EnemyWaypoint, SimpleEnemyAIOptions } from './types';

export const DEFAULT_WAYPOINTS: readonly EnemyWaypoint[] = Object.freeze([
  { x: 4.8, z: -1.4, pause: 1.5 },
  { x: 0.0, z: -1.6, pause: 1.6 },
  { x: 0.0, z: -6.8, pause: 2.2 },
  { x: 8.2, z: -7.0, pause: 2.0 },
  { x: 8.2, z: -1.6, pause: 1.4 },
  { x: -2.4, z: -0.9, pause: 1.5 },
  { x: -2.4, z: 0.8, pause: 1.4 },
  { x: 1.6, z: 0.8, pause: 1.4 },
  { x: 0.2, z: 4.1, pause: 1.6 },
  { x: 0.2, z: 7.4, pause: 2.1 },
  { x: -5.4, z: 7.4, pause: 1.9 },
  { x: -5.2, z: 4.0, pause: 1.5 },
]);

/**
 * Classic house-horror stalker tuning:
 * - Relentless chase just under player walk speed (1.96 vs 2.13 m/s) so escaping
 *   requires breaking line of sight, looping furniture, shutting doors, or hiding.
 * - Strictly respects the visible FOV cone (sense ranges default to 0 so sneaking behind works).
 * - Fine 0.25m A* grid with doorway portal carving so doors are always navigated cleanly.
 * - Multi-spot search & recency-weighted patrol for natural, unpredictable stalking.
 */
export function resolveEnemyAIConfig(options: SimpleEnemyAIOptions = {}): EnemyAIConfig {
  const radius = options.radius ?? 0.30;
  const fovHalfAngleRad = options.fovHalfAngleRad ?? 1.08; // ~124° calm cone (widens during alert search/chase)
  return {
    patrolSpeed: options.patrolSpeed ?? 1.05,
    searchSpeed: options.searchSpeed ?? 1.76,
    chaseSpeed: options.chaseSpeed ?? 2.03,
    turnRatePatrol: options.turnRatePatrol ?? 2.9,
    turnRateSearch: options.turnRateSearch ?? 5.2,
    turnRateChase: options.turnRateChase ?? 7.2,
    sightRangeStand: options.sightRangeStand ?? 19.5,
    sightRangeCrouch: options.sightRangeCrouch ?? 10.5,
    senseRangeStand: options.senseRangeStand ?? 0,
    senseRangeCrouch: options.senseRangeCrouch ?? 0,
    hearingMultiplier: options.hearingMultiplier ?? 1.08,
    fovHalfAngleRad,
    cosHalfFov: Math.cos(fovHalfAngleRad),
    maxEyeYawRad: options.maxEyeYawRad ?? 0.78,
    eyeHeight: options.eyeHeight ?? 1.48,
    chaseStopDistance: options.chaseStopDistance ?? 0.62,
    canAttackDistance: options.canAttackDistance ?? 0.7,
    searchDuration: options.searchDuration ?? 5.6,
    searchSweepRadius: options.searchSweepRadius ?? 2.8,
    searchSubSpots: options.searchSubSpots ?? 2,
    loseSightGrace: options.loseSightGrace ?? 1.35,
    unreachableGiveUpTime: options.unreachableGiveUpTime ?? 2.35,
    unreachableIgnoreCooldown: options.unreachableIgnoreCooldown ?? 6.0,
    radius,
    radiusSq: radius * radius,
    height: options.height ?? 1.66,
    stepClearance: options.stepClearance ?? 0.34,
    arenaMin: options.arenaMin ?? -14.1,
    arenaMax: options.arenaMax ?? 14.1,
    navCellSize: options.navCellSize ?? 0.25,
    navAgentMargin: options.navAgentMargin ?? 0.02,
    navRepathChase: options.navRepathChase ?? 0.22,
    navRepathSearch: options.navRepathSearch ?? 0.38,
    navRepathPatrol: options.navRepathPatrol ?? 0.9,
    doorOpenRange: options.doorOpenRange ?? 1.65,
    doorOpenDelay: options.doorOpenDelay ?? 0.85,
    autoOpenDoors: options.autoOpenDoors ?? true,
  };
}
