import * as THREE from 'three';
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

  const addPart = (
    parent: THREE.Object3D,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(sx, sy, sz)), mat);
    mesh.position.set(lx, ly, lz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  addPart(group, 0, floorT * 0.5, 0, W, floorT, D, matInside);
  pushLocalCollider(0, floorT * 0.5, 0, W, floorT, D);

  addPart(group, 0, H - wallT * 0.5, 0, W, wallT, D, matBody);
  pushLocalCollider(0, H - wallT * 0.5, 0, W, wallT, D);

  const wallCenterY = floorT + innerH * 0.5;
  const backWall = addPart(group, 0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT, matInside);
  pushLocalCollider(0, wallCenterY, -halfD + wallT * 0.5, innerW, innerH, wallT);

  const leftWall = addPart(group, -halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D, matBody);
  pushLocalCollider(-halfW + wallT * 0.5, wallCenterY, 0, wallT, innerH, D);

  const rightWall = addPart(group, halfW - wallT * 0.5, wallCenterY, 0, wallT, innerH, D, matBody);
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

  const doorBottom = addPart(
    doorPivot,
    innerW * 0.5,
    (floorT + holeMinY) * 0.5,
    0,
    innerW,
    holeMinY - floorT,
    doorT,
    matDoor,
  );
  const doorTop = addPart(
    doorPivot,
    innerW * 0.5,
    (holeMaxY + (H - wallT)) * 0.5,
    0,
    innerW,
    H - wallT - holeMaxY,
    doorT,
    matDoor,
  );
  const doorLeft = addPart(
    doorPivot,
    sideStileW * 0.5,
    holeMidY,
    0,
    sideStileW,
    holeH,
    doorT,
    matDoor,
  );
  const doorRight = addPart(
    doorPivot,
    innerW - sideStileW * 0.5,
    holeMidY,
    0,
    sideStileW,
    holeH,
    doorT,
    matDoor,
  );
  const doorHandle = addPart(
    doorPivot,
    innerW - 0.10,
    1.04,
    doorT * 0.5 + 0.02,
    0.035,
    0.16,
    0.04,
    matHandle,
  );

  const doorCollider = pushLocalCollider(
    0,
    wallCenterY,
    halfD - doorT * 0.5,
    innerW,
    innerH,
    doorT,
    false,
  );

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
    interactMeshes: [doorBottom, doorTop, doorLeft, doorRight, doorHandle, backWall, leftWall, rightWall],
    doorCollider,
  });
}
