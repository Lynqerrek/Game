import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ColliderBox, SceneDoor } from '../types';

export interface DoorBuildContext {
  scene: THREE.Scene;
  track: <T extends { dispose: () => void }>(res: T) => T;
  colliders: ColliderBox[];
  doors: SceneDoor[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildDoorWithWalls({
  scene,
  track,
  colliders,
  doors,
  cx,
  cz,
  rotY,
}: DoorBuildContext): void {
  const wallH = 2.80;
  const wallT = 0.26;
  const openingW = 1.12;
  const openingH = 2.16;
  const jambT = 0.05;
  const doorW = openingW - jambT * 2; // 1.02m clear leaf width
  const doorH = openingH - jambT; // 2.11m leaf height
  const doorT = 0.055;

  const matWall = track(new THREE.MeshStandardMaterial({ color: 0x384152, roughness: 0.78 }));
  const matFrame = track(new THREE.MeshStandardMaterial({ color: 0x3a281d, roughness: 0.74 }));
  const matDoor = track(new THREE.MeshStandardMaterial({ color: 0x6b472f, roughness: 0.72 }));
  const matHandle = track(
    new THREE.MeshStandardMaterial({ color: 0xb89b5e, roughness: 0.38, metalness: 0.65 }),
  );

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

  const makeBoxPart = (
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.translate(lx, ly, lz);
    return g;
  };

  const mergeParts = (
    parent: THREE.Object3D,
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
  ): THREE.Mesh => {
    const merged = track(mergeGeometries(parts, false));
    for (let i = 0; i < parts.length; i++) parts[i].dispose();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  };

  // Flanking walls, doorway header, and left corner return wall
  const halfOpenW = openingW * 0.5;
  const leftWallMinX = -3.20;
  const leftWallW = -halfOpenW - leftWallMinX; // 2.64m
  const leftWallCx = (leftWallMinX - halfOpenW) * 0.5; // -1.88m
  const rightWallMaxX = 4.00;
  const rightWallW = rightWallMaxX - halfOpenW; // 3.44m
  const rightWallCx = (halfOpenW + rightWallMaxX) * 0.5; // +2.28m
  const headerH = wallH - openingH;
  const headerCy = openingH + headerH * 0.5;
  const returnLen = 1.67;
  const returnCx = leftWallMinX + wallT * 0.5;
  const returnCz = -(wallT * 0.5 + returnLen * 0.5);

  mergeParts(
    group,
    [
      makeBoxPart(leftWallCx, wallH * 0.5, 0, leftWallW, wallH, wallT),
      makeBoxPart(rightWallCx, wallH * 0.5, 0, rightWallW, wallH, wallT),
      makeBoxPart(0, headerCy, 0, openingW, headerH, wallT),
      makeBoxPart(returnCx, wallH * 0.5, returnCz, wallT, wallH, returnLen),
    ],
    matWall,
  );
  pushLocalCollider(leftWallCx, wallH * 0.5, 0, leftWallW, wallH, wallT);
  pushLocalCollider(rightWallCx, wallH * 0.5, 0, rightWallW, wallH, wallT);
  pushLocalCollider(0, headerCy, 0, openingW, headerH, wallT);
  pushLocalCollider(returnCx, wallH * 0.5, returnCz, wallT, wallH, returnLen);

  // Door frame jambs + lintel trim
  const frameD = wallT + 0.04;
  mergeParts(
    group,
    [
      makeBoxPart(-halfOpenW + jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD),
      makeBoxPart(halfOpenW - jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD),
      makeBoxPart(0, openingH - jambT * 0.5, 0, openingW, jambT, frameD),
    ],
    matFrame,
  );
  pushLocalCollider(-halfOpenW + jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD);
  pushLocalCollider(halfOpenW - jambT * 0.5, openingH * 0.5, 0, jambT, openingH, frameD);

  // Hinged door leaf pivoted on left jamb inner edge
  const hingeX = -doorW * 0.5;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(hingeX, 0, 0);
  group.add(doorPivot);

  const leafCx = doorW * 0.5;
  const doorMesh = mergeParts(
    doorPivot,
    [
      makeBoxPart(leafCx, doorH * 0.5, 0, doorW, doorH, 0.036),
      makeBoxPart(0.06, doorH * 0.5, 0, 0.12, doorH, doorT),
      makeBoxPart(doorW - 0.06, doorH * 0.5, 0, 0.12, doorH, doorT),
      makeBoxPart(leafCx, 0.10, 0, doorW, 0.20, doorT),
      makeBoxPart(leafCx, 1.02, 0, doorW, 0.14, doorT),
      makeBoxPart(leafCx, doorH - 0.08, 0, doorW, 0.16, doorT),
    ],
    matDoor,
  );

  // Escutcheon backplates on door + animated lever handle pivot
  const handleX = doorW - 0.11;
  const plateMesh = mergeParts(
    doorPivot,
    [
      makeBoxPart(handleX, 1.02, doorT * 0.5 + 0.016, 0.04, 0.14, 0.028),
      makeBoxPart(handleX, 1.02, -doorT * 0.5 - 0.016, 0.04, 0.14, 0.028),
    ],
    matHandle,
  );

  const handlePivot = new THREE.Group();
  handlePivot.position.set(handleX, 1.02, 0);
  doorPivot.add(handlePivot);

  const handleMesh = mergeParts(
    handlePivot,
    [
      makeBoxPart(-0.045, 0, doorT * 0.5 + 0.042, 0.11, 0.024, 0.024),
      makeBoxPart(-0.045, 0, -doorT * 0.5 - 0.042, 0.11, 0.024, 0.024),
    ],
    matHandle,
  );

  // Granny-style colliders: active only when settled closed or settled open on either side (disabled mid-swing)
  const closedCollider = pushLocalCollider(0, doorH * 0.5, 0, doorW + 0.02, doorH, doorT + 0.02, false);
  const openNegCollider = pushLocalCollider(hingeX, doorH * 0.5, -doorW * 0.5, doorT + 0.02, doorH, doorW, true);
  const openPosCollider = pushLocalCollider(hingeX, doorH * 0.5, doorW * 0.5, doorT + 0.02, doorH, doorW, true);

  const hingeWorldX = cx + hingeX * cosR;
  const hingeWorldZ = cz - hingeX * sinR;

  doors.push({
    centerX: cx,
    centerZ: cz,
    rotY,
    hingeX: hingeWorldX,
    hingeZ: hingeWorldZ,
    doorW,
    doorH,
    doorHalfT: doorT * 0.5,
    fwdX: sinR,
    fwdZ: cosR,
    doorPivot,
    handlePivot,
    openAngle: Math.PI * 0.5,
    isOpen: false,
    isAnimating: false,
    isOpeningAnim: true,
    animTime: 0,
    animDurScale: 1,
    animBounceScale: 1,
    fromAngle: 0,
    toAngle: 0,
    closedCollider,
    openPosCollider,
    openNegCollider,
    pendingCollider: null,
    interactMeshes: [doorMesh, plateMesh, handleMesh],
  });
}
