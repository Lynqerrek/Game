import * as THREE from 'three';
import { createInstancedBillboardPool, InstancedBillboardPool } from './instancedBillboards';

const MAX_PUFFS = 24;

function createMistTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const alpha = r < 1 ? Math.pow(1 - r, 1.9) : 0;
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 200;
      data[idx + 2] = 128;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Zero-GC pooled aerosol mist burst for the pepper spray nozzle cone.
 * Rendered in a single instanced billboard draw call (0 draw calls when idle).
 */
export class PepperSprayFx {
  private readonly texture: THREE.DataTexture;
  private readonly pool: InstancedBillboardPool;
  private readonly px = new Float32Array(MAX_PUFFS);
  private readonly py = new Float32Array(MAX_PUFFS);
  private readonly pz = new Float32Array(MAX_PUFFS);
  private readonly vx = new Float32Array(MAX_PUFFS);
  private readonly vy = new Float32Array(MAX_PUFFS);
  private readonly vz = new Float32Array(MAX_PUFFS);
  private readonly age = new Float32Array(MAX_PUFFS);
  private readonly life = new Float32Array(MAX_PUFFS);
  private readonly startScale = new Float32Array(MAX_PUFFS);
  private readonly endScale = new Float32Array(MAX_PUFFS);
  private readonly peakOpacity = new Float32Array(MAX_PUFFS);
  private readonly colR = new Float32Array(MAX_PUFFS);
  private readonly colG = new Float32Array(MAX_PUFFS);
  private readonly colB = new Float32Array(MAX_PUFFS);
  private readonly active = new Uint8Array(MAX_PUFFS);
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly colEven = new THREE.Color(0xffae4a);
  private readonly colOdd = new THREE.Color(0xffd78c);
  private cursor = 0;
  private activeCount = 0;

  constructor(scene: THREE.Scene) {
    this.texture = createMistTexture();
    this.pool = createInstancedBillboardPool({
      name: 'PepperSprayFx',
      capacity: MAX_PUFFS,
      texture: this.texture,
      depthTest: true,
      depthWrite: false,
      noGlowOcclude: true,
      noShadow: true,
    });
    scene.add(this.pool.mesh);
  }

  private emitPuffs(camera: THREE.PerspectiveCamera, burstCount: number, opacityScale = 1): void {
    camera.getWorldDirection(this.tmpDir).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    this.tmpOrigin
      .copy(camera.position)
      .addScaledVector(this.tmpDir, 0.42)
      .addScaledVector(this.tmpRight, 0.14)
      .addScaledVector(this.tmpUp, -0.09);

    for (let i = 0; i < burstCount; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PUFFS;
      if (this.active[idx] === 0) {
        this.active[idx] = 1;
        this.activeCount++;
      }

      const spreadX = (Math.random() - 0.5) * 0.76;
      const spreadY = (Math.random() - 0.5) * 0.58;
      const speed = 2.2 + Math.random() * 1.6;
      const fwdJitter = Math.random() * 0.12;

      this.px[idx] = this.tmpOrigin.x + this.tmpDir.x * fwdJitter;
      this.py[idx] = this.tmpOrigin.y + this.tmpDir.y * fwdJitter;
      this.pz[idx] = this.tmpOrigin.z + this.tmpDir.z * fwdJitter;
      this.vx[idx] = this.tmpDir.x * speed + this.tmpRight.x * spreadX + this.tmpUp.x * spreadY;
      this.vy[idx] =
        this.tmpDir.y * speed + this.tmpRight.y * spreadX + this.tmpUp.y * spreadY + 0.08;
      this.vz[idx] = this.tmpDir.z * speed + this.tmpRight.z * spreadX + this.tmpUp.z * spreadY;
      this.age[idx] = 0;
      this.life[idx] = 0.28 + Math.random() * 0.16;
      this.startScale[idx] = 0.09 + Math.random() * 0.04;
      this.endScale[idx] = 0.42 + Math.random() * 0.22;
      this.peakOpacity[idx] = (0.34 + Math.random() * 0.2) * opacityScale;

      const c = i % 2 === 0 ? this.colEven : this.colOdd;
      this.colR[idx] = c.r;
      this.colG[idx] = c.g;
      this.colB[idx] = c.b;
    }
  }

  public trigger(camera: THREE.PerspectiveCamera): void {
    this.emitPuffs(camera, 12, 1.0);
  }

  public emitStream(camera: THREE.PerspectiveCamera): void {
    this.emitPuffs(camera, 3, 0.85);
  }

  public update(dt: number): void {
    if (this.activeCount === 0) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) return;

    const drag = Math.exp(-safeDt * 4.2);
    let slot = 0;
    for (let i = 0; i < MAX_PUFFS; i++) {
      if (this.active[i] === 0) continue;
      const nextAge = this.age[i] + safeDt;
      const lf = this.life[i];
      if (nextAge >= lf) {
        this.active[i] = 0;
        this.activeCount--;
        continue;
      }
      this.age[i] = nextAge;
      const t = nextAge / lf;
      const x = this.px[i] + this.vx[i] * safeDt;
      const y = this.py[i] + this.vy[i] * safeDt;
      const z = this.pz[i] + this.vz[i] * safeDt;
      this.px[i] = x;
      this.py[i] = y;
      this.pz[i] = z;
      this.vx[i] *= drag;
      this.vy[i] = this.vy[i] * drag + 0.18 * safeDt;
      this.vz[i] *= drag;

      const invT = 1 - t;
      const scale = this.startScale[i] + (this.endScale[i] - this.startScale[i]) * (1 - invT * invT);
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = 1 - Math.pow(t, 1.35);
      const op = this.peakOpacity[i] * fadeIn * fadeOut;

      this.pool.setSlot(slot++, x, y, z, scale, 0, this.colR[i], this.colG[i], this.colB[i], op);
    }
    this.pool.commit(slot);
  }

  public dispose(): void {
    this.pool.dispose();
    this.texture.dispose();
  }
}
