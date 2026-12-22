import * as THREE from 'three';
import { CabinetVariant, ColliderBox, HidingCabinet, SceneDoor } from '../types';
import {
  createStaticPropGroup,
  makeBoxPart,
  makeStandardMat,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

// Identical door dimensions across every cabinet (single & double) so players can crouch
// (radius 0.32m / height 0.68m) and walk comfortably straight inside like in Granny.
export const CABINET_DOOR_WIDTH = 0.76;
export const CABINET_DOOR_HEIGHT = 0.80;
export const CABINET_DOOR_THICKNESS = 0.04;

export interface CabinetBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  cabinets: HidingCabinet[];
  doors?: SceneDoor[];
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
  doors,
  cx,
  cz,
  rotY,
  variant,
}: CabinetBuildContext): void {
  const isDouble = variant === 'double';
  const seamGap = 0.02;
  const wallT = 0.05;
  const floorT = 0.04;
  const topT = 0.05;
  const doorT = CABINET_DOOR_THICKNESS;
  const innerH = CABINET_DOOR_HEIGHT;
  const innerW = isDouble ? CABINET_DOOR_WIDTH * 2 + seamGap : CABINET_DOOR_WIDTH;
  const W = innerW + wallT * 2;
  // Deep enough behind the closed door (0.96 - 0.05 - 0.04 = 0.87m) for a crouched player (0.64m dia)
  const D = 0.96;
  const H = floorT + innerH + topT; // 0.89m body; countertop top sits at 0.935m
  const counterH = 0.045;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const wallCenterY = floorT + innerH * 0.5;

  const matBody = makeStandardMat(track, isDouble ? 0x627065 : 0x706558, 0.78);
  const matDoor = makeStandardMat(track, isDouble ? 0x718074 : 0x827566, 0.7);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  // Hollow interior floor + back wall (walkable & blocks items/AI LOS cleanly)
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, floorT * 0.5, 0, W, floorT, D),
      makeBoxPart(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT),
    ],
    materials.cabinetInside,
  );
  addCollider(0, floorT * 0.5, 0, W, floorT, D, false, 'all');
  addCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT, false, 'all');

  // Exterior cabinet top + side walls (blocks standing players so you must crouch to enter)
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, H - topT * 0.5, 0, W, topT, D),
      makeBoxPart(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
      makeBoxPart(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
    ],
    matBody,
  );
  addCollider(0, H - topT * 0.5, 0, W, topT, D, false, 'all');
  addCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'all');
  addCollider(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D, false, 'all');

  // Subtle center divider strip between double doors (visual only? No, keep hollow wide interior
  // so you can crouch left/right freely inside a double cabinet just like in Granny!)
  // Countertop slab + backsplash strip (solid for player & items)
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05),
      makeBoxPart(0, H + counterH + 0.04, -halfD + 0.02, W + 0.06, 0.08, 0.04),
    ],
    materials.cabinetCounter,
  );
  addCollider(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05, false, 'all');
  addCollider(0, H + counterH + 0.04, -halfD + 0.02, W + 0.06, 0.08, 0.04, false, 'item');

  const doorZ = halfD - doorT * 0.5;
  const leafW = CABINET_DOOR_WIDTH;
  const leafH = CABINET_DOOR_HEIGHT;

  const buildCabinetDoor = (pivotX: number, leafDir: 1 | -1): void => {
    const pivot = new THREE.Group();
    pivot.position.set(pivotX, floorT, doorZ);
    group.add(pivot);

    const cxLocal = leafDir * (leafW * 0.5);
    const doorCenterX = pivotX + cxLocal;
    const knobLocalX = leafDir * (leafW - 0.075);

    // Solid normal cabinet door leaf (same 0.76m x 0.80m size on every cabinet, no peek hole)
    const doorMesh = mergeStaticParts(
      track,
      pivot,
      [makeBoxPart(cxLocal, leafH * 0.5, 0, leafW - 0.004, leafH - 0.004, doorT)],
      matDoor,
    );

    const trimMesh = mergeStaticParts(
      track,
      pivot,
      [
        makeBoxPart(cxLocal, leafH * 0.5, doorT * 0.5 + 0.005, leafW - 0.14, leafH - 0.16, 0.012),
        makeBoxPart(cxLocal, leafH * 0.5, -doorT * 0.5 - 0.005, leafW - 0.14, leafH - 0.16, 0.012),
      ],
      materials.cabinetTrim,
    );

    const handleMesh = mergeStaticParts(
      track,
      pivot,
      [
        makeBoxPart(knobLocalX, leafH * 0.68, doorT * 0.5 + 0.02, 0.028, 0.11, 0.032),
        makeBoxPart(knobLocalX, leafH * 0.68, -doorT * 0.5 - 0.02, 0.028, 0.11, 0.032),
      ],
      materials.cabinetHardware,
    );

    // Empty handle pivot so rigid vertical cabinet pulls don't rotate like door levers
    const handlePivot = new THREE.Group();
    pivot.add(handlePivot);

    // Left-hinged leaf (leafDir=1) swings -PI/2 outward (+Z);
    // Right-hinged leaf (leafDir=-1) swings +PI/2 outward (+Z).
    const fixedOpenAngle = leafDir === 1 ? -Math.PI * 0.5 : Math.PI * 0.5;
    const closedCollider = addCollider(
      doorCenterX,
      floorT + leafH * 0.5,
      doorZ,
      leafW,
      leafH,
      doorT,
      false,
      'all',
    );
    const openPosCollider = addCollider(
      pivotX,
      floorT + leafH * 0.5,
      doorZ + leafW * 0.5,
      doorT,
      leafH,
      leafW,
      true,
      'player',
    );
    const openNegCollider = addCollider(
      pivotX,
      floorT + leafH * 0.5,
      doorZ - leafW * 0.5,
      doorT,
      leafH,
      leafW,
      true,
      'player',
    );

    const worldCenterX = cx + doorCenterX * cosR + doorZ * sinR;
    const worldCenterZ = cz - doorCenterX * sinR + doorZ * cosR;

    if (doors) {
      doors.push({
        centerX: worldCenterX,
        centerZ: worldCenterZ,
        fwdX: sinR,
        fwdZ: cosR,
        doorPivot: pivot,
        handlePivot,
        openAngle: fixedOpenAngle,
        fixedOpenAngle,
        isCabinetDoor: true,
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
        interactMeshes: [doorMesh, trimMesh, handleMesh],
      });
    }
  };

  if (isDouble) {
    buildCabinetDoor(-innerW * 0.5, 1);
    buildCabinetDoor(innerW * 0.5, -1);
  } else {
    buildCabinetDoor(-innerW * 0.5, 1);
  }

  group.updateMatrixWorld(true);
}
