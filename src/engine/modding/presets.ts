import {
  AI_PRESETS,
  AI_TRAIT_META,
  type EnemyAIPresetId,
  type EnemyTraits,
} from '../ai/traits';
import { DEFAULT_CONTROLLER_CONSTANTS } from '../controller/constants';
import { createEnemyAIMod, type CustomEnemyBlueprint } from './aiFactory';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CHEATS_CONFIG,
  DEFAULT_FLASHLIGHT_CONFIG,
  DEFAULT_HUD_PROMPTS,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_MAIN_MENU_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_POST_FX_CONFIG,
  DEFAULT_RENDERER_CONFIG,
  type CustomOverlayAction,
  type CustomOverlayAnchor,
  type CustomOverlayBind,
  type CustomOverlayType,
  type ModConfigOverrides,
  type PostFxConfig,
} from './config';
import { defineMod } from './helpers';
import type { GameMod } from './registry';
import type { MapDefinition } from '../scene/maps';

export interface VisualPreset {
  id: string;
  name: string;
  description: string;
  lighting: ModConfigOverrides['lighting'];
}

export const VISUAL_PRESETS: readonly VisualPreset[] = Object.freeze([
  {
    id: 'vanilla',
    name: 'Vanilla (Default)',
    description: 'Exact 1:1 original cool night lighting and light Exp2 fog.',
    lighting: {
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
      keyLight: { color: 0xffe8cc, intensity: 1.35 },
      rimLight: { color: 0x7aa2d9, intensity: 0.5 },
    },
  },
  {
    id: 'thick-mist',
    name: 'Thick Mist',
    description: 'Heavy pale grey-blue fog cutting sight lines close.',
    lighting: {
      backgroundColor: 0x232c38,
      fogMode: 'exp2',
      fogColor: 0x6e7e91,
      fogDensity: 0.095,
      fogNear: 2,
      fogFar: 13,
      toneMappingExposure: 0.95,
      hemiSkyColor: 0xb6c7dc,
      hemiGroundColor: 0x2f3742,
      hemiIntensity: 0.95,
      keyLight: { color: 0xdce8f7, intensity: 0.85 },
      rimLight: { color: 0x8ea9c9, intensity: 0.65 },
    },
  },
  {
    id: 'blood-moon',
    name: 'Blood Moon',
    description: 'Crimson fog haze, warm amber moonlight, deep shadows.',
    lighting: {
      backgroundColor: 0x1c080b,
      fogMode: 'exp2',
      fogColor: 0x471016,
      fogDensity: 0.06,
      fogNear: 3,
      fogFar: 18,
      toneMappingExposure: 1.0,
      hemiSkyColor: 0xb54b52,
      hemiGroundColor: 0x1f0a0d,
      hemiIntensity: 0.65,
      keyLight: { color: 0xff9b82, intensity: 1.45 },
      rimLight: { color: 0xa32638, intensity: 0.7 },
    },
  },
  {
    id: 'midnight',
    name: 'Midnight Blackout',
    description: 'Near-black corridor atmosphere with dim cold moonlight.',
    lighting: {
      backgroundColor: 0x07090d,
      fogMode: 'linear',
      fogColor: 0x05070a,
      fogDensity: 0.11,
      fogNear: 1.5,
      fogFar: 11,
      toneMappingExposure: 0.68,
      hemiSkyColor: 0x3b4d6e,
      hemiGroundColor: 0x0c0e14,
      hemiIntensity: 0.42,
      keyLight: { color: 0x7b98c4, intensity: 0.6 },
      rimLight: { color: 0x354d75, intensity: 0.4 },
    },
  },
  {
    id: 'golden-dusk',
    name: 'Golden Dusk',
    description: 'Warm amber sunset haze with rich long-contrast light.',
    lighting: {
      backgroundColor: 0x332218,
      fogMode: 'exp2',
      fogColor: 0x8f5f3c,
      fogDensity: 0.036,
      fogNear: 5,
      fogFar: 30,
      toneMappingExposure: 1.12,
      hemiSkyColor: 0xffc48c,
      hemiGroundColor: 0x3d2417,
      hemiIntensity: 0.85,
      keyLight: { color: 0xffbd75, intensity: 1.85 },
      rimLight: { color: 0x6c7fb8, intensity: 0.45 },
    },
  },
  {
    id: 'toxic-haze',
    name: 'Toxic Haze',
    description: 'Sickly greenish fog and eerie fluorescent rim light.',
    lighting: {
      backgroundColor: 0x0f1a12,
      fogMode: 'exp2',
      fogColor: 0x2c4731,
      fogDensity: 0.068,
      fogNear: 2.5,
      fogFar: 16,
      toneMappingExposure: 0.98,
      hemiSkyColor: 0x7dc483,
      hemiGroundColor: 0x162118,
      hemiIntensity: 0.72,
      keyLight: { color: 0xc8f09c, intensity: 1.1 },
      rimLight: { color: 0x4fb887, intensity: 0.65 },
    },
  },
  {
    id: 'daylight',
    name: 'Overcast Daylight',
    description: 'Bright, crisp visibility with gentle distant haze.',
    lighting: {
      backgroundColor: 0x99b2cc,
      fogMode: 'linear',
      fogColor: 0xb7cae0,
      fogDensity: 0.008,
      fogNear: 14,
      fogFar: 60,
      toneMappingExposure: 1.25,
      hemiSkyColor: 0xe6f0ff,
      hemiGroundColor: 0x5c5b57,
      hemiIntensity: 1.35,
      keyLight: { color: 0xfff5e4, intensity: 1.8 },
      rimLight: { color: 0x9ec0e6, intensity: 0.55 },
    },
  },
  {
    id: 'clear',
    name: 'Clear (No Fog)',
    description: 'Disables fog completely for crystal-clear full-house view.',
    lighting: {
      backgroundColor: 0x181d26,
      fogMode: 'none',
      fogColor: 0x181d26,
      fogDensity: 0,
      fogNear: 100,
      fogFar: 200,
      toneMappingExposure: 1.15,
      hemiSkyColor: 0xa3b8d9,
      hemiGroundColor: 0x262930,
      hemiIntensity: 1.0,
      keyLight: { color: 0xffe8cc, intensity: 1.4 },
      rimLight: { color: 0x7aa2d9, intensity: 0.55 },
    },
  },
]);

