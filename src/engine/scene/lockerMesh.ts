import * as THREE from 'three';
import { ColliderBox, HidingLocker } from '../types';
import {
  attachInvisibleHitBox,
  attachStaticMesh,
  makeBoxPart,
  mergeStaticParts,
  pushLocalCollider,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

export interface LockerBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  lockers: HidingLocker[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildHidingLocker({
  scene,
  track,
  materials,
  colliders,
  lockers,
  cx,
  cz,
  rotY,
}: LockerBuildContext): void {
  const W = 1.08;
  const D = 0.92;
  const H = 2.08;
  const wallT = 0.06;
  const floorT = 0.04;
  const doorT = 0.05;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const innerH = H - floorT - wallT;
  const innerW = W - wallT * 2;
  const wallCenterY = floorT + innerH * 0.5;

  const matBody = track(new THREE.MeshStandardMaterial({ color: 0x454f5e, roughness: 0.80 }));
  const matInside = track(new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.88 }));
  const matDoor = track(new THREE.MeshStandardMaterial({ color: 0x586578, roughness: 0.72 }));
  const matHandle = track(new THREE.MeshStandardMaterial({ color: 0xa4b0c2, roughness: 0.45 }));

  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  group.rotation.y = rotY;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  scene.add(group);

  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const addCollider = (
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    disabled = false,
  ) => pushLocalCollider(colliders, cx, cz, cosR, sinR, lx, ly, lz, sx, sy, sz, disabled);

  // Interior parts
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, floorT * 0.5, 0, W, floorT, D),
      makeBoxPart(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT),
    ],
    matInside,
  );
  addCollider(0, floorT * 0.5, 0, W, floorT, D);
  addCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT);

  // Exterior body parts
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, H - wallT * 0.5, 0, W, wallT, D),
      makeBoxPart(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
      makeBoxPart(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
    ],
    matBody,
  );
  addCollider(0, H - wallT * 0.5, 0, W, wallT, D);
  addCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D);
  addCollider(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D);

  const doorPivot = new THREE.Group();
  doorPivot.position.set(-halfW + wallT, 0, halfD - doorT * 0.5);
  group.add(doorPivot);

  const holeMinY = 1.36;
  const holeMaxY = 1.52;
  const holeW = 0.40;
  const sideStileW = (innerW - holeW) * 0.5;
  const holeH = holeMaxY - holeMinY;
  const holeMidY = (holeMinY + holeMaxY) * 0.5;

  mergeStaticParts(
    track,
    doorPivot,
    [
      makeBoxPart(innerW * 0.5, (floorT + holeMinY) * 0.5, 0, innerW, holeMinY - floorT, doorT),
      makeBoxPart(innerW * 0.5, (holeMaxY + (H - wallT)) * 0.5, 0, innerW, H - wallT - holeMaxY, doorT),
      makeBoxPart(sideStileW * 0.5, holeMidY, 0, sideStileW, holeH, doorT),
      makeBoxPart(innerW - sideStileW * 0.5, holeMidY, 0, sideStileW, holeH, doorT),
    ],
    matDoor,
  );

  const handleGeom = track(new THREE.BoxGeometry(0.035, 0.16, 0.04));
  handleGeom.translate(innerW - 0.10, 1.04, doorT * 0.5 + 0.02);
  attachStaticMesh(doorPivot, handleGeom, matHandle);

  const doorCollider = addCollider(0, wallCenterY, halfD - doorT * 0.5, innerW, innerH, doorT, false);

  // Invisible raycast use box covering locker body, door, handle, and peek slit
  const hitMesh = attachInvisibleHitBox(track, group, materials.hit, W + 0.14, H + 0.12, D + 0.14);
  group.updateMatrixWorld(true);

  lockers.push({
    centerX: cx,
    centerZ: cz,
    outX: sinR,
    outZ: cosR,
    intoYaw: rotY,
    outYaw: rotY + Math.PI,
    floorY: floorT,
    frontAnchorDist: halfD + 1.02,
    insideDist: 0.12,
    doorPivot,
    interactMeshes: [hitMesh],
    doorCollider,
  });
}
