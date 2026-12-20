import { DEFAULT_WAYPOINTS } from '../ai/config';
import type { EnemyWaypoint } from '../ai/types';
import {
  ControllerConstants,
  DEFAULT_CONTROLLER_CONSTANTS,
} from '../controller/constants';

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
  shadowExtent: 20,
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
}

export const DEFAULT_HUD_PROMPTS: Readonly<HudPromptConfig> = Object.freeze({
  pickup: 'E / F / Space · Pickup',
  vault: 'E / F / Space · Vault',
  doorOpen: 'E / F / Space · Open',
  doorClose: 'E / F / Space · Close',
  climb: 'E / F / Space · Climb',
  hide: 'E / F / R / Space · Hide',
  exitHide: 'E / F / R / W / Space · Exit',
  drop: 'Q to drop',
});

export interface AiModConfig {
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

export const DEFAULT_AI_CONFIG: Readonly<AiModConfig> = Object.freeze({
  enabled: true,
  ghostMode: false,
  showFovCone: true,
  waypoints: DEFAULT_WAYPOINTS,
  patrolSpeed: 1.05,
  searchSpeed: 1.72,
  chaseSpeed: 2.02,
  turnRatePatrol: 2.9,
  turnRateSearch: 5.0,
  turnRateChase: 7.0,
  sightRangeStand: 12.2,
  sightRangeCrouch: 6.8,
  senseRangeStand: 0,
  senseRangeCrouch: 0,
  hearingMultiplier: 1.0,
  fovHalfAngleRad: 1.08,
  maxEyeYawRad: 0.78,
  eyeHeight: 1.48,
  chaseStopDistance: 0.85,
  canAttackDistance: 1.0,
  searchDuration: 3.2,
  searchSweepRadius: 2.6,
  searchSubSpots: 0,
  loseSightGrace: 0.9,
  unreachableGiveUpTime: 1.35,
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

export interface RendererModConfig {
  maxPixelRatio: number;
  shadowsEnabled: boolean;
  pickupGlowEnabled: boolean;
  cameraNear: number;
  cameraFar: number;
  antialias: boolean;
}

export const DEFAULT_RENDERER_CONFIG: Readonly<RendererModConfig> = Object.freeze({
  maxPixelRatio: 1.5,
  shadowsEnabled: true,
  pickupGlowEnabled: true,
  cameraNear: 0.08,
  cameraFar: 120,
  antialias: true,
});

export interface PostFxConfig {
  brightness: number;
  contrast: number;
  saturation: number;
  sepia: number;
  grayscale: number;
  hueRotate: number;
  vignetteOpacity: number;
  filmGrain: number;
  scanlines: boolean;
  tintColor: number;
  tintOpacity: number;
}

export const DEFAULT_POST_FX_CONFIG: Readonly<PostFxConfig> = Object.freeze({
  brightness: 1.0,
  contrast: 1.0,
  saturation: 1.0,
  sepia: 0,
  grayscale: 0,
  hueRotate: 0,
  vignetteOpacity: 0,
  filmGrain: 0,
  scanlines: false,
  tintColor: 0x000000,
  tintOpacity: 0,
});

export interface FlashlightConfig {
  enabled: boolean;
  on: boolean;
  keyCode: string;
  color: number;
  intensity: number;
  distance: number;
  angle: number;
  penumbra: number;
  flicker: boolean;
  batteryDrain: number;
}

export const DEFAULT_FLASHLIGHT_CONFIG: Readonly<FlashlightConfig> = Object.freeze({
  enabled: false,
  on: true,
  keyCode: 'KeyL',
  color: 0xfff3d1,
  intensity: 4.5,
  distance: 22,
  angle: 0.52,
  penumbra: 0.45,
  flicker: false,
  batteryDrain: 0,
});

export interface CheatsConfig {
  godMode: boolean;
  invisible: boolean;
  silent: boolean;
  noFallStun: boolean;
  noclip: boolean;
  speedHack: number;
  fullbright: boolean;
  freezeAIs: boolean;
  aiEsp: boolean;
  showCoords: boolean;
  showMinimap: boolean;
}

export const DEFAULT_CHEATS_CONFIG: Readonly<CheatsConfig> = Object.freeze({
  godMode: false,
  invisible: false,
  silent: false,
  noFallStun: false,
  noclip: false,
  speedHack: 1.0,
  fullbright: false,
  freezeAIs: false,
  aiEsp: false,
  showCoords: false,
  showMinimap: false,
});

export type CustomOverlayType =
  | 'text'
  | 'badge'
  | 'bar'
  | 'box'
  | 'crosshair'
  | 'radar'
  | 'image'
  | 'button';

export type CustomOverlayAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'custom';

export type CustomOverlayBind =
  | 'aiState'
  | 'aiDistance'
  | 'aiCount'
  | 'playerPos'
  | 'playerSpeed'
  | 'fps'
  | 'battery'
  | 'posture'
  | 'modsCount'
  | 'flashlight';

export type CustomOverlayAction =
  | 'pingNoise'
  | 'toggleFlashlight'
  | 'toggleNoclip'
  | 'toggleGodMode'
  | 'toggleInvisible'
  | 'toggleFullbright'
  | 'toggleFreezeAIs'
  | 'toggleAiEsp'
  | 'toggleMinimap'
  | 'teleportSpawn'
  | 'tpToNearestAi'
  | 'bringAiHere'
  | 'forceChase'
  | 'forceSearch'
  | 'forcePatrol'
  | 'resetAIs'
  | 'toggleGhost'
  | 'toggleAi'
  | 'toggleMods'
  | 'openMenu'
  | 'closeMenu';

export interface MainMenuButton {
  id: string;
  label: string;
  action?: CustomOverlayAction;
  accent?: string;
}

export interface MainMenuConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  footerText: string;
  backgroundColor: number;
  backgroundOpacity: number;
  backgroundImageUrl?: string;
  accentColor: number;
  textColor: number;
  showPlayButton: boolean;
  playLabel: string;
  showModsButton: boolean;
  showMapSelect: boolean;
  extraButtons: readonly MainMenuButton[];
}

export const DEFAULT_MAIN_MENU_CONFIG: Readonly<MainMenuConfig> = Object.freeze({
  enabled: false,
  title: 'Night House',
  subtitle: 'Stealth Sandbox',
  footerText: '',
  backgroundColor: 0x0d1017,
  backgroundOpacity: 0.72,
  accentColor: 0xd9b378,
  textColor: 0xf8fafc,
  showPlayButton: true,
  playLabel: 'Play',
  showModsButton: true,
  showMapSelect: true,
  extraButtons: Object.freeze([] as MainMenuButton[]),
});

export type CustomOverlayVisibleWhen =
  | 'always'
  | 'chase'
  | 'search'
  | 'patrol'
  | 'hidden'
  | 'crouched'
  | 'standing'
  | 'holdingItem'
  | 'inRange'
  | 'aiDisabled'
  | 'ghost';

export interface CustomOverlayElement {
  id: string;
  type: CustomOverlayType;
  text?: string;
  bind?: CustomOverlayBind;
  anchor?: CustomOverlayAnchor;
  x?: number;
  y?: number;
  offsetX?: number;
  offsetY?: number;
  color?: string;
  background?: string;
  borderColor?: string;
  opacity?: number;
  fontSize?: number;
  fontFamily?: 'fell' | 'mono' | 'sans';
  letterSpacing?: number;
  textAlign?: 'left' | 'center' | 'right';
  width?: number;
  height?: number;
  padding?: number;
  borderRadius?: number;
  zIndex?: number;
  backdropBlur?: boolean;
  shadow?: boolean;
  pulse?: boolean;
  barValue?: number;
  barMax?: number;
  imageUrl?: string;
  crosshairShape?: 'dot' | 'plus' | 'circle' | 'diamond' | 'brackets';
  action?: CustomOverlayAction;
  visibleWhen?: CustomOverlayVisibleWhen;
}

export interface ModConfigOverrides {
  constants?: Partial<ControllerConstants>;
  keybindings?: Partial<KeybindingsConfig>;
  lighting?: Partial<Omit<LightingConfig, 'keyLight' | 'rimLight'>> & {
    keyLight?: Partial<DirectionalLightConfig>;
    rimLight?: Partial<DirectionalLightConfig>;
  };
  spawn?: Partial<PlayerSpawnConfig>;
  hudPrompts?: Partial<HudPromptConfig>;
  ai?: Partial<AiModConfig>;
  renderer?: Partial<RendererModConfig>;
  postFx?: Partial<PostFxConfig>;
  flashlight?: Partial<FlashlightConfig>;
  cheats?: Partial<CheatsConfig>;
  overlays?: readonly CustomOverlayElement[];
  mainMenu?: Partial<MainMenuConfig>;
  mapId?: string;
}

export interface ResolvedWorldConfig {
  constants: ControllerConstants;
  keybindings: KeybindingsConfig;
  lighting: LightingConfig;
  spawn: PlayerSpawnConfig;
  hudPrompts: HudPromptConfig;
  ai: AiModConfig;
  renderer: RendererModConfig;
  postFx: PostFxConfig;
  flashlight: FlashlightConfig;
  cheats: CheatsConfig;
  overlays: readonly CustomOverlayElement[];
  mainMenu: MainMenuConfig;
  mapId: string;
}

export const DEFAULT_WORLD_CONFIG: Readonly<ResolvedWorldConfig> = Object.freeze({
  constants: DEFAULT_CONTROLLER_CONSTANTS as ControllerConstants,
  keybindings: DEFAULT_KEYBINDINGS as KeybindingsConfig,
  lighting: DEFAULT_LIGHTING_CONFIG as LightingConfig,
  spawn: DEFAULT_PLAYER_SPAWN as PlayerSpawnConfig,
  hudPrompts: DEFAULT_HUD_PROMPTS as HudPromptConfig,
  ai: DEFAULT_AI_CONFIG as AiModConfig,
  renderer: DEFAULT_RENDERER_CONFIG as RendererModConfig,
  postFx: DEFAULT_POST_FX_CONFIG as PostFxConfig,
  flashlight: DEFAULT_FLASHLIGHT_CONFIG as FlashlightConfig,
  cheats: DEFAULT_CHEATS_CONFIG as CheatsConfig,
  overlays: Object.freeze([] as CustomOverlayElement[]),
  mainMenu: DEFAULT_MAIN_MENU_CONFIG as MainMenuConfig,
  mapId: 'default-arena',
});

export function cloneDefaultWorldConfig(): ResolvedWorldConfig {
  return {
    constants: { ...DEFAULT_CONTROLLER_CONSTANTS },
    keybindings: {
      ...DEFAULT_KEYBINDINGS,
      moveForward: [...DEFAULT_KEYBINDINGS.moveForward],
      moveBackward: [...DEFAULT_KEYBINDINGS.moveBackward],
      moveLeft: [...DEFAULT_KEYBINDINGS.moveLeft],
      moveRight: [...DEFAULT_KEYBINDINGS.moveRight],
      crouch: [...DEFAULT_KEYBINDINGS.crouch],
      drop: [...DEFAULT_KEYBINDINGS.drop],
      interactPrimary: [...DEFAULT_KEYBINDINGS.interactPrimary],
      interactE: [...DEFAULT_KEYBINDINGS.interactE],
      interactF: [...DEFAULT_KEYBINDINGS.interactF],
      hide: [...DEFAULT_KEYBINDINGS.hide],
      exitHideExtra: [...DEFAULT_KEYBINDINGS.exitHideExtra],
    },
    lighting: {
      ...DEFAULT_LIGHTING_CONFIG,
      keyLight: {
        ...DEFAULT_LIGHTING_CONFIG.keyLight,
        position: [...DEFAULT_LIGHTING_CONFIG.keyLight.position] as [number, number, number],
      },
      rimLight: {
        ...DEFAULT_LIGHTING_CONFIG.rimLight,
        position: [...DEFAULT_LIGHTING_CONFIG.rimLight.position] as [number, number, number],
      },
    },
    spawn: { ...DEFAULT_PLAYER_SPAWN },
    hudPrompts: { ...DEFAULT_HUD_PROMPTS },
    ai: {
      ...DEFAULT_AI_CONFIG,
      waypoints: DEFAULT_AI_CONFIG.waypoints.map((w) => ({ ...w })),
    },
    renderer: { ...DEFAULT_RENDERER_CONFIG },
    postFx: { ...DEFAULT_POST_FX_CONFIG },
    flashlight: { ...DEFAULT_FLASHLIGHT_CONFIG },
    cheats: { ...DEFAULT_CHEATS_CONFIG },
    overlays: [],
    mainMenu: {
      ...DEFAULT_MAIN_MENU_CONFIG,
      extraButtons: [],
    },
    mapId: 'default-arena',
  };
}

export function mergeModConfig(
  base: ResolvedWorldConfig,
  overrides?: ModConfigOverrides,
): ResolvedWorldConfig {
  if (!overrides) return base;
  let nextOverlays = base.overlays;
  if (overrides.overlays && overrides.overlays.length > 0) {
    const byId = new Map<string, CustomOverlayElement>();
    for (let i = 0; i < base.overlays.length; i++) {
      byId.set(base.overlays[i].id, base.overlays[i]);
    }
    for (let i = 0; i < overrides.overlays.length; i++) {
      const ov = overrides.overlays[i];
      byId.set(ov.id, { ...ov });
    }
    nextOverlays = Array.from(byId.values());
  }
  return {
    constants: overrides.constants
      ? { ...base.constants, ...overrides.constants }
      : base.constants,
    keybindings: overrides.keybindings
      ? { ...base.keybindings, ...overrides.keybindings }
      : base.keybindings,
    lighting: overrides.lighting
      ? {
          ...base.lighting,
          ...overrides.lighting,
          keyLight: overrides.lighting.keyLight
            ? { ...base.lighting.keyLight, ...overrides.lighting.keyLight }
            : base.lighting.keyLight,
          rimLight: overrides.lighting.rimLight
            ? { ...base.lighting.rimLight, ...overrides.lighting.rimLight }
            : base.lighting.rimLight,
        }
      : base.lighting,
    spawn: overrides.spawn ? { ...base.spawn, ...overrides.spawn } : base.spawn,
    hudPrompts: overrides.hudPrompts
      ? { ...base.hudPrompts, ...overrides.hudPrompts }
      : base.hudPrompts,
    ai: overrides.ai
      ? {
          ...base.ai,
          ...overrides.ai,
          waypoints: overrides.ai.waypoints
            ? overrides.ai.waypoints.map((w) => ({ ...w }))
            : base.ai.waypoints,
        }
      : base.ai,
    renderer: overrides.renderer
      ? { ...base.renderer, ...overrides.renderer }
      : base.renderer,
    postFx: overrides.postFx
      ? { ...base.postFx, ...overrides.postFx }
      : base.postFx,
    flashlight: overrides.flashlight
      ? { ...base.flashlight, ...overrides.flashlight }
      : base.flashlight,
    cheats: overrides.cheats
      ? { ...base.cheats, ...overrides.cheats }
      : base.cheats,
    overlays: nextOverlays,
    mainMenu: overrides.mainMenu
      ? {
          ...base.mainMenu,
          ...overrides.mainMenu,
          extraButtons: overrides.mainMenu.extraButtons
            ? overrides.mainMenu.extraButtons.map((b) => ({ ...b }))
            : base.mainMenu.extraButtons,
        }
      : base.mainMenu,
    mapId: overrides.mapId ?? base.mapId,
  };
}

export function hasAnyKey(keys: Set<string>, codes: readonly string[]): boolean {
  for (let i = 0; i < codes.length; i++) {
    if (keys.has(codes[i])) return true;
  }
  return false;
}
