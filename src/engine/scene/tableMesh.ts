import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import {
  attachInvisibleHitBox,
  createStaticPropGroup,
  makeBoxPart,
  makeStandardMat,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';
import { attachGrannyItemGlow } from './pickupGlow';

export interface TableWithTestItemBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  pickups: PickupItem[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildTableWithTestItem({
  scene,
  track,
  materials,
  colliders,
  pickups,
  cx,
  cz,
  rotY,
}: TableWithTestItemBuildContext): void {
  const W = 2.05;
  const D = 1.36;
  const topY = 0.76;
  const topT = 0.06;
  const legW = 0.085;
  const legH = topY - topT; // 0.70m clearance underneath (barely above CROUCH_HEIGHT 0.68m)
  const legOffX = W * 0.5 - legW * 0.5 - 0.04;
  const legOffZ = D * 0.5 - legW * 0.5 - 0.04;

  const matWood = makeStandardMat(track, 0x5d412c, 0.8);
  const matBlackBrick = makeStandardMat(track, 0x16191e, 0.8);

  const { group, addCollider, cosR, sinR } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  // Simple table: 1 top part + 4 corner legs
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, topY - topT * 0.5, 0, W, topT, D),
      makeBoxPart(-legOffX, legH * 0.5, -legOffZ, legW, legH, legW),
      makeBoxPart(legOffX, legH * 0.5, -legOffZ, legW, legH, legW),
      makeBoxPart(-legOffX, legH * 0.5, legOffZ, legW, legH, legW),
      makeBoxPart(legOffX, legH * 0.5, legOffZ, legW, legH, legW),
    ],
    matWood,
  );

  // Colliders: 4 legs + top slab (0.70m bottom clearance so crouched players fit underneath)
  addCollider(-legOffX, legH * 0.5, -legOffZ, legW, legH, legW);
  addCollider(legOffX, legH * 0.5, -legOffZ, legW, legH, legW);
  addCollider(-legOffX, legH * 0.5, legOffZ, legW, legH, legW);
  addCollider(legOffX, legH * 0.5, legOffZ, legW, legH, legW);
  addCollider(0, topY - topT * 0.5, 0, W, topT, D);

  // Test item resting on top of the table: a simple black brick centered at its local origin
  const itemLocalX = 0;
  const itemLocalZ = 0;
  const brickW = 0.22;
  const brickH = 0.08;
  const brickD = 0.11;
  const brickGroup = new THREE.Group();
  brickGroup.position.set(itemLocalX, topY + brickH * 0.5, itemLocalZ);
  brickGroup.rotation.y = 0.35;
  brickGroup.matrixAutoUpdate = false;
  brickGroup.updateMatrix();
  group.add(brickGroup);

  const brickMesh = mergeStaticParts(
    track,
    brickGroup,
    [makeBoxPart(0, 0, 0, brickW, brickH, brickD)],
    matBlackBrick,
  );

  const glow = attachGrannyItemGlow({
    track,
    parent: brickGroup,
    itemMeshes: [brickMesh],
    size: Math.max(brickW, brickD),
  });

  // Invisible raycast hitbox around the black brick (parented to brickGroup so it moves on drop)
  const hitMesh = attachInvisibleHitBox(
    track,
    brickGroup,
    materials.hit,
    0.38,
    0.24,
    0.32,
    0,
    0.04,
    0,
  );
  group.updateMatrixWorld(true);

  const worldX = cx + itemLocalX * cosR + itemLocalZ * sinR;
  const worldZ = cz - itemLocalX * sinR + itemLocalZ * cosR;

  pickups.push({
    id: 'test-item',
    label: 'Black Brick',
    centerX: worldX,
    centerY: topY + brickH * 0.5,
    centerZ: worldZ,
    halfWidth: brickW * 0.5,
    halfHeight: brickH * 0.5,
    halfDepth: brickD * 0.5,
    radius: 0.135,
    spawnX: worldX,
    spawnY: topY + brickH * 0.5,
    spawnZ: worldZ,
    spawnYaw: 0.35 + rotY,
    mesh: brickGroup,
    hitMesh,
    interactMeshes: [hitMesh],
    glow,
    isHeld: false,
  });
}
