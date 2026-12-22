import { DEFAULT_WAYPOINTS } from './ai/config';
import type { EnemyWaypoint } from './ai/types';

export interface KeybindingsConfig {
  moveForward: readonly string[];
  moveBackward: readonly string[];
  moveLeft: readonly string[];
  moveRight: readonly string[];
  crouch: readonly string[];
  drop: readonly string[];
  interactPrimary: readonly string[];
  interactE: readonly string[];
  interactF: readonly string[];
  hide: readonly string[];
  exitHideExtra: readonly string[];
}

export const DEFAULT_KEYBINDINGS: Readonly<KeybindingsConfig> = Object.freeze({
  moveForward: ['KeyW', 'ArrowUp'],
  moveBackward: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  crouch: ['KeyC', 'ControlLeft', 'ControlRight'],
  drop: ['KeyQ'],
  interactPrimary: ['Space'],
  interactE: ['KeyE'],
  interactF: ['KeyF'],
  hide: ['KeyR'],
  exitHideExtra: ['KeyW'],
});

export interface DirectionalLightConfig {
  color: number;
  intensity: number;
  position: readonly [number, number, number];
}

export type FogMode = 'exp2' | 'linear' | 'none';

export interface LightingConfig {
  backgroundColor: number;
  fogMode: FogMode;
  fogColor: number;
  fogDensity: number;
  fogNear: number;
  fogFar: number;
  toneMappingExposure: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  keyLight: DirectionalLightConfig;
  rimLight: DirectionalLightConfig;
  shadowMapSize: number;
  shadowNear: number;
  shadowFar: number;
  shadowExtent: number;
  shadowBias: number;
  shadowNormalBias: number;
}

export const DEFAULT_LIGHTING_CONFIG: Readonly<LightingConfig> = Object.freeze({
  backgroundColor: 0x181d26,
  fogMode: 'exp2',
  fogColor: 0x181d26,
  fogDensity: 0.025,
  fogNear: 4,
  fogFar: 28,
  toneMappingExposure: 1.05,
  hemiSkyColor: 0xa3b8d9,
  hemiGroundColor: 0x262930,
  hemiIntensity: 0.9,
  keyLight: Object.freeze({
    color: 0xffe8cc,
    intensity: 1.35,
    position: [12, 22, 10] as const,
  }),
  rimLight: Object.freeze({
    color: 0x7aa2d9,
    intensity: 0.5,
    position: [-14, 10, -14] as const,
  }),
  shadowMapSize: 2048,
  shadowNear: 2,
  shadowFar: 55,
  shadowExtent: 16.5,
  shadowBias: -0.0005,
  shadowNormalBias: 0.02,
});

export interface PlayerSpawnConfig {
  posX: number;
  feetY: number;
  posZ: number;
  yaw: number;
  pitch: number;
}

export const DEFAULT_PLAYER_SPAWN: Readonly<PlayerSpawnConfig> = Object.freeze({
  posX: 0,
  feetY: 0,
  posZ: 8,
  yaw: 0,
  pitch: 0,
});

export interface HudPromptConfig {
  pickup: string;
  vault: string;
  doorOpen: string;
  doorClose: string;
  climb: string;
  hide: string;
  exitHide: string;
  drop: string;
  freeTrap: string;
  loadShell: string;
  loadShotgun: string;
  fire: string;
  spray: string;
}

export const DEFAULT_HUD_PROMPTS: Readonly<HudPromptConfig> = Object.freeze({
  pickup: 'E / F / Space · Pickup',
  vault: 'E / F / Space · Vault',
  doorOpen: 'E / F / Space · Open',
  doorClose: 'E / F / Space · Close',
  climb: 'E / F / Space · Climb',
  hide: 'E / F / R / Space · Hide',
  exitHide: 'E / F / R / W / Space · Exit',
  drop: 'Q · Drop',
  freeTrap: 'Hold Click / E / F / Space',
  loadShell: 'E / F / Space · Load Shell',
  loadShotgun: 'E / F / Space · Load Shotgun',
  fire: 'Click · Fire',
  spray: 'Hold Click · Spray',
});

export const DEFAULT_GAMEPAD_HUD_PROMPTS: Readonly<HudPromptConfig> = Object.freeze({
  pickup: 'A / X · Pickup',
  vault: 'A / X · Vault',
  doorOpen: 'A / X · Open',
  doorClose: 'A / X · Close',
  climb: 'A / X · Climb',
  hide: 'A / X / Y · Hide',
  exitHide: 'A / X / Y · Exit',
  drop: 'LB / RB · Drop',
  freeTrap: 'Hold A / X',
  loadShell: 'A / X · Load Shell',
  loadShotgun: 'A / X · Load Shotgun',
  fire: 'RT · Fire',
  spray: 'Hold RT · Spray',
});

export interface DefaultAiConfig {
  enabled: boolean;
  ghostMode: boolean;
  showFovCone: boolean;
  waypoints: readonly EnemyWaypoint[];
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

export const DEFAULT_AI_CONFIG: Readonly<DefaultAiConfig> = Object.freeze({
  enabled: true,
  ghostMode: false,
  showFovCone: true,
  waypoints: DEFAULT_WAYPOINTS,
  patrolSpeed: 1.05,
  searchSpeed: 1.76,
  chaseSpeed: 2.03,
  turnRatePatrol: 2.9,
  turnRateSearch: 5.2,
  turnRateChase: 7.2,
  sightRangeStand: 19.5,
  sightRangeCrouch: 10.5,
  senseRangeStand: 0,
  senseRangeCrouch: 0,
  hearingMultiplier: 1.08,
  fovHalfAngleRad: 1.08,
  maxEyeYawRad: 0.78,
  eyeHeight: 1.48,
  chaseStopDistance: 0.85,
  canAttackDistance: 1.0,
  searchDuration: 5.6,
  searchSweepRadius: 2.8,
  searchSubSpots: 2,
  loseSightGrace: 1.35,
  unreachableGiveUpTime: 2.35,
  unreachableIgnoreCooldown: 6.0,
  radius: 0.30,
  height: 1.66,
  stepClearance: 0.34,
  arenaMin: -14.1,
  arenaMax: 14.1,
  navCellSize: 0.25,
  navAgentMargin: 0.02,
  navRepathChase: 0.22,
  navRepathSearch: 0.38,
  navRepathPatrol: 0.9,
  doorOpenRange: 1.65,
  autoOpenDoors: true,
});

export interface RendererConfig {
  maxPixelRatio: number;
  shadowsEnabled: boolean;
  pickupGlowEnabled: boolean;
  cameraNear: number;
  cameraFar: number;
  antialias: boolean;
}

export const DEFAULT_RENDERER_CONFIG: Readonly<RendererConfig> = Object.freeze({
  maxPixelRatio: 1.5,
  shadowsEnabled: true,
  pickupGlowEnabled: true,
  cameraNear: 0.08,
  cameraFar: 120,
  antialias: true,
});

export function hasAnyKey(keys: Set<string>, codes: readonly string[]): boolean {
  for (let i = 0; i < codes.length; i++) {
    if (keys.has(codes[i])) return true;
  }
  return false;
}
