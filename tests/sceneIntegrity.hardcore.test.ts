import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { createFullSceneRig } from './helpers/testHarness';

describe('Hardcore Scene Geometry, Colliders & Disposal Integrity', () => {
  it('builds valid non-degenerate colliders and raycastable interactables for all scene props', () => {
    const rig = createFullSceneRig();
    try {
      const { built } = rig;
      assert.ok(built.colliders.length >= 25, 'Expected full set of arena + prop colliders');
      assert.equal(built.vaultWalls.length, 1);
      assert.equal(built.lockers.length, 1);
      assert.equal(built.cabinets.length, 2);
      assert.equal(built.beds.length, 1);
      assert.equal(built.chests.length, 1);
      assert.equal(built.ladders.length, 1);
      assert.equal(built.doors.length, 1);
      assert.equal(built.pickups.length, 1);

      for (let i = 0; i < built.colliders.length; i++) {
        const b = built.colliders[i];
        assert.ok(
          Number.isFinite(b.minX) &&
            Number.isFinite(b.maxX) &&
            Number.isFinite(b.minY) &&
            Number.isFinite(b.maxY) &&
            Number.isFinite(b.minZ) &&
            Number.isFinite(b.maxZ),
          `Collider ${i} has non-finite bounds`,
        );
        assert.ok(b.minX < b.maxX, `Collider ${i} degenerate X`);
        assert.ok(b.minY < b.maxY, `Collider ${i} degenerate Y`);
        assert.ok(b.minZ < b.maxZ, `Collider ${i} degenerate Z`);
      }

      const raycaster = new THREE.Raycaster();
      const hitList: THREE.Intersection[] = [];

      // Every interactable mesh list must be non-empty and respond to raycasting
      const groups: Array<{ name: string; meshes: THREE.Object3D[]; origin: THREE.Vector3; dir: THREE.Vector3 }> = [
        {
          name: 'vaultWall',
          meshes: built.vaultWalls[0].meshes,
          origin: new THREE.Vector3(0, 1.4, 3.2),
          dir: new THREE.Vector3(0, -0.35, -1).normalize(),
        },
        {
          name: 'locker',
          meshes: built.lockers[0].interactMeshes,
          origin: new THREE.Vector3(built.lockers[0].centerX, 1.4, built.lockers[0].centerZ + 1.5),
          dir: new THREE.Vector3(0, -0.1, -1).normalize(),
        },
        {
          name: 'singleCabinet',
          meshes: built.cabinets[0].interactMeshes,
          origin: new THREE.Vector3(built.cabinets[0].centerX, 1.4, built.cabinets[0].centerZ + 1.5),
          dir: new THREE.Vector3(0, -0.5, -1).normalize(),
        },
        {
          name: 'doubleCabinet',
          meshes: built.cabinets[1].interactMeshes,
          origin: new THREE.Vector3(built.cabinets[1].centerX, 1.4, built.cabinets[1].centerZ + 1.5),
          dir: new THREE.Vector3(0, -0.5, -1).normalize(),
        },
        {
          name: 'bed',
          meshes: built.beds[0].interactMeshes,
          origin: new THREE.Vector3(built.beds[0].centerX + 1.3, 1.4, built.beds[0].centerZ),
          dir: new THREE.Vector3(-1, -0.6, 0).normalize(),
        },
        {
          name: 'chest',
          meshes: built.chests[0].interactMeshes,
          origin: new THREE.Vector3(built.chests[0].centerX, 1.4, built.chests[0].centerZ + 1.3),
          dir: new THREE.Vector3(0, -0.55, -1).normalize(),
        },
        {
          name: 'ladder',
          meshes: built.ladders[0].interactMeshes,
          origin: new THREE.Vector3(
            built.ladders[0].bottomX,
            1.4,
            built.ladders[0].bottomZ,
          ),
          dir: new THREE.Vector3(-built.ladders[0].outX, 0, -built.ladders[0].outZ).normalize(),
        },
        {
          name: 'door',
          meshes: built.doors[0].interactMeshes,
          origin: new THREE.Vector3(built.doors[0].centerX, 1.4, built.doors[0].centerZ + 1.2),
          dir: new THREE.Vector3(0, -0.2, -1).normalize(),
        },
        {
          name: 'pickup',
          meshes: built.pickups[0].interactMeshes,
          origin: new THREE.Vector3(built.pickups[0].centerX, 1.4, built.pickups[0].centerZ + 1.1),
          dir: new THREE.Vector3(0, -0.5, -1).normalize(),
        },
      ];

      for (const g of groups) {
        assert.ok(g.meshes.length > 0, `${g.name} has empty interactMeshes`);
        raycaster.set(g.origin, g.dir);
        raycaster.far = 3.0;
        hitList.length = 0;
        raycaster.intersectObjects(g.meshes, false, hitList);
        assert.ok(hitList.length > 0, `${g.name} interactMeshes failed raycast check`);
      }

      const metricWallCollider = built.colliders.find(
        (b) => b.minX < 0 && b.maxX > 0 && b.minZ < 11.4 && b.maxZ > 11.4 && b.maxY >= 2.0,
      );
      assert.ok(metricWallCollider, 'Expected metric height wall collider at (0, 11.4)');
      assert.ok(
        metricWallCollider.minZ > 8,
        `Expected metric height wall to be behind spawn (z=8, yaw=0), got minZ=${metricWallCollider.minZ}`,
      );
    } finally {
      rig.dispose();
    }
  });
});
