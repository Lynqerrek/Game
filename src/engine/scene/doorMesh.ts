import * as THREE from 'three';
import { ColliderBox, SceneDoor } from '../types';
import {
  createStaticPropGroup,
  makeBoxPart,
  makeStandardMat,
  mergeStaticParts,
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

  const matFrame = makeStandardMat(track, 0x3a281d, 0.74);
  const matDoor = makeStandardMat(track, 0x6b472f, 0.72);
  const matHandle = makeStandardMat(track, 0xb89b5e, 0.38, 0.65);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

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

  // Door frame jambs + lintel trim (slightly embedded into walls/header so no coplanar overlap)
  const frameD = wallT + 0.04;
  const jambEmbed = 0.004;
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(
        -halfOpenW + jambT * 0.5 - jambEmbed * 0.5,
        (openingH + jambEmbed) * 0.5,
        0,
        jambT + jambEmbed,
        openingH + jambEmbed,
        frameD,
      ),
      makeBoxPart(
        halfOpenW - jambT * 0.5 + jambEmbed * 0.5,
        (openingH + jambEmbed) * 0.5,
        0,
        jambT + jambEmbed,
        openingH + jambEmbed,
        frameD,
      ),
      makeBoxPart(0, openingH - jambT * 0.5 + jambEmbed * 0.5, 0, doorW + 0.004, jambT + jambEmbed, frameD - 0.004),
    ],
    matFrame,
  );
  addCollider(-halfOpenW + jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD);
  addCollider(halfOpenW - jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD);

  // Hinged door leaf pivoted on left jamb inner edge (with realistic clearance gap)
  const leafGap = 0.003;
  const leafW = doorW - leafGap * 2;
  const leafH = doorH - 0.004;
  const hingeX = -doorW * 0.5 + leafGap;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(hingeX, 0.002, 0);
  group.add(doorPivot);

  const leafCx = leafW * 0.5;
  const stileW = 0.12;
  const innerPanelW = leafW - stileW * 2;
  const doorMesh = mergeStaticParts(
    track,
    doorPivot,
    [
      // Lower & upper recessed door panels (no overlap with stiles or rails)
      makeBoxPart(leafCx, 0.575, 0, innerPanelW, 0.75, 0.036),
      makeBoxPart(leafCx, 1.52, 0, innerPanelW, 0.86, 0.036),
      // Left & right full-height vertical stiles
      makeBoxPart(stileW * 0.5, leafH * 0.5, 0, stileW, leafH, doorT),
      makeBoxPart(leafW - stileW * 0.5, leafH * 0.5, 0, stileW, leafH, doorT),
      // Horizontal rails fitted cleanly between stiles
      makeBoxPart(leafCx, 0.10, 0, innerPanelW, 0.20, doorT),
      makeBoxPart(leafCx, 1.02, 0, innerPanelW, 0.14, doorT),
      makeBoxPart(leafCx, leafH - 0.08, 0, innerPanelW, 0.16, doorT),
    ],
    matDoor,
  );

  const handleX = leafW - 0.11;
  const plateMesh = mergeStaticParts(
    track,
    doorPivot,
    [
      makeBoxPart(handleX, 1.02, doorT * 0.5 + 0.015, 0.04, 0.14, 0.028),
      makeBoxPart(handleX, 1.02, -doorT * 0.5 - 0.015, 0.04, 0.14, 0.028),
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
      makeBoxPart(-0.045, 0, doorT * 0.5 + 0.040, 0.11, 0.024, 0.024),
      makeBoxPart(-0.045, 0, -doorT * 0.5 - 0.040, 0.11, 0.024, 0.024),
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
