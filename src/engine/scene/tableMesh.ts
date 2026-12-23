import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
import { attachItemGlow } from './pickupGlow';
import { buildParodyChipsBag } from './chipsBagMesh';
import {
  buildShotgunPickup,
  buildShotgunShellPickup,
  SHOTGUN_HALF_HEIGHT,
  SHOTGUN_SHELL_RADIUS,
} from './shotgunMesh';

function transformGeoPart(
  geo: THREE.BufferGeometry,
  px: number,
  py: number,
  pz: number,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo !== nonIdx) geo.dispose();
  if (sx !== 1 || sy !== 1 || sz !== 1) nonIdx.scale(sx, sy, sz);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    m.setPosition(px, py, pz);
    nonIdx.applyMatrix4(m);
  } else if (px !== 0 || py !== 0 || pz !== 0) {
    nonIdx.translate(px, py, pz);
  }
  return nonIdx;
}

function mergeBatch(
  track: ResourceTracker,
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  castShadow: boolean,
): THREE.Mesh {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) {
    throw new Error('Failed to merge table pickup geometry batch');
  }
  track(merged);
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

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

  // 1) Test item resting on the table: black brick centered on top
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

  const glow = attachItemGlow({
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
    0.34,
    0.22,
    0.28,
    0,
    0.04,
    0,
  );

  // 2) Pepper Spray canister (5 uses) resting on the left side of the table
  const sprayLocalX = -0.64;
  const sprayLocalZ = 0.08;
  const sprayH = 0.215;
  const sprayR = 0.036;
  const sprayGroup = new THREE.Group();
  sprayGroup.name = 'pepper-spray-item';
  sprayGroup.position.set(sprayLocalX, topY + sprayH * 0.5, sprayLocalZ);
  sprayGroup.rotation.y = -0.35;
  sprayGroup.matrixAutoUpdate = false;
  sprayGroup.updateMatrix();
  group.add(sprayGroup);

  const matSprayBody = makeStandardMat(track, 0x8f1d22, 0.36, 0.55);
  const matSprayBand = makeStandardMat(track, 0xd8c9a8, 0.55, 0.12);
  const matSprayCap = makeStandardMat(track, 0x171a1f, 0.48, 0.25);
  const matSprayMetal = makeStandardMat(track, 0x9aa2ad, 0.28, 0.85);
  const matSprayNozzle = makeStandardMat(track, 0xd46a22, 0.42, 0.1);

  const sprayBodyMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(sprayR, sprayR, 0.155, 16)),
    matSprayBody,
  );
  sprayBodyMesh.position.y = -0.022;
  sprayBodyMesh.castShadow = true;
  sprayBodyMesh.matrixAutoUpdate = false;
  sprayBodyMesh.updateMatrix();
  sprayGroup.add(sprayBodyMesh);

  const sprayBandMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(sprayR + 0.0012, sprayR + 0.0012, 0.046, 16)),
    matSprayBand,
  );
  sprayBandMesh.position.y = -0.018;
  sprayBandMesh.matrixAutoUpdate = false;
  sprayBandMesh.updateMatrix();
  sprayGroup.add(sprayBandMesh);

  const sprayMetalMesh = mergeBatch(
    track,
    [
      transformGeoPart(
        new THREE.CylinderGeometry(sprayR + 0.0015, sprayR + 0.0015, 0.012, 16),
        0,
        -0.102,
        0,
      ),
      transformGeoPart(new THREE.CylinderGeometry(sprayR * 0.72, sprayR, 0.018, 16), 0, 0.064, 0),
    ],
    matSprayMetal,
    false,
  );
  sprayGroup.add(sprayMetalMesh);

  const sprayCap = new THREE.Mesh(
    track(new THREE.CylinderGeometry(sprayR * 0.76, sprayR * 0.82, 0.036, 14)),
    matSprayCap,
  );
  sprayCap.position.y = 0.088;
  sprayCap.castShadow = true;
  sprayCap.matrixAutoUpdate = false;
  sprayCap.updateMatrix();
  sprayGroup.add(sprayCap);

  const sprayButton = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.022, 0.016, 0.034)),
    matSprayNozzle,
  );
  sprayButton.position.set(0, 0.094, 0.014);
  sprayButton.matrixAutoUpdate = false;
  sprayButton.updateMatrix();
  sprayGroup.add(sprayButton);

  const sprayGlow = attachItemGlow({
    track,
    parent: sprayGroup,
    itemMeshes: [sprayBodyMesh, sprayCap, sprayBandMesh],
    size: 0.22,
    phaseOffset: 1.7,
    color: 0xffd28e,
  });

  const sprayHitMesh = attachInvisibleHitBox(
    track,
    sprayGroup,
    materials.hit,
    0.26,
    0.32,
    0.26,
    0,
    0.01,
    0,
  );

  // 3) Cursed Item (worn Teddy Bear with glowing crimson button eyes) on the right side of the table
  // Merged per material (13 draw calls -> 4 draw calls)
  const cursedLocalX = 0.64;
  const cursedLocalZ = 0.08;
  const cursedH = 0.26;
  const cursedGroup = new THREE.Group();
  cursedGroup.name = 'cursed-teddy-item';
  cursedGroup.position.set(cursedLocalX, topY + cursedH * 0.5, cursedLocalZ);
  cursedGroup.rotation.y = -0.55;
  cursedGroup.matrixAutoUpdate = false;
  cursedGroup.updateMatrix();
  group.add(cursedGroup);

  const matPlush = makeStandardMat(track, 0x5c4738, 0.96, 0.0);
  const matPlushPatch = makeStandardMat(track, 0x8f7a64, 0.95, 0.0);
  const matPlushDark = makeStandardMat(track, 0x261a14, 0.9, 0.0);
  const matCursedEye = track(
    new THREE.MeshStandardMaterial({
      color: 0xd91c1c,
      emissive: 0xb01018,
      emissiveIntensity: 1.25,
      roughness: 0.25,
      metalness: 0.1,
    }),
  );

  const teddyVariantGroup = new THREE.Group();
  teddyVariantGroup.name = 'cursed-teddy-variant';
  teddyVariantGroup.matrixAutoUpdate = false;
  cursedGroup.add(teddyVariantGroup);

  const plushMesh = mergeBatch(
    track,
    [
      transformGeoPart(new THREE.SphereGeometry(0.068, 12, 10), 0, -0.042, 0, 0.95, 1.12, 0.85),
      transformGeoPart(new THREE.SphereGeometry(0.06, 12, 10), 0, 0.056, 0.006),
      transformGeoPart(new THREE.SphereGeometry(0.024, 8, 8), -0.048, 0.105, -0.004),
      transformGeoPart(new THREE.SphereGeometry(0.024, 8, 8), 0.048, 0.105, -0.004),
      transformGeoPart(new THREE.SphereGeometry(0.021, 10, 8), -0.072, -0.028, 0.018, 0.95, 1.9, 0.95, 0.45, 0, 0.55),
      transformGeoPart(new THREE.SphereGeometry(0.021, 10, 8), 0.072, -0.028, 0.018, 0.95, 1.9, 0.95, 0.45, 0, -0.55),
      transformGeoPart(new THREE.SphereGeometry(0.025, 10, 8), -0.042, -0.102, 0.042, 0.96, 1.95, 0.96, Math.PI * 0.48, 0, 0.22),
      transformGeoPart(new THREE.SphereGeometry(0.025, 10, 8), 0.042, -0.102, 0.042, 0.96, 1.95, 0.96, Math.PI * 0.48, 0, -0.22),
    ],
    matPlush,
    true,
  );
  teddyVariantGroup.add(plushMesh);

  const plushPatchMesh = mergeBatch(
    track,
    [
      transformGeoPart(new THREE.SphereGeometry(0.042, 10, 8), 0, -0.044, 0.046, 0.92, 1.0, 0.45),
      transformGeoPart(new THREE.SphereGeometry(0.025, 10, 8), 0, 0.044, 0.055, 1.15, 0.85, 0.9),
    ],
    matPlushPatch,
    false,
  );
  teddyVariantGroup.add(plushPatchMesh);

  const nose = new THREE.Mesh(
    track(new THREE.IcosahedronGeometry(0.009, 0)),
    matPlushDark,
  );
  nose.position.set(0, 0.052, 0.076);
  nose.matrixAutoUpdate = false;
  nose.updateMatrix();
  teddyVariantGroup.add(nose);

  const eyesMesh = mergeBatch(
    track,
    [
      transformGeoPart(new THREE.IcosahedronGeometry(0.011, 0), -0.022, 0.068, 0.054),
      transformGeoPart(new THREE.IcosahedronGeometry(0.011, 0), 0.022, 0.068, 0.054),
    ],
    matCursedEye,
    false,
  );
  teddyVariantGroup.add(eyesMesh);

  // Parody chips bag ("CRUNCHOS — Extra Cheesy") shown instead of the teddy in Too High to Die mode
  const chipsVariantGroup = buildParodyChipsBag(track, cursedH);
  chipsVariantGroup.visible = false;
  chipsVariantGroup.matrixAutoUpdate = false;
  cursedGroup.add(chipsVariantGroup);

  cursedGroup.userData.setHighVariant = (enabled: boolean) => {
    teddyVariantGroup.visible = !enabled;
    chipsVariantGroup.visible = enabled;
  };

  const chipsBagMesh = chipsVariantGroup.children.find(
    (c): c is THREE.Mesh => c instanceof THREE.Mesh,
  );
  const cursedGlowMeshes: THREE.Mesh[] = chipsBagMesh ? [plushMesh, chipsBagMesh] : [plushMesh];

  const cursedGlow = attachItemGlow({
    track,
    parent: cursedGroup,
    itemMeshes: cursedGlowMeshes,
    size: 0.24,
    phaseOffset: 3.1,
    color: 0xff3b3b,
  });

  const cursedHitMesh = attachInvisibleHitBox(
    track,
    cursedGroup,
    materials.hit,
    0.3,
    0.34,
    0.28,
    0,
    0.0,
    0.01,
  );

  // 4) Double-barrel Shotgun laying flat along the back edge of the table (1 shell loaded, max 2)
  const shotgunLocalX = 0;
  const shotgunLocalZ = -0.40;
  const shotgunLocalRotY = Math.PI * 0.5 + 0.04;
  const shotgunWorldX = cx + shotgunLocalX * cosR + shotgunLocalZ * sinR;
  const shotgunWorldZ = cz - shotgunLocalX * sinR + shotgunLocalZ * cosR;
  const shotgunItem = buildShotgunPickup({
    track,
    materials,
    parent: group,
    localX: shotgunLocalX,
    localY: topY + SHOTGUN_HALF_HEIGHT,
    localZ: shotgunLocalZ,
    rotY: shotgunLocalRotY,
    worldX: shotgunWorldX,
    worldY: topY + SHOTGUN_HALF_HEIGHT,
    worldZ: shotgunWorldZ,
    worldYaw: shotgunLocalRotY + rotY,
    initialUses: 1,
    maxUses: 2,
  });

  // 5) Laying Shotgun Ammo shell on the front-left corner of the table
  const shellLocalX = -0.58;
  const shellLocalZ = 0.42;
  const shellLocalRotY = 0.65;
  const shellWorldX = cx + shellLocalX * cosR + shellLocalZ * sinR;
  const shellWorldZ = cz - shellLocalX * sinR + shellLocalZ * cosR;
  const tableShellItem = buildShotgunShellPickup({
    id: 'shotgun-ammo-table',
    track,
    materials,
    parent: group,
    localX: shellLocalX,
    localY: topY + SHOTGUN_SHELL_RADIUS,
    localZ: shellLocalZ,
    rotY: shellLocalRotY,
    worldX: shellWorldX,
    worldY: topY + SHOTGUN_SHELL_RADIUS,
    worldZ: shellWorldZ,
    worldYaw: shellLocalRotY + rotY,
    phaseOffset: 0.4,
  });

  group.updateMatrixWorld(true);

  const worldX = cx + itemLocalX * cosR + itemLocalZ * sinR;
  const worldZ = cz - itemLocalX * sinR + itemLocalZ * cosR;
  const sprayWorldX = cx + sprayLocalX * cosR + sprayLocalZ * sinR;
  const sprayWorldZ = cz - sprayLocalX * sinR + sprayLocalZ * cosR;
  const cursedWorldX = cx + cursedLocalX * cosR + cursedLocalZ * sinR;
  const cursedWorldZ = cz - cursedLocalX * sinR + cursedLocalZ * cosR;

  pickups.push(
    {
      id: 'test-item',
      label: 'Black Brick',
      kind: 'standard',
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
    },
    {
      id: 'pepper-spray',
      label: 'Pepper Spray',
      kind: 'pepper_spray',
      usesRemaining: 5,
      maxUses: 5,
      centerX: sprayWorldX,
      centerY: topY + sprayH * 0.5,
      centerZ: sprayWorldZ,
      halfWidth: 0.055,
      halfHeight: sprayH * 0.5,
      halfDepth: 0.055,
      radius: 0.085,
      spawnX: sprayWorldX,
      spawnY: topY + sprayH * 0.5,
      spawnZ: sprayWorldZ,
      spawnYaw: -0.35 + rotY,
      mesh: sprayGroup,
      hitMesh: sprayHitMesh,
      interactMeshes: [sprayHitMesh],
      glow: sprayGlow,
      isHeld: false,
    },
    {
      id: 'cursed-teddy',
      label: 'Cursed Teddy',
      kind: 'cursed',
      centerX: cursedWorldX,
      centerY: topY + cursedH * 0.5,
      centerZ: cursedWorldZ,
      halfWidth: 0.095,
      halfHeight: cursedH * 0.5,
      halfDepth: 0.085,
      radius: 0.125,
      spawnX: cursedWorldX,
      spawnY: topY + cursedH * 0.5,
      spawnZ: cursedWorldZ,
      spawnYaw: -0.55 + rotY,
      mesh: cursedGroup,
      hitMesh: cursedHitMesh,
      interactMeshes: [cursedHitMesh],
      glow: cursedGlow,
      isHeld: false,
    },
    shotgunItem,
    tableShellItem,
  );
}
