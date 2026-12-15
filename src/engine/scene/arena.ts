import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColliderBox, VaultWall } from '../types';
import { makeGridTexture } from './textures';

export interface ArenaBuildContext {
  scene: THREE.Scene;
  maxAnisotropy: number;
  track: <T extends { dispose: () => void }>(res: T) => T;
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
}

export function buildArenaGeometry({
  scene,
  maxAnisotropy,
  track,
  colliders,
  vaultWalls,
}: ArenaBuildContext): void {
  const floorTex = track(makeGridTexture(maxAnisotropy));
  const matFloor = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }));
  const matWall = track(new THREE.MeshStandardMaterial({ color: 0x384152, roughness: 0.78 }));
  const matStep = track(new THREE.MeshStandardMaterial({ color: 0x525e73, roughness: 0.72 }));
  const matCrouch = track(new THREE.MeshStandardMaterial({ color: 0x6b5a4e, roughness: 0.75 }));
  const matVaultWall = track(new THREE.MeshStandardMaterial({ color: 0x7a4f3d, roughness: 0.80 }));
  const matVaultLedge = track(new THREE.MeshStandardMaterial({ color: 0xb89f86, roughness: 0.68 }));

  const geomBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  const pushCollider = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
    colliders.push({
      minX: cx - sx / 2,
      maxX: cx + sx / 2,
      minY: cy - sy / 2,
      maxY: cy + sy / 2,
      minZ: cz - sz / 2,
      maxZ: cz + sz / 2,
    });
  };

  const addBlock = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
  ) => {
    const geom = new THREE.BoxGeometry(sx, sy, sz);
    geom.translate(cx, cy, cz);
    let list = geomBuckets.get(mat);
    if (!list) {
      list = [];
      geomBuckets.set(mat, list);
    }
    list.push(geom);
    pushCollider(cx, cy, cz, sx, sy, sz);
  };

  const addVaultPiece = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(sx, sy, sz)), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene.add(mesh);
    pushCollider(cx, cy, cz, sx, sy, sz);
    return mesh;
  };

  // Ground
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(60, 60)), matFloor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.matrixAutoUpdate = false;
  floor.updateMatrix();
  scene.add(floor);

  // Perimeter walls (30m x 30m arena, 5.4m tall for upper staircase balcony)
  addBlock(0, 2.7, -15, 30, 5.4, 0.5, matWall);
  addBlock(0, 2.7, 15, 30, 5.4, 0.5, matWall);
  addBlock(-15, 2.7, 0, 0.5, 5.4, 30, matWall);
  addBlock(15, 2.7, 0, 0.5, 5.4, 30, matWall);

  // Narrow Granny-style vault wall directly ahead of spawn (1.55m wide, 1.12m tall)
  addVaultPiece(0, 0.52, 2.225, 1.55, 1.04, 0.42, matVaultWall);
  addVaultPiece(0, 1.08, 2.225, 1.63, 0.08, 0.5, matVaultLedge);

  // Invisible raycast use box covering the vault wall with a short 0.14m zone above the 1.12m ledge
  const matVaultHit = track(new THREE.MeshBasicMaterial({ visible: false }));
  const vaultHit = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 1.26, 0.62)), matVaultHit);
  vaultHit.position.set(0, 0.63, 2.225);
  vaultHit.castShadow = false;
  vaultHit.receiveShadow = false;
  vaultHit.matrixAutoUpdate = false;
  vaultHit.updateMatrix();
  vaultHit.updateMatrixWorld(true);
  scene.add(vaultHit);

  vaultWalls.push({
    minX: -0.775,
    maxX: 0.775,
    minZ: 1.975,
    maxZ: 2.475,
    topY: 1.12,
    centerX: 0,
    meshes: [vaultHit],
  });

  // Corner / wall-slide pillars
  addBlock(-5, 1.4, -2.5, 2.2, 2.8, 2.2, matWall);
  addBlock(5.5, 1.4, -4, 3.0, 2.8, 1.0, matWall);

  // Small step-up stairs & low platform (0.72m)
  addBlock(7.5, 0.12, 3.0, 3.0, 0.24, 1.2, matStep);
  addBlock(7.5, 0.24, 1.8, 3.0, 0.48, 1.2, matStep);
  addBlock(7.5, 0.36, 0.2, 3.0, 0.72, 2.0, matStep);

  // Big staircase (14 steps x 0.24m rise = 3.36m high) & open upper balcony for big drops
  for (let i = 0; i < 14; i++) {
    const topY = (i + 1) * 0.24;
    addBlock(12.4, topY * 0.5, 11.4 - i * 0.66, 2.6, topY, 0.66, matStep);
  }
  addBlock(12.0, 3.18, -1.6, 3.4, 0.36, 8.2, matVaultLedge);
  addBlock(10.55, 1.5, -5.4, 0.45, 3.0, 0.45, matWall);
  addBlock(10.55, 1.5, 2.1, 0.45, 3.0, 0.45, matWall);
  addBlock(13.45, 1.5, -5.4, 0.45, 3.0, 0.45, matWall);

  // Crouch-under arch (1.08m clearance -> must crouch to pass, blocks standing up underneath)
  addBlock(-5.5, 1.38, -7.5, 3.4, 0.6, 2.2, matCrouch);
  addBlock(-7.0, 0.54, -7.5, 0.4, 1.08, 2.2, matCrouch);
  addBlock(-4.0, 0.54, -7.5, 0.4, 1.08, 2.2, matCrouch);

  // Emit 1 merged static mesh per material
  for (const [mat, parts] of geomBuckets) {
    const merged = track(mergeGeometries(parts, false));
    for (let i = 0; i < parts.length; i++) parts[i].dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene.add(mesh);
  }
}
