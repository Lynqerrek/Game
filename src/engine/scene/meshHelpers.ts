import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColliderBox } from '../types';

export type ResourceTracker = <T extends { dispose: () => void }>(res: T) => T;

export interface SharedSceneMaterials {
  wall: THREE.MeshStandardMaterial;
  hit: THREE.MeshBasicMaterial;
  cabinetInside: THREE.MeshStandardMaterial;
  cabinetCounter: THREE.MeshStandardMaterial;
  cabinetTrim: THREE.MeshStandardMaterial;
  cabinetHardware: THREE.MeshStandardMaterial;
}

export type LocalColliderAdder = (
  lx: number,
  ly: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
  disabled?: boolean,
  collisionMask?: ColliderBox['collisionMask'],
) => ColliderBox;

export function makeStandardMat(
  track: ResourceTracker,
  color: number,
  roughness: number,
  metalness = 0,
): THREE.MeshStandardMaterial {
  return track(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
}

export function createSharedSceneMaterials(track: ResourceTracker): SharedSceneMaterials {
  return {
    wall: makeStandardMat(track, 0x384152, 0.78),
    hit: track(new THREE.MeshBasicMaterial({ visible: false })),
    cabinetInside: makeStandardMat(track, 0x24211e, 0.9),
    cabinetCounter: makeStandardMat(track, 0x9b9286, 0.65),
    cabinetTrim: makeStandardMat(track, 0x3b332b, 0.76),
    cabinetHardware: makeStandardMat(track, 0xc4a464, 0.36, 0.72),
  };
}

export function createStaticPropGroup(
  scene: THREE.Scene,
  colliders: ColliderBox[],
  cx: number,
  cz: number,
  rotY: number,
): { group: THREE.Group; addCollider: LocalColliderAdder; cosR: number; sinR: number } {
  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  group.rotation.y = rotY;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  scene.add(group);

  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const addCollider: LocalColliderAdder = (
    lx,
    ly,
    lz,
    sx,
    sy,
    sz,
    disabled = false,
    collisionMask,
  ) =>
    pushLocalCollider(colliders, cx, cz, cosR, sinR, lx, ly, lz, sx, sy, sz, disabled, collisionMask);

  return { group, addCollider, cosR, sinR };
}

export function pushLocalCollider(
  colliders: ColliderBox[],
  cx: number,
  cz: number,
  cosR: number,
  sinR: number,
  lx: number,
  ly: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
  disabled = false,
  collisionMask?: ColliderBox['collisionMask'],
): ColliderBox {
  const wx = cx + lx * cosR + lz * sinR;
  const wz = cz - lx * sinR + lz * cosR;
  const worldSx = Math.abs(sx * cosR) + Math.abs(sz * sinR);
  const worldSz = Math.abs(sx * sinR) + Math.abs(sz * cosR);
  const box: ColliderBox = {
    minX: wx - worldSx * 0.5,
    maxX: wx + worldSx * 0.5,
    minY: ly - sy * 0.5,
    maxY: ly + sy * 0.5,
    minZ: wz - worldSz * 0.5,
    maxZ: wz + worldSz * 0.5,
    disabled,
    ...(collisionMask ? { collisionMask } : {}),
  };
  colliders.push(box);
  return box;
}

export function makeBoxPart(
  lx: number,
  ly: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
): THREE.BufferGeometry {
  const geom = new THREE.BoxGeometry(sx, sy, sz);
  geom.translate(lx, ly, lz);
  return geom;
}

export function attachStaticMesh(
  parent: THREE.Object3D,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  parent.add(mesh);
  return mesh;
}

export function mergeStaticParts(
  track: ResourceTracker,
  parent: THREE.Object3D,
  parts: THREE.BufferGeometry[],
  mat: THREE.Material,
): THREE.Mesh {
  const merged = track(mergeGeometries(parts, false));
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return attachStaticMesh(parent, merged, mat);
}

export function attachInvisibleHitBox(
  track: ResourceTracker,
  parent: THREE.Object3D,
  matHit: THREE.MeshBasicMaterial,
  sx: number,
  sy: number,
  sz: number,
  cx = 0,
  cy = sy * 0.5,
  cz = 0,
): THREE.Mesh {
  const geom = track(new THREE.BoxGeometry(sx, sy, sz));
  const mesh = new THREE.Mesh(geom, matHit);
  mesh.position.set(cx, cy, cz);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  parent.add(mesh);
  return mesh;
}
