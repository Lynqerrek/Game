import * as THREE from 'three';
import { ColliderBox, HidingBed, HidingLocker, VaultWall } from '../types';
import { buildArenaGeometry } from './arena';
import { buildHidingBed } from './bedMesh';
import { buildHidingLocker } from './lockerMesh';

export interface BuiltScene {
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  lockers: HidingLocker[];
  beds: HidingBed[];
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
  const beds: HidingBed[] = [];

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

  buildHidingBed({
    scene,
    track,
    colliders,
    beds,
    cx: 3.4,
    cz: 2.3,
    rotY: 0,
  });

  return {
    colliders,
    vaultWalls,
    lockers,
    beds,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
