import * as THREE from 'three';
import { ColliderBox, SceneDoor } from '../types';
import {
  makeBoxPart,
  mergeStaticParts,
  pushLocalCollider,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

export interface DoorBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  doors: SceneDoor[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildDoorWithWalls({
  scene,
  track,
  materials,
  colliders,
  doors,
  cx,
  cz,
  rotY,
}: DoorBuildContext): void {
  const wallH = 2.80;
  const wallT = 0.26;
  const openingW = 1.12;
  const openingH = 2.16;
  const jambT = 0.05;
  const doorW = openingW - jambT * 2; // 1.02m clear leaf width
  const doorH = openingH - jambT; // 2.11m leaf height
  const doorT = 0.055;

  const matFrame = track(new THREE.MeshStandardMaterial({ color: 0x3a281d, roughness: 0.74 }));
  const matDoor = track(new THREE.MeshStandardMaterial({ color: 0x6b472f, roughness: 0.72 }));
  const matHandle = track(
    new THREE.MeshStandardMaterial({ color: 0xb89b5e, roughness: 0.38, metalness: 0.65 }),
  );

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

  // Flanking walls, doorway header, and left corner return wall
  const halfOpenW = openingW * 0.5;
  const leftWallMinX = -3.20;
  const leftWallW = -halfOpenW - leftWallMinX;
  const leftWallCx = (leftWallMinX - halfOpenW) * 0.5;
  const rightWallMaxX = 4.00;
  const rightWallW = rightWallMaxX - halfOpenW;
  const rightWallCx = (halfOpenW + rightWallMaxX) * 0.5;
  const headerH = wallH - openingH;
  const headerCy = openingH + headerH * 0.5;
  const returnLen = 1.67;
  const returnCx = leftWallMinX + wallT * 0.5;
  const returnCz = -(wallT * 0.5 + returnLen * 0.5);

  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(leftWallCx, wallH * 0.5, 0, leftWallW, wallH, wallT),
      makeBoxPart(rightWallCx, wallH * 0.5, 0, rightWallW, wallH, wallT),
      makeBoxPart(0, headerCy, 0, openingW, headerH, wallT),
      makeBoxPart(returnCx, wallH * 0.5, returnCz, wallT, wallH, returnLen),
    ],
    materials.wall,
  );
  addCollider(leftWallCx, wallH * 0.5, 0, leftWallW, wallH, wallT);
  addCollider(rightWallCx, wallH * 0.5, 0, rightWallW, wallH, wallT);
  addCollider(0, headerCy, 0, openingW, headerH, wallT);
  addCollider(returnCx, wallH * 0.5, returnCz, wallT, wallH, returnLen);

  // Door frame jambs + lintel trim
  const frameD = wallT + 0.04;
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(-halfOpenW + jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD),
      makeBoxPart(halfOpenW - jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD),
      makeBoxPart(0, openingH - jambT * 0.5, 0, openingW, jambT, frameD),
    ],
    matFrame,
  );
  addCollider(-halfOpenW + jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD);
  addCollider(halfOpenW - jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD);

  // Hinged door leaf pivoted on left jamb inner edge
  const hingeX = -doorW * 0.5;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(hingeX, 0, 0);
  group.add(doorPivot);

  const leafCx = doorW * 0.5;
  const doorMesh = mergeStaticParts(
    track,
    doorPivot,
    [
      makeBoxPart(leafCx, doorH * 0.5, 0, doorW, doorH, 0.036),
      makeBoxPart(0.06, doorH * 0.5, 0, 0.12, doorH, doorT),
      makeBoxPart(doorW - 0.06, doorH * 0.5, 0, 0.12, doorH, doorT),
      makeBoxPart(leafCx, 0.10, 0, doorW, 0.20, doorT),
      makeBoxPart(leafCx, 1.02, 0, doorW, 0.14, doorT),
      makeBoxPart(leafCx, doorH - 0.08, 0, doorW, 0.16, doorT),
    ],
    matDoor,
  );

  const handleX = doorW - 0.11;
  const plateMesh = mergeStaticParts(
    track,
    doorPivot,
    [
      makeBoxPart(handleX, 1.02, doorT * 0.5 + 0.016, 0.04, 0.14, 0.028),
      makeBoxPart(handleX, 1.02, -doorT * 0.5 - 0.016, 0.04, 0.14, 0.028),
    ],
    matHandle,
  );

  const handlePivot = new THREE.Group();
  handlePivot.position.set(handleX, 1.02, 0);
  doorPivot.add(handlePivot);

  const handleMesh = mergeStaticParts(
    track,
    handlePivot,
    [
      makeBoxPart(-0.045, 0, doorT * 0.5 + 0.042, 0.11, 0.024, 0.024),
      makeBoxPart(-0.045, 0, -doorT * 0.5 - 0.042, 0.11, 0.024, 0.024),
    ],
    matHandle,
  );

  const closedCollider = addCollider(0, doorH * 0.5, 0, doorW + 0.02, doorH, doorT + 0.02, false);
  const openNegCollider = addCollider(hingeX, doorH * 0.5, -doorW * 0.5, doorT + 0.02, doorH, doorW, true);
  const openPosCollider = addCollider(hingeX, doorH * 0.5, doorW * 0.5, doorT + 0.02, doorH, doorW, true);
  group.updateMatrixWorld(true);

  doors.push({
    centerX: cx,
    centerZ: cz,
    fwdX: sinR,
    fwdZ: cosR,
    doorPivot,
    handlePivot,
    openAngle: Math.PI * 0.5,
    isOpen: false,
    isAnimating: false,
    isOpeningAnim: true,
    animTime: 0,
    fromAngle: 0,
    toAngle: 0,
    closedCollider,
    openPosCollider,
    openNegCollider,
    pendingCollider: null,
    interactMeshes: [doorMesh, plateMesh, handleMesh],
  });
}
