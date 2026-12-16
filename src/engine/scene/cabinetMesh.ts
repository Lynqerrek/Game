import * as THREE from 'three';
import { CabinetVariant, ColliderBox, HidingCabinet } from '../types';
import {
  attachInvisibleHitBox,
  createStaticPropGroup,
  makeBoxPart,
  makeStandardMat,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

export interface CabinetBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  cabinets: HidingCabinet[];
  cx: number;
  cz: number;
  rotY: number;
  variant: CabinetVariant;
}

export function buildHidingCabinet({
  scene,
  track,
  materials,
  colliders,
  cabinets,
  cx,
  cz,
  rotY,
  variant,
}: CabinetBuildContext): void {
  const isDouble = variant === 'double';
  const W = isDouble ? 1.18 : 0.94;
  const D = 0.86;
  const H = 0.90;
  const counterH = 0.045;
  const wallT = 0.05;
  const floorT = 0.06;
  const doorT = 0.04;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const innerH = H - floorT - wallT;
  const innerW = W - wallT * 2;
  const wallCenterY = floorT + innerH * 0.5;

  const matBody = makeStandardMat(track, isDouble ? 0x627065 : 0x706558, 0.78);
  const matDoor = makeStandardMat(track, isDouble ? 0x718074 : 0x827566, 0.7);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  // Interior floor + back wall
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, floorT * 0.5, 0, W, floorT, D),
      makeBoxPart(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT),
    ],
    materials.cabinetInside,
  );
  addCollider(0, floorT * 0.5, 0, W, floorT, D, false, 'player');
  addCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT, false, 'player');

  // Exterior cabinet body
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
  addCollider(0, H - wallT * 0.5, 0, W, wallT, D, false, 'player');
  addCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'player');
  addCollider(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'player');

  // Kitchen countertop slab + backsplash strip
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05),
      makeBoxPart(0, H + counterH + 0.04, -halfD + 0.02, W + 0.06, 0.08, 0.04),
    ],
    materials.cabinetCounter,
  );
  addCollider(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05, false, 'player');

  const doorZ = halfD - doorT * 0.5;
  const holeMinY = 0.54;
  const holeMaxY = 0.65;
  const holeH = holeMaxY - holeMinY;
  const holeMidY = (holeMinY + holeMaxY) * 0.5;

  const buildDoorLeaf = (
    pivotX: number,
    leafDir: 1 | -1,
    leafW: number,
    holeCenterLocalX: number,
    holeW: number,
    knobLocalX: number,
  ): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(pivotX, 0, doorZ);
    group.add(pivot);

    const cxLocal = leafDir * (leafW * 0.5);
    const minX = Math.min(0, leafDir * leafW);
    const maxX = Math.max(0, leafDir * leafW);
    const holeMinX = holeCenterLocalX - holeW * 0.5;
    const holeMaxX = holeCenterLocalX + holeW * 0.5;
    const leftStileW = Math.max(0.03, holeMinX - minX);
    const rightStileW = Math.max(0.03, maxX - holeMaxX);

    mergeStaticParts(
      track,
      pivot,
      [
        makeBoxPart(cxLocal, (floorT + holeMinY) * 0.5, 0, leafW, holeMinY - floorT, doorT),
        makeBoxPart(cxLocal, (holeMaxY + (H - wallT)) * 0.5, 0, leafW, H - wallT - holeMaxY, doorT),
        makeBoxPart(minX + leftStileW * 0.5, holeMidY, 0, leftStileW, holeH, doorT),
        makeBoxPart(maxX - rightStileW * 0.5, holeMidY, 0, rightStileW, holeH, doorT),
      ],
      matDoor,
    );

    mergeStaticParts(
      track,
      pivot,
      [makeBoxPart(cxLocal, 0.29, doorT * 0.5 + 0.005, leafW - 0.12, 0.34, 0.012)],
      materials.cabinetTrim,
    );

    mergeStaticParts(
      track,
      pivot,
      [makeBoxPart(knobLocalX, 0.72, doorT * 0.5 + 0.02, 0.03, 0.09, 0.032)],
      materials.cabinetHardware,
    );

    return pivot;
  };

  let leftDoorPivot: THREE.Object3D;
  let rightDoorPivot: THREE.Object3D | null = null;

  if (isDouble) {
    const seamGap = 0.016;
    const leafW = (innerW - seamGap) * 0.5;
    leftDoorPivot = buildDoorLeaf(-halfW + wallT, 1, leafW, leafW - 0.11, 0.14, leafW - 0.06);
    rightDoorPivot = buildDoorLeaf(halfW - wallT, -1, leafW, -leafW + 0.11, 0.14, -leafW + 0.06);
  } else {
    leftDoorPivot = buildDoorLeaf(-halfW + wallT, 1, innerW, innerW * 0.5, 0.34, innerW - 0.08);
  }

  const doorCollider = addCollider(0, wallCenterY, doorZ, innerW, innerH, doorT, false, 'player');
  // Item colliders: solid sealed cabinet base + exact countertop & backsplash geometry
  addCollider(0, H * 0.5, 0, W, H, D, false, 'item');
  addCollider(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05, false, 'item');
  addCollider(0, H + counterH + 0.04, -halfD + 0.02, W + 0.06, 0.08, 0.04, false, 'item');

  // Invisible raycast use box covering cabinet body, countertop, doors, and peek slits
  const hitMesh = attachInvisibleHitBox(
    track,
    group,
    materials.hit,
    W + 0.16,
    H + counterH + 0.14,
    D + 0.16,
  );
  group.updateMatrixWorld(true);

  cabinets.push({
    variant,
    centerX: cx,
    centerZ: cz,
    outX: sinR,
    outZ: cosR,
    intoYaw: rotY,
    outYaw: rotY + Math.PI,
    floorY: floorT,
    frontAnchorDist: halfD + 1.02,
    insideDist: 0.08,
    leftDoorPivot,
    rightDoorPivot,
    interactMeshes: [hitMesh],
    doorCollider,
  });
}
