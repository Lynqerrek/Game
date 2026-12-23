import * as THREE from 'three';
import { createInstancedBillboardPool, InstancedBillboardPool } from './instancedBillboards';

const MAX_SMOKE = 26;

function createRadialTexture(innerHex: [number, number, number], power: number): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const alpha = r < 1 ? Math.pow(1 - r, power) : 0;
      const idx = (y * size + x) * 4;
      data[idx] = innerHex[0];
      data[idx + 1] = innerHex[1];
      data[idx + 2] = innerHex[2];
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
 * Punchy pooled muzzle starburst flash, dynamic light flicker,
 * billowing gunsmoke, and visceral impact sparks/mist bursts for the shotgun.
 * Rendered with 2 instanced billboard draw calls max (0 when idle), replacing 28 Sprites.
 */
export class ShotgunFx {
  private readonly smokeTex: THREE.DataTexture;
  private readonly flashTex: THREE.DataTexture;
  private readonly smokePool: InstancedBillboardPool;
  private readonly flashPool: InstancedBillboardPool;
  private readonly flashLight: THREE.PointLight;
  private readonly px = new Float32Array(MAX_SMOKE);
  private readonly py = new Float32Array(MAX_SMOKE);
  private readonly pz = new Float32Array(MAX_SMOKE);
  private readonly vx = new Float32Array(MAX_SMOKE);
  private readonly vy = new Float32Array(MAX_SMOKE);
  private readonly vz = new Float32Array(MAX_SMOKE);
  private readonly age = new Float32Array(MAX_SMOKE);
  private readonly life = new Float32Array(MAX_SMOKE);
  private readonly startScale = new Float32Array(MAX_SMOKE);
  private readonly endScale = new Float32Array(MAX_SMOKE);
  private readonly peakOpacity = new Float32Array(MAX_SMOKE);
  private readonly colR = new Float32Array(MAX_SMOKE);
  private readonly colG = new Float32Array(MAX_SMOKE);
  private readonly colB = new Float32Array(MAX_SMOKE);
  private readonly active = new Uint8Array(MAX_SMOKE);
  private readonly flashHaloCol = new THREE.Color(0xff9b3a);
  private readonly flashCoreCol = new THREE.Color(0xfff5cf);
  private readonly colorScratch = new THREE.Color();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private flashX = 0;
  private flashY = 0;
  private flashZ = 0;
  private flashAge = 1;
  private cursor = 0;
  private activeCount = 0;

  constructor(scene: THREE.Scene) {
    this.smokeTex = createRadialTexture([225, 220, 212], 1.65);
    this.flashTex = createRadialTexture([255, 238, 178], 1.35);

    this.smokePool = createInstancedBillboardPool({
      name: 'ShotgunSmokeFx',
      capacity: MAX_SMOKE,
      texture: this.smokeTex,
      depthTest: true,
      depthWrite: false,
      noGlowOcclude: true,
      noShadow: true,
    });
    scene.add(this.smokePool.mesh);

    this.flashPool = createInstancedBillboardPool({
      name: 'ShotgunFlashFx',
      capacity: 2,
      texture: this.flashTex,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      noGlowOcclude: true,
      noShadow: true,
    });
    scene.add(this.flashPool.mesh);

    // Keep light attached at intensity 0 so the first shot never stalls on shader recompilation.
    this.flashLight = new THREE.PointLight(0xffb85c, 0, 12.0, 2);
    scene.add(this.flashLight);
  }

