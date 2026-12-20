import { createEnemyAIMod, type CustomEnemyBlueprint } from './aiFactory';
import { defineMod } from './helpers';
import type { ModConfigOverrides } from './config';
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

export const CUSTOM_MODS_STORAGE_KEY = 'stealth-game:custom-mods:v1';
export const ENABLED_MODS_STORAGE_KEY = 'stealth-game:enabled-mods:v1';

export function loadSavedCustomMods(): ModPackDescriptor[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_MODS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is ModPackDescriptor => Boolean(p && typeof p.id === 'string' && typeof p.name === 'string'),
    );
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
