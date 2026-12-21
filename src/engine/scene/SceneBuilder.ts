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
import { buildCreakSpots, CreakSpot } from './creakSpots';
import { createSharedSceneMaterials } from './meshHelpers';
import {
  DEFAULT_SCENE_LAYOUT,
  ScenePropBuildEnv,
  ScenePropDescriptor,
  spawnSceneProp,
} from './propRegistry';

export interface SceneBuildOptions {
  /** Override the declarative prop layout (defaults to DEFAULT_SCENE_LAYOUT). */
  layout?: readonly ScenePropDescriptor[];
  /** Set to false to omit the default test arena geometry. */
  includeArena?: boolean;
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
  creakSpots: CreakSpot[];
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

  let creakSpots: CreakSpot[] = [];
  if (options.includeArena !== false) {
    buildArenaGeometry({
      scene,
      maxAnisotropy,
      track,
      materials,
      colliders,
      vaultWalls,
    });
    creakSpots = buildCreakSpots(scene, maxAnisotropy, track, undefined, colliders);
  }

  const baseProps: readonly ScenePropDescriptor[] = options.layout ?? DEFAULT_SCENE_LAYOUT;
  for (let i = 0; i < baseProps.length; i++) {
    spawnSceneProp(baseProps[i], env);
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
    creakSpots,
    dispose: () => {
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
