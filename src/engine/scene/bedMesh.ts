import * as THREE from 'three';
import { ColliderBox, HidingBed } from '../types';
import {
  attachInvisibleHitBox,
  createStaticPropGroup,
  makeBoxPart,
  makeStandardMat,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

export interface BedBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  beds: HidingBed[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildHidingBed({
  scene,
  track,
  materials,
  colliders,
  beds,
  cx,
  cz,
  rotY,
}: BedBuildContext): void {
  const W = 1.24;
  const L = 2.08;
  const halfW = W * 0.5;
  const halfL = L * 0.5;
  const legW = 0.09;
  const legH = 0.48;
  const railBottomY = 0.44;
  const railH = 0.14;
  const mattressY = 0.62;
  const mattressH = 0.18;

  const matWood = makeStandardMat(track, 0x4b3527, 0.78);
  const matMetal = makeStandardMat(track, 0x2a2e35, 0.42, 0.65);
  const matMattress = makeStandardMat(track, 0x9c9588, 0.92);
  const matBlanket = makeStandardMat(track, 0x3f4e45, 0.90);
  const matPillow = makeStandardMat(track, 0xb5afa3, 0.88);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  const postX = halfW - legW * 0.5;
  const postZ = halfL - legW * 0.5;
  const headH = 1.12;
  const footH = 0.72;

  // Wood frame: 4 corner posts, side rails, headboard & footboard panels
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(-postX, headH * 0.5, -postZ, legW, headH, legW),
      makeBoxPart(postX, headH * 0.5, -postZ, legW, headH, legW),
      makeBoxPart(-postX, footH * 0.5, postZ, legW, footH, legW),
      makeBoxPart(postX, footH * 0.5, postZ, legW, footH, legW),
      makeBoxPart(0, 0.80, -postZ, W - legW * 2, 0.54, 0.06),
      makeBoxPart(0, 0.58, postZ, W - legW * 2, 0.24, 0.06),
      makeBoxPart(-halfW + 0.03, railBottomY + railH * 0.5, 0, 0.06, railH, L - legW * 2),
      makeBoxPart(halfW - 0.03, railBottomY + railH * 0.5, 0, 0.06, railH, L - legW * 2),
    ],
    matWood,
  );

  // Dark metal under-bed slats & crossbars
  const metalParts: THREE.BufferGeometry[] = [
    makeBoxPart(-halfW + 0.09, railBottomY + 0.03, 0, 0.04, 0.04, L - 0.18),
    makeBoxPart(halfW - 0.09, railBottomY + 0.03, 0, 0.04, 0.04, L - 0.18),
  ];
  for (let i = -3; i <= 3; i++) {
    metalParts.push(makeBoxPart(0, railBottomY + 0.045, i * 0.25, W - 0.22, 0.025, 0.07));
  }
  mergeStaticParts(track, group, metalParts, matMetal);

  // Mattress
  mergeStaticParts(
    track,
    group,
    [makeBoxPart(0, mattressY, 0.02, W - 0.12, mattressH, L - 0.16)],
    matMattress,
  );

  // Tucked wool blanket covering lower two-thirds + slight side drape
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, mattressY + 0.024, 0.34, W - 0.09, mattressH - 0.024, 1.21),
      makeBoxPart(-halfW + 0.044, mattressY - 0.048, 0.34, 0.026, 0.175, 1.18),
      makeBoxPart(halfW - 0.044, mattressY - 0.048, 0.34, 0.026, 0.175, 1.18),
    ],
    matBlanket,
  );

  // Pillow near headboard
  mergeStaticParts(
    track,
    group,
    [makeBoxPart(0, mattressY + mattressH * 0.5 + 0.045, -halfL + 0.34, 0.72, 0.09, 0.38)],
    matPillow,
  );

  // Player colliders: 4 legs + top bed body (open side clearance from y=0 to railBottomY=0.44)
  addCollider(-postX, legH * 0.5, -postZ, legW, legH, legW, false, 'player');
  addCollider(postX, legH * 0.5, -postZ, legW, legH, legW, false, 'player');
  addCollider(-postX, legH * 0.5, postZ, legW, legH, legW, false, 'player');
  addCollider(postX, legH * 0.5, postZ, legW, legH, legW, false, 'player');
  addCollider(0, (railBottomY + headH) * 0.5, 0, W, headH - railBottomY, L, false, 'player');

  // Item colliders: seal under-bed space and match exact mattress, blanket, pillow, rails, and headboard/footboard
  addCollider(0, 0.265, 0, W, 0.53, L, false, 'item');
  addCollider(-postX, headH * 0.5, -postZ, legW, headH, legW, false, 'item');
  addCollider(postX, headH * 0.5, -postZ, legW, headH, legW, false, 'item');
  addCollider(-postX, footH * 0.5, postZ, legW, footH, legW, false, 'item');
  addCollider(postX, footH * 0.5, postZ, legW, footH, legW, false, 'item');
  addCollider(0, 0.80, -postZ, W - legW * 2, 0.54, 0.06, false, 'item');
  addCollider(0, 0.58, postZ, W - legW * 2, 0.24, 0.06, false, 'item');
  addCollider(-halfW + 0.03, railBottomY + railH * 0.5, 0, 0.06, railH, L - legW * 2, false, 'item');
  addCollider(halfW - 0.03, railBottomY + railH * 0.5, 0, 0.06, railH, L - legW * 2, false, 'item');
  addCollider(0, mattressY, 0.02, W - 0.12, mattressH, L - 0.16, false, 'item');
  addCollider(0, mattressY + 0.02, 0.34, W - 0.08, mattressH - 0.02, 1.24, false, 'item');
  addCollider(-halfW + 0.045, mattressY - 0.05, 0.34, 0.03, 0.18, 1.20, false, 'item');
  addCollider(halfW - 0.045, mattressY - 0.05, 0.34, 0.03, 0.18, 1.20, false, 'item');
  addCollider(0, mattressY + mattressH * 0.5 + 0.045, -halfL + 0.34, 0.72, 0.09, 0.38, false, 'item');

  // Invisible raycast use box covering bed frame, mattress, and open under-bed hiding space
  const hitMesh = attachInvisibleHitBox(track, group, materials.hit, W + 0.16, headH + 0.06, L + 0.16);
  group.updateMatrixWorld(true);

  beds.push({
    centerX: cx,
    centerZ: cz,
    sideX: cosR,
    sideZ: -sinR,
    fwdX: sinR,
    fwdZ: cosR,
    rotY,
    halfW,
    halfL,
    floorY: 0,
    frontOffset: halfW + 0.58,
    interactMeshes: [hitMesh],
  });
}
