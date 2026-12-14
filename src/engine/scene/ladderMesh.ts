import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ClimbLadder, ColliderBox } from '../types';

export interface LadderBuildContext {
  scene: THREE.Scene;
  track: <T extends { dispose: () => void }>(res: T) => T;
  colliders: ColliderBox[];
  ladders: ClimbLadder[];
  edgeX: number;
  edgeZ: number;
  topY: number;
  rotY: number;
}

export function buildClimbLadder({
  scene,
  track,
  colliders,
  ladders,
  edgeX,
  edgeZ,
  topY,
  rotY,
}: LadderBuildContext): void {
  const railSpanW = 0.64;
  const railHalfW = railSpanW * 0.5;
  const leanOut = 0.54;
  const topExtension = 0.44;
  const rungCount = 12;

  const outX = Math.sin(rotY);
  const outZ = Math.cos(rotY);
  const intoYaw = rotY;

  const matRail = track(new THREE.MeshStandardMaterial({ color: 0x5c402c, roughness: 0.78 }));
  const matRung = track(
    new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.48, metalness: 0.55 }),
  );

  const baseX = edgeX + outX * leanOut;
  const baseZ = edgeZ + outZ * leanOut;
  const leanAngle = Math.atan2(leanOut, topY);
  const railLength = Math.hypot(leanOut, topY) + topExtension;

  const group = new THREE.Group();
  group.position.set(baseX, 0, baseZ);
  group.rotation.order = 'YXZ';
  group.rotation.y = rotY;
  group.rotation.x = -leanAngle;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  scene.add(group);

  const mergeStatic = (parts: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh => {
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

  const makeRail = (x: number) => {
    const g = new THREE.BoxGeometry(0.055, railLength, 0.08);
    g.translate(x, railLength * 0.5, 0);
    return g;
  };
  mergeStatic([makeRail(-railHalfW), makeRail(railHalfW)], matRail);

  const climbHeight = Math.hypot(leanOut, topY);
  const rungParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < rungCount; i++) {
    const g = new THREE.CylinderGeometry(0.02, 0.02, railSpanW - 0.04, 8);
    g.rotateZ(Math.PI * 0.5);
    g.translate(0, 0.28 + (i / (rungCount - 1)) * (climbHeight - 0.42), 0);
    rungParts.push(g);
  }
  mergeStatic(rungParts, matRung);

  // Invisible raycast proxy box covering rails, rungs, open gaps, and top-entry gaze zone (material.visible=false skips WebGL draw)
  const matHit = track(new THREE.MeshBasicMaterial({ visible: false }));
  const hitHeight = climbHeight + 1.25;
  const hitGeom = track(new THREE.BoxGeometry(railSpanW + 0.44, hitHeight, 0.42));
  hitGeom.translate(0, hitHeight * 0.5, 0);
  const hitMesh = new THREE.Mesh(hitGeom, matHit);
  hitMesh.castShadow = false;
  hitMesh.receiveShadow = false;
  hitMesh.matrixAutoUpdate = false;
  hitMesh.updateMatrix();
  group.add(hitMesh);
  group.updateMatrixWorld(true);

  const interactMeshes: THREE.Object3D[] = [hitMesh];

  // Narrow base/body collider up to just below topY so walking/jumping off the top edge stays unobstructed
  const colHalfX = Math.abs(Math.cos(rotY) * (railHalfW + 0.04)) + Math.abs(outX * (leanOut * 0.5 + 0.06));
  const colHalfZ = Math.abs(Math.sin(rotY) * (railHalfW + 0.04)) + Math.abs(outZ * (leanOut * 0.5 + 0.06));
  const midX = edgeX + outX * (leanOut * 0.5);
  const midZ = edgeZ + outZ * (leanOut * 0.5);
  colliders.push({
    minX: midX - colHalfX,
    maxX: midX + colHalfX,
    minY: 0,
    maxY: topY - 0.18,
    minZ: midZ - colHalfZ,
    maxZ: midZ + colHalfZ,
  });

  ladders.push({
    bottomX: baseX + outX * 0.54,
    bottomZ: baseZ + outZ * 0.54,
    bottomY: 0,
    climbX: baseX + outX * 0.30,
    climbZ: baseZ + outZ * 0.30,
    topX: edgeX - outX * 0.62,
    topZ: edgeZ - outZ * 0.62,
    topY,
    outX,
    outZ,
    intoYaw,
    interactMeshes,
  });
}
