import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PickupItem } from '../types';
import {
  attachInvisibleHitBox,
  makeStandardMat,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';
import { attachItemGlow } from './pickupGlow';

export const SHOTGUN_HALF_HEIGHT = 0.078;
export const SHOTGUN_SHELL_RADIUS = 0.0165;
export const SHOTGUN_SHELL_HALF_DEPTH = 0.045;

function transformGeoPart(
  geo: THREE.BufferGeometry,
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo !== nonIdx) geo.dispose();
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
    throw new Error('Failed to merge shotgun pickup geometry batch');
  }
  track(merged);
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

export interface BuildShotgunOptions {
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  parent: THREE.Object3D;
  localX: number;
  localY: number;
  localZ: number;
  rotY: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  worldYaw: number;
  initialUses?: number;
  maxUses?: number;
}

/**
 * Detailed weathered Granny-style side-by-side double-barrel coach shotgun.
 * Oriented with muzzle pointing toward -Z so it aims straight downrange when held.
 * Static sub-parts are merged per material (24 draw calls -> 7 draw calls).
 */
export function buildShotgunPickup({
  track,
  materials,
  parent,
  localX,
  localY,
  localZ,
  rotY,
  worldX,
  worldY,
  worldZ,
  worldYaw,
  initialUses = 1,
  maxUses = 2,
}: BuildShotgunOptions): PickupItem {
  const group = new THREE.Group();
  group.name = 'shotgun-item';
  group.position.set(localX, localY, localZ);
  group.rotation.y = rotY;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  parent.add(group);

  const matWood = makeStandardMat(track, 0x5b361e, 0.72, 0.06);
  const matWoodTrim = makeStandardMat(track, 0x3b2112, 0.84, 0.04);
  const matRubber = makeStandardMat(track, 0x1a1716, 0.9, 0.05);
  const matSteel = makeStandardMat(track, 0x3c434d, 0.3, 0.88);
  const matSteelDark = makeStandardMat(track, 0x1d2128, 0.4, 0.78);
  const matBrass = makeStandardMat(track, 0xc9a350, 0.24, 0.9);
  const matBore = makeStandardMat(track, 0x07080a, 0.96, 0.1);

  const barrelLen = 0.56;
  const barrelR = 0.0158;
  const makeBarrel = (x: number) => {
    const g = new THREE.CylinderGeometry(barrelR, barrelR + 0.002, barrelLen, 14);
    g.rotateX(Math.PI * 0.5);
    return transformGeoPart(g, x, 0.025, -0.24);
  };

  // Steel batch: twin barrels + receiver
  const steelMesh = mergeBatch(
    track,
    [
      makeBarrel(-0.0175),
      makeBarrel(0.0175),
      transformGeoPart(new THREE.BoxGeometry(0.068, 0.062, 0.145), 0, 0.015, 0.102),
    ],
    matSteel,
    true,
  );
  group.add(steelMesh);

  // Dark steel batch: mid band, sight rib, forend cap, hinge pin, hammers, trigger guard
  const hingePin = new THREE.CylinderGeometry(0.009, 0.009, 0.078, 10);
  hingePin.rotateZ(Math.PI * 0.5);
  const steelDarkMesh = mergeBatch(
    track,
    [
      transformGeoPart(new THREE.BoxGeometry(0.07, 0.038, 0.018), 0, 0.025, -0.255),
      transformGeoPart(new THREE.BoxGeometry(0.013, 0.01, 0.53), 0, 0.042, -0.24),
      transformGeoPart(new THREE.BoxGeometry(0.058, 0.032, 0.026), 0, 0.003, -0.285),
      transformGeoPart(hingePin, 0, 0.004, 0.042),
      transformGeoPart(new THREE.BoxGeometry(0.011, 0.026, 0.016), -0.02, 0.054, 0.114, -0.38, 0, 0),
      transformGeoPart(new THREE.BoxGeometry(0.011, 0.026, 0.016), 0.02, 0.054, 0.114, -0.38, 0, 0),
      transformGeoPart(new THREE.BoxGeometry(0.018, 0.026, 0.072), 0, -0.026, 0.145),
    ],
    matSteelDark,
    false,
  );
  group.add(steelDarkMesh);

  // Brass batch: muzzle band, sight beads, receiver side plates, break lever, triggers, butt trim
  const brassMesh = mergeBatch(
    track,
    [
      transformGeoPart(new THREE.BoxGeometry(0.068, 0.036, 0.022), 0, 0.025, -0.49),
      transformGeoPart(new THREE.IcosahedronGeometry(0.0056, 0), 0, 0.052, -0.495),
      transformGeoPart(new THREE.IcosahedronGeometry(0.0038, 0), 0, 0.05, -0.18),
      transformGeoPart(new THREE.BoxGeometry(0.005, 0.044, 0.092), -0.0365, 0.015, 0.106),
      transformGeoPart(new THREE.BoxGeometry(0.005, 0.044, 0.092), 0.0365, 0.015, 0.106),
      transformGeoPart(new THREE.BoxGeometry(0.015, 0.011, 0.068), 0, 0.051, 0.138, 0, 0.24, 0),
      transformGeoPart(new THREE.BoxGeometry(0.005, 0.018, 0.008), 0, -0.021, 0.132),
      transformGeoPart(new THREE.BoxGeometry(0.005, 0.018, 0.008), 0, -0.02, 0.156),
      transformGeoPart(new THREE.BoxGeometry(0.054, 0.104, 0.014), 0, -0.033, 0.48, -0.09, 0, 0),
    ],
    matBrass,
    false,
  );
  group.add(brassMesh);

  // Recessed dark muzzle bores (single batch)
  const makeBore = (x: number) => {
    const g = new THREE.CircleGeometry(0.0115, 12);
    g.rotateY(Math.PI);
    return transformGeoPart(g, x, 0.025, -0.521);
  };
  const boreMesh = mergeBatch(track, [makeBore(-0.0175), makeBore(0.0175)], matBore, false);
  group.add(boreMesh);

  // Wood batch: forend + grip + buttstock
  const woodMesh = mergeBatch(
    track,
    [
      transformGeoPart(new THREE.BoxGeometry(0.062, 0.036, 0.26), 0, 0.002, -0.145),
      transformGeoPart(new THREE.BoxGeometry(0.048, 0.048, 0.15), 0, -0.006, 0.228, -0.26, 0, 0),
      transformGeoPart(new THREE.BoxGeometry(0.052, 0.102, 0.22), 0, -0.024, 0.372, -0.09, 0, 0),
    ],
    matWood,
    true,
  );
  group.add(woodMesh);

  const gripBand = new THREE.Mesh(track(new THREE.BoxGeometry(0.052, 0.052, 0.018)), matWoodTrim);
  gripBand.position.set(0, 0.006, 0.178);
  gripBand.rotation.x = -0.26;
  gripBand.matrixAutoUpdate = false;
  gripBand.updateMatrix();

  const buttplate = new THREE.Mesh(track(new THREE.BoxGeometry(0.056, 0.108, 0.018)), matRubber);
  buttplate.position.set(0, -0.035, 0.494);
  buttplate.rotation.x = -0.09;
  buttplate.matrixAutoUpdate = false;
  buttplate.updateMatrix();
  group.add(gripBand, buttplate);

  const glow = attachItemGlow({
    track,
    parent: group,
    itemMeshes: [steelMesh, woodMesh],
    size: 0.46,
    phaseOffset: 0.9,
    color: 0xf2d9a8,
  });

  const hitMesh = attachInvisibleHitBox(
    track,
    group,
    materials.hit,
    0.24,
    0.26,
    1.1,
    0,
    0,
    0,
  );

  return {
    id: 'shotgun',
    label: 'Shotgun',
    kind: 'shotgun',
    usesRemaining: initialUses,
    maxUses,
    centerX: worldX,
    centerY: worldY,
    centerZ: worldZ,
    halfWidth: 0.045,
    halfHeight: SHOTGUN_HALF_HEIGHT,
    halfDepth: 0.51,
    radius: 0.23,
    spawnX: worldX,
    spawnY: worldY,
    spawnZ: worldZ,
    spawnYaw: worldYaw,
    mesh: group,
    hitMesh,
    interactMeshes: [hitMesh],
    glow,
    isHeld: false,
  };
}

