import * as THREE from 'three';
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

  const glowMeshes: THREE.Mesh[] = [];

  // Twin side-by-side blued-steel barrels (muzzle at -Z)
  const barrelLen = 0.56;
  const barrelR = 0.0158;
  const barrelGeo = track(new THREE.CylinderGeometry(barrelR, barrelR + 0.002, barrelLen, 14));
  barrelGeo.rotateX(Math.PI * 0.5);

  const barrelL = new THREE.Mesh(barrelGeo, matSteel);
  barrelL.position.set(-0.0175, 0.025, -0.24);
  barrelL.castShadow = true;
  const barrelRMesh = new THREE.Mesh(barrelGeo, matSteel);
  barrelRMesh.position.set(0.0175, 0.025, -0.24);
  barrelRMesh.castShadow = true;
  group.add(barrelL, barrelRMesh);
  glowMeshes.push(barrelL, barrelRMesh);

  // Brass muzzle reinforcement collar & mid barrel band
  const bandMuzzle = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.068, 0.036, 0.022)),
    matBrass,
  );
  bandMuzzle.position.set(0, 0.025, -0.49);
  const bandMid = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.070, 0.038, 0.018)),
    matSteelDark,
  );
  bandMid.position.set(0, 0.025, -0.255);
  group.add(bandMuzzle, bandMid);

  // Recessed dark muzzle bores (single outward-facing discs, offset slightly forward)
  const boreGeo = track(new THREE.CircleGeometry(0.0115, 12));
  boreGeo.rotateY(Math.PI);
  const boreL = new THREE.Mesh(boreGeo, matBore);
  boreL.position.set(-0.0175, 0.025, -0.521);
  const boreR = new THREE.Mesh(boreGeo, matBore);
  boreR.position.set(0.0175, 0.025, -0.521);
  group.add(boreL, boreR);

  // Top center sight rib + dual brass beads
  const rib = new THREE.Mesh(track(new THREE.BoxGeometry(0.013, 0.01, 0.53)), matSteelDark);
  rib.position.set(0, 0.042, -0.24);
  const sightBead = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.0056, 0)), matBrass);
  sightBead.position.set(0, 0.052, -0.495);
  const midBead = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.0038, 0)), matBrass);
  midBead.position.set(0, 0.05, -0.18);
  group.add(rib, sightBead, midBead);

  // Sculpted wooden forend handguard + iron nose cap beneath the barrels
  const forend = new THREE.Mesh(track(new THREE.BoxGeometry(0.062, 0.036, 0.26)), matWood);
  forend.position.set(0, 0.002, -0.145);
  forend.castShadow = true;
  const forendCap = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.058, 0.032, 0.026)),
    matSteelDark,
  );
  forendCap.position.set(0, 0.003, -0.285);
  group.add(forend, forendCap);
  glowMeshes.push(forend);

  // Break-action steel receiver block + ornate brass side plates
  const receiver = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.062, 0.145)), matSteel);
  receiver.position.set(0, 0.015, 0.102);
  receiver.castShadow = true;
  const plateGeo = track(new THREE.BoxGeometry(0.005, 0.044, 0.092));
  const plateL = new THREE.Mesh(plateGeo, matBrass);
  plateL.position.set(-0.0365, 0.015, 0.106);
  const plateR = new THREE.Mesh(plateGeo, matBrass);
  plateR.position.set(0.0365, 0.015, 0.106);
  // Hinge pin across front of receiver
  const hingePinGeo = track(new THREE.CylinderGeometry(0.009, 0.009, 0.078, 10));
  hingePinGeo.rotateZ(Math.PI * 0.5);
  const hingePin = new THREE.Mesh(hingePinGeo, matSteelDark);
  hingePin.position.set(0, 0.004, 0.042);
  group.add(receiver, plateL, plateR, hingePin);
  glowMeshes.push(receiver);

  // Top break lever & chunky dual hammers
  const lever = new THREE.Mesh(track(new THREE.BoxGeometry(0.015, 0.011, 0.068)), matBrass);
  lever.position.set(0, 0.051, 0.138);
  lever.rotation.y = 0.24;
  const hammerGeo = track(new THREE.BoxGeometry(0.011, 0.026, 0.016));
  const hammerL = new THREE.Mesh(hammerGeo, matSteelDark);
  hammerL.position.set(-0.02, 0.054, 0.114);
  hammerL.rotation.x = -0.38;
  const hammerR = new THREE.Mesh(hammerGeo, matSteelDark);
  hammerR.position.set(0.02, 0.054, 0.114);
  hammerR.rotation.x = -0.38;
  group.add(lever, hammerL, hammerR);

  // Trigger guard & dual triggers under receiver
  const guard = new THREE.Mesh(track(new THREE.BoxGeometry(0.018, 0.026, 0.072)), matSteelDark);
  guard.position.set(0, -0.026, 0.145);
  const trigGeo = track(new THREE.BoxGeometry(0.005, 0.018, 0.008));
  const trigF = new THREE.Mesh(trigGeo, matBrass);
  trigF.position.set(0, -0.021, 0.132);
  const trigR = new THREE.Mesh(trigGeo, matBrass);
  trigR.position.set(0, -0.02, 0.156);
  group.add(guard, trigF, trigR);

  // Curved wooden wrist/grip with dark ferrule ring
  const grip = new THREE.Mesh(track(new THREE.BoxGeometry(0.048, 0.048, 0.15)), matWood);
  grip.position.set(0, -0.006, 0.228);
  grip.rotation.x = -0.26;
  grip.castShadow = true;
  const gripBand = new THREE.Mesh(track(new THREE.BoxGeometry(0.052, 0.052, 0.018)), matWoodTrim);
  gripBand.position.set(0, 0.006, 0.178);
  gripBand.rotation.x = -0.26;
  group.add(grip, gripBand);

  // Buttstock body, cheek comb accent & heavy recoil buttpad
  const stock = new THREE.Mesh(track(new THREE.BoxGeometry(0.052, 0.102, 0.22)), matWood);
  stock.position.set(0, -0.024, 0.372);
  stock.rotation.x = -0.09;
  stock.castShadow = true;
  group.add(stock);
  glowMeshes.push(stock);

  const buttTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.054, 0.104, 0.014)), matBrass);
  buttTrim.position.set(0, -0.033, 0.48);
  buttTrim.rotation.x = -0.09;
  const buttplate = new THREE.Mesh(track(new THREE.BoxGeometry(0.056, 0.108, 0.018)), matRubber);
  buttplate.position.set(0, -0.035, 0.494);
  buttplate.rotation.x = -0.09;
  group.add(buttTrim, buttplate);

  const glow = attachItemGlow({
    track,
    parent: group,
    itemMeshes: glowMeshes,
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

  const baseGeo = track(new THREE.CylinderGeometry(r + 0.0008, r + 0.0008, 0.024, 12));
  baseGeo.rotateX(Math.PI * 0.5);
  const base = new THREE.Mesh(baseGeo, matBrass);
  base.position.set(0, 0, 0.0285);
  base.castShadow = true;

  const rimGeo = track(new THREE.CylinderGeometry(r + 0.0026, r + 0.0026, 0.009, 10));
  rimGeo.rotateX(Math.PI * 0.5);
  const rim = new THREE.Mesh(rimGeo, matBrass);
  rim.position.set(0, 0, 0.0455);

  const crimpGeo = track(new THREE.CircleGeometry(r * 0.72, 10));
  crimpGeo.rotateY(Math.PI);
  const crimp = new THREE.Mesh(crimpGeo, matCrimp);
  crimp.position.set(0, 0, -0.041);

  const primer = new THREE.Mesh(track(new THREE.IcosahedronGeometry(0.0045, 0)), matBrass);
  primer.position.set(0, 0, 0.051);

  group.add(hull, base, rim, crimp, primer);

  const glow = attachItemGlow({
    track,
    parent: group,
    itemMeshes: [hull, base],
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