export interface PostFxPreset {
  id: string;
  name: string;
  description: string;
  postFx: PostFxConfig;
}

export const POST_FX_PRESETS: readonly PostFxPreset[] = Object.freeze([
  {
    id: 'vanilla',
    name: 'Vanilla (Off)',
    description: 'Zero post-processing — crisp original render.',
    postFx: { ...DEFAULT_POST_FX_CONFIG },
  },
  {
    id: 'vhs-horror',
    name: 'VHS Horror',
    description: 'Gritty desaturated tape look with scanlines, grain, and dark vignette.',
    postFx: {
      brightness: 0.94,
      contrast: 1.24,
      saturation: 0.65,
      sepia: 0.14,
      grayscale: 0.18,
      hueRotate: 0,
      vignetteOpacity: 0.68,
      filmGrain: 0.24,
      scanlines: true,
      tintColor: 0x1e2c2a,
      tintOpacity: 0.12,
    },
  },
  {
    id: 'noir-bw',
    name: 'Noir B&W',
    description: 'High-contrast monochrome cinema look with classic vignette.',
    postFx: {
      brightness: 0.96,
      contrast: 1.38,
      saturation: 0,
      sepia: 0,
      grayscale: 1,
      hueRotate: 0,
      vignetteOpacity: 0.58,
      filmGrain: 0.16,
      scanlines: false,
      tintColor: 0x000000,
      tintOpacity: 0,
    },
  },
  {
    id: 'night-vision',
    name: 'Night Vision',
    description: 'Bright green phosphor camera feed with scanlines and static.',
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
  {
    id: 'thermal-red',
    name: 'Thermal Red',
    description: 'Harsh crimson security-alert wash with heavy contrast.',
    postFx: {
      brightness: 1.02,
      contrast: 1.42,
      saturation: 1.25,
      sepia: 0.35,
      grayscale: 0,
      hueRotate: -40,
      vignetteOpacity: 0.65,
      filmGrain: 0.15,
      scanlines: true,
      tintColor: 0xc9182b,
      tintOpacity: 0.2,
    },
  },
  {
    id: 'sepia-tape',
    name: 'Sepia Archive',
    description: 'Faded warm found-footage sepia with subtle film grain.',
    postFx: {
      brightness: 0.98,
      contrast: 1.12,
      saturation: 0.75,
      sepia: 0.72,
      grayscale: 0,
      hueRotate: 0,
      vignetteOpacity: 0.48,
      filmGrain: 0.18,
      scanlines: false,
      tintColor: 0x5c3d1e,
      tintOpacity: 0.1,
    },
  },
  {
    id: 'dreamy',
    name: 'Dreamy Haze',
    description: 'Hyper-saturated surreal violet tint with soft contrast.',
    postFx: {
      brightness: 1.08,
      contrast: 0.92,
      saturation: 1.55,
      sepia: 0.08,
      grayscale: 0,
      hueRotate: 18,
      vignetteOpacity: 0.38,
      filmGrain: 0.06,
      scanlines: false,
      tintColor: 0x6f38a8,
      tintOpacity: 0.14,
    },
  },
]);

export interface ModPackDescriptor {
  id: string;
  name: string;
  description: string;
  category: 'Replace AI' | 'Extra AI' | 'Visuals' | 'Gameplay' | 'Custom';
  enabledByDefault?: boolean;
  config?: ModConfigOverrides;
  replaceAI?: CustomEnemyBlueprint;
  extraAIs?: readonly CustomEnemyBlueprint[];
  map?: MapDefinition;
  mapId?: string;
}

export const BUILTIN_MOD_PACKS: readonly ModPackDescriptor[] = Object.freeze([
  {
    id: 'builtin-blind-listener',
    name: 'Blind Listener',
    description: 'Replaces default AI: eyes stay shut, zero sight, sharp hearing & close sense.',
    category: 'Replace AI',
    replaceAI: {
      id: 'blind-listener',
      name: 'Blind Listener',
      preset: 'blindListener',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-weeping-watcher',
    name: 'Weeping Watcher',
    description: 'Replaces default AI: freezes completely while you look at it, fast when unseen.',
    category: 'Replace AI',
    replaceAI: {
      id: 'weeping-watcher',
      name: 'Weeping Watcher',
      preset: 'weepingWatcher',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-deaf-sentinel',
    name: 'Deaf Sentinel',
    description: 'Replaces default AI: ignores every noise, eagle-eye vision, never blinks.',
    category: 'Replace AI',
    replaceAI: {
      id: 'deaf-sentinel',
      name: 'Deaf Sentinel',
      preset: 'deafSentinel',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-sprinter',
    name: 'Enraged Sprinter',
    description: 'Replaces default AI: accelerates rapidly during chases and busts doors early.',
    category: 'Replace AI',
    replaceAI: {
      id: 'enraged-sprinter',
      name: 'Enraged Sprinter',
      preset: 'sprinter',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-ambusher',
    name: 'Ambusher Guard',
    description: 'Replaces default AI: waits motionless until provoked, then hunts.',
    category: 'Replace AI',
    replaceAI: {
      id: 'ambusher-guard',
      name: 'Ambusher Guard',
      preset: 'ambusher',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-extra-bloodhound',
    name: 'Spawn Bloodhound',
    description: 'Adds a 2nd AI: crimson hound with short sight, strong hearing, and 360° sense.',
    category: 'Extra AI',
    extraAIs: [
      {
        id: 'extra-bloodhound',
        name: 'Bloodhound',
        preset: 'bloodhound',
        spawn: { x: 8.2, z: -7.0 },
      },
    ],
  },
  {
    id: 'builtin-extra-blind-phantom',
    name: 'Spawn Blind Phantom',
    description: 'Adds a 2nd AI: translucent shut-eyed wraith that drifts toward sounds.',
    category: 'Extra AI',
    extraAIs: [
      {
        id: 'extra-blind-phantom',
        name: 'Blind Phantom',
        preset: 'ghostWraith',
        spawn: { x: -5.4, z: 7.4 },
      },
    ],
  },
  {
    id: 'builtin-hide-fov',
    name: 'Hardcore: No FOV Cone',
    description: 'Hides the visible floor FOV cone for harder stealth tension.',
    category: 'Gameplay',
    config: { ai: { showFovCone: false } },
  },
  {
    id: 'builtin-swift-player',
    name: 'Swift Runner',
    description: 'Slightly faster walking and crouching speeds.',
    category: 'Gameplay',
    config: { constants: { WALK_SPEED: 3.1, CROUCH_SPEED: 1.65 } },
  },
  {
    id: 'builtin-shadow-crawler',
    name: 'Shadow Crawler',
    description: 'Adds a 2nd AI: low, fast dark stalker that creeps then sprints.',
    category: 'Extra AI',
    extraAIs: [
      {
        id: 'extra-shadow-crawler',
        name: 'Shadow Crawler',
        preset: 'shadowCrawler',
        spawn: { x: 4.8, z: -7.5 },
      },
    ],
  },
  {
    id: 'builtin-giant-berserker',
    name: 'Giant Berserker',
    description: 'Replaces default AI: towering instant-lock brute that busts doors.',
    category: 'Replace AI',
    replaceAI: {
      id: 'giant-berserker',
      name: 'Giant Berserker',
      preset: 'berserkerBrute',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-thick-mist',
    name: 'Thick Mist',
    description: 'Dense pale grey-blue fog cutting sight lines down close.',
    category: 'Visuals',
    config: { lighting: VISUAL_PRESETS[1].lighting },
  },
  {
    id: 'builtin-blood-moon',
    name: 'Blood Moon',
    description: 'Deep crimson fog haze with warm blood-moon key lighting.',
    category: 'Visuals',
    config: { lighting: VISUAL_PRESETS[2].lighting },
  },
  {
    id: 'builtin-vhs-horror',
    name: 'VHS Horror',
    description: 'Gritty found-footage filter with scanlines, film grain, and vignette.',
    category: 'Visuals',
    config: { postFx: POST_FX_PRESETS[1].postFx },
  },
  {
    id: 'builtin-tiny-menace',
    name: 'Tiny Menace',
    description: 'Adds a 2nd AI: miniature hyper-fast terror that zips around.',
    category: 'Extra AI',
    extraAIs: [
      {
        id: 'extra-tiny-menace',
        name: 'Tiny Menace',
        preset: 'tinyMenace',
        spawn: { x: -2.4, z: 0.8 },
      },
    ],
  },
  {
    id: 'builtin-titan-colossus',
    name: 'Titan Colossus',
    description: 'Replaces default AI: towering heavy giant with booming presence.',
    category: 'Replace AI',
    replaceAI: {
      id: 'titan-colossus',
      name: 'Titan Colossus',
      preset: 'titanColossus',
      replaceDefault: true,
    },
  },
  {
    id: 'builtin-flicker-specter',
    name: 'Corrupted Specter',
    description: 'Adds a 2nd AI: blinking ghost-walking phantom that phases through sight.',
    category: 'Extra AI',
    extraAIs: [
      {
        id: 'extra-flicker-specter',
        name: 'Corrupted Specter',
        preset: 'flickerSpecter',
        spawn: { x: 6.5, z: 4.5 },
      },
    ],
  },
]);

/** Converts a serializable ModPackDescriptor (from built-ins, UI creator, or JSON) into a GameMod. */
export function buildModFromPack(pack: ModPackDescriptor, priority = 0): GameMod {
  if (pack.replaceAI && !pack.config && !pack.map && !pack.mapId && (!pack.extraAIs || pack.extraAIs.length === 0)) {
    return createEnemyAIMod({ ...pack.replaceAI, replaceDefault: true }, priority);
  }
  const base = defineMod({
    id: pack.id,
    name: pack.name,
    description: pack.description,
    priority,
    config: pack.config,
    extraAIs: pack.extraAIs,
    map: pack.map,
    mapId: pack.mapId,
  });
  if (pack.replaceAI) {
    const aiMod = createEnemyAIMod({ ...pack.replaceAI, replaceDefault: true }, priority);
    base.createEnemyMesh = aiMod.createEnemyMesh;
    base.createEnemyAI = aiMod.createEnemyAI;
  }
  return base;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_CATEGORIES = new Set<ModPackDescriptor['category']>([
  'Replace AI',
  'Extra AI',
  'Visuals',
  'Gameplay',
  'Custom',
]);
const TRAIT_FLAG_KEYS = new Set<string>(AI_TRAIT_META.map((m) => m.key));
const TRAIT_NUMBER_KEYS = new Set<string>([
  'speedMultiplier',
  'sightMultiplier',
  'hearingMultiplier',
  'senseRadius',
  'enrageMaxBonus',
  'territorialRadius',
  'watchConeRad',
  'watchMaxDist',
  'scale',
  'opacity',
]);
const TRAIT_COLOR_KEYS = new Set<string>([
  'bodyColor',
  'searchBodyColor',
  'chaseBodyColor',
  'eyeColor',
  'fovColor',
]);
const AI_OPTION_KEYS = new Set<string>([
  ...Object.keys(DEFAULT_AI_CONFIG),
  'id',
  'label',
  'enabled',
  'ghostMode',
  'waypoints',
]);

export type ModPackValidationResult =
  | { ok: true; pack: ModPackDescriptor }
  | { ok: false; error: string };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasForbiddenKey(obj: Record<string, unknown>): boolean {
  for (const k of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(k)) return true;
  }
  return false;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function validateWaypoints(value: unknown, path: string): string | null {
  if (!Array.isArray(value)) return `${path} must be an array.`;
  for (let i = 0; i < value.length; i++) {
    const wp = value[i];
    if (!isPlainObject(wp) || hasForbiddenKey(wp)) return `${path}[${i}] must be an object.`;
    if (!isFiniteNum(wp.x) || !isFiniteNum(wp.z)) {
      return `${path}[${i}] requires finite numeric x and z.`;
    }
    if (wp.y !== undefined && !isFiniteNum(wp.y)) return `${path}[${i}].y must be a finite number.`;
    if (wp.pause !== undefined && !isFiniteNum(wp.pause)) {
      return `${path}[${i}].pause must be a finite number.`;
    }
  }
  return null;
}

function validateTraits(value: unknown, path: string): string | null {
  if (!isPlainObject(value) || hasForbiddenKey(value)) return `${path} must be an object.`;
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (TRAIT_FLAG_KEYS.has(k)) {
      if (typeof v !== 'boolean') return `${path}.${k} must be a boolean.`;
    } else if (TRAIT_NUMBER_KEYS.has(k)) {
      if (!isFiniteNum(v)) return `${path}.${k} must be a finite number.`;
      if ((k === 'scale' || k === 'opacity') && v <= 0) {
        return `${path}.${k} must be greater than 0.`;
      }
      if (
        (k === 'speedMultiplier' ||
          k === 'sightMultiplier' ||
          k === 'hearingMultiplier' ||
          k === 'senseRadius' ||
          k === 'enrageMaxBonus' ||
          k === 'territorialRadius' ||
          k === 'watchConeRad' ||
          k === 'watchMaxDist') &&
        v < 0
      ) {
        return `${path}.${k} must be >= 0.`;
      }
    } else if (TRAIT_COLOR_KEYS.has(k)) {
      if (!isFiniteNum(v) || v < 0 || v > 0xffffff) {
        return `${path}.${k} must be a hex color number between 0 and 0xffffff.`;
      }
    } else {
      return `Unknown trait "${k}" in ${path}.`;
    }
  }
  return null;
}

function validateBlueprint(value: unknown, path: string): string | null {
  if (!isPlainObject(value) || hasForbiddenKey(value)) return `${path} must be an object.`;
  if (typeof value.id !== 'string' || value.id.trim().length === 0) {
    return `${path}.id must be a non-empty string.`;
  }
  if (value.name !== undefined && typeof value.name !== 'string') {
    return `${path}.name must be a string.`;
  }
  if (value.description !== undefined && typeof value.description !== 'string') {
    return `${path}.description must be a string.`;
  }
  if (value.preset !== undefined) {
    if (typeof value.preset !== 'string' || !(value.preset in AI_PRESETS)) {
      return `${path}.preset "${String(value.preset)}" is not a valid preset ID.`;
    }
  }
  if (value.traits !== undefined) {
    const err = validateTraits(value.traits, `${path}.traits`);
    if (err) return err;
  }
  if (value.options !== undefined) {
    if (!isPlainObject(value.options) || hasForbiddenKey(value.options)) {
      return `${path}.options must be an object.`;
    }
    for (const [k, v] of Object.entries(value.options)) {
      if (v === undefined) continue;
      if (k === 'mesh' || k === 'doors' || k === 'traits') {
        return `${path}.options.${k} is not allowed in JSON blueprints.`;
      }
      if (!AI_OPTION_KEYS.has(k)) {
        return `Unknown option "${k}" in ${path}.options.`;
      }
      if (k === 'waypoints') {
        const err = validateWaypoints(v, `${path}.options.waypoints`);
        if (err) return err;
      } else if (k === 'id' || k === 'label') {
        if (typeof v !== 'string') return `${path}.options.${k} must be a string.`;
      } else if (k === 'enabled' || k === 'ghostMode' || k === 'autoOpenDoors') {
        if (typeof v !== 'boolean') return `${path}.options.${k} must be a boolean.`;
      } else if (!isFiniteNum(v)) {
        return `${path}.options.${k} must be a finite number.`;
      }
    }
  }
  if (value.waypoints !== undefined) {
    const err = validateWaypoints(value.waypoints, `${path}.waypoints`);
    if (err) return err;
  }
  if (value.spawn !== undefined) {
    if (!isPlainObject(value.spawn) || hasForbiddenKey(value.spawn)) {
      return `${path}.spawn must be an object.`;
    }
    if (!isFiniteNum(value.spawn.x) || !isFiniteNum(value.spawn.z)) {
      return `${path}.spawn requires finite numeric x and z.`;
    }
    if (value.spawn.yaw !== undefined && !isFiniteNum(value.spawn.yaw)) {
      return `${path}.spawn.yaw must be a finite number.`;
    }
  }
  if (value.showFovCone !== undefined && typeof value.showFovCone !== 'boolean') {
    return `${path}.showFovCone must be a boolean.`;
  }
  if (value.replaceDefault !== undefined && typeof value.replaceDefault !== 'boolean') {
    return `${path}.replaceDefault must be a boolean.`;
  }
  return null;
}

function validateDirectionalLight(value: unknown, path: string): string | null {
  if (!isPlainObject(value) || hasForbiddenKey(value)) return `${path} must be an object.`;
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (k === 'color' || k === 'intensity') {
      if (!isFiniteNum(v)) return `${path}.${k} must be a finite number.`;
    } else if (k === 'position') {
      if (!Array.isArray(v) || v.length !== 3 || !v.every(isFiniteNum)) {
        return `${path}.position must be a tuple of 3 finite numbers.`;
      }
    } else {
      return `Unknown property "${k}" in ${path}.`;
    }
  }
  return null;
}

function validatePrimitiveSection(
  value: unknown,
  path: string,
  defaults: Record<string, unknown>,
  skipKeys?: Set<string>,
): string | null {
  if (!isPlainObject(value) || hasForbiddenKey(value)) return `${path} must be an object.`;
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined || skipKeys?.has(k)) continue;
    if (!(k in defaults)) return `Unknown key "${k}" in ${path}.`;
    const expected = typeof defaults[k];
    if (expected === 'number' && !isFiniteNum(v)) {
      return `${path}.${k} must be a finite number.`;
    }
    if (expected === 'boolean' && typeof v !== 'boolean') {
      return `${path}.${k} must be a boolean.`;
    }
    if (expected === 'string' && typeof v !== 'string') {
      return `${path}.${k} must be a string.`;
    }
  }
  return null;
}

function validateConfigOverrides(value: unknown): string | null {
  if (!isPlainObject(value) || hasForbiddenKey(value)) return 'config must be an object.';
  for (const [section, sectionVal] of Object.entries(value)) {
    if (sectionVal === undefined) continue;
    switch (section) {
      case 'constants': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.constants',
          DEFAULT_CONTROLLER_CONSTANTS as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'spawn': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.spawn',
          DEFAULT_PLAYER_SPAWN as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'hudPrompts': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.hudPrompts',
          DEFAULT_HUD_PROMPTS as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'renderer': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.renderer',
          DEFAULT_RENDERER_CONFIG as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'postFx': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.postFx',
          DEFAULT_POST_FX_CONFIG as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'flashlight': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.flashlight',
          DEFAULT_FLASHLIGHT_CONFIG as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'cheats': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.cheats',
          DEFAULT_CHEATS_CONFIG as unknown as Record<string, unknown>,
        );
        if (err) return err;
        break;
      }
      case 'overlays': {
        const err = validateOverlays(sectionVal);
        if (err) return err;
        break;
      }
      case 'mainMenu': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.mainMenu',
          DEFAULT_MAIN_MENU_CONFIG as unknown as Record<string, unknown>,
          new Set(['extraButtons', 'backgroundImageUrl']),
        );
        if (err) return err;
        const mm = sectionVal as Record<string, unknown>;
        if (mm.backgroundImageUrl !== undefined && (typeof mm.backgroundImageUrl !== 'string' || !isSafeOverlayImageUrl(mm.backgroundImageUrl))) {
          return 'config.mainMenu.backgroundImageUrl must be an http(s):// URL or local / path.';
        }
        if (mm.extraButtons !== undefined) {
          if (!Array.isArray(mm.extraButtons)) return 'config.mainMenu.extraButtons must be an array.';
          for (let i = 0; i < mm.extraButtons.length; i++) {
            const b = mm.extraButtons[i];
            if (!isPlainObject(b) || typeof b.id !== 'string' || typeof b.label !== 'string') {
              return `config.mainMenu.extraButtons[${i}] requires string id and label.`;
            }
          }
        }
        break;
      }
      case 'mapId': {
        if (typeof sectionVal !== 'string') return 'config.mapId must be a string.';
        break;
      }
      case 'keybindings': {
        if (!isPlainObject(sectionVal) || hasForbiddenKey(sectionVal)) {
          return 'config.keybindings must be an object.';
        }
        for (const [k, v] of Object.entries(sectionVal)) {
          if (v === undefined) continue;
          if (!(k in DEFAULT_KEYBINDINGS)) return `Unknown key "${k}" in config.keybindings.`;
          if (!Array.isArray(v) || !v.every((code) => typeof code === 'string')) {
            return `config.keybindings.${k} must be an array of strings.`;
          }
        }
        break;
      }
      case 'lighting': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.lighting',
          DEFAULT_LIGHTING_CONFIG as unknown as Record<string, unknown>,
          new Set(['keyLight', 'rimLight', 'fogMode']),
        );
        if (err) return err;
        const lightObj = sectionVal as Record<string, unknown>;
        if (
          lightObj.fogMode !== undefined &&
          lightObj.fogMode !== 'exp2' &&
          lightObj.fogMode !== 'linear' &&
          lightObj.fogMode !== 'none'
        ) {
          return 'config.lighting.fogMode must be "exp2", "linear", or "none".';
        }
        if (lightObj.keyLight !== undefined) {
          const e = validateDirectionalLight(lightObj.keyLight, 'config.lighting.keyLight');
          if (e) return e;
        }
        if (lightObj.rimLight !== undefined) {
          const e = validateDirectionalLight(lightObj.rimLight, 'config.lighting.rimLight');
          if (e) return e;
        }
        break;
      }
      case 'ai': {
        const err = validatePrimitiveSection(
          sectionVal,
          'config.ai',
          DEFAULT_AI_CONFIG as unknown as Record<string, unknown>,
          new Set(['waypoints']),
        );
        if (err) return err;
        const aiObj = sectionVal as Record<string, unknown>;
        if (aiObj.waypoints !== undefined) {
          const e = validateWaypoints(aiObj.waypoints, 'config.ai.waypoints');
          if (e) return e;
        }
        break;
      }
      default:
        return `Unknown config section "${section}".`;
    }
  }
  return null;
}

