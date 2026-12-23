import * as THREE from 'three';
import { createInstancedBillboardPool } from '../renderer/instancedBillboards';

function createBillowySmokeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (
    !ctx ||
    typeof ctx.clearRect !== 'function' ||
    typeof ctx.createRadialGradient !== 'function' ||
    typeof ctx.beginPath !== 'function' ||
    typeof ctx.arc !== 'function' ||
    typeof ctx.fill !== 'function'
  ) {
    return null;
  }
  ctx.clearRect(0, 0, size, size);
  // Overlapping soft organic cloud lobes so adjacent puffs melt into one thick connected plume
  const lobes = [
    { x: 64, y: 64, r: 52, a: 0.56 },
    { x: 46, y: 54, r: 36, a: 0.42 },
    { x: 82, y: 56, r: 34, a: 0.4 },
    { x: 52, y: 78, r: 34, a: 0.36 },
    { x: 78, y: 76, r: 32, a: 0.34 },
    { x: 64, y: 42, r: 30, a: 0.3 },
    { x: 38, y: 68, r: 26, a: 0.28 },
    { x: 90, y: 66, r: 24, a: 0.26 },
  ];
  for (let i = 0; i < lobes.length; i++) {
    const l = lobes[i];
    const grad = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
    grad.addColorStop(0, `rgba(246, 250, 244, ${l.a})`);
    grad.addColorStop(0.45, `rgba(222, 232, 220, ${l.a * 0.62})`);
    grad.addColorStop(0.78, `rgba(196, 210, 198, ${l.a * 0.22})`);
    grad.addColorStop(1, 'rgba(180, 198, 184, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface WorldSmokeSystem {
  spawn: (
    worldPos: THREE.Vector3,
    worldVel: THREE.Vector3,
    options: {
      life?: number;
      startScale?: number;
      maxScale?: number;
      opacity?: number;
      isExhale?: boolean;
      source?: 'player' | 'ai';
      color?: number;
    },
  ) => void;
  isPointInSmoke: (
    x: number,
    y: number,
    z: number,
    source: 'player' | 'ai',
    padding?: number,
  ) => boolean;
  update: (dt: number) => void;
  clear: () => void;
  dispose: () => void;
}

const MAX_WORLD_PUFFS = 160;

/**
 * Shared 3D world-space volumetric smoke plume system used by BOTH the player's MLG joint
 * and the AI's mouth + giant blunt. Zero-GC SoA ring buffer rendered in ONE instanced draw call
 * (0 draw calls when empty), replacing up to 160 individual THREE.Sprite + SpriteMaterial objects.
 */
export function createWorldSmokeSystem(worldScene: THREE.Scene): WorldSmokeSystem {
  const smokeTex = createBillowySmokeTexture();
  const pool = createInstancedBillboardPool({
    name: 'WorldSmokePlumes3D',
    capacity: MAX_WORLD_PUFFS,
    texture: smokeTex,
    depthTest: true,
    depthWrite: false,
    noGlowOcclude: true,
    noShadow: true,
  });
  worldScene.add(pool.mesh);

  // Pre-allocated Structure-of-Arrays pool (zero GC during gameplay)
  const px = new Float32Array(MAX_WORLD_PUFFS);
  const py = new Float32Array(MAX_WORLD_PUFFS);
  const pz = new Float32Array(MAX_WORLD_PUFFS);
  const vx = new Float32Array(MAX_WORLD_PUFFS);
  const vy = new Float32Array(MAX_WORLD_PUFFS);
  const vz = new Float32Array(MAX_WORLD_PUFFS);
  const age = new Float32Array(MAX_WORLD_PUFFS);
  const life = new Float32Array(MAX_WORLD_PUFFS);
  const startScale = new Float32Array(MAX_WORLD_PUFFS);
  const maxScale = new Float32Array(MAX_WORLD_PUFFS);
  const peakOpacity = new Float32Array(MAX_WORLD_PUFFS);
  const rotZ = new Float32Array(MAX_WORLD_PUFFS);
  const rotSpeed = new Float32Array(MAX_WORLD_PUFFS);
  const driftPhase = new Float32Array(MAX_WORLD_PUFFS);
  const curScale = new Float32Array(MAX_WORLD_PUFFS);
  const curOpacity = new Float32Array(MAX_WORLD_PUFFS);
  const colR = new Float32Array(MAX_WORLD_PUFFS);
  const colG = new Float32Array(MAX_WORLD_PUFFS);
  const colB = new Float32Array(MAX_WORLD_PUFFS);
  const isExhaleArr = new Uint8Array(MAX_WORLD_PUFFS);
  const sourceArr = new Uint8Array(MAX_WORLD_PUFFS); // 0 = player, 1 = ai

  let count = 0;
  let clock = 0;
  const colorScratch = new THREE.Color();

  const swapWithLast = (idx: number): void => {
    const last = count - 1;
    if (idx !== last) {
      px[idx] = px[last];
      py[idx] = py[last];
      pz[idx] = pz[last];
      vx[idx] = vx[last];
      vy[idx] = vy[last];
      vz[idx] = vz[last];
      age[idx] = age[last];
      life[idx] = life[last];
      startScale[idx] = startScale[last];
      maxScale[idx] = maxScale[last];
      peakOpacity[idx] = peakOpacity[last];
      rotZ[idx] = rotZ[last];
      rotSpeed[idx] = rotSpeed[last];
      driftPhase[idx] = driftPhase[last];
      curScale[idx] = curScale[last];
      curOpacity[idx] = curOpacity[last];
      colR[idx] = colR[last];
      colG[idx] = colG[last];
      colB[idx] = colB[last];
      isExhaleArr[idx] = isExhaleArr[last];
      sourceArr[idx] = sourceArr[last];
    }
    count = last;
  };

  const clear = (): void => {
    count = 0;
    pool.clear();
  };

  return {
    spawn: (worldPos, worldVel, options) => {
      if (!smokeTex) return;

      let idx: number;
      if (count < MAX_WORLD_PUFFS) {
        idx = count++;
      } else {
        // Overwrite the oldest puff (highest age/life ratio) in O(N) without shifting arrays
        let oldestIdx = 0;
        let oldestRatio = -1;
        for (let i = 0; i < count; i++) {
          const r = age[i] / life[i];
          if (r > oldestRatio) {
            oldestRatio = r;
            oldestIdx = i;
          }
        }
        idx = oldestIdx;
      }

      const isExhale = options.isExhale ?? true;
      colorScratch.setHex(options.color ?? (isExhale ? 0xecf5ea : 0xdde7dc));
      const sScale = options.startScale ?? (isExhale ? 0.24 : 0.08);

      px[idx] = worldPos.x;
      py[idx] = worldPos.y;
      pz[idx] = worldPos.z;
      vx[idx] = worldVel.x;
      vy[idx] = worldVel.y;
      vz[idx] = worldVel.z;
      age[idx] = 0;
      life[idx] = options.life ?? (isExhale ? 5.2 + Math.random() * 1.4 : 2.6 + Math.random() * 0.8);
      startScale[idx] = sScale;
      maxScale[idx] =
        options.maxScale ?? (isExhale ? 1.55 + Math.random() * 0.5 : 0.52 + Math.random() * 0.16);
      peakOpacity[idx] = options.opacity ?? (isExhale ? 0.42 : 0.24);
      rotZ[idx] = Math.random() * Math.PI * 2;
      rotSpeed[idx] = (Math.random() - 0.5) * (isExhale ? 0.36 : 0.52);
      driftPhase[idx] = Math.random() * Math.PI * 2;
      curScale[idx] = sScale;
      curOpacity[idx] = 0;
      colR[idx] = colorScratch.r;
      colG[idx] = colorScratch.g;
      colB[idx] = colorScratch.b;
      isExhaleArr[idx] = isExhale ? 1 : 0;
      sourceArr[idx] = options.source === 'ai' ? 1 : 0;
    },
    isPointInSmoke: (x, y, z, source, padding = 0.08) => {
      const targetSrc = source === 'ai' ? 1 : 0;
      for (let i = 0; i < count; i++) {
        if (sourceArr[i] !== targetSrc || curOpacity[i] < 0.08) continue;
        // Dense visible core of the billowy cloud sprite
        const r = curScale[i] * 0.44 + padding;
        const dx = x - px[i];
        const dy = y - py[i];
        const dz = z - pz[i];
        if (dx * dx + dy * dy + dz * dz <= r * r) {
          return true;
        }
      }
      return false;
    },
    update: (rawDt) => {
      if (count === 0) return;
      const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
      clock += dt;

      const exhaleDragXZ = Math.exp(-dt * 0.78);
      const exhaleDragY = Math.exp(-dt * 0.65);
      const curlDragXZ = Math.exp(-dt * 0.95);
      const curlDragY = Math.exp(-dt * 0.55);
      const clockX = clock * 0.95;
      const clockZ = clock * 0.88;
      const clockY = clock * 0.7;

      let i = 0;
      while (i < count) {
        const nextAge = age[i] + dt;
        const lf = life[i];
        if (nextAge >= lf) {
          swapWithLast(i);
          continue;
        }
        age[i] = nextAge;
        const t = nextAge / lf;
        const isExhale = isExhaleArr[i] === 1;

        const x = px[i];
        const y = py[i];
        const z = pz[i];

        // Smooth spatially-coherent curl drift so neighboring puffs stay connected and flow together
        const curlX = Math.sin(z * 0.85 + y * 0.65 + clockX) * (isExhale ? 0.16 : 0.09);
        const curlZ = Math.cos(x * 0.85 + y * 0.6 + clockZ) * (isExhale ? 0.16 : 0.09);
        const swayY = Math.sin(x * 0.55 + z * 0.55 + clockY + driftPhase[i]) * 0.04;

        const nx = x + (vx[i] + curlX) * dt;
        const ny = y + (vy[i] + swayY) * dt;
        const nz = z + (vz[i] + curlZ) * dt;
        px[i] = nx;
        py[i] = ny;
        pz[i] = nz;

        if (isExhale) {
          vx[i] *= exhaleDragXZ;
          vz[i] *= exhaleDragXZ;
          vy[i] = vy[i] * exhaleDragY + 0.1 * dt;
        } else {
          vx[i] *= curlDragXZ;
          vz[i] *= curlDragXZ;
          vy[i] = vy[i] * curlDragY + 0.16 * dt;
        }

        const rz = rotZ[i] + rotSpeed[i] * dt;
        rotZ[i] = rz;

        // Billow smoothly out into a thick overlapping cloud
        const grow = 1 - Math.pow(1 - t, 2.2);
        const sc = startScale[i] + (maxScale[i] - startScale[i]) * grow;
        curScale[i] = sc;

        const fadeIn = Math.min(1, t / (isExhale ? 0.1 : 0.14));
        const fadeOut = 1 - Math.pow(t, isExhale ? 1.85 : 1.55);
        const op = fadeIn * fadeOut * peakOpacity[i];
        curOpacity[i] = op;

        pool.setSlot(i, nx, ny, nz, sc, rz, colR[i], colG[i], colB[i], op);
        i++;
      }

      pool.commit(count);
    },
    clear,
    dispose: () => {
      clear();
      pool.dispose();
      smokeTex?.dispose();
    },
  };
}