export interface BuildShotgunShellOptions {
  id: string;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  parent: THREE.Object3D;
  localX: number;
  localY: number;
  localZ: number;
  rotY: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  worldYaw: number;
  phaseOffset?: number;
}

/**
 * Weathered 12-gauge red shotgun shell laying flat on its side.
 * Merged per material (5 draw calls -> 3 draw calls).
 */
export function buildShotgunShellPickup({
  id,
  track,
  materials,
  parent,
  localX,
  localY,
  localZ,
  rotY,
  worldX,
  worldY,
  worldZ,
  worldYaw,
  phaseOffset = 0,
}: BuildShotgunShellOptions): PickupItem {
  const group = new THREE.Group();
  group.name = id;
  group.position.set(localX, localY, localZ);
  group.rotation.y = rotY;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  parent.add(group);

  const r = SHOTGUN_SHELL_RADIUS;
  const matHull = makeStandardMat(track, 0xa8201e, 0.46, 0.08);
  const matBrass = makeStandardMat(track, 0xd4ad52, 0.25, 0.88);
  const matCrimp = makeStandardMat(track, 0x5c1111, 0.72, 0.04);

  const hullGeo = track(new THREE.CylinderGeometry(r, r, 0.056, 12));
  hullGeo.rotateX(Math.PI * 0.5);
  const hull = new THREE.Mesh(hullGeo, matHull);
  hull.position.set(0, 0, -0.012);
  hull.castShadow = true;
  hull.matrixAutoUpdate = false;
  hull.updateMatrix();

  const baseG = new THREE.CylinderGeometry(r + 0.0008, r + 0.0008, 0.024, 12);
  baseG.rotateX(Math.PI * 0.5);
  const rimG = new THREE.CylinderGeometry(r + 0.0026, r + 0.0026, 0.009, 10);
  rimG.rotateX(Math.PI * 0.5);
  const brassMesh = mergeBatch(
    track,
    [
      transformGeoPart(baseG, 0, 0, 0.0285),
      transformGeoPart(rimG, 0, 0, 0.0455),
      transformGeoPart(new THREE.IcosahedronGeometry(0.0045, 0), 0, 0, 0.051),
    ],
    matBrass,
    true,
  );

  const crimpGeo = track(new THREE.CircleGeometry(r * 0.72, 10));
  crimpGeo.rotateY(Math.PI);
  const crimp = new THREE.Mesh(crimpGeo, matCrimp);
  crimp.position.set(0, 0, -0.041);
  crimp.matrixAutoUpdate = false;
  crimp.updateMatrix();

  group.add(hull, brassMesh, crimp);

  const glow = attachItemGlow({
    track,
    parent: group,
    itemMeshes: [hull, brassMesh],
    size: 0.16,
    phaseOffset,
    color: 0xffd27a,
  });

  const hitMesh = attachInvisibleHitBox(
    track,
    group,
    materials.hit,
    0.2,
    0.16,
    0.22,
    0,
    0.02,
    0,
  );

  return {
    id,
    label: 'Shotgun Ammo',
    kind: 'shotgun_ammo',
    centerX: worldX,
    centerY: worldY,
    centerZ: worldZ,
    halfWidth: r,
    halfHeight: r,
    halfDepth: SHOTGUN_SHELL_HALF_DEPTH,
    radius: 0.046,
    spawnX: worldX,
    spawnY: worldY,
    spawnZ: worldZ,
    spawnYaw: worldYaw,
    mesh: group,
    hitMesh,
    interactMeshes: [hitMesh],
    glow,
    isHeld: false,
    consumed: false,
  };
}
