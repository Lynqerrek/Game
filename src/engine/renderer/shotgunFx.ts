import * as THREE from 'three';

interface SmokePuff {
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

const MAX_SMOKE = 26;
const PELLET_COUNT = 8;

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
 * Punchy pooled muzzle starburst flash, dynamic light flicker, buckshot pellet tracers,
 * billowing gunsmoke, and visceral impact sparks/mist bursts for the shotgun.
 */
export class ShotgunFx {
  private readonly smokeTex: THREE.DataTexture;
  private readonly flashTex: THREE.DataTexture;
  private readonly group = new THREE.Group();
  private readonly puffs: SmokePuff[] = [];
  private readonly flashCore: THREE.Sprite;
  private readonly flashCoreMat: THREE.SpriteMaterial;
  private readonly flashHalo: THREE.Sprite;
  private readonly flashHaloMat: THREE.SpriteMaterial;
  private readonly flashLight: THREE.PointLight;
  private readonly tracerGeo: THREE.BufferGeometry;
  private readonly tracerPos: Float32Array;
  private readonly tracerMat: THREE.LineBasicMaterial;
  private readonly tracerLines: THREE.LineSegments;
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private flashAge = 1;
  private tracerAge = 1;
  private cursor = 0;

  constructor(scene: THREE.Scene) {
    this.smokeTex = createRadialTexture([225, 220, 212], 1.65);
    this.flashTex = createRadialTexture([255, 238, 178], 1.35);
    this.group.name = 'ShotgunFx';
    scene.add(this.group);

    this.flashHaloMat = new THREE.SpriteMaterial({
      map: this.flashTex,
      color: 0xff9b3a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.flashHalo = new THREE.Sprite(this.flashHaloMat);
    this.flashHalo.visible = false;
    this.flashHalo.userData.noShadow = true;
    this.group.add(this.flashHalo);

    this.flashCoreMat = new THREE.SpriteMaterial({
      map: this.flashTex,
      color: 0xfff5cf,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.flashCore = new THREE.Sprite(this.flashCoreMat);
    this.flashCore.visible = false;
    this.flashCore.userData.noShadow = true;
    this.group.add(this.flashCore);

    this.flashLight = new THREE.PointLight(0xffb85c, 0, 12.0, 2);
    this.group.add(this.flashLight);

    // Buckshot tracer streaks
    this.tracerPos = new Float32Array(PELLET_COUNT * 2 * 3);
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3));
    this.tracerMat = new THREE.LineBasicMaterial({
      color: 0xffdf99,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.tracerLines = new THREE.LineSegments(this.tracerGeo, this.tracerMat);
    this.tracerLines.visible = false;
    this.tracerLines.frustumCulled = false;
    this.tracerLines.userData.noShadow = true;
    this.group.add(this.tracerLines);

    for (let i = 0; i < MAX_SMOKE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: 0xc8c3ba,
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
        startScale: 0.14,
        endScale: 0.8,
        peakOpacity: 0.4,
      });
    }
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
    const p = this.puffs[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_SMOKE;
    p.sprite.position.set(ox, oy, oz);
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.peakOpacity = peakOpacity;
    p.sprite.visible = true;
    p.sprite.scale.set(startScale, startScale, 1);
    p.mat.color.setHex(colorHex);
    p.mat.opacity = peakOpacity;
  }

  public trigger(camera: THREE.PerspectiveCamera, range = 9.5): void {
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
    this.flashHalo.position.copy(this.tmpOrigin);
    this.flashHalo.scale.set(1.05, 1.05, 1);
    this.flashHalo.visible = true;
    this.flashHaloMat.opacity = 0.92;
    this.flashCore.position.copy(this.tmpOrigin);
    this.flashCore.scale.set(0.56, 0.56, 1);
    this.flashCore.visible = true;
    this.flashCoreMat.opacity = 1.0;
    this.flashLight.position.copy(this.tmpOrigin);
    this.flashLight.intensity = 11.5;

    // Buckshot pellet tracer fan
    this.tracerAge = 0;
    const len = Math.max(2.0, Math.min(range, 11.0));
    for (let i = 0; i < PELLET_COUNT; i++) {
      const spreadX = (Math.random() - 0.5) * 0.22;
      const spreadY = (Math.random() - 0.5) * 0.16;
      const segDist = len * (0.55 + Math.random() * 0.45);
      this.tmpTarget
        .copy(this.tmpOrigin)
        .addScaledVector(this.tmpDir, segDist)
        .addScaledVector(this.tmpRight, spreadX * segDist)
        .addScaledVector(this.tmpUp, spreadY * segDist);
      const base = i * 6;
      this.tracerPos[base] = this.tmpOrigin.x + (Math.random() - 0.5) * 0.04;
      this.tracerPos[base + 1] = this.tmpOrigin.y + (Math.random() - 0.5) * 0.04;
      this.tracerPos[base + 2] = this.tmpOrigin.z + (Math.random() - 0.5) * 0.04;
      this.tracerPos[base + 3] = this.tmpTarget.x;
      this.tracerPos[base + 4] = this.tmpTarget.y;
      this.tracerPos[base + 5] = this.tmpTarget.z;
    }
    this.tracerGeo.attributes.position.needsUpdate = true;
    this.tracerLines.visible = true;
    this.tracerMat.opacity = 0.85;

    // Thick billowing gunsmoke plumes
    for (let i = 0; i < 12; i++) {
      const sx = (Math.random() - 0.5) * 1.35;
      const sy = (Math.random() - 0.5) * 0.9;
      const speed = 2.6 + Math.random() * 3.4;
      this.spawnPuff(
        this.tmpOrigin.x + this.tmpDir.x * (Math.random() * 0.2),
        this.tmpOrigin.y + this.tmpDir.y * (Math.random() * 0.2),
        this.tmpOrigin.z + this.tmpDir.z * (Math.random() * 0.2),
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
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    if (safeDt <= 0) return;

    if (this.flashAge < 0.12) {
      this.flashAge += safeDt;
      const t = Math.min(1, this.flashAge / 0.12);
      const fade = 1 - t;
      this.flashHaloMat.opacity = fade * fade * 0.92;
      this.flashCoreMat.opacity = fade * fade * fade * 1.0;
      const haloS = 0.82 + t * 0.65;
      const coreS = 0.45 + t * 0.3;
      this.flashHalo.scale.set(haloS, haloS, 1);
      this.flashCore.scale.set(coreS, coreS, 1);
      this.flashLight.intensity = fade * fade * 11.5;
      if (t >= 1) {
        this.flashHalo.visible = false;
        this.flashCore.visible = false;
        this.flashHaloMat.opacity = 0;
        this.flashCoreMat.opacity = 0;
        this.flashLight.intensity = 0;
      }
    }

    if (this.tracerAge < 0.085) {
      this.tracerAge += safeDt;
      const t = Math.min(1, this.tracerAge / 0.085);
      this.tracerMat.opacity = (1 - t) * 0.85;
      if (t >= 1) {
        this.tracerLines.visible = false;
        this.tracerMat.opacity = 0;
      }
    }

    const drag = Math.exp(-safeDt * 3.8);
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
      p.vy = p.vy * drag + 0.25 * safeDt;
      p.vz *= drag;
      const scale = p.startScale + (p.endScale - p.startScale) * (1 - Math.pow(1 - t, 2));
      p.sprite.scale.set(scale, scale, 1);
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = 1 - Math.pow(t, 1.2);
      p.mat.opacity = p.peakOpacity * fadeIn * fadeOut;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.puffs.length; i++) {
      this.puffs[i].mat.dispose();
    }
    this.flashHaloMat.dispose();
    this.flashCoreMat.dispose();
    this.tracerGeo.dispose();
    this.tracerMat.dispose();
    this.smokeTex.dispose();
    this.flashTex.dispose();
    this.group.removeFromParent();
  }
}
