import type { EnemyAIConfig, EnemyWaypoint, SimpleEnemyAIOptions } from './types';

export const DEFAULT_WAYPOINTS: readonly EnemyWaypoint[] = Object.freeze([
  { x: 4.8, z: -1.4, pause: 0.6 },
  { x: 0.0, z: -1.6, pause: 0.7 },
  { x: 0.0, z: -6.8, pause: 1.0 },
  { x: 8.2, z: -7.0, pause: 0.9 },
  { x: 8.2, z: -1.6, pause: 0.6 },
  { x: -2.4, z: -0.9, pause: 0.6 },
  { x: -2.4, z: 0.8, pause: 0.55 },
  { x: 1.6, z: 0.8, pause: 0.55 },
  { x: 0.2, z: 4.1, pause: 0.65 },
  { x: 0.2, z: 7.4, pause: 0.9 },
  { x: -5.4, z: 7.4, pause: 0.8 },
  { x: -5.2, z: 4.0, pause: 0.65 },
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
  const fovHalfAngleRad = options.fovHalfAngleRad ?? 1.08; // ~124° cone
  return {
    patrolSpeed: options.patrolSpeed ?? 1.12,
    searchSpeed: options.searchSpeed ?? 1.42,
    chaseSpeed: options.chaseSpeed ?? 1.96,
    turnRatePatrol: options.turnRatePatrol ?? 3.2,
    turnRateSearch: options.turnRateSearch ?? 4.2,
    turnRateChase: options.turnRateChase ?? 6.2,
    sightRangeStand: options.sightRangeStand ?? 12.2,
    sightRangeCrouch: options.sightRangeCrouch ?? 6.8,
    senseRangeStand: options.senseRangeStand ?? 0,
    senseRangeCrouch: options.senseRangeCrouch ?? 0,
    hearingMultiplier: options.hearingMultiplier ?? 1.0,
    fovHalfAngleRad,
    cosHalfFov: Math.cos(fovHalfAngleRad),
    eyeHeight: options.eyeHeight ?? 1.48,
    chaseStopDistance: options.chaseStopDistance ?? 0.62,
    canAttackDistance: options.canAttackDistance ?? 0.7,
    searchDuration: options.searchDuration ?? 5.6,
    searchSweepRadius: options.searchSweepRadius ?? 3.0,
    searchSubSpots: options.searchSubSpots ?? 2,
    loseSightGrace: options.loseSightGrace ?? 0.85,
    radius,
    radiusSq: radius * radius,
    height: options.height ?? 1.66,
    stepClearance: 0.34,
    arenaMin: -14.1,
    arenaMax: 14.1,
    navCellSize: options.navCellSize ?? 0.25,
    navAgentMargin: 0.02,
    navRepathChase: 0.16,
    navRepathSearch: 0.32,
    navRepathPatrol: 0.75,
    doorOpenRange: 1.65,
    autoOpenDoors: options.autoOpenDoors ?? true,
  };
}
