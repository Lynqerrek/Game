import * as THREE from 'three';
import { ClimbLadder, ColliderBox } from '../types';
import {
  attachInvisibleHitBox,
  makeBoxPart,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';

export interface LadderBuildContext {
  scene: THREE.Scene;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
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
  materials,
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

  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(-railHalfW, railLength * 0.5, 0, 0.055, railLength, 0.08),
      makeBoxPart(railHalfW, railLength * 0.5, 0, 0.055, railLength, 0.08),
    ],
    matRail,
  );

  const climbHeight = Math.hypot(leanOut, topY);
  const rungParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < rungCount; i++) {
    const g = new THREE.CylinderGeometry(0.02, 0.02, railSpanW - 0.04, 8);
    g.rotateZ(Math.PI * 0.5);
    g.translate(0, 0.28 + (i / (rungCount - 1)) * (climbHeight - 0.42), 0);
    rungParts.push(g);
  }
  mergeStaticParts(track, group, rungParts, matRung);

  // Invisible raycast proxy box covering rails, rungs, open gaps, and top-entry gaze zone
  const hitMesh = attachInvisibleHitBox(
    track,
    group,
    materials.hit,
    railSpanW + 0.44,
    climbHeight + 1.25,
    0.42,
  );
  group.updateMatrixWorld(true);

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
    interactMeshes: [hitMesh],
  });
}
