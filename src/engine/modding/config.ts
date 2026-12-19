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

export interface LightingConfig {
  backgroundColor: number;
  fogColor: number;
  fogDensity: number;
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
  fogColor: 0x181d26,
  fogDensity: 0.025,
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

export interface ModConfigOverrides {
  constants?: Partial<ControllerConstants>;
  keybindings?: Partial<KeybindingsConfig>;
  lighting?: Partial<Omit<LightingConfig, 'keyLight' | 'rimLight'>> & {
    keyLight?: Partial<DirectionalLightConfig>;
    rimLight?: Partial<DirectionalLightConfig>;
  };
  spawn?: Partial<PlayerSpawnConfig>;
  hudPrompts?: Partial<HudPromptConfig>;
}

export interface ResolvedWorldConfig {
  constants: ControllerConstants;
  keybindings: KeybindingsConfig;
  lighting: LightingConfig;
  spawn: PlayerSpawnConfig;
  hudPrompts: HudPromptConfig;
}

export const DEFAULT_WORLD_CONFIG: Readonly<ResolvedWorldConfig> = Object.freeze({
  constants: DEFAULT_CONTROLLER_CONSTANTS as ControllerConstants,
  keybindings: DEFAULT_KEYBINDINGS as KeybindingsConfig,
  lighting: DEFAULT_LIGHTING_CONFIG as LightingConfig,
  spawn: DEFAULT_PLAYER_SPAWN as PlayerSpawnConfig,
  hudPrompts: DEFAULT_HUD_PROMPTS as HudPromptConfig,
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
  };
}

export function mergeModConfig(
  base: ResolvedWorldConfig,
  overrides?: ModConfigOverrides,
): ResolvedWorldConfig {
  if (!overrides) return base;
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
  };
}

export function hasAnyKey(keys: Set<string>, codes: readonly string[]): boolean {
  for (let i = 0; i < codes.length; i++) {
    if (keys.has(codes[i])) return true;
  }
  return false;
}
