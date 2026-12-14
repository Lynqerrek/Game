import * as THREE from 'three';
import { ColliderBox, VaultWall } from './types';

export interface BuiltScene {
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  dispose: () => void;
}

function makeGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#242934';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function buildMovementTestScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): BuiltScene {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const disposables: Array<{ dispose: () => void }> = [];
  const colliders: ColliderBox[] = [];
  const vaultWalls: VaultWall[] = [];

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const addBlock = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(sx, sy, sz)), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    colliders.push({
      minX: cx - sx / 2,
      maxX: cx + sx / 2,
      minY: cy - sy / 2,
      maxY: cy + sy / 2,
      minZ: cz - sz / 2,
      maxZ: cz + sz / 2,
    });
  };

  const floorTex = track(makeGridTexture(maxAniso));
  const matFloor = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }));
  const matWall = track(new THREE.MeshStandardMaterial({ color: 0x384152, roughness: 0.78 }));
  const matStep = track(new THREE.MeshStandardMaterial({ color: 0x525e73, roughness: 0.72 }));
  const matCrouch = track(new THREE.MeshStandardMaterial({ color: 0x6b5a4e, roughness: 0.75 }));
  const matVaultWall = track(new THREE.MeshStandardMaterial({ color: 0x7a4f3d, roughness: 0.80 }));
  const matVaultLedge = track(new THREE.MeshStandardMaterial({ color: 0xb89f86, roughness: 0.68 }));

  // Ground
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(60, 60)), matFloor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Perimeter walls (30m x 30m arena, 5.4m tall for upper staircase balcony)
  addBlock(0, 2.7, -15, 30, 5.4, 0.5, matWall);
  addBlock(0, 2.7, 15, 30, 5.4, 0.5, matWall);
  addBlock(-15, 2.7, 0, 0.5, 5.4, 30, matWall);
  addBlock(15, 2.7, 0, 0.5, 5.4, 30, matWall);

  // Narrow Granny-style vault wall directly ahead of spawn (1.55m wide, 1.12m tall)
  const vaultBody = new THREE.Mesh(track(new THREE.BoxGeometry(1.55, 1.04, 0.42)), matVaultWall);
  vaultBody.position.set(0, 0.52, 2.225);
  vaultBody.castShadow = true;
  vaultBody.receiveShadow = true;
  scene.add(vaultBody);
  colliders.push({
    minX: -0.775,
    maxX: 0.775,
    minY: 0,
    maxY: 1.04,
    minZ: 2.015,
    maxZ: 2.435,
  });

  const vaultCap = new THREE.Mesh(track(new THREE.BoxGeometry(1.63, 0.08, 0.50)), matVaultLedge);
  vaultCap.position.set(0, 1.08, 2.225);
  vaultCap.castShadow = true;
  vaultCap.receiveShadow = true;
  scene.add(vaultCap);
  colliders.push({
    minX: -0.815,
    maxX: 0.815,
    minY: 1.04,
    maxY: 1.12,
    minZ: 1.975,
    maxZ: 2.475,
  });

  vaultWalls.push({
    minX: -0.775,
    maxX: 0.775,
    minZ: 1.975,
    maxZ: 2.475,
    topY: 1.12,
    centerX: 0,
    meshes: [vaultBody, vaultCap],
  });

  // Corner / wall-slide pillars
  addBlock(-5, 1.4, -2.5, 2.2, 2.8, 2.2, matWall);
  addBlock(5.5, 1.4, -4, 3.0, 2.8, 1.0, matWall);

  // Small step-up stairs & low platform (0.72m)
  addBlock(7.5, 0.12, 3.0, 3.0, 0.24, 1.2, matStep);
  addBlock(7.5, 0.24, 1.8, 3.0, 0.48, 1.2, matStep);
  addBlock(7.5, 0.36, 0.2, 3.0, 0.72, 2.0, matStep);

  // Big staircase (14 steps x 0.24m rise = 3.36m high) & open upper balcony for big drops
  const stairSteps = 14;
  const stepRise = 0.24;
  const stepRun = 0.66;
  const stairStartZ = 11.4;
  for (let i = 0; i < stairSteps; i++) {
    const topY = (i + 1) * stepRise;
    const cz = stairStartZ - i * stepRun;
    addBlock(12.4, topY * 0.5, cz, 2.6, topY, stepRun, matStep);
  }
  // High upper balcony deck (y: 3.00..3.36, open edges for dropping to ground)
  addBlock(12.0, 3.18, -1.6, 3.4, 0.36, 8.2, matVaultLedge);
  // Support pillars underneath balcony (walkable underneath)
  addBlock(10.55, 1.5, -5.4, 0.45, 3.0, 0.45, matWall);
  addBlock(10.55, 1.5, 2.1, 0.45, 3.0, 0.45, matWall);
  addBlock(13.45, 1.5, -5.4, 0.45, 3.0, 0.45, matWall);

  // Crouch-under arch (1.08m clearance -> must crouch to pass, blocks standing up underneath)
  addBlock(-5.5, 1.38, -7.5, 3.4, 0.6, 2.2, matCrouch);
  addBlock(-7.0, 0.54, -7.5, 0.4, 1.08, 2.2, matCrouch);
  addBlock(-4.0, 0.54, -7.5, 0.4, 1.08, 2.2, matCrouch);

  return {
    colliders,
    vaultWalls,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
