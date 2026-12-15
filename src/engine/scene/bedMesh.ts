import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColliderBox, HidingBed } from '../types';

export interface BedBuildContext {
  scene: THREE.Scene;
  track: <T extends { dispose: () => void }>(res: T) => T;
  colliders: ColliderBox[];
  beds: HidingBed[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildHidingBed({
  scene,
  track,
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

  const matWood = track(new THREE.MeshStandardMaterial({ color: 0x4b3527, roughness: 0.78 }));
  const matMetal = track(
    new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.42, metalness: 0.65 }),
  );
  const matMattress = track(new THREE.MeshStandardMaterial({ color: 0x9c9588, roughness: 0.92 }));
  const matBlanket = track(new THREE.MeshStandardMaterial({ color: 0x3f4e45, roughness: 0.90 }));
  const matPillow = track(new THREE.MeshStandardMaterial({ color: 0xb5afa3, roughness: 0.88 }));

  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  group.rotation.y = rotY;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  scene.add(group);

  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);

  const pushLocalCollider = (
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    const wx = cx + lx * cosR + lz * sinR;
    const wz = cz - lx * sinR + lz * cosR;
    const worldSx = Math.abs(sx * cosR) + Math.abs(sz * sinR);
    const worldSz = Math.abs(sx * sinR) + Math.abs(sz * cosR);
    colliders.push({
      minX: wx - worldSx * 0.5,
      maxX: wx + worldSx * 0.5,
      minY: ly - sy * 0.5,
      maxY: ly + sy * 0.5,
      minZ: wz - worldSz * 0.5,
      maxZ: wz + worldSz * 0.5,
    });
  };

  const makeBox = (
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): THREE.BufferGeometry => {
    const geom = new THREE.BoxGeometry(sx, sy, sz);
    geom.translate(lx, ly, lz);
    return geom;
  };

  const mergeParts = (parts: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh => {
    const merged = track(mergeGeometries(parts, false));
    for (let i = 0; i < parts.length; i++) parts[i].dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    return mesh;
  };

  const postX = halfW - legW * 0.5;
  const postZ = halfL - legW * 0.5;
  const headH = 1.12;
  const footH = 0.72;

  // Wood frame: 4 corner posts, side rails, headboard & footboard panels
  const woodMesh = mergeParts(
    [
      makeBox(-postX, headH * 0.5, -postZ, legW, headH, legW),
      makeBox(postX, headH * 0.5, -postZ, legW, headH, legW),
      makeBox(-postX, footH * 0.5, postZ, legW, footH, legW),
      makeBox(postX, footH * 0.5, postZ, legW, footH, legW),
      makeBox(0, 0.80, -postZ, W - legW * 2, 0.54, 0.06),
      makeBox(0, 0.58, postZ, W - legW * 2, 0.24, 0.06),
      makeBox(-halfW + 0.03, railBottomY + railH * 0.5, 0, 0.06, railH, L - legW * 2),
      makeBox(halfW - 0.03, railBottomY + railH * 0.5, 0, 0.06, railH, L - legW * 2),
    ],
    matWood,
  );

  // Dark metal under-bed slats & crossbars (visible when looking up from beneath)
  const metalParts: THREE.BufferGeometry[] = [
    makeBox(-halfW + 0.09, railBottomY + 0.03, 0, 0.04, 0.04, L - 0.18),
    makeBox(halfW - 0.09, railBottomY + 0.03, 0, 0.04, 0.04, L - 0.18),
  ];
  for (let i = -3; i <= 3; i++) {
    metalParts.push(makeBox(0, railBottomY + 0.045, i * 0.25, W - 0.14, 0.025, 0.07));
  }
  const metalMesh = mergeParts(metalParts, matMetal);

  // Mattress
  const mattressMesh = mergeParts(
    [makeBox(0, mattressY, 0.02, W - 0.12, mattressH, L - 0.16)],
    matMattress,
  );

  // Tucked wool blanket covering lower two-thirds + slight side drape
  const blanketMesh = mergeParts(
    [
      makeBox(0, mattressY + 0.02, 0.34, W - 0.08, mattressH - 0.02, 1.24),
      makeBox(-halfW + 0.045, mattressY - 0.05, 0.34, 0.03, 0.18, 1.20),
      makeBox(halfW - 0.045, mattressY - 0.05, 0.34, 0.03, 0.18, 1.20),
    ],
    matBlanket,
  );

  // Pillow tilted subtly near headboard
  const pillowGeom = makeBox(0, mattressY + mattressH * 0.5 + 0.045, -halfL + 0.34, 0.72, 0.09, 0.38);
  const pillowMesh = mergeParts([pillowGeom], matPillow);

  // Colliders: 4 legs + top bed body (open side clearance from y=0 to railBottomY=0.44)
  pushLocalCollider(-postX, legH * 0.5, -postZ, legW, legH, legW);
  pushLocalCollider(postX, legH * 0.5, -postZ, legW, legH, legW);
  pushLocalCollider(-postX, legH * 0.5, postZ, legW, legH, legW);
  pushLocalCollider(postX, legH * 0.5, postZ, legW, legH, legW);
  pushLocalCollider(0, (railBottomY + headH) * 0.5, 0, W, headH - railBottomY, L);

  // Invisible raycast use box covering bed frame, mattress, and open under-bed hiding space
  const matHit = track(new THREE.MeshBasicMaterial({ visible: false }));
  const hitH = headH + 0.06;
  const hitGeom = track(new THREE.BoxGeometry(W + 0.16, hitH, L + 0.16));
  hitGeom.translate(0, hitH * 0.5, 0);
  const hitMesh = new THREE.Mesh(hitGeom, matHit);
  hitMesh.castShadow = false;
  hitMesh.receiveShadow = false;
  hitMesh.matrixAutoUpdate = false;
  hitMesh.updateMatrix();
  group.add(hitMesh);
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
