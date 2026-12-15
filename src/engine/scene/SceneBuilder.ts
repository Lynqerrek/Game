import * as THREE from 'three';
import { ClimbLadder, ColliderBox, HidingBed, HidingCabinet, HidingLocker, SceneDoor, VaultWall } from '../types';
import { buildArenaGeometry } from './arena';
import { buildHidingBed } from './bedMesh';
import { buildHidingCabinet } from './cabinetMesh';
import { buildDoorWithWalls } from './doorMesh';
import { buildClimbLadder } from './ladderMesh';
import { buildHidingLocker } from './lockerMesh';

export interface BuiltScene {
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  lockers: HidingLocker[];
  cabinets: HidingCabinet[];
  beds: HidingBed[];
  ladders: ClimbLadder[];
  doors: SceneDoor[];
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
  const ladders: ClimbLadder[] = [];
  const doors: SceneDoor[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  buildArenaGeometry({
    scene,
    maxAnisotropy,
    track,
    colliders,
    vaultWalls,
  });

  buildHidingLocker({
    scene,
    track,
    colliders,
    lockers,
    cx: -3.2,
    cz: 2.2,
    rotY: 0,
  });

  buildHidingCabinet({
    scene,
    track,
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
    colliders,
    beds,
    cx: 3.4,
    cz: 2.3,
    rotY: 0,
  });

  buildClimbLadder({
    scene,
    track,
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
    colliders,
    doors,
    cx: 0,
    cz: -4.0,
    rotY: 0,
  });

  return {
    colliders,
    vaultWalls,
    lockers,
    cabinets,
    beds,
    ladders,
    doors,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
