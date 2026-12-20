import type * as THREE from 'three';
import type {
  EnemyAIController,
  EnemyAISnapshot,
  EnemyNoiseOptions,
  SimpleEnemyAIOptions,
} from '../ai/types';
import type { ControllerSceneRefs, ControllerSystems } from '../controller/actionRouter';
import type { InteractTrigger } from '../controller/input';
import type { DropImpactEvent } from '../controller/pickupDrop';
import type { PlayerMotionState } from '../controller/state';
import type { EnemyMeshHandle } from '../scene/enemyMesh';
import type { ResourceTracker, SharedSceneMaterials } from '../scene/meshHelpers';
import type { ScenePropDescriptor } from '../scene/propRegistry';
import type { MapDefinition } from '../scene/maps';
import type { ColliderBox, ControllerState, SceneDoor } from '../types';
import {
  cloneDefaultWorldConfig,
  mergeModConfig,
  ModConfigOverrides,
  ResolvedWorldConfig,
} from './config';
import type { CustomEnemyBlueprint } from './aiFactory';
import type { ModEventBus } from './events';

export interface ModSceneContext extends ControllerSceneRefs {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  maxAnisotropy: number;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  spawnProp: (descriptor: ScenePropDescriptor) => void;
  config?: ResolvedWorldConfig;
  events?: ModEventBus;
  services?: Map<string, unknown>;
}

export interface ModRuntimeContext {
  scene?: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  viewModelCamera: THREE.PerspectiveCamera;
  state: PlayerMotionState;
  systems: ControllerSystems;
  refs: ControllerSceneRefs;
  config: ResolvedWorldConfig;
  renderer?: THREE.WebGLRenderer;
  enemyAI?: EnemyAIController;
  enemyMesh?: EnemyMeshHandle;
  extraAIs?: readonly EnemyAIController[];
  extraEnemyMeshes?: readonly EnemyMeshHandle[];
  allAIs?: readonly EnemyAIController[];
  events?: ModEventBus;
  services?: Map<string, unknown>;
  emitNoise?: (x: number, z: number, options?: EnemyNoiseOptions) => boolean;
  getAiSnapshot?: () => EnemyAISnapshot | null;
  getAllAiSnapshots?: () => readonly EnemyAISnapshot[];
}

export interface GameMod {
  id: string;
  name?: string;
  version?: string;
  description?: string;
  author?: string;
  /** Lower values load and run first (defaults to 0). */
  priority?: number;
  /** Set to false to disable without unregistering (defaults to true). */
  enabled?: boolean;
  config?: ModConfigOverrides;
  includeArena?: boolean;
  sceneLayout?: readonly ScenePropDescriptor[];
  /** Optional custom map definition provided by this mod. */
  map?: MapDefinition;
  /** Optional map ID to activate (built-in or registered). */
  mapId?: string;
  extendScene?: (ctx: ModSceneContext) => void;
  createSystems?: (defaults: ControllerSystems) => Partial<ControllerSystems>;
  createEnemyMesh?: (scene: THREE.Scene, config: ResolvedWorldConfig) => EnemyMeshHandle;
  createEnemyAI?: (
    colliders: ColliderBox[],
    defaults: SimpleEnemyAIOptions,
    ctx: { doors: SceneDoor[]; mesh: EnemyMeshHandle; config: ResolvedWorldConfig },
  ) => EnemyAIController;
  /** Additional enemy AIs spawned alongside the default AI. */
  extraAIs?: readonly CustomEnemyBlueprint[];
  onInit?: (ctx: ModRuntimeContext) => void | (() => void);
  onBeforeUpdate?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterUpdate?: (dt: number, state: ControllerState, ctx: ModRuntimeContext) => void;
  /** Return true to intercept and skip default interaction routing for this trigger. */
  onInteract?: (trigger: InteractTrigger, ctx: ModRuntimeContext) => boolean | void;
  onStateChange?: (state: ControllerState, ctx: ModRuntimeContext) => void;
  onAiUpdate?: (snapshot: EnemyAISnapshot, dt: number, ctx: ModRuntimeContext) => void;
  onNoise?: (
    x: number,
    z: number,
    options: EnemyNoiseOptions | undefined,
    heard: boolean,
    ctx: ModRuntimeContext,
  ) => void;
  onItemImpact?: (event: DropImpactEvent, ctx: ModRuntimeContext) => void;
  onBeforeRender?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterRender?: (dt: number, ctx: ModRuntimeContext) => void;
  onDispose?: (ctx: ModRuntimeContext) => void;
}

export interface ControllerModHooks {
  onBeforeUpdate?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterUpdate?: (dt: number, state: ControllerState, ctx: ModRuntimeContext) => void;
  onInteract?: (trigger: InteractTrigger, ctx: ModRuntimeContext) => boolean | void;
  onStateChange?: (state: ControllerState, ctx: ModRuntimeContext) => void;
  onDispose?: (ctx: ModRuntimeContext) => void;
}

