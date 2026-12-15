import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CabinetVariant, ColliderBox, HidingCabinet } from '../types';

export interface CabinetBuildContext {
  scene: THREE.Scene;
  track: <T extends { dispose: () => void }>(res: T) => T;
  colliders: ColliderBox[];
  cabinets: HidingCabinet[];
  cx: number;
  cz: number;
  rotY: number;
  variant: CabinetVariant;
}

export function buildHidingCabinet({
  scene,
  track,
  colliders,
  cabinets,
  cx,
  cz,
  rotY,
  variant,
}: CabinetBuildContext): void {
  const isDouble = variant === 'double';
  const W = isDouble ? 1.18 : 0.94;
  const D = 0.86;
  const H = 0.90;
  const counterH = 0.045;
  const wallT = 0.05;
  const floorT = 0.06;
  const doorT = 0.04;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const innerH = H - floorT - wallT;
  const innerW = W - wallT * 2;
  const wallCenterY = floorT + innerH * 0.5;

  const matBody = track(
    new THREE.MeshStandardMaterial({
      color: isDouble ? 0x627065 : 0x706558,
      roughness: 0.78,
    }),
  );
  const matInside = track(new THREE.MeshStandardMaterial({ color: 0x24211e, roughness: 0.9 }));
  const matCounter = track(new THREE.MeshStandardMaterial({ color: 0x9b9286, roughness: 0.65 }));
  const matDoor = track(
    new THREE.MeshStandardMaterial({
      color: isDouble ? 0x718074 : 0x827566,
      roughness: 0.7,
    }),
  );
  const matTrim = track(new THREE.MeshStandardMaterial({ color: 0x3b332b, roughness: 0.76 }));
  const matHardware = track(
    new THREE.MeshStandardMaterial({ color: 0xc4a464, roughness: 0.36, metalness: 0.72 }),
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
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  };

  // Interior floor + back wall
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

  // Exterior cabinet body (top brace, side walls, recessed toe-kick)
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

  // Kitchen countertop slab + backsplash strip
  const counterMesh = mergeParts(
    group,
    [
      makeBoxPart(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05),
      makeBoxPart(0, H + counterH + 0.04, -halfD + 0.02, W + 0.06, 0.08, 0.04),
    ],
    matCounter,
  );
  pushLocalCollider(0, H + counterH * 0.5, 0.02, W + 0.06, counterH, D + 0.05);

  const doorZ = halfD - doorT * 0.5;
  const holeMinY = 0.54;
  const holeMaxY = 0.65;
  const holeH = holeMaxY - holeMinY;
  const holeMidY = (holeMinY + holeMaxY) * 0.5;

  const buildDoorLeaf = (
    pivotX: number,
    leafDir: 1 | -1,
    leafW: number,
    holeCenterLocalX: number,
    holeW: number,
    knobLocalX: number,
  ): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(pivotX, 0, doorZ);
    group.add(pivot);

    const cxLocal = leafDir * (leafW * 0.5);
    const minX = Math.min(0, leafDir * leafW);
    const maxX = Math.max(0, leafDir * leafW);
    const holeMinX = holeCenterLocalX - holeW * 0.5;
    const holeMaxX = holeCenterLocalX + holeW * 0.5;
    const leftStileW = Math.max(0.03, holeMinX - minX);
    const rightStileW = Math.max(0.03, maxX - holeMaxX);

    const doorMesh = mergeParts(
      pivot,
      [
        makeBoxPart(cxLocal, (floorT + holeMinY) * 0.5, 0, leafW, holeMinY - floorT, doorT),
        makeBoxPart(cxLocal, (holeMaxY + (H - wallT)) * 0.5, 0, leafW, H - wallT - holeMaxY, doorT),
        makeBoxPart(minX + leftStileW * 0.5, holeMidY, 0, leftStileW, holeH, doorT),
        makeBoxPart(maxX - rightStileW * 0.5, holeMidY, 0, rightStileW, holeH, doorT),
      ],
      matDoor,
    );

    // Recessed shaker panel trim on lower door face
    const trimMesh = mergeParts(
      pivot,
      [
        makeBoxPart(cxLocal, 0.29, doorT * 0.5 + 0.006, leafW - 0.12, 0.34, 0.012),
      ],
      matTrim,
    );

    // Brass knob / pull handle
    const handleMesh = mergeParts(
      pivot,
      [
        makeBoxPart(knobLocalX, 0.72, doorT * 0.5 + 0.02, 0.03, 0.09, 0.032),
      ],
      matHardware,
    );

    return pivot;
  };

  let leftDoorPivot: THREE.Object3D;
  let rightDoorPivot: THREE.Object3D | null = null;

  if (isDouble) {
    const seamGap = 0.016;
    const leafW = (innerW - seamGap) * 0.5;
    leftDoorPivot = buildDoorLeaf(-halfW + wallT, 1, leafW, leafW - 0.11, 0.14, leafW - 0.06);
    rightDoorPivot = buildDoorLeaf(halfW - wallT, -1, leafW, -leafW + 0.11, 0.14, -leafW + 0.06);
  } else {
    leftDoorPivot = buildDoorLeaf(-halfW + wallT, 1, innerW, innerW * 0.5, 0.34, innerW - 0.08);
  }

  const doorCollider = pushLocalCollider(0, wallCenterY, doorZ, innerW, innerH, doorT, false);

  // Invisible raycast use box covering cabinet body, countertop, doors, and peek slits
  const matHit = track(new THREE.MeshBasicMaterial({ visible: false }));
  const hitH = H + counterH + 0.14;
  const hitGeom = track(new THREE.BoxGeometry(W + 0.16, hitH, D + 0.16));
  hitGeom.translate(0, hitH * 0.5, 0);
  const hitMesh = new THREE.Mesh(hitGeom, matHit);
  hitMesh.castShadow = false;
  hitMesh.receiveShadow = false;
  hitMesh.matrixAutoUpdate = false;
  hitMesh.updateMatrix();
  group.add(hitMesh);
  group.updateMatrixWorld(true);

  cabinets.push({
    variant,
    centerX: cx,
    centerZ: cz,
    outX: sinR,
    outZ: cosR,
    intoYaw: rotY,
    outYaw: rotY + Math.PI,
    floorY: floorT,
    frontAnchorDist: halfD + 1.02,
    insideDist: 0.08,
    leftDoorPivot,
    rightDoorPivot,
    interactMeshes: [hitMesh],
    doorCollider,
  });
}