const ALLOWED_OVERLAY_TYPES = new Set<CustomOverlayType>([
  'text',
  'badge',
  'bar',
  'box',
  'crosshair',
  'radar',
  'image',
  'button',
]);
const ALLOWED_OVERLAY_ANCHORS = new Set<CustomOverlayAnchor>([
  'top-left',
  'top-center',
  'top-right',
  'center',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'custom',
]);
const ALLOWED_OVERLAY_BINDS = new Set<CustomOverlayBind>([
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
]);
const ALLOWED_OVERLAY_ACTIONS = new Set<CustomOverlayAction>([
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
  'openMenu',
  'closeMenu',
]);
const ALLOWED_CROSSHAIR_SHAPES = new Set(['dot', 'plus', 'circle', 'diamond', 'brackets']);
const ALLOWED_VISIBLE_WHEN = new Set([
  'always',
  'chase',
  'search',
  'patrol',
  'hidden',
  'crouched',
  'standing',
  'holdingItem',
  'inRange',
  'aiDisabled',
  'ghost',
]);
const ALLOWED_FONT_FAMILIES = new Set(['fell', 'mono', 'sans']);
const ALLOWED_TEXT_ALIGNS = new Set(['left', 'center', 'right']);
const OVERLAY_NUM_KEYS = new Set([
  'x',
  'y',
  'offsetX',
  'offsetY',
  'opacity',
  'fontSize',
  'letterSpacing',
  'width',
  'height',
  'padding',
  'borderRadius',
  'zIndex',
  'barValue',
  'barMax',
]);
const OVERLAY_BOOL_KEYS = new Set(['backdropBlur', 'shadow', 'pulse']);
const OVERLAY_STR_KEYS = new Set(['text', 'color', 'background', 'borderColor']);
const ALLOWED_OVERLAY_KEYS = new Set([
  'id',
  'type',
  'anchor',
  'bind',
  'action',
  'imageUrl',
  'crosshairShape',
  'visibleWhen',
  'fontFamily',
  'textAlign',
  ...OVERLAY_NUM_KEYS,
  ...OVERLAY_BOOL_KEYS,
  ...OVERLAY_STR_KEYS,
]);