export interface EngineModHooks {
  onAiUpdate?: (snapshot: EnemyAISnapshot, dt: number, ctx: ModRuntimeContext) => void;
  onNoise?: (
    x: number,
    z: number,
    options: EnemyNoiseOptions | undefined,
    heard: boolean,
    ctx: ModRuntimeContext,
  ) => void;
  onItemImpact?: (event: DropImpactEvent, ctx: ModRuntimeContext) => void;
  onBeforeRender?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterRender?: (dt: number, ctx: ModRuntimeContext) => void;
}

export interface ComposedMods {
  mods: readonly GameMod[];
  config: ResolvedWorldConfig;
  hasMods: boolean;
  includeArena?: boolean;
  sceneLayout?: readonly ScenePropDescriptor[];
  map?: MapDefinition;
  mapId?: string;
  createEnemyMesh?: GameMod['createEnemyMesh'];
  createEnemyAI?: GameMod['createEnemyAI'];
  extraAIs: readonly CustomEnemyBlueprint[];
  extendScene?: (ctx: ModSceneContext) => void;
  applySystemOverrides: (defaults: ControllerSystems) => ControllerSystems;
  initAll: (ctx: ModRuntimeContext) => () => void;
  hooks?: ControllerModHooks;
  engineHooks?: EngineModHooks;
}

const registeredMods = new Map<string, GameMod>();

export function registerMod(mod: GameMod): () => void {
  registeredMods.set(mod.id, mod);
  return () => unregisterMod(mod.id);
}

export function unregisterMod(id: string): void {
  registeredMods.delete(id);
}

export function getRegisteredMods(): GameMod[] {
  return Array.from(registeredMods.values());
}

export function clearRegisteredMods(): void {
  registeredMods.clear();
}

