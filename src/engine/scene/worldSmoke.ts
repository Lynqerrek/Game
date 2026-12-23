import * as THREE from 'three';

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
  {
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
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

interface WorldSmokePuff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  maxScale: number;
  peakOpacity: number;
  rotZ: number;
  rotSpeed: number;
  driftPhase: number;
  isExhale: boolean;
  source: 'player' | 'ai';
  currentScale: number;
  currentOpacity: number;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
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
 * and the AI's mouth + giant blunt. Puffs overlap seamlessly with coherent fluid curl drift.
 */
export function createWorldSmokeSystem(worldScene: THREE.Scene): WorldSmokeSystem {
  const smokeTex = createBillowySmokeTexture();
  const group = new THREE.Group();
  group.name = 'WorldSmokePlumes3D';
  worldScene.add(group);
  const puffs: WorldSmokePuff[] = [];
  let clock = 0;

  const clear = () => {
    for (let i = puffs.length - 1; i >= 0; i--) {
      group.remove(puffs[i].sprite);
      puffs[i].mat.dispose();
    }
    puffs.length = 0;
  };

  return {
    spawn: (worldPos, worldVel, options) => {
      if (!smokeTex) return;
      if (puffs.length >= MAX_WORLD_PUFFS) {
        const oldest = puffs.shift()!;
        group.remove(oldest.sprite);
        oldest.mat.dispose();
      }
      const isExhale = options.isExhale ?? true;
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: options.color ?? (isExhale ? 0xecf5ea : 0xdde7dc),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
      });
      const startScale = options.startScale ?? (isExhale ? 0.24 : 0.08);
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(worldPos);
      sprite.scale.setScalar(startScale);
      const rotZ = Math.random() * Math.PI * 2;
      mat.rotation = rotZ;
      group.add(sprite);

      puffs.push({
        x: worldPos.x,
        y: worldPos.y,
        z: worldPos.z,
        vx: worldVel.x,
        vy: worldVel.y,
        vz: worldVel.z,
        age: 0,
        life: options.life ?? (isExhale ? 5.2 + Math.random() * 1.4 : 2.6 + Math.random() * 0.8),
        startScale,
        maxScale: options.maxScale ?? (isExhale ? 1.55 + Math.random() * 0.5 : 0.52 + Math.random() * 0.16),
        peakOpacity: options.opacity ?? (isExhale ? 0.42 : 0.24),
        rotZ,
        rotSpeed: (Math.random() - 0.5) * (isExhale ? 0.36 : 0.52),
        driftPhase: Math.random() * Math.PI * 2,
        isExhale,
        source: options.source ?? 'player',
        currentScale: startScale,
        currentOpacity: 0,
        sprite,
        mat,
      });
    },
    isPointInSmoke: (x, y, z, source, padding = 0.08) => {
      for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i];
        if (p.source !== source || p.currentOpacity < 0.08) continue;
        // Dense visible core of the billowy cloud sprite
        const r = p.currentScale * 0.44 + padding;
        const dx = x - p.x;
        const dy = y - p.y;
        const dz = z - p.z;
        if (dx * dx + dy * dy + dz * dz <= r * r) {
          return true;
        }
      }
      return false;
    },
    update: (rawDt) => {
      const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
      clock += dt;

      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age >= p.life) {
          group.remove(p.sprite);
          p.mat.dispose();
          puffs.splice(i, 1);
          continue;
        }
        const t = p.age / p.life;

        // Smooth spatially-coherent curl drift so neighboring puffs stay connected and flow together
        const curlX = Math.sin(p.z * 0.85 + p.y * 0.65 + clock * 0.95) * (p.isExhale ? 0.16 : 0.09);
        const curlZ = Math.cos(p.x * 0.85 + p.y * 0.6 + clock * 0.88) * (p.isExhale ? 0.16 : 0.09);
        const swayY = Math.sin(p.x * 0.55 + p.z * 0.55 + clock * 0.7 + p.driftPhase) * 0.04;

        p.x += (p.vx + curlX) * dt;
        p.y += (p.vy + swayY) * dt;
        p.z += (p.vz + curlZ) * dt;

        if (p.isExhale) {
          const drag = Math.exp(-dt * 0.78);
          p.vx *= drag;
          p.vz *= drag;
          p.vy = p.vy * Math.exp(-dt * 0.65) + 0.1 * dt;
        } else {
          const drag = Math.exp(-dt * 0.95);
          p.vx *= drag;
          p.vz *= drag;
          p.vy = p.vy * Math.exp(-dt * 0.55) + 0.16 * dt;
        }

        p.rotZ += p.rotSpeed * dt;
        // Billow smoothly out into a thick overlapping cloud
        const grow = 1 - Math.pow(1 - t, 2.2);
        const scale = THREE.MathUtils.lerp(p.startScale, p.maxScale, grow);
        p.currentScale = scale;
        p.sprite.position.set(p.x, p.y, p.z);
        p.sprite.scale.setScalar(scale);
        p.mat.rotation = p.rotZ;

        const fadeIn = Math.min(1, t / (p.isExhale ? 0.1 : 0.14));
        const fadeOut = 1 - Math.pow(t, p.isExhale ? 1.85 : 1.55);
        const op = fadeIn * fadeOut * p.peakOpacity;
        p.currentOpacity = op;
        p.mat.opacity = op;
      }
    },
    clear,
    dispose: () => {
      clear();
      group.removeFromParent();
      smokeTex?.dispose();
    },
  };
}
