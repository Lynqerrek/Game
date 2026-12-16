import * as THREE from 'three';
import { ColliderBox, HidingChest } from '../types';
import {
  attachInvisibleHitBox,
  createStaticPropGroup,
  makeBoxPart,
  makeStandardMat,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

export interface ChestBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  chests: HidingChest[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildHidingChest({
  scene,
  track,
  materials,
  colliders,
  chests,
  cx,
  cz,
  rotY,
}: ChestBuildContext): void {
  const W = 1.24;
  const D = 0.78;
  const boxH = 0.68;
  const lidH = 0.14;
  const wallT = 0.055;
  const floorT = 0.05;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const innerW = W - wallT * 2;
  const innerH = boxH - floorT;
  const wallCenterY = floorT + innerH * 0.5;

  const matWood = makeStandardMat(track, 0x5c3e28, 0.82);
  const matInside = makeStandardMat(track, 0x221812, 0.92);
  const matIron = makeStandardMat(track, 0x2b3038, 0.46, 0.65);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  // Dark interior floor + inner base trim
  mergeStaticParts(
    track,
    group,
    [makeBoxPart(0, floorT * 0.5, 0, W, floorT, D)],
    matInside,
  );
  addCollider(0, floorT * 0.5, 0, W, floorT, D, false, 'player');

  // Front wall with narrow horizontal plank peek slit at inside eye level
  const holeMinY = 0.485;
  const holeMaxY = 0.515;
  const holeW = 0.42;
  const sideStileW = (innerW - holeW) * 0.5;
  const holeH = holeMaxY - holeMinY;
  const holeMidY = (holeMinY + holeMaxY) * 0.5;
  const frontZ = halfD - wallT * 0.5;

  mergeStaticParts(
    track,
    group,
    [
      // Back, left, right chest walls
      makeBoxPart(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT),
      makeBoxPart(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
      makeBoxPart(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
      // Front wall around peek slit
      makeBoxPart(0, (floorT + holeMinY) * 0.5, frontZ, innerW, holeMinY - floorT, wallT),
      makeBoxPart(0, (holeMaxY + boxH) * 0.5, frontZ, innerW, boxH - holeMaxY, wallT),
      makeBoxPart(-halfW + wallT + sideStileW * 0.5, holeMidY, frontZ, sideStileW, holeH, wallT),
      makeBoxPart(halfW - wallT - sideStileW * 0.5, holeMidY, frontZ, sideStileW, holeH, wallT),
    ],
    matWood,
  );

  // Wall colliders (player)
  addCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT, false, 'player');
  addCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'player');
  addCollider(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'player');
  addCollider(0, wallCenterY, frontZ, innerW, innerH, wallT, false, 'player');

  // Iron bands, corner brackets, and side carry handles
  const strapX = 0.36;
  mergeStaticParts(
    track,
    group,
    [
      // Vertical iron bands on front & back
      makeBoxPart(-strapX, boxH * 0.5, halfD + 0.006, 0.055, boxH - 0.02, 0.014),
      makeBoxPart(strapX, boxH * 0.5, halfD + 0.006, 0.055, boxH - 0.02, 0.014),
      makeBoxPart(-strapX, boxH * 0.5, -halfD - 0.006, 0.055, boxH - 0.02, 0.014),
      makeBoxPart(strapX, boxH * 0.5, -halfD - 0.006, 0.055, boxH - 0.02, 0.014),
      // Lower horizontal iron rim & corner trims
      makeBoxPart(0, 0.04, 0, W + 0.024, 0.07, D + 0.024),
      // Side carry handles
      makeBoxPart(-halfW - 0.018, boxH * 0.58, 0, 0.026, 0.04, 0.22),
      makeBoxPart(halfW + 0.018, boxH * 0.58, 0, 0.026, 0.04, 0.22),
    ],
    matIron,
  );

  // Front brass lockplate
  mergeStaticParts(
    track,
    group,
    [makeBoxPart(0, boxH - 0.08, halfD + 0.01, 0.12, 0.10, 0.018)],
    materials.cabinetHardware,
  );

  // Hinged top lid pivoting along the back top rim (-Z)
  const hingeZ = -halfD + wallT * 0.5;
  const lidCenterZ = halfD - wallT * 0.5;
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, boxH, hingeZ);
  group.add(lidPivot);

  mergeStaticParts(
    track,
    lidPivot,
    [
      makeBoxPart(0, lidH * 0.32, lidCenterZ, W + 0.04, lidH * 0.64, D + 0.04),
      makeBoxPart(0, lidH * 0.82, lidCenterZ, W - 0.08, lidH * 0.36, D - 0.12),
    ],
    matWood,
  );

  mergeStaticParts(
    track,
    lidPivot,
    [
      makeBoxPart(-strapX, lidH * 0.44, lidCenterZ, 0.058, lidH * 0.68, D + 0.056),
      makeBoxPart(strapX, lidH * 0.44, lidCenterZ, 0.058, lidH * 0.68, D + 0.056),
      // Rear hinges
      makeBoxPart(-0.34, 0, -wallT * 0.5 - 0.01, 0.09, 0.05, 0.024),
      makeBoxPart(0.34, 0, -wallT * 0.5 - 0.01, 0.09, 0.05, 0.024),
    ],
    matIron,
  );

  mergeStaticParts(
    track,
    lidPivot,
    [makeBoxPart(0, -0.01, lidCenterZ + halfD + 0.026, 0.09, 0.09, 0.018)],
    materials.cabinetHardware,
  );

  // Lid collider (disabled while hiding / animating so player enters & exits from top cleanly)
  const lidCollider = addCollider(0, boxH + lidH * 0.5, 0, W + 0.04, lidH, D + 0.04, false, 'player');
  // Item colliders: solid sealed chest body + iron rim + stepped lid tiers
  addCollider(0, boxH * 0.5, 0, W, boxH, D, false, 'item');
  addCollider(0, 0.04, 0, W + 0.024, 0.07, D + 0.024, false, 'item');
  addCollider(0, boxH + lidH * 0.32, 0, W + 0.04, lidH * 0.64, D + 0.04, false, 'item');
  addCollider(0, boxH + lidH * 0.82, 0, W - 0.08, lidH * 0.36, D - 0.12, false, 'item');

  // Invisible raycast hitbox covering chest box & lid
  const hitMesh = attachInvisibleHitBox(
    track,
    group,
    materials.hit,
    W + 0.18,
    boxH + lidH + 0.14,
    D + 0.18,
  );
  group.updateMatrixWorld(true);

  chests.push({
    centerX: cx,
    centerZ: cz,
    sideX: cosR,
    sideZ: -sinR,
    outX: sinR,
    outZ: cosR,
    intoYaw: rotY,
    outYaw: rotY + Math.PI,
    halfW,
    halfD,
    floorY: 0,
    insideFloorY: floorT,
    boxTopY: boxH,
    frontAnchorDist: halfD + 0.72,
    lidPivot,
    interactMeshes: [hitMesh],
    lidCollider,
  });
}
