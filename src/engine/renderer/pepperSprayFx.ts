import * as THREE from 'three';

interface MistPuff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  peakOpacity: number;
}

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
 * Lightweight pooled aerosol mist burst for the pepper spray nozzle cone.
 */
export class PepperSprayFx {
  private readonly texture: THREE.DataTexture;
  private readonly group = new THREE.Group();
  private readonly puffs: MistPuff[] = [];
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private cursor = 0;

  constructor(scene: THREE.Scene) {
    this.texture = createMistTexture();
    this.group.name = 'PepperSprayFx';
    scene.add(this.group);

    for (let i = 0; i < MAX_PUFFS; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.texture,
        color: 0xffb35c,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.userData.noShadow = true;
      this.group.add(sprite);
      this.puffs.push({
        sprite,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 1,
        life: 1,
        startScale: 0.1,
        endScale: 0.5,
        peakOpacity: 0.5,
      });
    }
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
      const p = this.puffs[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PUFFS;
      const spreadX = (Math.random() - 0.5) * 0.76;
      const spreadY = (Math.random() - 0.5) * 0.58;
      const speed = 2.2 + Math.random() * 1.6;
      p.sprite.position
        .copy(this.tmpOrigin)
        .addScaledVector(this.tmpDir, Math.random() * 0.12);
      p.vx = this.tmpDir.x * speed + this.tmpRight.x * spreadX + this.tmpUp.x * spreadY;
      p.vy = this.tmpDir.y * speed + this.tmpRight.y * spreadX + this.tmpUp.y * spreadY + 0.08;
      p.vz = this.tmpDir.z * speed + this.tmpRight.z * spreadX + this.tmpUp.z * spreadY;
      p.age = 0;
      p.life = 0.28 + Math.random() * 0.16;
      p.startScale = 0.09 + Math.random() * 0.04;
      p.endScale = 0.42 + Math.random() * 0.22;
      p.peakOpacity = (0.34 + Math.random() * 0.2) * opacityScale;
      p.sprite.visible = true;
      p.sprite.scale.set(p.startScale, p.startScale, 1);
      p.mat.opacity = p.peakOpacity;
      p.mat.color.setHex(i % 2 === 0 ? 0xffae4a : 0xffd78c);
    }
  }

  public trigger(camera: THREE.PerspectiveCamera): void {
    this.emitPuffs(camera, 12, 1.0);
  }

  public emitStream(camera: THREE.PerspectiveCamera): void {
    this.emitPuffs(camera, 3, 0.85);
  }

  public update(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) return;
    const drag = Math.exp(-safeDt * 4.2);
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      if (!p.sprite.visible) continue;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        p.mat.opacity = 0;
        continue;
      }
      const t = p.age / p.life;
      p.sprite.position.x += p.vx * safeDt;
      p.sprite.position.y += p.vy * safeDt;
      p.sprite.position.z += p.vz * safeDt;
      p.vx *= drag;
      p.vy = p.vy * drag + 0.18 * safeDt;
      p.vz *= drag;
      const scale = p.startScale + (p.endScale - p.startScale) * (1 - Math.pow(1 - t, 2));
      p.sprite.scale.set(scale, scale, 1);
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = 1 - Math.pow(t, 1.35);
      p.mat.opacity = p.peakOpacity * fadeIn * fadeOut;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.puffs.length; i++) {
      this.puffs[i].mat.dispose();
    }
    this.texture.dispose();
    this.group.removeFromParent();
  }
}
