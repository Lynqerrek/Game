export { SimpleEnemyAI } from './SimpleEnemyAI';
export { DEFAULT_WAYPOINTS, resolveEnemyAIConfig } from './config';
export {
  isCircleBlockedForEnemy,
  isEnemyMovementBlocker,
  isEnemyVisionBlocker,
  isSegmentClearForEnemy,
  resolveEnemyCollisions,
} from './collision';
export { findClosedDoorAhead, tryOpenDoorAhead } from './doorHandler';
export { EnemyEscalationSystem } from './escalation';
export type { EscalationModifiers, EscalationTier } from './escalation';
export { PlayerHeatMap } from './heatmap';
export { EnemyGazeController } from './gaze';
export type { GazeResult, GazeUpdateInput } from './gaze';
export { EnemyNavGrid } from './navGrid';
export { computeItemImpactNoise, evaluateSoundHearing } from './sound';
export { detectPlayer, hasLineOfSight3D } from './vision';
export type {
  EnemyAIConfig,
  EnemyAIPlayerTarget,
  EnemyAISnapshot,
  EnemyAIState,
  EnemyNoiseOptions,
  EnemySoundEvent,
  EnemyVisionResult,
  EnemyWaypoint,
  SimpleEnemyAIOptions,
  SoundEventKind,
  Vec2,
} from './types';
