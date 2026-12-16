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
import { buildHidingBed } from './bedMesh';
import { buildHidingCabinet } from './cabinetMesh';
import { buildHidingChest } from './chestMesh';
import { buildDoorWithWalls } from './doorMesh';
import { buildClimbLadder } from './ladderMesh';
import { buildHidingLocker } from './lockerMesh';
import { createSharedSceneMaterials } from './meshHelpers';
import { buildMetricHeightWall } from './metricWallMesh';
import { buildTableWithTestItem } from './tableMesh';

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

  buildArenaGeometry({
    scene,
    maxAnisotropy,
    track,
    materials,
    colliders,
    vaultWalls,
  });

  buildHidingLocker({
    scene,
    track,
    materials,
    colliders,
    lockers,
    cx: -3.2,
    cz: 2.2,
    rotY: 0,
  });

  buildHidingCabinet({
    scene,
    track,
    materials,
    colliders,
    cabinets,
    cx: -6.2,
    cz: 2.2,
    rotY: 0,
    variant: 'single',
  });

  buildHidingCabinet({
    scene,
    track,
    materials,
    colliders,
    cabinets,
    cx: -8.2,
    cz: 2.2,
    rotY: 0,
    variant: 'double',
  });

  buildHidingBed({
    scene,
    track,
    materials,
    colliders,
    beds,
    cx: 3.4,
    cz: 2.3,
    rotY: 0,
  });

  buildHidingChest({
    scene,
    track,
    materials,
    colliders,
    chests,
    cx: 2.6,
    cz: 5.2,
    rotY: 0,
  });

  buildClimbLadder({
    scene,
    track,
    materials,
    colliders,
    ladders,
    edgeX: 10.3,
    edgeZ: -1.6,
    topY: 3.36,
    rotY: -Math.PI * 0.5,
  });

  buildDoorWithWalls({
    scene,
    track,
    materials,
    colliders,
    doors,
    cx: 0,
    cz: -4.0,
    rotY: 0,
  });

  buildMetricHeightWall({
    scene,
    maxAnisotropy,
    track,
    materials,
    colliders,
    cx: 0,
    cz: 11.4,
    rotY: 0,
  });

  buildTableWithTestItem({
    scene,
    track,
    materials,
    colliders,
    pickups,
    cx: -2.6,
    cz: 5.2,
    rotY: 0,
  });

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