export function isSafeOverlayImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function validateOverlays(value: unknown): string | null {
  if (!Array.isArray(value)) return 'config.overlays must be an array.';
  if (value.length > 64) return 'config.overlays supports up to 64 elements.';
  for (let i = 0; i < value.length; i++) {
    const ov = value[i];
    const p = `config.overlays[${i}]`;
    if (!isPlainObject(ov) || hasForbiddenKey(ov)) return `${p} must be an object.`;
    if (typeof ov.id !== 'string' || ov.id.trim().length === 0) {
      return `${p}.id must be a non-empty string.`;
    }
    if (typeof ov.type !== 'string' || !ALLOWED_OVERLAY_TYPES.has(ov.type as CustomOverlayType)) {
      return `${p}.type "${String(ov.type)}" is invalid.`;
    }
    for (const [k, v] of Object.entries(ov)) {
      if (v === undefined) continue;
      if (!ALLOWED_OVERLAY_KEYS.has(k)) {
        return `Unknown property "${k}" in ${p}.`;
      }
      if (k === 'id' || k === 'type') continue;
      if (k === 'anchor') {
        if (typeof v !== 'string' || !ALLOWED_OVERLAY_ANCHORS.has(v as CustomOverlayAnchor)) {
          return `${p}.anchor "${String(v)}" is invalid.`;
        }
      } else if (k === 'bind') {
        if (typeof v !== 'string' || !ALLOWED_OVERLAY_BINDS.has(v as CustomOverlayBind)) {
          return `${p}.bind "${String(v)}" is invalid.`;
        }
      } else if (k === 'action') {
        if (typeof v !== 'string' || !ALLOWED_OVERLAY_ACTIONS.has(v as CustomOverlayAction)) {
          return `${p}.action "${String(v)}" is invalid.`;
        }
      } else if (k === 'crosshairShape') {
        if (typeof v !== 'string' || !ALLOWED_CROSSHAIR_SHAPES.has(v)) {
          return `${p}.crosshairShape "${String(v)}" is invalid.`;
        }
      } else if (k === 'visibleWhen') {
        if (typeof v !== 'string' || !ALLOWED_VISIBLE_WHEN.has(v)) {
          return `${p}.visibleWhen "${String(v)}" is invalid.`;
        }
      } else if (k === 'fontFamily') {
        if (typeof v !== 'string' || !ALLOWED_FONT_FAMILIES.has(v)) {
          return `${p}.fontFamily "${String(v)}" is invalid.`;
        }
      } else if (k === 'textAlign') {
        if (typeof v !== 'string' || !ALLOWED_TEXT_ALIGNS.has(v)) {
          return `${p}.textAlign "${String(v)}" is invalid.`;
        }
      } else if (k === 'imageUrl') {
        if (typeof v !== 'string' || !isSafeOverlayImageUrl(v)) {
          return `${p}.imageUrl must be an http(s):// URL or local / path.`;
        }
      } else if (OVERLAY_BOOL_KEYS.has(k)) {
        if (typeof v !== 'boolean') return `${p}.${k} must be a boolean.`;
      } else if (OVERLAY_NUM_KEYS.has(k)) {
        if (!isFiniteNum(v)) return `${p}.${k} must be a finite number.`;
      } else if (OVERLAY_STR_KEYS.has(k)) {
        if (typeof v !== 'string') return `${p}.${k} must be a string.`;
      }
    }
  }
  return null;
}

