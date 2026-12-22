import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { createFullSceneRig } from './helpers/testHarness';

interface WorldTri {
  meshName: string;
  v0: THREE.Vector3;
  v1: THREE.Vector3;
  v2: THREE.Vector3;
  normal: THREE.Vector3;
  planeD: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function collectVisibleWorldTriangles(root: THREE.Object3D): WorldTri[] {
  root.updateMatrixWorld(true);
  const out: WorldTri[] = [];
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();

  root.traverse((obj) => {
    if (!obj.visible) return;
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    const hiddenMat = Array.isArray(mat)
      ? mat.length > 0 && mat.every((m) => m.visible === false)
      : mat && mat.visible === false;
    if (hiddenMat) return;

    const geom = obj.geometry as THREE.BufferGeometry | undefined;
    const pos = geom?.getAttribute('position');
    if (!pos) return;

    const index = geom!.getIndex();
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    const name = obj.name || `mesh#${obj.id}`;

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      p0.fromBufferAttribute(pos, i0).applyMatrix4(obj.matrixWorld);
      p1.fromBufferAttribute(pos, i1).applyMatrix4(obj.matrixWorld);
      p2.fromBufferAttribute(pos, i2).applyMatrix4(obj.matrixWorld);

      e1.subVectors(p1, p0);
      e2.subVectors(p2, p0);
      const normal = new THREE.Vector3().crossVectors(e1, e2);
      const area2 = normal.length();
      if (area2 < 1e-8) continue;
      normal.divideScalar(area2);

      out.push({
        meshName: name,
        v0: p0.clone(),
        v1: p1.clone(),
        v2: p2.clone(),
        normal,
        planeD: normal.dot(p0),
        minX: Math.min(p0.x, p1.x, p2.x),
        maxX: Math.max(p0.x, p1.x, p2.x),
        minY: Math.min(p0.y, p1.y, p2.y),
        maxY: Math.max(p0.y, p1.y, p2.y),
        minZ: Math.min(p0.z, p1.z, p2.z),
        maxZ: Math.max(p0.z, p1.z, p2.z),
      });
    }
  });
  return out;
}

function pointInTri3D(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3): boolean {
  const edge = new THREE.Vector3();
  const vp = new THREE.Vector3();
  const cross = new THREE.Vector3();

  edge.subVectors(b, a);
  vp.subVectors(p, a);
  cross.crossVectors(edge, vp);
  if (cross.dot(n) < -1e-5) return false;

  edge.subVectors(c, b);
  vp.subVectors(p, b);
  cross.crossVectors(edge, vp);
  if (cross.dot(n) < -1e-5) return false;

  edge.subVectors(a, c);
  vp.subVectors(p, c);
  cross.crossVectors(edge, vp);
  return cross.dot(n) >= -1e-5;
}

function coplanarTriOverlapAreaCheck(a: WorldTri, b: WorldTri): boolean {
  // Sample points & edge midpoints inside both triangles along the shared plane
  const samplesA = [
    a.v0.clone().add(a.v1).add(a.v2).multiplyScalar(1 / 3),
    a.v0.clone().lerp(a.v1, 0.5).lerp(a.v2, 0.25),
    a.v1.clone().lerp(a.v2, 0.5).lerp(a.v0, 0.25),
    a.v2.clone().lerp(a.v0, 0.5).lerp(a.v1, 0.25),
  ];
  for (const s of samplesA) {
    if (pointInTri3D(s, b.v0, b.v1, b.v2, b.normal)) return true;
  }
  const samplesB = [
    b.v0.clone().add(b.v1).add(b.v2).multiplyScalar(1 / 3),
    b.v0.clone().lerp(b.v1, 0.5).lerp(b.v2, 0.25),
    b.v1.clone().lerp(b.v2, 0.5).lerp(b.v0, 0.25),
    b.v2.clone().lerp(b.v0, 0.5).lerp(b.v1, 0.25),
  ];
  for (const s of samplesB) {
    if (pointInTri3D(s, a.v0, a.v1, a.v2, a.normal)) return true;
  }
  return false;
}