  private spawnPuff(
    ox: number,
    oy: number,
    oz: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    startScale: number,
    endScale: number,
    peakOpacity: number,
    colorHex: number,
  ): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_SMOKE;
    if (this.active[idx] === 0) {
      this.active[idx] = 1;
      this.activeCount++;
    }
    this.px[idx] = ox;
    this.py[idx] = oy;
    this.pz[idx] = oz;
    this.vx[idx] = vx;
    this.vy[idx] = vy;
    this.vz[idx] = vz;
    this.age[idx] = 0;
    this.life[idx] = life;
    this.startScale[idx] = startScale;
    this.endScale[idx] = endScale;
    this.peakOpacity[idx] = peakOpacity;
    this.colorScratch.setHex(colorHex);
    this.colR[idx] = this.colorScratch.r;
    this.colG[idx] = this.colorScratch.g;
    this.colB[idx] = this.colorScratch.b;
  }

  public trigger(camera: THREE.PerspectiveCamera): void {
    camera.getWorldDirection(this.tmpDir).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    this.tmpOrigin
      .copy(camera.position)
      .addScaledVector(this.tmpDir, 0.94)
      .addScaledVector(this.tmpRight, 0.21)
      .addScaledVector(this.tmpUp, -0.17);

    // Bright twin-layer muzzle blast + warm room light pop
    this.flashAge = 0;
    this.flashX = this.tmpOrigin.x;
    this.flashY = this.tmpOrigin.y;
    this.flashZ = this.tmpOrigin.z;
    this.flashPool.setSlot(
      0,
      this.flashX,
      this.flashY,
      this.flashZ,
      1.05,
      0,
      this.flashHaloCol.r,
      this.flashHaloCol.g,
      this.flashHaloCol.b,
      0.92,
    );
    this.flashPool.setSlot(
      1,
      this.flashX,
      this.flashY,
      this.flashZ,
      0.56,
      0,
      this.flashCoreCol.r,
      this.flashCoreCol.g,
      this.flashCoreCol.b,
      1.0,
    );
    this.flashPool.commit(2);
    this.flashLight.position.copy(this.tmpOrigin);
    this.flashLight.intensity = 11.5;

    // Thick billowing gunsmoke plumes
    for (let i = 0; i < 12; i++) {
      const sx = (Math.random() - 0.5) * 1.35;
      const sy = (Math.random() - 0.5) * 0.9;
      const speed = 2.6 + Math.random() * 3.4;
      const fwd = Math.random() * 0.2;
      this.spawnPuff(
        this.tmpOrigin.x + this.tmpDir.x * fwd,
        this.tmpOrigin.y + this.tmpDir.y * fwd,
        this.tmpOrigin.z + this.tmpDir.z * fwd,
        this.tmpDir.x * speed + this.tmpRight.x * sx + this.tmpUp.x * sy,
        this.tmpDir.y * speed + this.tmpRight.y * sx + this.tmpUp.y * sy + 0.24,
        this.tmpDir.z * speed + this.tmpRight.z * sx + this.tmpUp.z * sy,
        0.48 + Math.random() * 0.42,
        0.18 + Math.random() * 0.1,
        0.82 + Math.random() * 0.52,
        0.38 + Math.random() * 0.22,
        i % 3 === 0 ? 0xe0dad0 : 0x9b9790,
      );
    }
  }

  public triggerImpact(x: number, y: number, z: number): void {
    // Crisp spark + impact puff burst directly at the hit target
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.25) * 2.2;
      const spd = 1.6 + Math.random() * 2.6;
      const isSpark = i < 4;
      this.spawnPuff(
        x + (Math.random() - 0.5) * 0.14,
        y + (Math.random() - 0.5) * 0.2,
        z + (Math.random() - 0.5) * 0.14,
        Math.cos(ang) * spd,
        elev + 0.45,
        Math.sin(ang) * spd,
        isSpark ? 0.22 + Math.random() * 0.14 : 0.42 + Math.random() * 0.26,
        isSpark ? 0.14 : 0.22,
        isSpark ? 0.42 : 0.72,
        isSpark ? 0.85 : 0.58,
        isSpark ? 0xffcc66 : 0x8f1616,
      );
    }
  }

  public update(dt: number): void {
    if (this.flashAge >= 0.12 && this.activeCount === 0) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) return;

    if (this.flashAge < 0.12) {
      this.flashAge += safeDt;
      const t = Math.min(1, this.flashAge / 0.12);
      if (t >= 1) {
        this.flashPool.clear();
        this.flashLight.intensity = 0;
      } else {
        const fade = 1 - t;
        const fadeSq = fade * fade;
        const haloS = 0.82 + t * 0.65;
        const coreS = 0.45 + t * 0.3;
        this.flashPool.setSlot(
          0,
          this.flashX,
          this.flashY,
          this.flashZ,
          haloS,
          0,
          this.flashHaloCol.r,
          this.flashHaloCol.g,
          this.flashHaloCol.b,
          fadeSq * 0.92,
        );
        this.flashPool.setSlot(
          1,
          this.flashX,
          this.flashY,
          this.flashZ,
          coreS,
          0,
          this.flashCoreCol.r,
          this.flashCoreCol.g,
          this.flashCoreCol.b,
          fadeSq * fade,
        );
        this.flashPool.commit(2);
        this.flashLight.intensity = fadeSq * 11.5;
      }
    }

    if (this.activeCount > 0) {
      const drag = Math.exp(-safeDt * 3.8);
      let slot = 0;
      for (let i = 0; i < MAX_SMOKE; i++) {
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
        this.vy[i] = this.vy[i] * drag + 0.25 * safeDt;
        this.vz[i] *= drag;

        const invT = 1 - t;
        const scale =
          this.startScale[i] + (this.endScale[i] - this.startScale[i]) * (1 - invT * invT);
        const fadeIn = Math.min(1, t / 0.12);
        const fadeOut = 1 - Math.pow(t, 1.2);
        const op = this.peakOpacity[i] * fadeIn * fadeOut;
        this.smokePool.setSlot(
          slot++,
          x,
          y,
          z,
          scale,
          0,
          this.colR[i],
          this.colG[i],
          this.colB[i],
          op,
        );
      }
      this.smokePool.commit(slot);
    }
  }

  public dispose(): void {
    this.smokePool.dispose();
    this.flashPool.dispose();
    this.flashLight.removeFromParent();
    this.smokeTex.dispose();
    this.flashTex.dispose();
  }
}
