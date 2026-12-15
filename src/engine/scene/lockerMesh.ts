import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColliderBox, HidingLocker } from '../types';

export interface LockerBuildContext {
  scene: THREE.Scene;
  track: <T extends { dispose: () => void }>(res: T) => T;
  colliders: ColliderBox[];
  lockers: HidingLocker[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildHidingLocker({
  scene,
  track,
  colliders,
  lockers,
  cx,
  cz,
  rotY,
}: LockerBuildContext): void {
  const W = 1.08;
  const D = 0.92;
  const H = 2.08;
  const wallT = 0.06;
  const floorT = 0.04;
  const doorT = 0.05;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const innerH = H - floorT - wallT;
  const innerW = W - wallT * 2;

  const matBody = track(new THREE.MeshStandardMaterial({ color: 0x454f5e, roughness: 0.80 }));
  const matInside = track(new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.88 }));
  const matDoor = track(new THREE.MeshStandardMaterial({ color: 0x586578, roughness: 0.72 }));
  const matHandle = track(new THREE.MeshStandardMaterial({ color: 0xa4b0c2, roughness: 0.45 }));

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
    disabled = false,
  ): ColliderBox => {
    const wx = cx + lx * cosR + lz * sinR;
    const wz = cz - lx * sinR + lz * cosR;
    const worldSx = Math.abs(sx * cosR) + Math.abs(sz * sinR);
    const worldSz = Math.abs(sx * sinR) + Math.abs(sz * cosR);
    const box: ColliderBox = {
      minX: wx - worldSx * 0.5,
      maxX: wx + worldSx * 0.5,
      minY: ly - sy * 0.5,
      maxY: ly + sy * 0.5,
      minZ: wz - worldSz * 0.5,
      maxZ: wz + worldSz * 0.5,
      disabled,
    };
    colliders.push(box);
    return box;
  };

  const attachStaticMesh = (
    parent: THREE.Object3D,
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  };

  const makeBoxPart = (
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

  const mergeParts = (
    parent: THREE.Object3D,
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
  ): THREE.Mesh => {
    const merged = track(mergeGeometries(parts, false));
    for (let i = 0; i < parts.length; i++) parts[i].dispose();
    return attachStaticMesh(parent, merged, mat);
  };

  const wallCenterY = floorT + innerH * 0.5;

  // Interior parts merged into 1 mesh
  const insideMesh = mergeParts(
    group,
    [
      makeBoxPart(0, floorT * 0.5, 0, W, floorT, D),
      makeBoxPart(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT),
    ],
    matInside,
  );
  pushLocalCollider(0, floorT * 0.5, 0, W, floorT, D);
  pushLocalCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT);

  // Exterior body parts merged into 1 mesh
  const bodyMesh = mergeParts(
    group,
    [
      makeBoxPart(0, H - wallT * 0.5, 0, W, wallT, D),
      makeBoxPart(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
      makeBoxPart(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D),
    ],
    matBody,
  );
  pushLocalCollider(0, H - wallT * 0.5, 0, W, wallT, D);
  pushLocalCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D);
  pushLocalCollider(halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D);

  const doorPivot = new THREE.Group();
  doorPivot.position.set(-halfW + wallT, 0, halfD - doorT * 0.5);
  group.add(doorPivot);

  const holeMinY = 1.36;
  const holeMaxY = 1.52;
  const holeW = 0.40;
  const sideStileW = (innerW - holeW) * 0.5;
  const holeH = holeMaxY - holeMinY;
  const holeMidY = (holeMinY + holeMaxY) * 0.5;

  // Door stiles merged into 1 mesh
  const doorMesh = mergeParts(
    doorPivot,
    [
      makeBoxPart(innerW * 0.5, (floorT + holeMinY) * 0.5, 0, innerW, holeMinY - floorT, doorT),
      makeBoxPart(innerW * 0.5, (holeMaxY + (H - wallT)) * 0.5, 0, innerW, H - wallT - holeMaxY, doorT),
      makeBoxPart(sideStileW * 0.5, holeMidY, 0, sideStileW, holeH, doorT),
      makeBoxPart(innerW - sideStileW * 0.5, holeMidY, 0, sideStileW, holeH, doorT),
    ],
    matDoor,
  );

  const handleGeom = track(new THREE.BoxGeometry(0.035, 0.16, 0.04));
  handleGeom.translate(innerW - 0.10, 1.04, doorT * 0.5 + 0.02);
  const doorHandle = attachStaticMesh(doorPivot, handleGeom, matHandle);

  const doorCollider = pushLocalCollider(
    0,
    wallCenterY,
    halfD - doorT * 0.5,
    innerW,
    innerH,
    doorT,
    false,
  );

  // Invisible raycast use box covering cabinet body, door, handle, and peek slit
  const matHit = track(new THREE.MeshBasicMaterial({ visible: false }));
  const hitH = H + 0.12;
  const hitGeom = track(new THREE.BoxGeometry(W + 0.14, hitH, D + 0.14));
  hitGeom.translate(0, hitH * 0.5, 0);
  const hitMesh = new THREE.Mesh(hitGeom, matHit);
  hitMesh.castShadow = false;
  hitMesh.receiveShadow = false;
  hitMesh.matrixAutoUpdate = false;
  hitMesh.updateMatrix();
  group.add(hitMesh);
  group.updateMatrixWorld(true);

  lockers.push({
    centerX: cx,
    centerZ: cz,
    outX: sinR,
    outZ: cosR,
    intoYaw: rotY,
    outYaw: rotY + Math.PI,
    floorY: floorT,
    frontAnchorDist: halfD + 1.02,
    insideDist: 0.12,
    doorPivot,
    interactMeshes: [hitMesh],
    doorCollider,
  });
}