function findCoplanarZFightingOverlaps(tris: WorldTri[]): string[] {
  const sorted = [...tris].sort((a, b) => a.minX - b.minX);
  const hits: string[] = [];
  const planeEps = 0.0004;

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.minX > a.maxX + planeEps) break;
      if (a.maxY < b.minY - planeEps || b.maxY < a.minY - planeEps) continue;
      if (a.maxZ < b.minZ - planeEps || b.maxZ < a.minZ - planeEps) continue;

      if (a.normal.dot(b.normal) < 0.999) continue;
      if (Math.abs(a.planeD - b.planeD) > planeEps) continue;

      if (coplanarTriOverlapAreaCheck(a, b)) {
        hits.push(
          `${a.meshName} vs ${b.meshName} plane=${a.planeD.toFixed(4)} norm=(${a.normal.x.toFixed(2)},${a.normal.y.toFixed(2)},${a.normal.z.toFixed(2)})`,
        );
      }
    }
  }
  return hits;
}

describe('Hardcore Scene Geometry, Colliders & Disposal Integrity', () => {
  it('builds valid non-degenerate colliders and raycastable interactables for all scene props', () => {
    const rig = createFullSceneRig();
    try {
      const { built } = rig;
      assert.ok(built.colliders.length >= 25, 'Expected full set of arena + prop colliders');
      assert.equal(built.vaultWalls.length, 1);
      assert.equal(built.lockers.length, 1);
      assert.equal(built.cabinets.length, 0);
      assert.equal(built.beds.length, 1);
      assert.equal(built.chests.length, 1);
      assert.equal(built.ladders.length, 1);
      assert.equal(built.doors.length, 4); // 1 room door + 1 single cabinet door + 2 double cabinet doors
      assert.equal(built.pickups.length, 8);
      assert.ok(built.pickups.some((p) => p.kind === 'pepper_spray' && p.maxUses === 5));
      assert.ok(built.pickups.some((p) => p.kind === 'cursed'));
      assert.ok(built.pickups.some((p) => p.kind === 'shotgun' && p.maxUses === 2));
      assert.equal(
        built.pickups.filter((p) => p.kind === 'shotgun_ammo').length,
        4,
        'Expected 4 laying shotgun ammo shells',
      );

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
          name: 'singleCabinetDoor',
          meshes: built.doors[1].interactMeshes,
          origin: new THREE.Vector3(built.doors[1].centerX, 1.0, built.doors[1].centerZ + 1.1),
          dir: new THREE.Vector3(0, -0.5, -1).normalize(),
        },
        {
          name: 'doubleCabinetDoor',
          meshes: built.doors[2].interactMeshes,
          origin: new THREE.Vector3(built.doors[2].centerX, 1.0, built.doors[2].centerZ + 1.1),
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
          origin: new THREE.Vector3(built.ladders[0].bottomX, 1.4, built.ladders[0].bottomZ),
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

  it('has zero coplanar overlapping faces (Z-fighting) across all visible scene geometry', () => {
    // First validate the detector itself catches an intentionally coplanar pair
    const probeRoot = new THREE.Group();
    const probeMat = new THREE.MeshBasicMaterial();
    const boxA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), probeMat);
    const boxB = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), probeMat);
    probeRoot.add(boxA, boxB);
    const probeHits = findCoplanarZFightingOverlaps(collectVisibleWorldTriangles(probeRoot));
    boxA.geometry.dispose();
    boxB.geometry.dispose();
    probeMat.dispose();
    assert.ok(probeHits.length > 0, 'Z-fighting probe must detect coplanar faces');

    const rig = createFullSceneRig();
    try {
      const tris = collectVisibleWorldTriangles(rig.scene);
      assert.ok(tris.length > 200, 'Expected full scene geometry triangles');
      const overlaps = findCoplanarZFightingOverlaps(tris);
      assert.equal(
        overlaps.length,
        0,
        `Found ${overlaps.length} coplanar Z-fighting face overlaps:\n${overlaps.slice(0, 10).join('\n')}`,
      );
    } finally {
      rig.dispose();
    }
  });
});
