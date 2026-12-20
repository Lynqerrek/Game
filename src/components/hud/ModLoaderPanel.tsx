import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_PRESETS,
  AI_TRAIT_META,
  type CheatsConfig,
  type CustomOverlayAction,
  type CustomOverlayAnchor,
  type CustomOverlayBind,
  type CustomOverlayElement,
  type CustomOverlayType,
  DEFAULT_AI_CONFIG,
  DEFAULT_CHEATS_CONFIG,
  DEFAULT_CONTROLLER_CONSTANTS,
  DEFAULT_FLASHLIGHT_CONFIG,
  DEFAULT_HUD_PROMPTS,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_POST_FX_CONFIG,
  type EnemyAIPresetId,
  type EnemyTraitFlagKey,
  type EnemyTraits,
  type FlashlightConfig,
  type FogMode,
  type HudPromptConfig,
  type KeybindingsConfig,
  type LightingConfig,
  type ModConfigOverrides,
  type ModPackDescriptor,
  POST_FX_PRESETS,
  type PostFxConfig,
  validateModPack,
  VISUAL_PRESETS,
} from '../../engine/modding';
import type { EnemyAIState } from '../../engine/ai/types';

interface ModLoaderPanelProps {
  open: boolean;
  onClose: () => void;
  builtInPacks: readonly ModPackDescriptor[];
  customPacks: readonly ModPackDescriptor[];
  enabledIds: readonly string[];
  activeLighting?: LightingConfig;
  activePostFx?: PostFxConfig;
  activeCheats?: CheatsConfig;
  activeFlashlight?: FlashlightConfig;
  activeOverlays?: readonly CustomOverlayElement[];
  onPreviewLighting?: (overrides: ModConfigOverrides['lighting']) => void;
  onPreviewPostFx?: (next: PostFxConfig) => void;
  onPreviewFov?: (fov: number) => void;
  onPreviewCheats?: (patch: Partial<CheatsConfig>) => void;
  onPreviewFlashlight?: (patch: Partial<FlashlightConfig>) => void;
  onToggleFlashlight?: () => void;
  onPreviewOverlays?: (next: CustomOverlayElement[]) => void;
  onTeleportSpawn?: () => void;
  onTpToNearestAi?: () => void;
  onBringAiHere?: () => void;
  onPingNoise?: () => void;
  onForceAiState?: (state: EnemyAIState) => void;
  onResetAIs?: () => void;
  onToggleMod: (id: string) => void;
  onAddCustomPack: (pack: ModPackDescriptor, enableImmediately?: boolean) => void;
  onRemoveCustomPack: (id: string) => void;
  onResetAll: () => void;
  onApply: () => void;
}

const COLOR_SWATCHES = [
  { label: 'Default', hex: 0xc2b9ac, css: '#c2b9ac' },
  { label: 'Crimson', hex: 0x9e4b43, css: '#9e4b43' },
  { label: 'Shadow', hex: 0x181b22, css: '#181b22' },
  { label: 'Ash', hex: 0x7c8089, css: '#7c8089' },
  { label: 'Moss', hex: 0x62735e, css: '#62735e' },
  { label: 'Phantom', hex: 0x8ea2e6, css: '#8ea2e6' },
  { label: 'Brass', hex: 0xb5955a, css: '#b5955a' },
] as const;

