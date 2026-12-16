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
  const lidH = 0.10;
  const wallT = 0.055;
  const floorT = 0.05;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const innerW = W - wallT * 2;
  const innerH = boxH - floorT;
  const wallCenterY = floorT + innerH * 0.5;

  const matWood = makeStandardMat(track, 0x5c3e28, 0.82);
  const matTrim = makeStandardMat(track, 0x452d1c, 0.84);
  const matInside = makeStandardMat(track, 0x221812, 0.92);
  const matIron = makeStandardMat(track, 0x2b3038, 0.46, 0.65);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  // Dark interior floor
  mergeStaticParts(
    track,
    group,
    [makeBoxPart(0, floorT * 0.5, 0, W, floorT, D)],
    matInside,
  );
  addCollider(0, floorT * 0.5, 0, W, floorT, D, false, 'player');

  // Four solid wood walls (no eye hole)
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT),
      makeBoxPart(0, wallCenterY, halfD - wallT * 0.5, innerW, innerH, wallT),
      makeBoxPart(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
      makeBoxPart(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
    ],
    matWood,
  );

  // Crate corner stiles & exterior base trim strips (offset from wall/floor planes to avoid z-fighting)
  const postW = 0.06;
  const postH = boxH - 0.008;
  const postCy = 0.004 + postH * 0.5;
  const postX = halfW - postW * 0.5 + 0.008;
  const postZ = halfD - postW * 0.5 + 0.008;
  const trimSpanX = W - postW * 2 + 0.008;
  const trimSpanZ = D - postW * 2 + 0.008;
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(-postX, postCy, -postZ, postW, postH, postW),
      makeBoxPart(postX, postCy, -postZ, postW, postH, postW),
      makeBoxPart(-postX, postCy, postZ, postW, postH, postW),
      makeBoxPart(postX, postCy, postZ, postW, postH, postW),
      // Exterior lower base rails fitted cleanly between corner posts
      makeBoxPart(0, 0.036, halfD + 0.004, trimSpanX, 0.064, 0.014),
      makeBoxPart(0, 0.036, -halfD - 0.004, trimSpanX, 0.064, 0.014),
      makeBoxPart(-halfW - 0.004, 0.036, 0, 0.014, 0.064, trimSpanZ),
      makeBoxPart(halfW + 0.004, 0.036, 0, 0.014, 0.064, trimSpanZ),
    ],
    matTrim,
  );

  // Wall colliders (player)
  addCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT, false, 'player');
  addCollider(0, wallCenterY, halfD - wallT * 0.5, innerW, innerH, wallT, false, 'player');
  addCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'player');
  addCollider(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'player');

  // Subtle iron straps & front brass lockplate (slightly embedded in outer face, never coplanar)
  const strapX = 0.36;
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(-strapX, boxH * 0.5 + 0.02, halfD + 0.005, 0.05, boxH - 0.06, 0.014),
      makeBoxPart(strapX, boxH * 0.5 + 0.02, halfD + 0.005, 0.05, boxH - 0.06, 0.014),
      makeBoxPart(-strapX, boxH * 0.5 + 0.02, -halfD - 0.005, 0.05, boxH - 0.06, 0.014),
      makeBoxPart(strapX, boxH * 0.5 + 0.02, -halfD - 0.005, 0.05, boxH - 0.06, 0.014),
    ],
    matIron,
  );
  mergeStaticParts(
    track,
    group,
    [makeBoxPart(0, boxH - 0.08, halfD + 0.007, 0.11, 0.09, 0.018)],
    materials.cabinetHardware,
  );

  // Hinged crate roof/lid pivoting along the back top rim (-Z)
  const hingeZ = -halfD + wallT * 0.5;
  const lidCenterZ = halfD - wallT * 0.5;
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, boxH, hingeZ);
  group.add(lidPivot);

  mergeStaticParts(
    track,
    lidPivot,
    [makeBoxPart(0, lidH * 0.5, lidCenterZ, W + 0.04, lidH, D + 0.04)],
    matWood,
  );

  mergeStaticParts(
    track,
    lidPivot,
    [
      makeBoxPart(-strapX, lidH * 0.5 + 0.005, lidCenterZ, 0.054, lidH + 0.006, D + 0.052),
      makeBoxPart(strapX, lidH * 0.5 + 0.005, lidCenterZ, 0.054, lidH + 0.006, D + 0.052),
      makeBoxPart(-0.34, 0, -wallT * 0.5 - 0.01, 0.08, 0.045, 0.024),
      makeBoxPart(0.34, 0, -wallT * 0.5 - 0.01, 0.08, 0.045, 0.024),
    ],
    matIron,
  );

  mergeStaticParts(
    track,
    lidPivot,
    [makeBoxPart(0, -0.008, lidCenterZ + halfD + 0.023, 0.08, 0.08, 0.018)],
    materials.cabinetHardware,
  );

  // Lid collider (disabled while hiding / animating so player enters & exits from top cleanly)
  const lidCollider = addCollider(0, boxH + lidH * 0.5, 0, W + 0.04, lidH, D + 0.04, false, 'player');
  // Item colliders: solid sealed crate body + base trim + roof/lid
  addCollider(0, boxH * 0.5, 0, W, boxH, D, false, 'item');
  addCollider(0, 0.036, 0, W + 0.022, 0.064, D + 0.022, false, 'item');
  addCollider(0, boxH + lidH * 0.5, 0, W + 0.04, lidH, D + 0.04, false, 'item');

  // Invisible raycast hitbox covering crate box & roof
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