/** Validates an unknown parsed JSON object as a safe ModPackDescriptor. */
export function validateModPack(input: unknown): ModPackValidationResult {
  if (!isPlainObject(input) || hasForbiddenKey(input)) {
    return { ok: false, error: 'Mod pack must be a plain JSON object.' };
  }
  if (typeof input.id !== 'string' || input.id.trim().length === 0) {
    return { ok: false, error: 'id must be a non-empty string.' };
  }
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    return { ok: false, error: 'name must be a non-empty string.' };
  }
  if (input.description !== undefined && typeof input.description !== 'string') {
    return { ok: false, error: 'description must be a string.' };
  }
  if (input.category !== undefined) {
    if (
      typeof input.category !== 'string' ||
      !ALLOWED_CATEGORIES.has(input.category as ModPackDescriptor['category'])
    ) {
      return { ok: false, error: `Invalid category "${String(input.category)}".` };
    }
  }
  if (input.enabledByDefault !== undefined && typeof input.enabledByDefault !== 'boolean') {
    return { ok: false, error: 'enabledByDefault must be a boolean.' };
  }
  if (input.config !== undefined) {
    const err = validateConfigOverrides(input.config);
    if (err) return { ok: false, error: err };
  }
  if (input.replaceAI !== undefined) {
    const err = validateBlueprint(input.replaceAI, 'replaceAI');
    if (err) return { ok: false, error: err };
  }
  if (input.extraAIs !== undefined) {
    if (!Array.isArray(input.extraAIs)) {
      return { ok: false, error: 'extraAIs must be an array.' };
    }
    for (let i = 0; i < input.extraAIs.length; i++) {
      const err = validateBlueprint(input.extraAIs[i], `extraAIs[${i}]`);
      if (err) return { ok: false, error: err };
    }
  }

  const pack: ModPackDescriptor = {
    id: input.id.trim(),
    name: input.name.trim(),
    description: typeof input.description === 'string' ? input.description : '',
    category: (input.category as ModPackDescriptor['category']) ?? 'Custom',
    ...(input.enabledByDefault !== undefined
      ? { enabledByDefault: input.enabledByDefault as boolean }
      : {}),
    ...(input.config !== undefined ? { config: input.config as ModConfigOverrides } : {}),
    ...(input.replaceAI !== undefined
      ? {
          replaceAI: {
            ...(input.replaceAI as CustomEnemyBlueprint),
            preset: (input.replaceAI as { preset?: EnemyAIPresetId }).preset,
            traits: (input.replaceAI as { traits?: EnemyTraits }).traits,
          },
        }
      : {}),
    ...(input.extraAIs !== undefined
      ? { extraAIs: input.extraAIs as CustomEnemyBlueprint[] }
      : {}),
    ...(input.map !== undefined && isPlainObject(input.map) && typeof input.map.id === 'string' && typeof input.map.name === 'string'
      ? { map: input.map as unknown as MapDefinition }
      : {}),
    ...(typeof input.mapId === 'string' ? { mapId: input.mapId } : {}),
  };
  return { ok: true, pack };
}

export const CUSTOM_MODS_STORAGE_KEY = 'stealth-game:custom-mods:v1';
export const ENABLED_MODS_STORAGE_KEY = 'stealth-game:enabled-mods:v1';

export function loadSavedCustomMods(): ModPackDescriptor[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_MODS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ModPackDescriptor[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const res = validateModPack(parsed[i]);
      if (res.ok) valid.push(res.pack);
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveCustomMods(packs: readonly ModPackDescriptor[]): void {
  try {
    window.localStorage.setItem(CUSTOM_MODS_STORAGE_KEY, JSON.stringify(packs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadEnabledModIds(): string[] {
  try {
    const raw = window.localStorage.getItem(ENABLED_MODS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveEnabledModIds(ids: readonly string[]): void {
  try {
    window.localStorage.setItem(ENABLED_MODS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}