const JSON_TEMPLATES = {
  ai: JSON.stringify(
    {
      id: 'custom-blind-hound',
      name: 'Blind Hound',
      description: 'Shut eyes, extreme hearing, fast lunge, 360° sense.',
      category: 'Custom',
      extraAIs: [
        {
          id: 'blind-hound-1',
          name: 'Blind Hound',
          traits: {
            blind: true,
            keenHearing: true,
            bloodhound: true,
            senseRadius: 2.5,
            enraged: true,
            speedMultiplier: 1.15,
            bodyColor: 0x9e4b43,
          },
          spawn: { x: 4.8, z: -1.4 },
        },
      ],
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  visuals: JSON.stringify(
    {
      id: 'custom-violet-fog',
      name: 'Violet Mist',
      description: 'Dreamy purple fog and moody skylight.',
      category: 'Visuals',
      config: {
        lighting: {
          backgroundColor: 0x1a1426,
          fogMode: 'exp2',
          fogColor: 0x4b3869,
          fogDensity: 0.065,
          toneMappingExposure: 1.02,
          hemiSkyColor: 0xa48bd9,
          hemiGroundColor: 0x1a1524,
          hemiIntensity: 0.85,
          keyLight: { color: 0xe6d4ff, intensity: 1.2 },
          rimLight: { color: 0x7c5cd6, intensity: 0.7 },
        },
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  world: JSON.stringify(
    {
      id: 'custom-hardcore-rules',
      name: 'Nightmare Rules',
      description: 'Wider FOV, fast enemy, tighter crouch speed, no FOV cone.',
      category: 'Gameplay',
      config: {
        constants: { WALK_SPEED: 2.9, CROUCH_SPEED: 1.25, FOV: 78, GRAVITY: 18.8 },
        ai: { chaseSpeed: 2.45, sightRangeStand: 15, showFovCone: false },
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  postFx: JSON.stringify(
    {
      id: 'custom-night-vision',
      name: 'Night Vision Cam',
      description: 'Phosphor green camera filter with scanlines and grain.',
      category: 'Visuals',
      config: {
        postFx: {
          brightness: 1.45,
          contrast: 1.35,
          saturation: 0.5,
          sepia: 0.2,
          grayscale: 0,
          hueRotate: 70,
          vignetteOpacity: 0.72,
          filmGrain: 0.28,
          scanlines: true,
          tintColor: 0x15ff55,
          tintOpacity: 0.18,
        },
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  controls: JSON.stringify(
    {
      id: 'custom-controls-pack',
      name: 'Alternate Controls',
      description: 'Custom keybindings and minimalist HUD prompts.',
      category: 'Gameplay',
      config: {
        keybindings: {
          crouch: ['ShiftLeft', 'KeyC'],
          hide: ['KeyE', 'KeyR'],
        },
        hudPrompts: {
          hide: 'E · Hide',
          exitHide: 'E · Exit',
          pickup: 'E · Grab',
        },
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  flashlight: JSON.stringify(
    {
      id: 'my-flashlight',
      name: 'My Flashlight',
      description: 'Camera-mounted beam with keyCode toggle, flicker, and batteryDrain.',
      category: 'Custom',
      config: {
        flashlight: {
          enabled: true,
          on: true,
          keyCode: 'KeyL',
          color: 0xfff3d1,
          intensity: 5.5,
          distance: 22,
          angle: 0.52,
          penumbra: 0.45,
          flicker: false,
          batteryDrain: 0,
        },
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  cheats: JSON.stringify(
    {
      id: 'my-sandbox-tools',
      name: 'My Sandbox Cheats',
      description: 'Toggle godMode, noclip, ESP, minimap, speedHack, and more.',
      category: 'Custom',
      config: {
        cheats: {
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
        },
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
  overlays: JSON.stringify(
    {
      id: 'my-custom-ui',
      name: 'My Custom UI',
      description: 'Declarative HUD elements with live tokens and clickable actions.',
      category: 'Custom',
      config: {
        overlays: [
          {
            id: 'status-badge',
            type: 'badge',
            text: '{state} · {dist}m · {fps} FPS',
            anchor: 'top-center',
            offsetY: 14,
            color: '#f5e1b5',
            background: 'rgba(13,16,23,0.75)',
            borderColor: 'rgba(217,179,120,0.45)',
            fontSize: 11,
            visibleWhen: 'always',
          },
          {
            id: 'mini-radar',
            type: 'radar',
            anchor: 'top-right',
            offsetX: -16,
            offsetY: 56,
            width: 128,
            height: 128,
          },
          {
            id: 'action-btn',
            type: 'button',
            text: 'Toggle Light',
            action: 'toggleFlashlight',
            anchor: 'bottom-right',
            offsetX: -16,
            offsetY: -18,
            fontSize: 11,
          },
        ],
      },
    } satisfies ModPackDescriptor,
    null,
    2,
  ),
} as const;

const OVERLAY_TYPES: readonly CustomOverlayType[] = [
  'text',
  'badge',
  'bar',
  'box',
  'crosshair',
  'radar',
  'image',
  'button',
];
const OVERLAY_ANCHORS: readonly CustomOverlayAnchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'center',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'custom',
];
const OVERLAY_BINDS: readonly CustomOverlayBind[] = [
  'aiState',
  'aiDistance',
  'aiCount',
  'playerPos',
  'playerSpeed',
  'fps',
  'battery',
  'posture',
  'modsCount',
  'flashlight',
];
const OVERLAY_ACTIONS: readonly CustomOverlayAction[] = [
  'pingNoise',
  'toggleFlashlight',
  'toggleNoclip',
  'toggleGodMode',
  'toggleInvisible',
  'toggleFullbright',
  'toggleFreezeAIs',
  'toggleAiEsp',
  'toggleMinimap',
  'teleportSpawn',
  'tpToNearestAi',
  'bringAiHere',
  'forceChase',
  'forceSearch',
  'forcePatrol',
  'resetAIs',
  'toggleGhost',
  'toggleAi',
  'toggleMods',
];
const CROSSHAIR_SHAPES = ['dot', 'plus', 'circle', 'diamond', 'brackets'] as const;
const VISIBLE_WHEN_OPTS = ['always', 'chase', 'search', 'patrol', 'hidden', 'crouched'] as const;

const CATEGORIES: ReadonlyArray<'Senses' | 'Eyes' | 'Behavior' | 'Doors & Body'> = [
  'Senses',
  'Eyes',
  'Behavior',
  'Doors & Body',
];

const PACK_FILTERS: ReadonlyArray<'All' | ModPackDescriptor['category']> = [
  'All',
  'Custom',
  'Replace AI',
  'Extra AI',
  'Visuals',
  'Gameplay',
];

function numToHexInput(n: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Math.round(Number.isFinite(n) ? n : 0)));
  return `#${clamped.toString(16).padStart(6, '0')}`;
}

function hexInputToNum(hex: string, fallback = 0): number {
  const parsed = parseInt(hex.replace('#', ''), 16);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(0xffffff, parsed)) : fallback;
}

function extractPresetFlags(presetId: EnemyAIPresetId): Partial<Record<EnemyTraitFlagKey, boolean>> {
  const p = AI_PRESETS[presetId];
  const flags: Partial<Record<EnemyTraitFlagKey, boolean>> = {};
  for (let i = 0; i < AI_TRAIT_META.length; i++) {
    const k = AI_TRAIT_META[i].key;
    if (p.traits[k]) flags[k] = true;
  }
  return flags;
}

function extractPresetExtras(presetId: EnemyAIPresetId): EnemyTraits {
  const t = AI_PRESETS[presetId].traits;
  const extras: EnemyTraits = {};
  if (t.enrageMaxBonus !== undefined) extras.enrageMaxBonus = t.enrageMaxBonus;
  if (t.watchConeRad !== undefined) extras.watchConeRad = t.watchConeRad;
  if (t.watchMaxDist !== undefined) extras.watchMaxDist = t.watchMaxDist;
  if (t.searchBodyColor !== undefined) extras.searchBodyColor = t.searchBodyColor;
  if (t.chaseBodyColor !== undefined) extras.chaseBodyColor = t.chaseBodyColor;
  if (t.eyeColor !== undefined) extras.eyeColor = t.eyeColor;
  if (t.fovColor !== undefined) extras.fovColor = t.fovColor;
  return extras;
}

const INITIAL_PRESET: EnemyAIPresetId = 'blindListener';

export function ModLoaderPanel({
  open,
  onClose,
  builtInPacks,
  customPacks,
  enabledIds,
  activeLighting = DEFAULT_LIGHTING_CONFIG,
  activePostFx = DEFAULT_POST_FX_CONFIG,
  activeCheats = DEFAULT_CHEATS_CONFIG,
  activeFlashlight = DEFAULT_FLASHLIGHT_CONFIG,
  activeOverlays = [],
  onPreviewLighting,
  onPreviewPostFx,
  onPreviewFov,
  onPreviewCheats,
  onPreviewFlashlight,
  onToggleFlashlight,
  onPreviewOverlays,
  onTeleportSpawn,
  onTpToNearestAi,
  onBringAiHere,
  onPingNoise,
  onForceAiState,
  onResetAIs,
  onToggleMod,
  onAddCustomPack,
  onRemoveCustomPack,
  onResetAll,
  onApply,
}: ModLoaderPanelProps) {
  const initialTraits = AI_PRESETS[INITIAL_PRESET].traits;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'mods' | 'visuals' | 'create' | 'world' | 'controls' | 'tools' | 'ui' | 'json'>('mods');
  const [modSearch, setModSearch] = useState('');
  const [packFilter, setPackFilter] = useState<'All' | ModPackDescriptor['category']>('All');

  // AI Creator state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('Custom Stalker');
  const [preset, setPreset] = useState<EnemyAIPresetId>(INITIAL_PRESET);
  const [mode, setMode] = useState<'replace' | 'extra'>('extra');
  const [traitSearch, setTraitSearch] = useState('');
  const [selectedTraits, setSelectedTraits] = useState<Partial<Record<EnemyTraitFlagKey, boolean>>>(
    () => extractPresetFlags(INITIAL_PRESET),
  );
  const [presetExtras, setPresetExtras] = useState<EnemyTraits>(() =>
    extractPresetExtras(INITIAL_PRESET),
  );
  const [speedMult, setSpeedMult] = useState(initialTraits.speedMultiplier ?? 1.0);
  const [sightMult, setSightMult] = useState(initialTraits.sightMultiplier ?? 1.0);
  const [hearingMult, setHearingMult] = useState(initialTraits.hearingMultiplier ?? 1.0);
  const [senseRadius, setSenseRadius] = useState(initialTraits.senseRadius ?? 2.2);
  const [territorialRadius, setTerritorialRadius] = useState(initialTraits.territorialRadius ?? 8.0);
  const [scale, setScale] = useState(initialTraits.scale ?? 1.0);
  const [opacity, setOpacity] = useState(initialTraits.opacity ?? 1.0);
  const [bodyColor, setBodyColor] = useState<number>(initialTraits.bodyColor ?? 0xc2b9ac);
  const [eyeColor, setEyeColor] = useState<number | undefined>(initialTraits.eyeColor);
  const [fovColor, setFovColor] = useState<number | undefined>(initialTraits.fovColor);
  const [spawnX, setSpawnX] = useState(4.8);
  const [spawnZ, setSpawnZ] = useState(-1.4);
  const [showFov, setShowFov] = useState(!initialTraits.blind && !initialTraits.hideFov);

  // Visuals / Fog / Lighting state (live preview!)
  const [visualName, setVisualName] = useState('Custom Atmosphere');
  const [fogMode, setFogMode] = useState<FogMode>(activeLighting.fogMode ?? 'exp2');
  const [fogColor, setFogColor] = useState(activeLighting.fogColor);
  const [fogDensity, setFogDensity] = useState(activeLighting.fogDensity);
  const [fogNear, setFogNear] = useState(activeLighting.fogNear ?? 4);
  const [fogFar, setFogFar] = useState(activeLighting.fogFar ?? 28);
  const [bgColor, setBgColor] = useState(activeLighting.backgroundColor);
  const [exposure, setExposure] = useState(activeLighting.toneMappingExposure);
  const [hemiSky, setHemiSky] = useState(activeLighting.hemiSkyColor);
  const [hemiGround, setHemiGround] = useState(activeLighting.hemiGroundColor);
  const [hemiIntensity, setHemiIntensity] = useState(activeLighting.hemiIntensity);
  const [keyColor, setKeyColor] = useState(activeLighting.keyLight.color);
  const [keyIntensity, setKeyIntensity] = useState(activeLighting.keyLight.intensity);
  const [rimColor, setRimColor] = useState(activeLighting.rimLight.color);
  const [rimIntensity, setRimIntensity] = useState(activeLighting.rimLight.intensity);

  // Post-FX state (live preview!)
  const [postFx, setPostFx] = useState<PostFxConfig>(activePostFx);

  // World / Gameplay tuning state
  const [worldName, setWorldName] = useState('Custom World Rules');
  const [walkSpeed, setWalkSpeed] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.WALK_SPEED);
  const [crouchSpeed, setCrouchSpeed] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.CROUCH_SPEED);
  const [backSpeedScale, setBackSpeedScale] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.BACKWARD_SPEED_SCALE);
  const [gravity, setGravity] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.GRAVITY);
  const [stunMinHeight, setStunMinHeight] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.STUN_MIN_HEIGHT);
  const [standEyeH, setStandEyeH] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT);
  const [crouchEyeH, setCrouchEyeH] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT);
  const [playerFov, setPlayerFov] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.FOV);
  const [lookSens, setLookSens] = useState<number>(DEFAULT_CONTROLLER_CONSTANTS.MOUSE_SENS);
  const [spawnPosX, setSpawnPosX] = useState<number>(DEFAULT_PLAYER_SPAWN.posX);
  const [spawnFeetY, setSpawnFeetY] = useState<number>(DEFAULT_PLAYER_SPAWN.feetY);
  const [spawnPosZ, setSpawnPosZ] = useState<number>(DEFAULT_PLAYER_SPAWN.posZ);
  const [spawnYaw, setSpawnYaw] = useState<number>(DEFAULT_PLAYER_SPAWN.yaw);
  const [aiPatrolSpd, setAiPatrolSpd] = useState<number>(DEFAULT_AI_CONFIG.patrolSpeed);
  const [aiSearchSpd, setAiSearchSpd] = useState<number>(DEFAULT_AI_CONFIG.searchSpeed);
  const [aiChaseSpd, setAiChaseSpd] = useState<number>(DEFAULT_AI_CONFIG.chaseSpeed);
  const [aiSightStand, setAiSightStand] = useState<number>(DEFAULT_AI_CONFIG.sightRangeStand);
  const [aiSightCrouch, setAiSightCrouch] = useState<number>(DEFAULT_AI_CONFIG.sightRangeCrouch);
  const [aiSenseStand, setAiSenseStand] = useState<number>(DEFAULT_AI_CONFIG.senseRangeStand);
  const [aiHearingMult, setAiHearingMult] = useState<number>(DEFAULT_AI_CONFIG.hearingMultiplier);
  const [aiAttackDist, setAiAttackDist] = useState<number>(DEFAULT_AI_CONFIG.canAttackDistance);
  const [aiSearchDur, setAiSearchDur] = useState<number>(DEFAULT_AI_CONFIG.searchDuration);
  const [aiLoseGrace, setAiLoseGrace] = useState<number>(DEFAULT_AI_CONFIG.loseSightGrace);
  const [aiDoorRange, setAiDoorRange] = useState<number>(DEFAULT_AI_CONFIG.doorOpenRange);
  const [aiAutoDoors, setAiAutoDoors] = useState<boolean>(DEFAULT_AI_CONFIG.autoOpenDoors);
  const [aiShowFov, setAiShowFov] = useState<boolean>(DEFAULT_AI_CONFIG.showFovCone);
  const [shadowsOn, setShadowsOn] = useState<boolean>(true);
  const [glowOn, setGlowOn] = useState<boolean>(true);

  // Controls & Prompts state
  const [controlsName, setControlsName] = useState('Custom Controls');
  const [keybindings, setKeybindings] = useState<Record<keyof KeybindingsConfig, string>>(() => ({
    moveForward: DEFAULT_KEYBINDINGS.moveForward.join(', '),
    moveBackward: DEFAULT_KEYBINDINGS.moveBackward.join(', '),
    moveLeft: DEFAULT_KEYBINDINGS.moveLeft.join(', '),
    moveRight: DEFAULT_KEYBINDINGS.moveRight.join(', '),
    crouch: DEFAULT_KEYBINDINGS.crouch.join(', '),
    drop: DEFAULT_KEYBINDINGS.drop.join(', '),
    interactPrimary: DEFAULT_KEYBINDINGS.interactPrimary.join(', '),
    interactE: DEFAULT_KEYBINDINGS.interactE.join(', '),
    interactF: DEFAULT_KEYBINDINGS.interactF.join(', '),
    hide: DEFAULT_KEYBINDINGS.hide.join(', '),
    exitHideExtra: DEFAULT_KEYBINDINGS.exitHideExtra.join(', '),
  }));
  const [prompts, setPrompts] = useState<HudPromptConfig>({ ...DEFAULT_HUD_PROMPTS });

  // Tools (Cheats & Flashlight builder) state
  const [toolsName, setToolsName] = useState('Custom Tools');
  const [cheats, setCheats] = useState<CheatsConfig>({ ...activeCheats });
  const [flashlight, setFlashlight] = useState<FlashlightConfig>({ ...activeFlashlight });

  // Custom UI / Overlay builder state
  const [uiModName, setUiModName] = useState('Custom HUD');
  const [overlaysDraft, setOverlaysDraft] = useState<CustomOverlayElement[]>(() =>
    activeOverlays.map((o) => ({ ...o })),
  );
  const [ovType, setOvType] = useState<CustomOverlayType>('badge');
  const [ovText, setOvText] = useState('{state} · {dist}m');
  const [ovBind, setOvBind] = useState<'' | CustomOverlayBind>('');
  const [ovAnchor, setOvAnchor] = useState<CustomOverlayAnchor>('top-center');
  const [ovOffsetX, setOvOffsetX] = useState<number>(0);
  const [ovOffsetY, setOvOffsetY] = useState<number>(16);
  const [ovColor, setOvColor] = useState('#f5e1b5');
  const [ovBg, setOvBg] = useState('rgba(13,16,23,0.78)');
  const [ovBorder, setOvBorder] = useState('rgba(217,179,120,0.45)');
  const [ovSize, setOvSize] = useState<number>(12);
  const [ovWidth, setOvWidth] = useState<number>(132);
  const [ovHeight, setOvHeight] = useState<number>(132);
  const [ovOpacity, setOvOpacity] = useState<number>(0.95);
  const [ovAction, setOvAction] = useState<CustomOverlayAction>('pingNoise');
  const [ovCrosshair, setOvCrosshair] = useState<NonNullable<CustomOverlayElement['crosshairShape']>>('brackets');
  const [ovVisibleWhen, setOvVisibleWhen] = useState<NonNullable<CustomOverlayElement['visibleWhen']>>('always');
  const [ovImageUrl, setOvImageUrl] = useState('');

  // JSON tab state
  const [jsonText, setJsonText] = useState<string>(JSON_TEMPLATES.ai);
  const [jsonStatus, setJsonStatus] = useState<string | null>(null);

  useEffect(() => {
    setFogMode(activeLighting.fogMode ?? 'exp2');
    setFogColor(activeLighting.fogColor);
    setFogDensity(activeLighting.fogDensity);
    setFogNear(activeLighting.fogNear ?? 4);
    setFogFar(activeLighting.fogFar ?? 28);
    setBgColor(activeLighting.backgroundColor);
    setExposure(activeLighting.toneMappingExposure);
    setHemiSky(activeLighting.hemiSkyColor);
    setHemiGround(activeLighting.hemiGroundColor);
    setHemiIntensity(activeLighting.hemiIntensity);
    setKeyColor(activeLighting.keyLight.color);
    setKeyIntensity(activeLighting.keyLight.intensity);
    setRimColor(activeLighting.rimLight.color);
    setRimIntensity(activeLighting.rimLight.intensity);
  }, [activeLighting]);

  useEffect(() => {
    setPostFx(activePostFx);
  }, [activePostFx]);

  useEffect(() => {
    setCheats({ ...activeCheats });
  }, [activeCheats]);

  useEffect(() => {
    setFlashlight({ ...activeFlashlight });
  }, [activeFlashlight]);

  useEffect(() => {
    setOverlaysDraft(activeOverlays.map((o) => ({ ...o })));
  }, [activeOverlays]);

  const enabledSet = useMemo(() => new Set(enabledIds), [enabledIds]);

  const filteredCustom = useMemo(() => {
    const q = modSearch.trim().toLowerCase();
    return customPacks.filter((p) => {
      if (packFilter !== 'All' && p.category !== packFilter && packFilter !== 'Custom') return false;
      if (packFilter === 'Custom' && p.category !== 'Custom') return false;
      if (!q) return true;
      return `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q);
    });
  }, [customPacks, modSearch, packFilter]);

  const filteredBuiltIn = useMemo(() => {
    if (packFilter === 'Custom') return [];
    const q = modSearch.trim().toLowerCase();
    return builtInPacks.filter((p) => {
      if (packFilter !== 'All' && p.category !== packFilter) return false;
      if (!q) return true;
      return `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q);
    });
  }, [builtInPacks, modSearch, packFilter]);

  if (!open) return null;

  const buildLightingPayload = (overrides?: Partial<LightingConfig>): ModConfigOverrides['lighting'] => ({
    backgroundColor: overrides?.backgroundColor ?? bgColor,
    fogMode: overrides?.fogMode ?? fogMode,
    fogColor: overrides?.fogColor ?? fogColor,
    fogDensity: overrides?.fogDensity ?? fogDensity,
    fogNear: overrides?.fogNear ?? fogNear,
    fogFar: overrides?.fogFar ?? fogFar,
    toneMappingExposure: overrides?.toneMappingExposure ?? exposure,
    hemiSkyColor: overrides?.hemiSkyColor ?? hemiSky,
    hemiGroundColor: overrides?.hemiGroundColor ?? hemiGround,
    hemiIntensity: overrides?.hemiIntensity ?? hemiIntensity,
    keyLight: {
      color: overrides?.keyLight?.color ?? keyColor,
      intensity: overrides?.keyLight?.intensity ?? keyIntensity,
    },
    rimLight: {
      color: overrides?.rimLight?.color ?? rimColor,
      intensity: overrides?.rimLight?.intensity ?? rimIntensity,
    },
  });

  const liveUpdateLighting = (patch: Partial<LightingConfig>) => {
    if (patch.fogMode !== undefined) setFogMode(patch.fogMode);
    if (patch.fogColor !== undefined) setFogColor(patch.fogColor);
    if (patch.fogDensity !== undefined) setFogDensity(patch.fogDensity);
    if (patch.fogNear !== undefined) setFogNear(patch.fogNear);
    if (patch.fogFar !== undefined) setFogFar(patch.fogFar);
    if (patch.backgroundColor !== undefined) setBgColor(patch.backgroundColor);
    if (patch.toneMappingExposure !== undefined) setExposure(patch.toneMappingExposure);
    if (patch.hemiSkyColor !== undefined) setHemiSky(patch.hemiSkyColor);
    if (patch.hemiGroundColor !== undefined) setHemiGround(patch.hemiGroundColor);
    if (patch.hemiIntensity !== undefined) setHemiIntensity(patch.hemiIntensity);
    if (patch.keyLight?.color !== undefined) setKeyColor(patch.keyLight.color);
    if (patch.keyLight?.intensity !== undefined) setKeyIntensity(patch.keyLight.intensity);
    if (patch.rimLight?.color !== undefined) setRimColor(patch.rimLight.color);
    if (patch.rimLight?.intensity !== undefined) setRimIntensity(patch.rimLight.intensity);
    onPreviewLighting?.(buildLightingPayload(patch));
  };

  const applyVisualPreset = (presetId: string) => {
    const vp = VISUAL_PRESETS.find((v) => v.id === presetId);
    if (!vp?.lighting) return;
    const l = vp.lighting;
    setVisualName(vp.name);
    setFogMode(l.fogMode ?? 'exp2');
    setFogColor(l.fogColor ?? DEFAULT_LIGHTING_CONFIG.fogColor);
    setFogDensity(l.fogDensity ?? DEFAULT_LIGHTING_CONFIG.fogDensity);
    setFogNear(l.fogNear ?? DEFAULT_LIGHTING_CONFIG.fogNear);
    setFogFar(l.fogFar ?? DEFAULT_LIGHTING_CONFIG.fogFar);
    setBgColor(l.backgroundColor ?? DEFAULT_LIGHTING_CONFIG.backgroundColor);
    setExposure(l.toneMappingExposure ?? DEFAULT_LIGHTING_CONFIG.toneMappingExposure);
    setHemiSky(l.hemiSkyColor ?? DEFAULT_LIGHTING_CONFIG.hemiSkyColor);
    setHemiGround(l.hemiGroundColor ?? DEFAULT_LIGHTING_CONFIG.hemiGroundColor);
    setHemiIntensity(l.hemiIntensity ?? DEFAULT_LIGHTING_CONFIG.hemiIntensity);
    setKeyColor(l.keyLight?.color ?? DEFAULT_LIGHTING_CONFIG.keyLight.color);
    setKeyIntensity(l.keyLight?.intensity ?? DEFAULT_LIGHTING_CONFIG.keyLight.intensity);
    setRimColor(l.rimLight?.color ?? DEFAULT_LIGHTING_CONFIG.rimLight.color);
    setRimIntensity(l.rimLight?.intensity ?? DEFAULT_LIGHTING_CONFIG.rimLight.intensity);
    onPreviewLighting?.(l);
  };

  const liveUpdatePostFx = (patch: Partial<PostFxConfig>) => {
    const next: PostFxConfig = { ...postFx, ...patch };
    setPostFx(next);
    onPreviewPostFx?.(next);
  };

  const applyPostFxPreset = (presetId: string) => {
    const found = POST_FX_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setPostFx({ ...found.postFx });
    onPreviewPostFx?.({ ...found.postFx });
  };

  const handleSaveVisualMod = () => {
    const cleanName = visualName.trim() || 'Custom Atmosphere';
    const slug = `vis-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36)}`;
    onAddCustomPack(
      {
        id: slug,
        name: cleanName,
        description: `Fog: ${fogMode === 'none' ? 'Off' : fogMode === 'linear' ? `Linear ${fogNear}-${fogFar}m` : `Exp2 ${fogDensity.toFixed(3)}`} · Exp ${exposure.toFixed(2)}${postFx.scanlines ? ' · Scanlines' : ''}`,
        category: 'Visuals',
        config: { lighting: buildLightingPayload(), postFx },
      },
      true,
    );
    setTab('mods');
  };

  const handleSaveWorldMod = () => {
    const cleanName = worldName.trim() || 'Custom World Rules';
    const slug = `world-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36)}`;
    onAddCustomPack(
      {
        id: slug,
        name: cleanName,
        description: `Walk ${walkSpeed.toFixed(1)} · FOV ${playerFov}° · AI Chase ${aiChaseSpd.toFixed(2)} · Sight ${aiSightStand}m`,
        category: 'Gameplay',
        config: {
          constants: {
            WALK_SPEED: walkSpeed,
            CROUCH_SPEED: crouchSpeed,
            BACKWARD_SPEED_SCALE: backSpeedScale,
            GRAVITY: gravity,
            STUN_MIN_HEIGHT: stunMinHeight,
            STAND_EYE_HEIGHT: standEyeH,
            CROUCH_EYE_HEIGHT: crouchEyeH,
            FOV: playerFov,
            MOUSE_SENS: lookSens,
          },
          spawn: {
            posX: spawnPosX,
            feetY: spawnFeetY,
            posZ: spawnPosZ,
            yaw: spawnYaw,
          },
          ai: {
            patrolSpeed: aiPatrolSpd,
            searchSpeed: aiSearchSpd,
            chaseSpeed: aiChaseSpd,
            sightRangeStand: aiSightStand,
            sightRangeCrouch: aiSightCrouch,
            senseRangeStand: aiSenseStand,
            hearingMultiplier: aiHearingMult,
            canAttackDistance: aiAttackDist,
            searchDuration: aiSearchDur,
            loseSightGrace: aiLoseGrace,
            doorOpenRange: aiDoorRange,
            autoOpenDoors: aiAutoDoors,
            showFovCone: aiShowFov,
          },
          renderer: {
            shadowsEnabled: shadowsOn,
            pickupGlowEnabled: glowOn,
          },
        },
      },
      true,
    );
    setTab('mods');
  };

  const handleSaveControlsMod = () => {
    const cleanName = controlsName.trim() || 'Custom Controls';
    const slug = `ctrl-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36)}`;
    const parsedKeys: Partial<KeybindingsConfig> = {};
    (Object.keys(DEFAULT_KEYBINDINGS) as Array<keyof KeybindingsConfig>).forEach((k) => {
      const tokens = keybindings[k]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (tokens.length > 0) {
        parsedKeys[k] = tokens;
      }
    });
    onAddCustomPack(
      {
        id: slug,
        name: cleanName,
        description: 'Custom keybindings & HUD prompt text.',
        category: 'Gameplay',
        config: {
          keybindings: parsedKeys,
          hudPrompts: { ...prompts },
        },
      },
      true,
    );
    setTab('mods');
  };

  const liveUpdateCheat = <K extends keyof CheatsConfig>(key: K, val: CheatsConfig[K]) => {
    setCheats((prev) => ({ ...prev, [key]: val }));
    onPreviewCheats?.({ [key]: val });
  };

  const liveUpdateFlashlight = <K extends keyof FlashlightConfig>(
    key: K,
    val: FlashlightConfig[K],
  ) => {
    setFlashlight((prev) => ({ ...prev, [key]: val }));
    onPreviewFlashlight?.({ [key]: val });
  };

  const handleSaveToolsMod = () => {
    const cleanName = toolsName.trim() || 'Custom Tools';
    const slug = `tools-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36)}`;
    onAddCustomPack(
      {
        id: slug,
        name: cleanName,
        description: `${flashlight.enabled ? `Flashlight (${flashlight.keyCode})` : 'No light'} · Speed ×${cheats.speedHack.toFixed(1)}${cheats.godMode ? ' · God' : ''}${cheats.noclip ? ' · Noclip' : ''}${cheats.aiEsp ? ' · ESP' : ''}`,
        category: 'Custom',
        config: {
          cheats: { ...cheats },
          flashlight: { ...flashlight },
        },
      },
      true,
    );
    setTab('mods');
  };

  const handleAddOverlayElement = () => {
    const newEl: CustomOverlayElement = {
      id: `ov-${ovType}-${Date.now().toString(36).slice(-5)}`,
      type: ovType,
      anchor: ovAnchor,
      offsetX: ovOffsetX,
      offsetY: ovOffsetY,
      color: ovColor,
      opacity: ovOpacity,
      visibleWhen: ovVisibleWhen,
      ...(ovType === 'text' || ovType === 'badge' || ovType === 'bar' || ovType === 'box' || ovType === 'button'
        ? { text: ovText, fontSize: ovSize, background: ovBg, borderColor: ovBorder }
        : {}),
      ...(ovBind ? { bind: ovBind } : {}),
      ...(ovType === 'radar' || ovType === 'bar' || ovType === 'box' || ovType === 'image' || ovType === 'crosshair'
        ? { width: ovWidth, height: ovHeight }
        : {}),
      ...(ovType === 'radar' ? { background: ovBg, borderColor: ovBorder } : {}),
      ...(ovType === 'crosshair' ? { crosshairShape: ovCrosshair } : {}),
      ...(ovType === 'button' ? { action: ovAction } : {}),
      ...(ovType === 'image' && ovImageUrl.trim() ? { imageUrl: ovImageUrl.trim() } : {}),
    };
    const next = [...overlaysDraft, newEl];
    setOverlaysDraft(next);
    onPreviewOverlays?.(next);
  };

  const handleRemoveOverlayElement = (id: string) => {
    const next = overlaysDraft.filter((o) => o.id !== id);
    setOverlaysDraft(next);
    onPreviewOverlays?.(next);
  };

  const handleSaveUiMod = () => {
    if (overlaysDraft.length === 0) return;
    const cleanName = uiModName.trim() || 'Custom HUD';
    const slug = `ui-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36)}`;
    onAddCustomPack(
      {
        id: slug,
        name: cleanName,
        description: `${overlaysDraft.length} custom HUD overlay element(s).`,
        category: 'Custom',
        config: {
          overlays: overlaysDraft.map((o) => ({ ...o })),
        },
      },
      true,
    );
    setTab('mods');
  };

  const applyPresetSelection = (nextPreset: EnemyAIPresetId) => {
    setPreset(nextPreset);
    const p = AI_PRESETS[nextPreset];
    setSelectedTraits(extractPresetFlags(nextPreset));
    setPresetExtras(extractPresetExtras(nextPreset));
    setSpeedMult(p.traits.speedMultiplier ?? 1.0);
    setSightMult(p.traits.sightMultiplier ?? 1.0);
    setHearingMult(p.traits.hearingMultiplier ?? 1.0);
    setSenseRadius(p.traits.senseRadius ?? 2.2);
    setTerritorialRadius(p.traits.territorialRadius ?? 8.0);
    setScale(p.traits.scale ?? 1.0);
    setOpacity(p.traits.opacity ?? 1.0);
    setBodyColor(p.traits.bodyColor ?? 0xc2b9ac);
    setEyeColor(p.traits.eyeColor);
    setFovColor(p.traits.fovColor);
    setShowFov(!p.traits.blind && !p.traits.hideFov);
  };

  const toggleTrait = (key: EnemyTraitFlagKey) => {
    setSelectedTraits((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleEditCustomPack = (pack: ModPackDescriptor) => {
    const bp = pack.replaceAI ?? pack.extraAIs?.[0];
    if (bp) {
      setEditingId(pack.id);
      setName(pack.name);
      setMode(pack.replaceAI ? 'replace' : 'extra');
      const nextPreset = bp.preset ?? 'stalker';
      setPreset(nextPreset);
      const merged = { ...AI_PRESETS[nextPreset].traits, ...(bp.traits ?? {}) };
      const flags: Partial<Record<EnemyTraitFlagKey, boolean>> = {};
      for (let i = 0; i < AI_TRAIT_META.length; i++) {
        const k = AI_TRAIT_META[i].key;
        if (merged[k]) flags[k] = true;
      }
      setSelectedTraits(flags);
      setPresetExtras(extractPresetExtras(nextPreset));
      setSpeedMult(merged.speedMultiplier ?? 1.0);
      setSightMult(merged.sightMultiplier ?? 1.0);
      setHearingMult(merged.hearingMultiplier ?? 1.0);
      setSenseRadius(merged.senseRadius ?? 2.2);
      setTerritorialRadius(merged.territorialRadius ?? 8.0);
      setScale(merged.scale ?? 1.0);
      setOpacity(merged.opacity ?? 1.0);
      setBodyColor(merged.bodyColor ?? 0xc2b9ac);
      setEyeColor(merged.eyeColor);
      setFovColor(merged.fovColor);
      setSpawnX(bp.spawn?.x ?? 4.8);
      setSpawnZ(bp.spawn?.z ?? -1.4);
      setShowFov(bp.showFovCone ?? (!merged.blind && !merged.hideFov));
      setTab('create');
      return;
    }
    setJsonText(JSON.stringify(pack, null, 2));
    setJsonStatus(`Editing "${pack.name}" in JSON.`);
    setTab('json');
  };

  const handleDuplicatePack = (pack: ModPackDescriptor) => {
    const copyId = `${pack.id}-copy-${Date.now().toString(36).slice(-4)}`;
    onAddCustomPack({ ...pack, id: copyId, name: `${pack.name} (Copy)` }, false);
  };

  const handleCreateAI = () => {
    const cleanName = name.trim() || 'Custom AI';
    const slug =
      editingId ??
      `custom-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`;
    const basePresetTraits = AI_PRESETS[preset].traits;
    const flagOverrides: Partial<Record<EnemyTraitFlagKey, boolean>> = {};
    for (let i = 0; i < AI_TRAIT_META.length; i++) {
      const k = AI_TRAIT_META[i].key;
      if (selectedTraits[k]) {
        flagOverrides[k] = true;
      } else if (basePresetTraits[k]) {
        flagOverrides[k] = false;
      }
    }
    const traits: EnemyTraits = {
      ...presetExtras,
      ...flagOverrides,
      speedMultiplier: speedMult,
      ...(sightMult !== 1 || basePresetTraits.sightMultiplier !== undefined ? { sightMultiplier: sightMult } : {}),
      ...(hearingMult !== 1 || basePresetTraits.hearingMultiplier !== undefined ? { hearingMultiplier: hearingMult } : {}),
      ...(selectedTraits.bloodhound
        ? { senseRadius }
        : basePresetTraits.senseRadius !== undefined
          ? { senseRadius: 0 }
          : {}),
      ...(selectedTraits.territorial ? { territorialRadius } : {}),
      ...(scale !== 1 || basePresetTraits.scale !== undefined ? { scale } : {}),
      ...(opacity < 0.99 || basePresetTraits.opacity !== undefined ? { opacity } : {}),
      bodyColor,
      ...(eyeColor !== undefined ? { eyeColor } : {}),
      ...(fovColor !== undefined ? { fovColor } : {}),
    };
    const blueprint = {
      id: slug,
      name: cleanName,
      preset,
      traits,
      showFovCone: showFov && !selectedTraits.blind && !selectedTraits.hideFov,
      replaceDefault: mode === 'replace',
      spawn: { x: spawnX, z: spawnZ },
    };
    const activeLabels = AI_TRAIT_META.filter((m) => selectedTraits[m.key]).map((m) => m.label);
    const pack: ModPackDescriptor = {
      id: slug,
      name: cleanName,
      description: `${mode === 'replace' ? 'Replaces AI' : 'Extra AI'} · ${activeLabels.slice(0, 5).join(', ') || 'Default traits'}${activeLabels.length > 5 ? ` +${activeLabels.length - 5}` : ''}`,
      category: 'Custom',
      ...(mode === 'replace' ? { replaceAI: blueprint } : { extraAIs: [blueprint] }),
    };
    onAddCustomPack(pack, true);
    setEditingId(null);
    setTab('mods');
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
      if (list.length === 0) {
        setJsonStatus('JSON array is empty.');
        return;
      }
      const validated: ModPackDescriptor[] = [];
      for (let i = 0; i < list.length; i++) {
        const res = validateModPack(list[i]);
        if (!res.ok) {
          const prefix = list.length > 1 ? `Item ${i}: ` : '';
          setJsonStatus(`Invalid mod JSON — ${prefix}${res.error}`);
          return;
        }
        validated.push(res.pack);
      }
      for (let i = 0; i < validated.length; i++) {
        onAddCustomPack(validated[i], true);
      }
      setJsonStatus(`Loaded ${validated.length} mod(s).`);
    } catch {
      setJsonStatus('Invalid JSON syntax.');
    }
  };

  const handleExportJson = () => {
    setJsonText(JSON.stringify(customPacks, null, 2));
    setJsonStatus(`Exported ${customPacks.length} custom mod(s).`);
  };

  const handleDownloadJson = () => {
    try {
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'stealth-mods.json';
      a.click();
      URL.revokeObjectURL(url);
      setJsonStatus('Downloaded stealth-mods.json.');
    } catch {
      setJsonStatus('Download failed in this browser context.');
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setJsonStatus('Copied JSON to clipboard.');
    } catch {
      setJsonStatus('Clipboard unavailable — select and copy manually.');
    }
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setJsonText(text);
      setJsonStatus(`Loaded "${file.name}". Click Import JSON to activate.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const renderPackRow = (pack: ModPackDescriptor, isCustom: boolean) => {
    const isOn = enabledSet.has(pack.id);
    return (
      <div
        key={pack.id}
        className={`flex items-start justify-between gap-2 border px-2.5 py-2 transition-colors ${
          isOn
            ? 'border-[#d9b378]/70 bg-[#1a1f2b]/95 text-slate-100'
            : 'border-white/10 bg-[#0d1017]/65 text-slate-300'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-fell-sc truncate text-sm tracking-wide">{pack.name}</span>
            <span className="shrink-0 border border-white/15 px-1 text-[10px] tracking-wide text-slate-400">
              {pack.category}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{pack.description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleMod(pack.id)}
            className={`font-fell-sc cursor-pointer border px-2 py-1 text-[11px] tracking-wider ${
              isOn
                ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                : 'border-white/20 text-slate-400 hover:border-white/40 hover:text-slate-200'
            }`}
          >
            {isOn ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => handleDuplicatePack(pack)}
            title="Duplicate as custom mod"
            className="cursor-pointer border border-white/15 px-1.5 py-1 text-[10px] text-slate-400 hover:border-white/40 hover:text-slate-200"
          >
            ⧉
          </button>
          {isCustom && (
            <>
              <button
                type="button"
                onClick={() => handleEditCustomPack(pack)}
                title="Edit custom mod"
                className="cursor-pointer border border-white/15 px-1.5 py-1 text-[10px] text-slate-400 hover:border-[#d9b378]/60 hover:text-[#f0d8b2]"
              >
                ✎
              </button>
              <button
                type="button"
                onClick={() => onRemoveCustomPack(pack.id)}
                title="Remove custom mod"
                className="cursor-pointer border border-white/15 px-1.5 py-1 text-[11px] text-slate-400 hover:border-red-400/60 hover:text-red-300"
              >
                ×
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const tQuery = traitSearch.trim().toLowerCase();
  const activeTraitCount = AI_TRAIT_META.filter((m) => selectedTraits[m.key]).length;

  return (
    <aside
      aria-label="In-Game Mod Loader"
      className="fixed top-[min(2.4vh,2vw)] left-[min(2.4vh,2vw)] z-40 flex max-h-[89vh] w-[min(94vw,460px)] flex-col border border-white/25 bg-[#0d1017]/93 text-slate-100 shadow-2xl backdrop-blur-sm"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-white/15 px-3 py-2">
        <div>
          <h2 className="font-fell-sc text-base tracking-wider text-slate-100">Mod Loader [M]</h2>
          <p className="text-[10px] text-slate-400">
            {enabledIds.length === 0 ? 'Vanilla (1:1 defaults)' : `${enabledIds.length} active mod(s)`} · {AI_TRAIT_META.length} traits
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="font-fell-sc cursor-pointer border border-white/20 px-2 py-0.5 text-xs text-slate-300 hover:border-white/45 hover:text-white"
        >
          Close
        </button>
      </div>

      <div className="grid grid-cols-4 border-b border-white/15 text-[10px]">
        {(['mods', 'visuals', 'create', 'world', 'controls', 'tools', 'ui', 'json'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`font-fell-sc cursor-pointer py-1.5 tracking-wider transition-colors ${
              tab === t
                ? 'border-b-2 border-[#d9b378] bg-white/5 text-[#f0d8b2]'
                : 'border-b border-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            {t === 'mods'
              ? 'Mods'
              : t === 'visuals'
                ? 'Visuals'
                : t === 'create'
                  ? 'New AI'
                  : t === 'world'
                    ? 'World'
                    : t === 'controls'
                      ? 'Keys'
                      : t === 'tools'
                        ? 'Tools'
                        : t === 'ui'
                          ? 'UI'
                          : 'JSON'}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        {tab === 'mods' && (
          <>
            <div className="space-y-1.5">
              <input
                type="text"
                placeholder="Search mods..."
                value={modSearch}
                onChange={(e) => setModSearch(e.target.value)}
                className="w-full border border-white/15 bg-[#141923] px-2 py-1 text-xs text-white placeholder:text-slate-500 focus:border-[#d9b378] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {PACK_FILTERS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPackFilter(cat)}
                    className={`cursor-pointer border px-1.5 py-0.5 text-[10px] ${
                      packFilter === cat
                        ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                        : 'border-white/10 text-slate-400 hover:border-white/30'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            {filteredCustom.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-fell-sc text-[11px] tracking-wider text-[#f0d8b2]">Custom ({filteredCustom.length})</div>
                {filteredCustom.map((p) => renderPackRow(p, true))}
              </div>
            )}
            {filteredBuiltIn.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-fell-sc text-[11px] tracking-wider text-slate-400">Built-in Packs ({filteredBuiltIn.length})</div>
                {filteredBuiltIn.map((p) => renderPackRow(p, false))}
              </div>
            )}
            {filteredCustom.length === 0 && filteredBuiltIn.length === 0 && (
              <p className="py-4 text-center text-[11px] text-slate-500">No mods match this filter.</p>
            )}
          </>
        )}

        {tab === 'visuals' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-400">
              Changes preview live on the 3D scene. Save them as a toggleable mod pack anytime.
            </p>
            <div className="grid grid-cols-2 gap-1">
              {VISUAL_PRESETS.map((vp) => (
                <button
                  key={vp.id}
                  type="button"
                  title={vp.description}
                  onClick={() => applyVisualPreset(vp.id)}
                  className="cursor-pointer border border-white/15 bg-[#141923]/80 px-2 py-1 text-left text-[11px] text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]"
                >
                  {vp.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Preset Name</span>
                <input
                  type="text"
                  value={visualName}
                  onChange={(e) => setVisualName(e.target.value)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Fog Mode</span>
                <select
                  value={fogMode}
                  onChange={(e) => liveUpdateLighting({ fogMode: e.target.value as FogMode })}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
                >
                  <option value="exp2">Exponential (Exp2)</option>
                  <option value="linear">Linear (Near / Far)</option>
                  <option value="none">None (Clear)</option>
                </select>
              </label>
            </div>

            {fogMode === 'exp2' && (
              <label className="block">
                <span className="text-[10px] text-slate-400">Fog Density {fogDensity.toFixed(3)}</span>
                <input
                  type="range"
                  min={0}
                  max={0.22}
                  step={0.002}
                  value={fogDensity}
                  onChange={(e) => liveUpdateLighting({ fogDensity: parseFloat(e.target.value) })}
                  className="mt-0.5 w-full accent-[#d9b378]"
                />
              </label>
            )}
            {fogMode === 'linear' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Fog Near {fogNear.toFixed(1)}m</span>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    step={0.5}
                    value={fogNear}
                    onChange={(e) => liveUpdateLighting({ fogNear: parseFloat(e.target.value) })}
                    className="mt-0.5 w-full accent-[#d9b378]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Fog Far {fogFar.toFixed(1)}m</span>
                  <input
                    type="range"
                    min={4}
                    max={90}
                    step={1}
                    value={fogFar}
                    onChange={(e) => liveUpdateLighting({ fogFar: parseFloat(e.target.value) })}
                    className="mt-0.5 w-full accent-[#d9b378]"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between border border-white/10 bg-[#141923]/60 px-2 py-1">
                <span className="text-[10px] text-slate-300">Fog Color</span>
                <input
                  type="color"
                  value={numToHexInput(fogColor)}
                  onChange={(e) => liveUpdateLighting({ fogColor: hexInputToNum(e.target.value, fogColor) })}
                  className="h-5 w-7 cursor-pointer border-0 bg-transparent"
                />
              </label>
              <label className="flex items-center justify-between border border-white/10 bg-[#141923]/60 px-2 py-1">
                <span className="text-[10px] text-slate-300">Sky / BG</span>
                <input
                  type="color"
                  value={numToHexInput(bgColor)}
                  onChange={(e) => liveUpdateLighting({ backgroundColor: hexInputToNum(e.target.value, bgColor) })}
                  className="h-5 w-7 cursor-pointer border-0 bg-transparent"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Exposure {exposure.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.25}
                  max={2.4}
                  step={0.05}
                  value={exposure}
                  onChange={(e) => liveUpdateLighting({ toneMappingExposure: parseFloat(e.target.value) })}
                  className="mt-0.5 w-full accent-[#d9b378]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Ambient {hemiIntensity.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.05}
                  value={hemiIntensity}
                  onChange={(e) => liveUpdateLighting({ hemiIntensity: parseFloat(e.target.value) })}
                  className="mt-0.5 w-full accent-[#d9b378]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Key Light {keyIntensity.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={3.5}
                  step={0.05}
                  value={keyIntensity}
                  onChange={(e) =>
                    liveUpdateLighting({
                      keyLight: { color: keyColor, intensity: parseFloat(e.target.value), position: DEFAULT_LIGHTING_CONFIG.keyLight.position },
                    })
                  }
                  className="mt-0.5 w-full accent-[#d9b378]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Rim Light {rimIntensity.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.05}
                  value={rimIntensity}
                  onChange={(e) =>
                    liveUpdateLighting({
                      rimLight: { color: rimColor, intensity: parseFloat(e.target.value), position: DEFAULT_LIGHTING_CONFIG.rimLight.position },
                    })
                  }
                  className="mt-0.5 w-full accent-[#d9b378]"
                />
              </label>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['Sky', hemiSky, (c: number) => liveUpdateLighting({ hemiSkyColor: c })],
                  ['Ground', hemiGround, (c: number) => liveUpdateLighting({ hemiGroundColor: c })],
                  [
                    'Key',
                    keyColor,
                    (c: number) =>
                      liveUpdateLighting({
                        keyLight: { color: c, intensity: keyIntensity, position: DEFAULT_LIGHTING_CONFIG.keyLight.position },
                      }),
                  ],
                  [
                    'Rim',
                    rimColor,
                    (c: number) =>
                      liveUpdateLighting({
                        rimLight: { color: c, intensity: rimIntensity, position: DEFAULT_LIGHTING_CONFIG.rimLight.position },
                      }),
                  ],
                ] as const
              ).map(([label, val, onChange]) => (
                <label key={label} className="flex flex-col items-center gap-0.5 border border-white/10 bg-[#141923]/60 py-1">
                  <span className="text-[9px] text-slate-400">{label}</span>
                  <input
                    type="color"
                    value={numToHexInput(val)}
                    onChange={(e) => onChange(hexInputToNum(e.target.value, val))}
                    className="h-4 w-7 cursor-pointer border-0 bg-transparent"
                  />
                </label>
              ))}
            </div>

            <div className="border-t border-white/10 pt-2">
              <div className="font-fell-sc mb-1 text-[11px] tracking-wider text-[#f0d8b2]">Screen FX (Post-FX)</div>
              <div className="grid grid-cols-2 gap-1">
                {POST_FX_PRESETS.map((pf) => (
                  <button
                    key={pf.id}
                    type="button"
                    title={pf.description}
                    onClick={() => applyPostFxPreset(pf.id)}
                    className="cursor-pointer border border-white/15 bg-[#141923]/80 px-2 py-1 text-left text-[10px] text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]"
                  >
                    {pf.name}
                  </button>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Brightness {postFx.brightness.toFixed(2)}</span>
                  <input type="range" min={0.4} max={2.0} step={0.05} value={postFx.brightness} onChange={(e) => liveUpdatePostFx({ brightness: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Contrast {postFx.contrast.toFixed(2)}</span>
                  <input type="range" min={0.5} max={2.0} step={0.05} value={postFx.contrast} onChange={(e) => liveUpdatePostFx({ contrast: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Saturation {postFx.saturation.toFixed(2)}</span>
                  <input type="range" min={0} max={2.5} step={0.05} value={postFx.saturation} onChange={(e) => liveUpdatePostFx({ saturation: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Hue {postFx.hueRotate}°</span>
                  <input type="range" min={-180} max={180} step={2} value={postFx.hueRotate} onChange={(e) => liveUpdatePostFx({ hueRotate: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Sepia {Math.round(postFx.sepia * 100)}%</span>
                  <input type="range" min={0} max={1} step={0.02} value={postFx.sepia} onChange={(e) => liveUpdatePostFx({ sepia: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Grayscale {Math.round(postFx.grayscale * 100)}%</span>
                  <input type="range" min={0} max={1} step={0.02} value={postFx.grayscale} onChange={(e) => liveUpdatePostFx({ grayscale: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Vignette {Math.round(postFx.vignetteOpacity * 100)}%</span>
                  <input type="range" min={0} max={0.95} step={0.02} value={postFx.vignetteOpacity} onChange={(e) => liveUpdatePostFx({ vignetteOpacity: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Film Grain {Math.round(postFx.filmGrain * 100)}%</span>
                  <input type="range" min={0} max={0.6} step={0.02} value={postFx.filmGrain} onChange={(e) => liveUpdatePostFx({ filmGrain: parseFloat(e.target.value) })} className="mt-0.5 w-full accent-[#d9b378]" />
                </label>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                  <input type="checkbox" checked={postFx.scanlines} onChange={(e) => liveUpdatePostFx({ scanlines: e.target.checked })} className="accent-[#d9b378]" />
                  Scanlines
                </label>
                <label className="flex items-center gap-1 text-[10px] text-slate-300">
                  Tint
                  <input
                    type="color"
                    value={numToHexInput(postFx.tintColor)}
                    onChange={(e) => liveUpdatePostFx({ tintColor: hexInputToNum(e.target.value, postFx.tintColor) })}
                    className="h-4 w-6 cursor-pointer border-0 bg-transparent"
                  />
                </label>
                <label className="flex flex-1 items-center gap-1 text-[10px] text-slate-400">
                  <span>{Math.round(postFx.tintOpacity * 100)}%</span>
                  <input type="range" min={0} max={0.5} step={0.02} value={postFx.tintOpacity} onChange={(e) => liveUpdatePostFx({ tintOpacity: parseFloat(e.target.value) })} className="w-full accent-[#d9b378]" />
                </label>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSaveVisualMod}
                className="font-fell-sc flex-1 cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-xs tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
              >
                Save Visuals + FX Mod
              </button>
              <button
                type="button"
                onClick={() => {
                  applyVisualPreset('vanilla');
                  applyPostFxPreset('vanilla');
                }}
                className="font-fell-sc cursor-pointer border border-white/20 px-3 py-1.5 text-xs tracking-wider text-slate-300 hover:border-white/45"
              >
                Reset
              </button>
            </div>
          </div>
        )}

        {tab === 'create' && (
          <div className="space-y-2.5">
            {editingId && (
              <div className="flex items-center justify-between border border-[#d9b378]/50 bg-[#d9b378]/10 px-2 py-1 text-[10px] text-[#f0d8b2]">
                <span>Editing existing custom AI</span>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="cursor-pointer underline hover:text-white"
                >
                  Save as New
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">AI Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Mode</span>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'replace' | 'extra')}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
                >
                  <option value="extra">Spawn Extra AI</option>
                  <option value="replace">Replace Default</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-[10px] text-slate-400">Starting Preset ({Object.keys(AI_PRESETS).length})</span>
              <select
                value={preset}
                onChange={(e) => applyPresetSelection(e.target.value as EnemyAIPresetId)}
                className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
              >
                {(Object.keys(AI_PRESETS) as EnemyAIPresetId[]).map((id) => (
                  <option key={id} value={id}>
                    {AI_PRESETS[id].name} — {AI_PRESETS[id].description}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Speed ×{speedMult.toFixed(2)}</span>
                <input type="range" min={0.3} max={2.8} step={0.05} value={speedMult} onChange={(e) => setSpeedMult(parseFloat(e.target.value))} className="mt-1 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Sight ×{sightMult.toFixed(2)}</span>
                <input type="range" min={0.2} max={2.5} step={0.05} value={sightMult} onChange={(e) => setSightMult(parseFloat(e.target.value))} className="mt-1 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Hearing ×{hearingMult.toFixed(2)}</span>
                <input type="range" min={0} max={3.0} step={0.1} value={hearingMult} onChange={(e) => setHearingMult(parseFloat(e.target.value))} className="mt-1 w-full accent-[#d9b378]" />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Scale ×{scale.toFixed(2)}</span>
                <input type="range" min={0.5} max={1.7} step={0.05} value={scale} onChange={(e) => setScale(parseFloat(e.target.value))} className="mt-1 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Opacity {Math.round(opacity * 100)}%</span>
                <input type="range" min={0.15} max={1.0} step={0.05} value={opacity} onChange={(e) => setOpacity(parseFloat(e.target.value))} className="mt-1 w-full accent-[#d9b378]" />
              </label>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-400">Spawn X</span>
                <input type="number" step={0.5} value={spawnX} onChange={(e) => setSpawnX(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Spawn Z</span>
                <input type="number" step={0.5} value={spawnZ} onChange={(e) => setSpawnZ(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Sense m</span>
                <input type="number" step={0.5} min={0} max={15} value={senseRadius} onChange={(e) => setSenseRadius(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Turf m</span>
                <input type="number" step={1} min={2} max={25} value={territorialRadius} onChange={(e) => setTerritorialRadius(parseFloat(e.target.value) || 8)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {COLOR_SWATCHES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    title={s.label}
                    onClick={() => setBodyColor(s.hex)}
                    style={{ backgroundColor: s.css }}
                    className={`h-4 w-4 cursor-pointer border ${bodyColor === s.hex ? 'border-white scale-110' : 'border-white/25'}`}
                  />
                ))}
                <input
                  type="color"
                  title="Custom body color"
                  value={numToHexInput(bodyColor)}
                  onChange={(e) => setBodyColor(hexInputToNum(e.target.value, bodyColor))}
                  className="ml-1 h-4 w-6 cursor-pointer border-0 bg-transparent"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-[10px] text-slate-400">
                  Eyes
                  <input type="color" value={numToHexInput(eyeColor ?? 0xffffff)} onChange={(e) => setEyeColor(hexInputToNum(e.target.value, 0xffffff))} className="h-4 w-5 cursor-pointer border-0 bg-transparent" />
                </label>
                <label className="flex items-center gap-1 text-[10px] text-slate-400">
                  FOV
                  <input type="color" value={numToHexInput(fovColor ?? 0xf0e6c8)} onChange={(e) => setFovColor(hexInputToNum(e.target.value, 0xf0e6c8))} className="h-4 w-5 cursor-pointer border-0 bg-transparent" />
                </label>
                <label className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-300">
                  <input type="checkbox" checked={showFov} onChange={(e) => setShowFov(e.target.checked)} className="accent-[#d9b378]" />
                  Show
                </label>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder={`Filter ${AI_TRAIT_META.length} traits (${activeTraitCount} active)...`}
                value={traitSearch}
                onChange={(e) => setTraitSearch(e.target.value)}
                className="flex-1 border border-white/15 bg-[#141923] px-2 py-1 text-[11px] text-white placeholder:text-slate-500 focus:border-[#d9b378] focus:outline-none"
              />
              {activeTraitCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedTraits({})}
                  className="cursor-pointer border border-white/15 px-2 py-1 text-[10px] text-slate-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {CATEGORIES.map((cat) => {
              const items = AI_TRAIT_META.filter(
                (t) =>
                  t.category === cat &&
                  (!tQuery || `${t.label} ${t.description} ${t.key}`.toLowerCase().includes(tQuery)),
              );
              if (items.length === 0) return null;
              return (
                <div key={cat}>
                  <div className="font-fell-sc mb-1 text-[11px] tracking-wider text-slate-400">{cat}</div>
                  <div className="grid grid-cols-2 gap-1">
                    {items.map((trait) => {
                      const active = Boolean(selectedTraits[trait.key]);
                      return (
                        <button
                          key={trait.key}
                          type="button"
                          title={trait.description}
                          onClick={() => toggleTrait(trait.key)}
                          className={`cursor-pointer border px-2 py-1 text-left text-[11px] transition-colors ${
                            active
                              ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                              : 'border-white/10 bg-[#141923]/60 text-slate-400 hover:border-white/30 hover:text-slate-200'
                          }`}
                        >
                          {active ? '✓ ' : ''}
                          {trait.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleCreateAI}
              className="font-fell-sc w-full cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-sm tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
            >
              {editingId ? 'Save Changes & Reload' : 'Create & Load AI'}
            </button>
          </div>
        )}

        {tab === 'world' && (
          <div className="space-y-2.5">
            <div className="border border-[#d9b378]/35 bg-[#141923]/75 p-2">
              <div className="font-fell-sc mb-1.5 text-[11px] tracking-wider text-[#f0d8b2]">Live AI Director</div>
              <div className="grid grid-cols-3 gap-1">
                <button type="button" onClick={() => onPingNoise?.()} className="cursor-pointer border border-white/15 bg-[#0d1017]/80 px-1.5 py-1 text-[10px] text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]">
                  Ping Noise
                </button>
                <button type="button" onClick={() => onForceAiState?.('patrol')} className="cursor-pointer border border-white/15 bg-[#0d1017]/80 px-1.5 py-1 text-[10px] text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]">
                  Force Patrol
                </button>
                <button type="button" onClick={() => onForceAiState?.('search')} className="cursor-pointer border border-white/15 bg-[#0d1017]/80 px-1.5 py-1 text-[10px] text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]">
                  Force Search
                </button>
                <button type="button" onClick={() => onForceAiState?.('chase')} className="cursor-pointer border border-white/15 bg-[#0d1017]/80 px-1.5 py-1 text-[10px] text-red-200 hover:border-red-400">
                  Force Chase
                </button>
                <button type="button" onClick={() => onResetAIs?.()} className="col-span-2 cursor-pointer border border-white/15 bg-[#0d1017]/80 px-1.5 py-1 text-[10px] text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]">
                  Reset All AIs to Spawn
                </button>
              </div>
            </div>

            <label className="block">
              <span className="text-[10px] text-slate-400">Mod Pack Name</span>
              <input
                type="text"
                value={worldName}
                onChange={(e) => setWorldName(e.target.value)}
                className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
              />
            </label>
            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-slate-400">Player & Physics</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Walk Speed {walkSpeed.toFixed(2)}</span>
                <input type="range" min={0.8} max={6.5} step={0.1} value={walkSpeed} onChange={(e) => setWalkSpeed(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Crouch Speed {crouchSpeed.toFixed(2)}</span>
                <input type="range" min={0.4} max={4.5} step={0.05} value={crouchSpeed} onChange={(e) => setCrouchSpeed(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Backward ×{backSpeedScale.toFixed(2)}</span>
                <input type="range" min={0.3} max={1.2} step={0.02} value={backSpeedScale} onChange={(e) => setBackSpeedScale(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Gravity {gravity.toFixed(1)}</span>
                <input type="range" min={4} max={35} step={0.4} value={gravity} onChange={(e) => setGravity(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Stand Eye {standEyeH.toFixed(2)}m</span>
                <input type="range" min={0.9} max={2.1} step={0.02} value={standEyeH} onChange={(e) => setStandEyeH(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Crouch Eye {crouchEyeH.toFixed(2)}m</span>
                <input type="range" min={0.3} max={1.2} step={0.02} value={crouchEyeH} onChange={(e) => setCrouchEyeH(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Stun Drop {stunMinHeight.toFixed(2)}m</span>
                <input type="range" min={0.5} max={8.0} step={0.1} value={stunMinHeight} onChange={(e) => setStunMinHeight(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Look Sens {(lookSens * 1000).toFixed(1)}</span>
                <input type="range" min={0.0005} max={0.006} step={0.0001} value={lookSens} onChange={(e) => setLookSens(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block col-span-2">
                <span className="text-[10px] text-slate-400">Camera FOV {playerFov}° (live)</span>
                <input
                  type="range"
                  min={40}
                  max={115}
                  step={1}
                  value={playerFov}
                  onChange={(e) => {
                    const next = parseFloat(e.target.value);
                    setPlayerFov(next);
                    onPreviewFov?.(next);
                  }}
                  className="mt-0.5 w-full accent-[#d9b378]"
                />
              </label>
            </div>

            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-slate-400">Player Spawn</div>
            <div className="grid grid-cols-4 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-400">X</span>
                <input type="number" step={0.5} value={spawnPosX} onChange={(e) => setSpawnPosX(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Y</span>
                <input type="number" step={0.5} value={spawnFeetY} onChange={(e) => setSpawnFeetY(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Z</span>
                <input type="number" step={0.5} value={spawnPosZ} onChange={(e) => setSpawnPosZ(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Yaw</span>
                <input type="number" step={0.2} value={spawnYaw} onChange={(e) => setSpawnYaw(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white" />
              </label>
            </div>

            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-slate-400">Global AI & Renderer</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Patrol Speed {aiPatrolSpd.toFixed(2)}</span>
                <input type="range" min={0.2} max={3.5} step={0.05} value={aiPatrolSpd} onChange={(e) => setAiPatrolSpd(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Search Speed {aiSearchSpd.toFixed(2)}</span>
                <input type="range" min={0.3} max={4.5} step={0.05} value={aiSearchSpd} onChange={(e) => setAiSearchSpd(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Chase Speed {aiChaseSpd.toFixed(2)}</span>
                <input type="range" min={0.4} max={5.5} step={0.05} value={aiChaseSpd} onChange={(e) => setAiChaseSpd(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Hearing ×{aiHearingMult.toFixed(2)}</span>
                <input type="range" min={0} max={3.0} step={0.1} value={aiHearingMult} onChange={(e) => setAiHearingMult(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Sight Stand {aiSightStand.toFixed(1)}m</span>
                <input type="range" min={1} max={30} step={0.5} value={aiSightStand} onChange={(e) => setAiSightStand(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Sight Crouch {aiSightCrouch.toFixed(1)}m</span>
                <input type="range" min={0.5} max={20} step={0.5} value={aiSightCrouch} onChange={(e) => setAiSightCrouch(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">360° Sense {aiSenseStand.toFixed(1)}m</span>
                <input type="range" min={0} max={10} step={0.25} value={aiSenseStand} onChange={(e) => setAiSenseStand(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Attack Range {aiAttackDist.toFixed(2)}m</span>
                <input type="range" min={0.5} max={3.5} step={0.05} value={aiAttackDist} onChange={(e) => setAiAttackDist(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Search Time {aiSearchDur.toFixed(1)}s</span>
                <input type="range" min={0.5} max={12} step={0.2} value={aiSearchDur} onChange={(e) => setAiSearchDur(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Lose Grace {aiLoseGrace.toFixed(2)}s</span>
                <input type="range" min={0.1} max={5} step={0.1} value={aiLoseGrace} onChange={(e) => setAiLoseGrace(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block col-span-2">
                <span className="text-[10px] text-slate-400">Door Open Range {aiDoorRange.toFixed(2)}m</span>
                <input type="range" min={0.5} max={4.5} step={0.1} value={aiDoorRange} onChange={(e) => setAiDoorRange(parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
              <label className="flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={aiAutoDoors} onChange={(e) => setAiAutoDoors(e.target.checked)} className="accent-[#d9b378]" />
                Auto Doors
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={aiShowFov} onChange={(e) => setAiShowFov(e.target.checked)} className="accent-[#d9b378]" />
                FOV Cone
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={shadowsOn} onChange={(e) => setShadowsOn(e.target.checked)} className="accent-[#d9b378]" />
                Shadows
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={glowOn} onChange={(e) => setGlowOn(e.target.checked)} className="accent-[#d9b378]" />
                Item Glow
              </label>
            </div>
            <button
              type="button"
              onClick={handleSaveWorldMod}
              className="font-fell-sc w-full cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-sm tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
            >
              Save World Mod & Load
            </button>
          </div>
        )}

        {tab === 'controls' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-400">
              Customize keybindings (comma-separated KeyboardEvent.code values) and HUD prompt text.
            </p>
            <label className="block">
              <span className="text-[10px] text-slate-400">Mod Pack Name</span>
              <input
                type="text"
                value={controlsName}
                onChange={(e) => setControlsName(e.target.value)}
                className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
              />
            </label>
            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-slate-400">Keybindings</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(DEFAULT_KEYBINDINGS) as Array<keyof KeybindingsConfig>).map((k) => (
                <label key={k} className="block">
                  <span className="text-[10px] text-slate-400">{k}</span>
                  <input
                    type="text"
                    value={keybindings[k]}
                    onChange={(e) => setKeybindings((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1.5 py-0.5 font-mono text-[10px] text-slate-200 focus:border-[#d9b378] focus:outline-none"
                  />
                </label>
              ))}
            </div>
            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-slate-400">HUD Prompts</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(DEFAULT_HUD_PROMPTS) as Array<keyof HudPromptConfig>).map((k) => (
                <label key={k} className="block">
                  <span className="text-[10px] text-slate-400">{k}</span>
                  <input
                    type="text"
                    value={prompts[k]}
                    onChange={(e) => setPrompts((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1.5 py-0.5 text-[10px] text-slate-200 focus:border-[#d9b378] focus:outline-none"
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={handleSaveControlsMod}
              className="font-fell-sc w-full cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-sm tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
            >
              Save Controls Mod & Load
            </button>
          </div>
        )}

        {tab === 'tools' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-400">
              Build your own flashlight, sandbox hacks, ESP, or radar mods live — then save them as a mod pack or export as JSON.
            </p>
            <label className="block">
              <span className="text-[10px] text-slate-400">Mod Pack Name</span>
              <input
                type="text"
                value={toolsName}
                onChange={(e) => setToolsName(e.target.value)}
                className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
              />
            </label>

            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-[#f0d8b2]">
              Flashlight Builder
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <label className="flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={flashlight.enabled}
                  onChange={(e) => liveUpdateFlashlight('enabled', e.target.checked)}
                  className="accent-[#d9b378]"
                />
                Enable
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={flashlight.on}
                  onChange={(e) => liveUpdateFlashlight('on', e.target.checked)}
                  className="accent-[#d9b378]"
                />
                Power On
              </label>
              <label className="flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={flashlight.flicker}
                  onChange={(e) => liveUpdateFlashlight('flicker', e.target.checked)}
                  className="accent-[#d9b378]"
                />
                Flicker
              </label>
              <button
                type="button"
                onClick={onToggleFlashlight}
                className="ml-auto cursor-pointer border border-white/20 px-2 py-0.5 text-[10px] text-[#f0d8b2] hover:border-[#d9b378]"
              >
                Toggle Light
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Hotkey (code)</span>
                <input
                  type="text"
                  value={flashlight.keyCode}
                  onChange={(e) => liveUpdateFlashlight('keyCode', e.target.value.trim() || 'KeyL')}
                  className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1.5 py-0.5 font-mono text-[10px] text-slate-200"
                />
              </label>
              <label className="flex items-center justify-between border border-white/15 bg-[#141923] px-2 py-1">
                <span className="text-[10px] text-slate-300">Beam Color</span>
                <input
                  type="color"
                  value={numToHexInput(flashlight.color)}
                  onChange={(e) => liveUpdateFlashlight('color', hexInputToNum(e.target.value, flashlight.color))}
                  className="h-5 w-7 cursor-pointer border-0 bg-transparent"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Intensity {flashlight.intensity.toFixed(1)}</span>
                <input type="range" min={0.5} max={14} step={0.25} value={flashlight.intensity} onChange={(e) => liveUpdateFlashlight('intensity', parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Distance {flashlight.distance.toFixed(0)}m</span>
                <input type="range" min={4} max={45} step={1} value={flashlight.distance} onChange={(e) => liveUpdateFlashlight('distance', parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Angle {(flashlight.angle * 57.3).toFixed(0)}°</span>
                <input type="range" min={0.15} max={1.2} step={0.02} value={flashlight.angle} onChange={(e) => liveUpdateFlashlight('angle', parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Softness {flashlight.penumbra.toFixed(2)}</span>
                <input type="range" min={0} max={1} step={0.05} value={flashlight.penumbra} onChange={(e) => liveUpdateFlashlight('penumbra', parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
              <label className="col-span-2 block">
                <span className="text-[10px] text-slate-400">Battery Drain {flashlight.batteryDrain.toFixed(1)}%/s (0 = infinite)</span>
                <input type="range" min={0} max={12} step={0.2} value={flashlight.batteryDrain} onChange={(e) => liveUpdateFlashlight('batteryDrain', parseFloat(e.target.value))} className="mt-0.5 w-full accent-[#d9b378]" />
              </label>
            </div>

            <div className="font-fell-sc border-t border-white/10 pt-2 text-[11px] tracking-wider text-[#f0d8b2]">
              Cheats / Hacks / Sandbox Flags
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
              {(
                [
                  ['godMode', 'God Mode (Unkillable)'],
                  ['invisible', 'Invisible to AI'],
                  ['silent', 'Silent (No Noise)'],
                  ['noFallStun', 'No Fall Stun'],
                  ['noclip', 'Noclip Fly (Space/C)'],
                  ['fullbright', 'Fullbright (No Fog)'],
                  ['freezeAIs', 'Freeze All AIs'],
                  ['aiEsp', 'AI ESP Boxes'],
                  ['showMinimap', 'Minimap Radar'],
                  ['showCoords', 'Coords & FPS'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className={`flex cursor-pointer items-center gap-1.5 border px-2 py-1 ${
                    cheats[key]
                      ? 'border-[#d9b378]/65 bg-[#d9b378]/10 text-[#f5e1b5]'
                      : 'border-white/10 bg-[#141923]/60 text-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={cheats[key]}
                    onChange={(e) => liveUpdateCheat(key, e.target.checked)}
                    className="accent-[#d9b378]"
                  />
                  <span className="truncate text-[10px]">{label}</span>
                </label>
              ))}
            </div>
            <label className="block">
              <span className="text-[10px] text-slate-400">Speed Hack ×{cheats.speedHack.toFixed(1)}</span>
              <input
                type="range"
                min={0.3}
                max={6}
                step={0.1}
                value={cheats.speedHack}
                onChange={(e) => liveUpdateCheat('speedHack', parseFloat(e.target.value))}
                className="mt-0.5 w-full accent-[#d9b378]"
              />
            </label>

            <div className="grid grid-cols-3 gap-1.5 border-t border-white/10 pt-2">
              <button
                type="button"
                onClick={onTeleportSpawn}
                className="cursor-pointer border border-white/20 py-1 text-[10px] text-slate-200 hover:border-[#d9b378]"
              >
                TP Spawn
              </button>
              <button
                type="button"
                onClick={onTpToNearestAi}
                className="cursor-pointer border border-white/20 py-1 text-[10px] text-slate-200 hover:border-[#d9b378]"
              >
                TP to AI
              </button>
              <button
                type="button"
                onClick={onBringAiHere}
                className="cursor-pointer border border-white/20 py-1 text-[10px] text-slate-200 hover:border-[#d9b378]"
              >
                Bring AIs
              </button>
            </div>

            <button
              type="button"
              onClick={handleSaveToolsMod}
              className="font-fell-sc w-full cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-sm tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
            >
              Save Tools Mod & Load
            </button>
          </div>
        )}

        {tab === 'ui' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-400">
              Compose custom HUD overlays with live tokens:{' '}
              <span className="font-mono text-[10px] text-[#f0d8b2]">
                {'{state} {dist} {x} {y} {z} {speed} {fps} {battery} {aiCount} {posture} {flashlight}'}
              </span>
            </p>
            <label className="block">
              <span className="text-[10px] text-slate-400">UI Mod Pack Name</span>
              <input
                type="text"
                value={uiModName}
                onChange={(e) => setUiModName(e.target.value)}
                className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Type</span>
                <select
                  value={ovType}
                  onChange={(e) => setOvType(e.target.value as CustomOverlayType)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white"
                >
                  {OVERLAY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Anchor</span>
                <select
                  value={ovAnchor}
                  onChange={(e) => setOvAnchor(e.target.value as CustomOverlayAnchor)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white"
                >
                  {OVERLAY_ANCHORS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Visible When</span>
                <select
                  value={ovVisibleWhen}
                  onChange={(e) =>
                    setOvVisibleWhen(
                      e.target.value as NonNullable<CustomOverlayElement['visibleWhen']>,
                    )
                  }
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white"
                >
                  {VISIBLE_WHEN_OPTS.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Live Bind (optional)</span>
                <select
                  value={ovBind}
                  onChange={(e) => setOvBind(e.target.value as '' | CustomOverlayBind)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white"
                >
                  <option value="">None</option>
                  {OVERLAY_BINDS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {(ovType === 'text' || ovType === 'badge' || ovType === 'bar' || ovType === 'box' || ovType === 'button') && (
              <label className="block">
                <span className="text-[10px] text-slate-400">Text / Template</span>
                <input
                  type="text"
                  value={ovText}
                  onChange={(e) => setOvText(e.target.value)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white"
                />
              </label>
            )}

            {ovType === 'button' && (
              <label className="block">
                <span className="text-[10px] text-slate-400">Click Action</span>
                <select
                  value={ovAction}
                  onChange={(e) => setOvAction(e.target.value as CustomOverlayAction)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white"
                >
                  {OVERLAY_ACTIONS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {ovType === 'crosshair' && (
              <label className="block">
                <span className="text-[10px] text-slate-400">Crosshair Shape</span>
                <select
                  value={ovCrosshair}
                  onChange={(e) =>
                    setOvCrosshair(
                      e.target.value as NonNullable<CustomOverlayElement['crosshairShape']>,
                    )
                  }
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white"
                >
                  {CROSSHAIR_SHAPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {ovType === 'image' && (
              <label className="block">
                <span className="text-[10px] text-slate-400">Image URL (https:// or /path)</span>
                <input
                  type="text"
                  value={ovImageUrl}
                  onChange={(e) => setOvImageUrl(e.target.value)}
                  placeholder="/assets/..."
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white"
                />
              </label>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-400">Off X</span>
                <input type="number" value={ovOffsetX} onChange={(e) => setOvOffsetX(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 text-[11px] text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Off Y</span>
                <input type="number" value={ovOffsetY} onChange={(e) => setOvOffsetY(parseFloat(e.target.value) || 0)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 text-[11px] text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Font px</span>
                <input type="number" min={8} max={48} value={ovSize} onChange={(e) => setOvSize(parseFloat(e.target.value) || 12)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 text-[11px] text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Alpha</span>
                <input type="number" min={0.1} max={1} step={0.05} value={ovOpacity} onChange={(e) => setOvOpacity(parseFloat(e.target.value) || 1)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 text-[11px] text-white" />
              </label>
            </div>

            {(ovType === 'radar' || ovType === 'bar' || ovType === 'box' || ovType === 'image' || ovType === 'crosshair') && (
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Width (px)</span>
                  <input type="number" min={8} max={600} value={ovWidth} onChange={(e) => setOvWidth(parseFloat(e.target.value) || 100)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1.5 py-0.5 text-[11px] text-white" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Height (px)</span>
                  <input type="number" min={4} max={600} value={ovHeight} onChange={(e) => setOvHeight(parseFloat(e.target.value) || 24)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1.5 py-0.5 text-[11px] text-white" />
                </label>
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-400">Color</span>
                <input type="text" value={ovColor} onChange={(e) => setOvColor(e.target.value)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 font-mono text-[10px] text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Background</span>
                <input type="text" value={ovBg} onChange={(e) => setOvBg(e.target.value)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 font-mono text-[10px] text-white" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Border</span>
                <input type="text" value={ovBorder} onChange={(e) => setOvBorder(e.target.value)} className="mt-0.5 w-full border border-white/15 bg-[#141923] px-1 py-0.5 font-mono text-[10px] text-white" />
              </label>
            </div>

            <button
              type="button"
              onClick={handleAddOverlayElement}
              className="w-full cursor-pointer border border-white/30 bg-white/5 py-1 text-xs text-[#f0d8b2] hover:border-[#d9b378]"
            >
              + Add Element (Live Preview)
            </button>

            <div className="space-y-1 border-t border-white/10 pt-2">
              <div className="flex items-center justify-between">
                <span className="font-fell-sc text-[11px] tracking-wider text-slate-400">
                  Elements ({overlaysDraft.length})
                </span>
                {overlaysDraft.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setOverlaysDraft([]);
                      onPreviewOverlays?.([]);
                    }}
                    className="cursor-pointer text-[10px] text-slate-400 hover:text-red-300"
                  >
                    Clear all
                  </button>
                )}
              </div>
              {overlaysDraft.map((el) => (
                <div
                  key={el.id}
                  className="flex items-center justify-between border border-white/10 bg-[#141923]/70 px-2 py-1 text-[10px]"
                >
                  <span className="truncate text-slate-200">
                    <strong className="text-[#f0d8b2]">{el.type}</strong> · {el.anchor ?? 'top-left'}
                    {el.text ? ` · "${el.text}"` : el.bind ? ` · {${el.bind}}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveOverlayElement(el.id)}
                    className="ml-2 cursor-pointer text-slate-400 hover:text-red-300"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={overlaysDraft.length === 0}
              onClick={handleSaveUiMod}
              className="font-fell-sc w-full cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-sm tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Save UI Mod & Load
            </button>
          </div>
        )}

        {tab === 'json' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              <span className="self-center text-[10px] text-slate-400">Template:</span>
              {(['ai', 'visuals', 'postFx', 'world', 'controls', 'flashlight', 'cheats', 'overlays'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setJsonText(JSON_TEMPLATES[k]);
                    setJsonStatus(`Loaded ${k} example.`);
                  }}
                  className="cursor-pointer border border-white/15 px-1.5 py-0.5 text-[10px] capitalize text-slate-300 hover:border-[#d9b378]"
                >
                  {k}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  try {
                    setJsonText(JSON.stringify(JSON.parse(jsonText), null, 2));
                    setJsonStatus('Formatted JSON.');
                  } catch {
                    setJsonStatus('Invalid JSON syntax.');
                  }
                }}
                className="ml-auto cursor-pointer border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-white/40"
              >
                Format
              </button>
            </div>
            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              rows={11}
              spellCheck={false}
              className="w-full border border-white/20 bg-[#141923] p-2 font-mono text-[11px] text-slate-200 focus:border-[#d9b378] focus:outline-none"
            />
            {jsonStatus && <div className="text-[11px] text-[#f0d8b2]">{jsonStatus}</div>}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleImportJson}
                className="font-fell-sc cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-xs tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
              >
                Import JSON
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="font-fell-sc cursor-pointer border border-white/25 py-1.5 text-xs tracking-wider text-slate-300 hover:border-white/50"
              >
                Export All Custom
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer border border-white/15 py-1 text-[11px] text-slate-300 hover:border-white/40"
              >
                Upload .json
              </button>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="flex-1 cursor-pointer border border-white/15 py-1 text-[11px] text-slate-300 hover:border-white/40"
                >
                  Download
                </button>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="flex-1 cursor-pointer border border-white/15 py-1 text-[11px] text-slate-300 hover:border-white/40"
                >
                  Copy
                </button>
              </div>
              <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={handleUploadFile} className="hidden" />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-white/15 px-3 py-2">
        <button
          type="button"
          onClick={onResetAll}
          className="font-fell-sc cursor-pointer border border-white/20 px-2.5 py-1 text-xs tracking-wider text-slate-400 hover:border-white/45 hover:text-slate-200"
        >
          Vanilla Reset
        </button>
        <button
          type="button"
          onClick={onApply}
          className="font-fell-sc cursor-pointer border border-white/45 bg-white/10 px-3 py-1 text-xs tracking-wider text-white hover:bg-white/20"
        >
          Apply & Reload
        </button>
      </div>
    </aside>
  );
}
