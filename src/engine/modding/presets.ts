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
  DEFAULT_HUD_PROMPTS,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_RENDERER_CONFIG,
  type ModConfigOverrides,
} from './config';
import { defineMod } from './helpers';
import type { GameMod } from './registry';

export interface ModPackDescriptor {
  id: string;
  name: string;
  description: string;
  category: 'Replace AI' | 'Extra AI' | 'Gameplay' | 'Custom';
  enabledByDefault?: boolean;
  config?: ModConfigOverrides;
  replaceAI?: CustomEnemyBlueprint;
  extraAIs?: readonly CustomEnemyBlueprint[];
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
]);

/** Converts a serializable ModPackDescriptor (from built-ins, UI creator, or JSON) into a GameMod. */
export function buildModFromPack(pack: ModPackDescriptor, priority = 0): GameMod {
  if (pack.replaceAI && !pack.config && (!pack.extraAIs || pack.extraAIs.length === 0)) {
    return createEnemyAIMod({ ...pack.replaceAI, replaceDefault: true }, priority);
  }
  const base = defineMod({
    id: pack.id,
    name: pack.name,
    description: pack.description,
    priority,
    config: pack.config,
    extraAIs: pack.extraAIs,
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
          new Set(['keyLight', 'rimLight']),
        );
        if (err) return err;
        const lightObj = sectionVal as Record<string, unknown>;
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
