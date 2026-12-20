import * as THREE from 'three';
import {
  ClimbLadder,
  ColliderBox,
  HidingBed,
  HidingCabinet,
  HidingChest,
  HidingLocker,
  PickupItem,
  SceneDoor,
  VaultWall,
} from '../types';
import { buildArenaGeometry } from './arena';
import { buildMapGeometry, type MapDefinition } from './maps';
import { createSharedSceneMaterials } from './meshHelpers';
import {
  DEFAULT_SCENE_LAYOUT,
  ScenePropBuildEnv,
  ScenePropDescriptor,
  spawnSceneProp,
} from './propRegistry';
import type { ModSceneContext } from '../modding/registry';

export interface SceneBuildOptions {
  /** Override the declarative prop layout (defaults to DEFAULT_SCENE_LAYOUT). */
  layout?: readonly ScenePropDescriptor[];
  /** Set to false to build a completely custom map without the default test arena. */
  includeArena?: boolean;
  /** Optional declarative map definition (geometry, lights, props, bounds). */
  map?: MapDefinition;
  /** Optional mod hook invoked after base props are placed. */
  extendScene?: (ctx: ModSceneContext) => void;
}

export interface BuiltScene {
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  lockers: HidingLocker[];
  cabinets: HidingCabinet[];
  beds: HidingBed[];
  chests: HidingChest[];
  ladders: ClimbLadder[];
  doors: SceneDoor[];
  pickups: PickupItem[];
  dispose: () => void;
}

export function buildMovementTestScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  options: SceneBuildOptions = {},
): BuiltScene {
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: ColliderBox[] = [];
  const vaultWalls: VaultWall[] = [];
  const lockers: HidingLocker[] = [];
  const cabinets: HidingCabinet[] = [];
  const beds: HidingBed[] = [];
  const chests: HidingChest[] = [];
  const ladders: ClimbLadder[] = [];
  const doors: SceneDoor[] = [];
  const pickups: PickupItem[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };
  const materials = createSharedSceneMaterials(track);

  const env: ScenePropBuildEnv = {
    scene,
    maxAnisotropy,
    track,
    materials,
    colliders,
    vaultWalls,
    lockers,
    cabinets,
    beds,
    chests,
    ladders,
    doors,
    pickups,
  };

  const activeMap = options.map;
  const shouldIncludeArena =
    options.includeArena !== undefined
      ? options.includeArena
      : activeMap?.includeArena !== undefined
        ? activeMap.includeArena
        : true;

  if (shouldIncludeArena) {
    buildArenaGeometry({
      scene,
      maxAnisotropy,
      track,
      materials,
      colliders,
      vaultWalls,
    });
  }

  if (activeMap) {
    buildMapGeometry({ scene, maxAnisotropy, track, materials, colliders }, activeMap);
  }

  const baseProps: readonly ScenePropDescriptor[] =
    options.layout ??
    (activeMap
      ? activeMap.includeDefaultProps !== false
        ? [...DEFAULT_SCENE_LAYOUT, ...(activeMap.props ?? [])]
        : (activeMap.props ?? [])
      : DEFAULT_SCENE_LAYOUT);
  for (let i = 0; i < baseProps.length; i++) {
    spawnSceneProp(baseProps[i], env);
  }

  if (options.extendScene) {
    options.extendScene({
      ...env,
      renderer,
      spawnProp: (descriptor) => {
        spawnSceneProp(descriptor, env);
      },
    });
  }

  return {
    colliders,
    vaultWalls,
    lockers,
    cabinets,
    beds,
    chests,
    ladders,
    doors,
    pickups,
    dispose: () => {
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