export function composeMods(
  explicitMods: readonly GameMod[] = [],
  configOverrides?: ModConfigOverrides,
  includeRegistered = true,
): ComposedMods {
  const byId = new Map<string, GameMod>();
  if (includeRegistered) {
    for (const [id, mod] of registeredMods) {
      byId.set(id, mod);
    }
  }
  for (let i = 0; i < explicitMods.length; i++) {
    const mod = explicitMods[i];
    byId.set(mod.id, mod);
  }
  const mods = Array.from(byId.values())
    .filter((mod) => mod.enabled !== false)
    .map((mod, index) => ({ mod, index }))
    .sort((a, b) => {
      const pa = a.mod.priority ?? 0;
      const pb = b.mod.priority ?? 0;
      return pa !== pb ? pa - pb : a.index - b.index;
    })
    .map((entry) => entry.mod);

  let config = cloneDefaultWorldConfig();
  let includeArena: boolean | undefined;
  let sceneLayout: readonly ScenePropDescriptor[] | undefined;
  let map: MapDefinition | undefined;
  let mapId: string | undefined;
  let createEnemyMesh: GameMod['createEnemyMesh'];
  let createEnemyAI: GameMod['createEnemyAI'];
  const extraAIs: CustomEnemyBlueprint[] = [];

  for (let i = 0; i < mods.length; i++) {
    const mod = mods[i];
    config = mergeModConfig(config, mod.config);
    if (mod.includeArena !== undefined) includeArena = mod.includeArena;
    if (mod.sceneLayout !== undefined) sceneLayout = mod.sceneLayout;
    if (mod.map !== undefined) map = mod.map;
    if (mod.mapId !== undefined) mapId = mod.mapId;
    if (mod.createEnemyMesh) createEnemyMesh = mod.createEnemyMesh;
    if (mod.createEnemyAI) createEnemyAI = mod.createEnemyAI;
    if (mod.extraAIs && mod.extraAIs.length > 0) {
      for (let j = 0; j < mod.extraAIs.length; j++) {
        extraAIs.push(mod.extraAIs[j]);
      }
    }
  }
  if (configOverrides) {
    config = mergeModConfig(config, configOverrides);
  }

  const sceneExtenders = mods.map((m) => m.extendScene).filter(Boolean) as Array<
    (ctx: ModSceneContext) => void
  >;
  const beforeHooks = mods.map((m) => m.onBeforeUpdate).filter(Boolean) as Array<
    (dt: number, ctx: ModRuntimeContext) => void
  >;
  const afterHooks = mods.map((m) => m.onAfterUpdate).filter(Boolean) as Array<
    (dt: number, state: ControllerState, ctx: ModRuntimeContext) => void
  >;
  const interactHooks = mods.map((m) => m.onInteract).filter(Boolean) as Array<
    (trigger: InteractTrigger, ctx: ModRuntimeContext) => boolean | void
  >;
  const stateHooks = mods.map((m) => m.onStateChange).filter(Boolean) as Array<
    (state: ControllerState, ctx: ModRuntimeContext) => void
  >;
  const disposeHooks = mods.map((m) => m.onDispose).filter(Boolean) as Array<
    (ctx: ModRuntimeContext) => void
  >;
  const aiUpdateHooks = mods.map((m) => m.onAiUpdate).filter(Boolean) as Array<
    (snapshot: EnemyAISnapshot, dt: number, ctx: ModRuntimeContext) => void
  >;
  const noiseHooks = mods.map((m) => m.onNoise).filter(Boolean) as Array<
    (
      x: number,
      z: number,
      options: EnemyNoiseOptions | undefined,
      heard: boolean,
      ctx: ModRuntimeContext,
    ) => void
  >;
  const itemImpactHooks = mods.map((m) => m.onItemImpact).filter(Boolean) as Array<
    (event: DropImpactEvent, ctx: ModRuntimeContext) => void
  >;
  const beforeRenderHooks = mods.map((m) => m.onBeforeRender).filter(Boolean) as Array<
    (dt: number, ctx: ModRuntimeContext) => void
  >;
  const afterRenderHooks = mods.map((m) => m.onAfterRender).filter(Boolean) as Array<
    (dt: number, ctx: ModRuntimeContext) => void
  >;

  const hasAnyHook =
    beforeHooks.length > 0 ||
    afterHooks.length > 0 ||
    interactHooks.length > 0 ||
    stateHooks.length > 0 ||
    disposeHooks.length > 0;

  const hasAnyEngineHook =
    aiUpdateHooks.length > 0 ||
    noiseHooks.length > 0 ||
    itemImpactHooks.length > 0 ||
    beforeRenderHooks.length > 0 ||
    afterRenderHooks.length > 0;

  return {
    mods,
    config,
    hasMods: mods.length > 0,
    includeArena,
    sceneLayout,
    map,
    mapId,
    createEnemyMesh,
    createEnemyAI,
    extraAIs,
    extendScene:
      sceneExtenders.length > 0
        ? (ctx) => {
            for (let i = 0; i < sceneExtenders.length; i++) {
              sceneExtenders[i](ctx);
            }
          }
        : undefined,
    applySystemOverrides: (defaults) => {
      let current = defaults;
      for (let i = 0; i < mods.length; i++) {
        const factory = mods[i].createSystems;
        if (!factory) continue;
        const patch = factory(current);
        if (patch) current = { ...current, ...patch };
      }
      return current;
    },
    initAll: (ctx) => {
      const cleanups: Array<() => void> = [];
      for (let i = 0; i < mods.length; i++) {
        const cleanup = mods[i].onInit?.(ctx);
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      }
      return () => {
        for (let i = cleanups.length - 1; i >= 0; i--) {
          cleanups[i]();
        }
      };
    },
    hooks: hasAnyHook
      ? {
          onBeforeUpdate:
            beforeHooks.length > 0
              ? (dt, ctx) => {
                  for (let i = 0; i < beforeHooks.length; i++) {
                    beforeHooks[i](dt, ctx);
                  }
                }
              : undefined,
          onAfterUpdate:
            afterHooks.length > 0
              ? (dt, state, ctx) => {
                  for (let i = 0; i < afterHooks.length; i++) {
                    afterHooks[i](dt, state, ctx);
                  }
                }
              : undefined,
          onInteract:
            interactHooks.length > 0
              ? (trigger, ctx) => {
                  for (let i = 0; i < interactHooks.length; i++) {
                    if (interactHooks[i](trigger, ctx) === true) return true;
                  }
                  return false;
                }
              : undefined,
          onStateChange:
            stateHooks.length > 0
              ? (state, ctx) => {
                  for (let i = 0; i < stateHooks.length; i++) {
                    stateHooks[i](state, ctx);
                  }
                }
              : undefined,
          onDispose:
            disposeHooks.length > 0
              ? (ctx) => {
                  for (let i = 0; i < disposeHooks.length; i++) {
                    disposeHooks[i](ctx);
                  }
                }
              : undefined,
        }
      : undefined,
    engineHooks: hasAnyEngineHook
      ? {
          onAiUpdate:
            aiUpdateHooks.length > 0
              ? (snapshot, dt, ctx) => {
                  for (let i = 0; i < aiUpdateHooks.length; i++) {
                    aiUpdateHooks[i](snapshot, dt, ctx);
                  }
                }
              : undefined,
          onNoise:
            noiseHooks.length > 0
              ? (x, z, options, heard, ctx) => {
                  for (let i = 0; i < noiseHooks.length; i++) {
                    noiseHooks[i](x, z, options, heard, ctx);
                  }
                }
              : undefined,
          onItemImpact:
            itemImpactHooks.length > 0
              ? (event, ctx) => {
                  for (let i = 0; i < itemImpactHooks.length; i++) {
                    itemImpactHooks[i](event, ctx);
                  }
                }
              : undefined,
          onBeforeRender:
            beforeRenderHooks.length > 0
              ? (dt, ctx) => {
                  for (let i = 0; i < beforeRenderHooks.length; i++) {
                    beforeRenderHooks[i](dt, ctx);
                  }
                }
              : undefined,
          onAfterRender:
            afterRenderHooks.length > 0
              ? (dt, ctx) => {
                  for (let i = 0; i < afterRenderHooks.length; i++) {
                    afterRenderHooks[i](dt, ctx);
                  }
                }
              : undefined,
        }
      : undefined,
  };
}
