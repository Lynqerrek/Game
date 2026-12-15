import * as THREE from 'three';
import { ColliderBox } from '../types';
import {
  attachStaticMesh,
  createStaticPropGroup,
  makeBoxPart,
  mergeStaticParts,
  ResourceTracker,
  SharedSceneMaterials,
} from './meshHelpers';
import { makeMetricWallTexture } from './textures';

export interface MetricWallBuildContext {
  scene: THREE.Scene;
  maxAnisotropy: number;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  cx: number;
  cz: number;
  rotY: number;
}

export function buildMetricHeightWall({
  scene,
  maxAnisotropy,
  track,
  materials,
  colliders,
  cx,
  cz,
  rotY,
}: MetricWallBuildContext): void {
  const wallW = 2.40;
  const wallH = 2.00;
  const wallT = 0.22;
  const frameT = 0.06;

  const { group, addCollider } = createStaticPropGroup(scene, colliders, cx, cz, rotY);

  // Structural core + side pilasters + top cap
  mergeStaticParts(
    track,
    group,
    [
      makeBoxPart(0, wallH * 0.5, 0, wallW, wallH, wallT),
      makeBoxPart(-wallW * 0.5 - frameT * 0.5, (wallH + frameT) * 0.5, 0, frameT, wallH + frameT, wallT + 0.04),
      makeBoxPart(wallW * 0.5 + frameT * 0.5, (wallH + frameT) * 0.5, 0, frameT, wallH + frameT, wallT + 0.04),
      makeBoxPart(0, wallH + frameT * 0.5, 0, wallW, frameT, wallT + 0.04),
    ],
    materials.wall,
  );

  addCollider(0, wallH * 0.5, 0, wallW + frameT * 2, wallH + frameT, wallT + 0.04);

  // 1:1 scale metric chart texture mapped cleanly from y=0.00m to y=2.00m on both faces
  const tex = track(makeMetricWallTexture(maxAnisotropy, wallH));
  const matChart = track(
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.72,
      metalness: 0.05,
    }),
  );

  const frontGeom = track(new THREE.PlaneGeometry(wallW, wallH));
  frontGeom.translate(0, wallH * 0.5, wallT * 0.5 + 0.003);
  attachStaticMesh(group, frontGeom, matChart);

  const backGeom = track(new THREE.PlaneGeometry(wallW, wallH));
  backGeom.rotateY(Math.PI);
  backGeom.translate(0, wallH * 0.5, -wallT * 0.5 - 0.003);
  attachStaticMesh(group, backGeom, matChart);

  group.updateMatrixWorld(true);
}
