import type * as THREE from 'three';
import type { ControllerSceneRefs, ControllerSystems } from '../controller/actionRouter';
import type { InteractTrigger } from '../controller/input';
import type { PlayerMotionState } from '../controller/state';
import type { ResourceTracker, SharedSceneMaterials } from '../scene/meshHelpers';
import type { ScenePropDescriptor } from '../scene/propRegistry';
import type { ControllerState } from '../types';
import {
  cloneDefaultWorldConfig,
  mergeModConfig,
  ModConfigOverrides,
  ResolvedWorldConfig,
} from './config';

export interface ModSceneContext extends ControllerSceneRefs {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  maxAnisotropy: number;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  spawnProp: (descriptor: ScenePropDescriptor) => void;
}

export interface ModRuntimeContext {
  scene?: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  viewModelCamera: THREE.PerspectiveCamera;
  state: PlayerMotionState;
  systems: ControllerSystems;
  refs: ControllerSceneRefs;
  config: ResolvedWorldConfig;
}

export interface GameMod {
  id: string;
  name?: string;
  version?: string;
  config?: ModConfigOverrides;
  extendScene?: (ctx: ModSceneContext) => void;
  createSystems?: (defaults: ControllerSystems) => Partial<ControllerSystems>;
  onInit?: (ctx: ModRuntimeContext) => void | (() => void);
  onBeforeUpdate?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterUpdate?: (dt: number, state: ControllerState, ctx: ModRuntimeContext) => void;
  /** Return true to intercept and skip default interaction routing for this trigger. */
  onInteract?: (trigger: InteractTrigger, ctx: ModRuntimeContext) => boolean | void;
  onStateChange?: (state: ControllerState, ctx: ModRuntimeContext) => void;
  onDispose?: (ctx: ModRuntimeContext) => void;
}

export interface ControllerModHooks {
  onBeforeUpdate?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterUpdate?: (dt: number, state: ControllerState, ctx: ModRuntimeContext) => void;
  onInteract?: (trigger: InteractTrigger, ctx: ModRuntimeContext) => boolean | void;
  onStateChange?: (state: ControllerState, ctx: ModRuntimeContext) => void;
  onDispose?: (ctx: ModRuntimeContext) => void;
}

export interface ComposedMods {
  mods: readonly GameMod[];
  config: ResolvedWorldConfig;
  hasMods: boolean;
  extendScene?: (ctx: ModSceneContext) => void;
  applySystemOverrides: (defaults: ControllerSystems) => ControllerSystems;
  initAll: (ctx: ModRuntimeContext) => () => void;
  hooks?: ControllerModHooks;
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
  const mods = Array.from(byId.values());

  let config = cloneDefaultWorldConfig();
  for (let i = 0; i < mods.length; i++) {
    config = mergeModConfig(config, mods[i].config);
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

  const hasAnyHook =
    beforeHooks.length > 0 ||
    afterHooks.length > 0 ||
    interactHooks.length > 0 ||
    stateHooks.length > 0 ||
    disposeHooks.length > 0;

  return {
    mods,
    config,
    hasMods: mods.length > 0,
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
  };
}
