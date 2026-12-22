import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface TrapSnapEvent {
  snapped: true;
  x: number;
  y: number;
  z: number;
}

export interface TrapStruggleEvent {
  x: number;
  y: number;
  z: number;
}

interface TrapSmokeLayerState {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.PointsMaterial;
  posAttr: THREE.BufferAttribute;
  positions: Float32Array;
  velocities: Float32Array;
  life: number;
  duration: number;
  kind: 'core' | 'wisp';
  count: number;
}

interface FadeMatTriple {
  iron: THREE.MeshStandardMaterial;
  rust: THREE.MeshStandardMaterial;
  tooth: THREE.MeshStandardMaterial;
}

interface BearTrapInstance {
  group: THREE.Group;
  jawLeft: THREE.Group;
  jawRight: THREE.Group;
  pan: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  armed: boolean;
  jawAngle: number;
  targetJawAngle: number;
  /** Used to recycle oldest sprung trap first when exceeding max count. */
  placedAt: number;
  armedTimer: number;
  rearmTimer: number;
  fading: boolean;
  fadeTimer: number;
  fadeMats: FadeMatTriple | null;
  baseGroupY: number;
}

const MAX_TRAPS = 5;
const MIN_TRAP_SPACING = 2.4;
const TRAP_TRIGGER_RADIUS = 0.42;
const TRAP_ITEM_TRIGGER_RADIUS = 0.44;
const TRAP_VERTICAL_TOLERANCE = 0.45;
const TRAP_AUTO_RELEASE_SEC = 10.0;
const JAW_CLOSED_ANGLE = 1.22;
const ESCAPE_PER_TAP = 0.16; // ~7 rapid clicks/taps to pry free
const ESCAPE_DECAY_DELAY = 0.25;
const ESCAPE_DECAY_RATE = 0.14;
const TRAP_DESPAWN_UNTRIGGERED = 75; // despawn idle armed traps with smoke after 75s
const TRAP_DESPAWN_AFTER_SPRING = 5.0; // despawn item-triggered traps shortly after snapping shut
const TRAP_HIDE_START = 0.10; // let dense smoke blanket the model first
const TRAP_HIDE_END = 0.34; // model disappears inside the peak smoke cover
const SMOKE_CORE_COUNT = 38;
const SMOKE_CORE_DURATION = 1.45;
const SMOKE_WISP_COUNT = 26;
const SMOKE_WISP_DURATION = 1.65;
const JAW_TOOTH_COUNT = 7;
const TRAP_LOOK_DOWN_DIR_Y = -0.52; // ~31° below horizon counts as "looking down"
const TRAP_LOOK_DIRECT_COS = 0.88; // ~28° cone directly toward the active trap
const _trapLookDir = new THREE.Vector3();
const _trapToVec = new THREE.Vector3();

function createDarkSmokeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size * 0.5;
  if (typeof ctx.createRadialGradient === 'function') {
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half - 1);
    grad.addColorStop(0, 'rgba(3, 3, 4, 1)');
    grad.addColorStop(0.42, 'rgba(6, 6, 8, 0.98)');
    grad.addColorStop(0.72, 'rgba(10, 10, 12, 0.65)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.fillStyle = 'rgba(5, 5, 7, 1)';
    ctx.fillRect(10, 10, size - 20, size - 20);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildJawTeethGeometry(side: -1 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const zSign = side === -1 ? -1 : 1;
  const r = 0.245;
  for (let i = 0; i < JAW_TOOTH_COUNT; i++) {
    const u = (i + 0.5) / JAW_TOOTH_COUNT;
    const angle = u * Math.PI;
    const g = new THREE.ConeGeometry(0.016, 0.055, 5);
    g.translate(Math.cos(angle) * r, 0.036, Math.sin(angle) * r * zSign);
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) {
    throw new Error('Failed to merge bear trap jaw teeth geometry');
  }
  return merged;
}

function buildStaticRustGeometry(): THREE.BufferGeometry {
  const springBar = new THREE.BoxGeometry(0.7, 0.024, 0.065);
  springBar.translate(0, 0.012, 0);

  const hingeLeft = new THREE.CylinderGeometry(0.026, 0.026, 0.08, 8);
  hingeLeft.rotateZ(Math.PI / 2);
  hingeLeft.translate(-0.255, 0.028, 0);

  const hingeRight = new THREE.CylinderGeometry(0.026, 0.026, 0.08, 8);
  hingeRight.rotateZ(Math.PI / 2);
  hingeRight.translate(0.255, 0.028, 0);

  const merged = mergeGeometries([springBar, hingeLeft, hingeRight], false);
  springBar.dispose();
  hingeLeft.dispose();
  hingeRight.dispose();
  if (!merged) {
    throw new Error('Failed to merge bear trap static rust geometry');
  }
  return merged;
}

/**
 * Manages 3D iron bear traps placed by the AI.
 * Stepping on one silently roots the player. Spam click (or rapidly tap the
 * remove/interact key) from any angle to pry the jaws open—only struggling
 * alerts the AI. On release, thick billowing black smoke engulfs the model
 * and makes it disappear completely.
 *
 * Uses batched geometries (7 draw calls per trap instead of 21) and pools
 * smoke layers + fade materials so trap despawns allocate zero GPU resources.
 */
export class BearTrapManager {
  private readonly scene: THREE.Scene;
  private readonly traps: BearTrapInstance[] = [];
  private readonly smokeLayers: TrapSmokeLayerState[] = [];
  private readonly coreSmokePool: TrapSmokeLayerState[] = [];
  private readonly wispSmokePool: TrapSmokeLayerState[] = [];
  private readonly fadeMatPool: FadeMatTriple[] = [];

  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly rustMat: THREE.MeshStandardMaterial;
  private readonly toothMat: THREE.MeshStandardMaterial;
  private readonly particleTex: THREE.CanvasTexture | null;

  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly baseGeo: THREE.BufferGeometry;
  private readonly staticRustGeo: THREE.BufferGeometry;
  private readonly panGeo: THREE.CylinderGeometry;
  private readonly jawLeftGeo: THREE.BufferGeometry;
  private readonly jawRightGeo: THREE.BufferGeometry;
  private readonly teethLeftGeo: THREE.BufferGeometry;
  private readonly teethRightGeo: THREE.BufferGeometry;

  private clock = 0;
  private activeTrap: BearTrapInstance | null = null;
  private escapeProgress = 0;
  private timeSinceLastTap = 10;
  private trappedElapsed = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.ironMat = new THREE.MeshStandardMaterial({
      color: 0x2a2d32,
      roughness: 0.72,
      metalness: 0.78,
    });
    this.rustMat = new THREE.MeshStandardMaterial({
      color: 0x4b2f24,
      roughness: 0.88,
      metalness: 0.42,
    });
    this.toothMat = new THREE.MeshStandardMaterial({
      color: 0x6b6f75,
      roughness: 0.5,
      metalness: 0.85,
    });
    this.particleTex = createDarkSmokeTexture();

    this.baseGeo = new THREE.TorusGeometry(0.27, 0.022, 6, 16);
    this.baseGeo.rotateX(Math.PI / 2);
    this.baseGeo.translate(0, 0.018, 0);

    this.staticRustGeo = buildStaticRustGeometry();

    this.panGeo = new THREE.CylinderGeometry(0.11, 0.125, 0.024, 12);

    this.jawRightGeo = new THREE.TorusGeometry(0.245, 0.018, 6, 14, Math.PI);
    this.jawRightGeo.rotateX(Math.PI / 2);

    this.jawLeftGeo = this.jawRightGeo.clone();
    this.jawLeftGeo.rotateY(Math.PI);

    this.teethLeftGeo = buildJawTeethGeometry(-1);
    this.teethRightGeo = buildJawTeethGeometry(1);

    this.sharedGeos.push(
      this.baseGeo,
      this.staticRustGeo,
      this.panGeo,
      this.jawLeftGeo,
      this.jawRightGeo,
      this.teethLeftGeo,
      this.teethRightGeo,
    );
  }

  public isPlayerTrapped(): boolean {
    return this.activeTrap !== null;
  }

  /**
   * Returns true when the camera is either pitched down toward the feet or
   * aimed directly at the active bear trap holding the player.
   */
  public isLookingAtActiveTrap(camera: THREE.Camera): boolean {
    const t = this.activeTrap;
    if (!t) return false;
    camera.getWorldDirection(_trapLookDir);
    if (_trapLookDir.y <= TRAP_LOOK_DOWN_DIR_Y) return true;
    _trapToVec.set(
      t.x - camera.position.x,
      t.y + 0.06 - camera.position.y,
      t.z - camera.position.z,
    );
    const lenSq = _trapToVec.lengthSq();
    if (lenSq < 1e-6) return true;
    _trapToVec.multiplyScalar(1 / Math.sqrt(lenSq));
    return _trapLookDir.dot(_trapToVec) >= TRAP_LOOK_DIRECT_COS;
  }

  public getEscapeProgress(): number {
    return this.escapeProgress;
  }

  public getAutoReleaseRemainingSec(): number {
    if (!this.activeTrap) return 0;
    return Math.max(0, TRAP_AUTO_RELEASE_SEC - this.trappedElapsed);
  }

  public getAutoReleaseProgress(): number {
    if (!this.activeTrap) return 0;
    return Math.min(1, Math.max(0, this.trappedElapsed / TRAP_AUTO_RELEASE_SEC));
  }

  public isAnyAnimating(): boolean {
    for (let i = 0; i < this.traps.length; i++) {
      const t = this.traps[i];
      if (t.fading || Math.abs(t.jawAngle - t.targetJawAngle) > 0.005) return true;
    }
    return false;
  }

  public getCount(): number {
    let active = 0;
    for (let i = 0; i < this.traps.length; i++) {
      if (!this.traps[i].fading) active++;
    }
    return active;
  }

  /**
   * Checks whether a moving/dropped item contacts any armed trap.
   * Snaps the jaws closed and reports the trap position so the caller can immobilize the item.
   */
  public triggerByItem(
    itemX: number,
    itemBottomY: number,
    itemZ: number,
    itemRadius = 0.14,
  ): TrapSnapEvent | null {
    const r = TRAP_ITEM_TRIGGER_RADIUS + Math.max(0, itemRadius);
    const rSq = r * r;
    for (let i = 0; i < this.traps.length; i++) {
      const t = this.traps[i];
      if (!t.armed || t.fading) continue;
      if (Math.abs(itemBottomY - t.y) > TRAP_VERTICAL_TOLERANCE) continue;
      const dx = itemX - t.x;
      const dz = itemZ - t.z;
      if (dx * dx + dz * dz <= rSq) {
        t.armed = false;
        t.targetJawAngle = JAW_CLOSED_ANGLE;
        t.pan.position.y = 0.008;
        t.pan.updateMatrix();
        t.rearmTimer = 0;
        return { snapped: true, x: t.x, y: t.y, z: t.z };
      }
    }
    return null;
  }

  public placeTrap(x: number, y: number, z: number): boolean {
    // Enforce minimum spacing so traps never stack on top of each other.
    for (let i = 0; i < this.traps.length; i++) {
      const t = this.traps[i];
      if (t.fading || Math.abs(t.y - y) > 1.0) continue;
      const dx = t.x - x;
      const dz = t.z - z;
      if (dx * dx + dz * dz < MIN_TRAP_SPACING * MIN_TRAP_SPACING) {
        return false;
      }
    }

    if (this.getCount() >= MAX_TRAPS) {
      let recycleIdx = -1;
      let oldestTime = Infinity;
      // Prefer recycling a sprung trap (never the one currently holding the player or already fading).
      for (let i = 0; i < this.traps.length; i++) {
        const t = this.traps[i];
        if (t === this.activeTrap || t.fading) continue;
        if (!t.armed && t.placedAt < oldestTime) {
          oldestTime = t.placedAt;
          recycleIdx = i;
        }
      }
      if (recycleIdx === -1) {
        for (let i = 0; i < this.traps.length; i++) {
          const t = this.traps[i];
          if (t === this.activeTrap || t.fading) continue;
          if (t.placedAt < oldestTime) {
            oldestTime = t.placedAt;
            recycleIdx = i;
          }
        }
      }
      if (recycleIdx >= 0) {
        this.beginTrapFade(this.traps[recycleIdx]);
      }
    }

    const trap = this.createTrapMesh(x, y, z);
    this.traps.push(trap);
    this.scene.add(trap.group);
    return true;
  }

  private createTrapMesh(x: number, y: number, z: number): BearTrapInstance {
    const baseGroupY = y + 0.012;
    const group = new THREE.Group();
    group.name = 'ai_bear_trap';
    group.position.set(x, baseGroupY, z);
    group.rotation.y = ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * Math.PI * 2;

    const base = new THREE.Mesh(this.baseGeo, this.ironMat);
    base.receiveShadow = true;
    base.castShadow = false;
    base.matrixAutoUpdate = false;
    base.updateMatrix();
    group.add(base);

    const staticRust = new THREE.Mesh(this.staticRustGeo, this.rustMat);
    staticRust.receiveShadow = true;
    staticRust.castShadow = false;
    staticRust.matrixAutoUpdate = false;
    staticRust.updateMatrix();
    group.add(staticRust);

    const pan = new THREE.Mesh(this.panGeo, this.rustMat);
    pan.position.y = 0.022;
    pan.receiveShadow = true;
    pan.castShadow = false;
    pan.matrixAutoUpdate = false;
    pan.updateMatrix();
    group.add(pan);

    const jawLeft = this.buildJawHalf(-1);
    const jawRight = this.buildJawHalf(1);
    group.add(jawLeft, jawRight);

    group.matrixAutoUpdate = false;
    group.updateMatrix();
    group.updateMatrixWorld(true);

    return {
      group,
      jawLeft,
      jawRight,
      pan,
      x,
      y,
      z,
      armed: true,
      jawAngle: 0,
      targetJawAngle: 0,
      placedAt: this.clock,
      armedTimer: 0,
      rearmTimer: 0,
      fading: false,
      fadeTimer: 0,
      fadeMats: null,
      baseGroupY,
    };
  }

  private buildJawHalf(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.028, 0);
    pivot.matrixAutoUpdate = false;
    pivot.updateMatrix();

    const arc = new THREE.Mesh(side === -1 ? this.jawLeftGeo : this.jawRightGeo, this.ironMat);
    arc.receiveShadow = true;
    arc.castShadow = false;
    arc.matrixAutoUpdate = false;
    arc.updateMatrix();
    pivot.add(arc);

    const teeth = new THREE.Mesh(side === -1 ? this.teethLeftGeo : this.teethRightGeo, this.toothMat);
    teeth.castShadow = false;
    teeth.receiveShadow = false;
    teeth.matrixAutoUpdate = false;
    teeth.updateMatrix();
    pivot.add(teeth);

    return pivot;
  }

  private acquireFadeMats(): FadeMatTriple {
    const reused = this.fadeMatPool.pop();
    if (reused) {
      reused.iron.opacity = 1;
      reused.rust.opacity = 1;
      reused.tooth.opacity = 1;
      return reused;
    }
    const iron = this.ironMat.clone();
    const rust = this.rustMat.clone();
    const tooth = this.toothMat.clone();
    iron.transparent = true;
    rust.transparent = true;
    tooth.transparent = true;
    iron.depthWrite = false;
    rust.depthWrite = false;
    tooth.depthWrite = false;
    return { iron, rust, tooth };
  }

  private releaseFadeMats(trap: BearTrapInstance): void {
    if (!trap.fadeMats) return;
    this.fadeMatPool.push(trap.fadeMats);
    trap.fadeMats = null;
  }

  private beginTrapFade(trap: BearTrapInstance): void {
    if (trap.fading) return;
    trap.fading = true;
    trap.armed = false;
    trap.fadeTimer = 0;

    const fadeMats = this.acquireFadeMats();
    // Mark fading traps non-occluding so the glow pass drops them once transparent.
    trap.group.userData.noGlowOcclude = true;
    trap.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.userData.noGlowOcclude = true;
        if (obj.material === this.ironMat) obj.material = fadeMats.iron;
        else if (obj.material === this.rustMat) obj.material = fadeMats.rust;
        else if (obj.material === this.toothMat) obj.material = fadeMats.tooth;
      }
    });
    trap.fadeMats = fadeMats;

    this.spawnBlackSmoke(trap.x, trap.y + 0.04, trap.z);
  }

  private spawnBlackSmoke(x: number, y: number, z: number): void {
    this.spawnSmokeLayer(x, y, z, SMOKE_CORE_COUNT, SMOKE_CORE_DURATION, 'core');
    this.spawnSmokeLayer(x, y + 0.06, z, SMOKE_WISP_COUNT, SMOKE_WISP_DURATION, 'wisp');
  }

  private acquireSmokeLayer(count: number, kind: 'core' | 'wisp'): TrapSmokeLayerState {
    const pool = kind === 'core' ? this.coreSmokePool : this.wispSmokePool;
    const reused = pool.pop();
    if (reused) return reused;

    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', posAttr);

    const material = new THREE.PointsMaterial({
      color: kind === 'core' ? 0x020203 : 0x09090b,
      size: kind === 'core' ? 0.56 : 0.24,
      map: this.particleTex ?? undefined,
      transparent: true,
      opacity: kind === 'core' ? 0.98 : 0.85,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geometry, material);
    points.name = kind === 'core' ? 'bear_trap_smoke_core' : 'bear_trap_smoke_wisps';
    points.renderOrder = kind === 'core' ? 4 : 5;
    points.userData.noGlowOcclude = true;
    points.frustumCulled = false;

    return {
      points,
      geometry,
      material,
      posAttr,
      positions,
      velocities,
      life: 0,
      duration: kind === 'core' ? SMOKE_CORE_DURATION : SMOKE_WISP_DURATION,
      kind,
      count,
    };
  }

  private spawnSmokeLayer(
    x: number,
    y: number,
    z: number,
    count: number,
    duration: number,
    kind: 'core' | 'wisp',
  ): void {
    const layer = this.acquireSmokeLayer(count, kind);
    const { positions, velocities } = layer;
    layer.life = 0;
    layer.duration = duration;
    layer.material.size = kind === 'core' ? 0.56 : 0.24;
    layer.material.opacity = kind === 'core' ? 0.98 : 0.85;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const angle = Math.random() * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      if (kind === 'core') {
        // Dense blanket concentrated tightly over the entire trap model
        const radius = Math.random() * 0.34;
        positions[i3] = x + cosA * radius;
        positions[i3 + 1] = y + Math.random() * 0.22;
        positions[i3 + 2] = z + sinA * radius;

        const outSpeed = 0.08 + Math.random() * 0.28;
        velocities[i3] = cosA * outSpeed;
        velocities[i3 + 1] = 0.18 + Math.random() * 0.34;
        velocities[i3 + 2] = sinA * outSpeed;
      } else {
        // Lighter curling dark soot wisps rising around the smoke cloud
        const radius = Math.random() * 0.42;
        positions[i3] = x + cosA * radius;
        positions[i3 + 1] = y + Math.random() * 0.16;
        positions[i3 + 2] = z + sinA * radius;

        const outSpeed = 0.28 + Math.random() * 0.62;
        velocities[i3] = cosA * outSpeed;
        velocities[i3 + 1] = 0.48 + Math.random() * 0.92;
        velocities[i3 + 2] = sinA * outSpeed;
      }
    }

    layer.posAttr.needsUpdate = true;
    this.scene.add(layer.points);
    this.smokeLayers.push(layer);
  }

  private updateParticles(dt: number): void {
    const coreDrag = Math.exp(-1.8 * dt);
    const wispDrag = Math.exp(-2.2 * dt);
    const dampY = 1 - dt * 0.35;

    for (let i = this.smokeLayers.length - 1; i >= 0; i--) {
      const b = this.smokeLayers[i];
      b.life += dt;
      if (b.life >= b.duration) {
        this.scene.remove(b.points);
        if (b.kind === 'core') this.coreSmokePool.push(b);
        else this.wispSmokePool.push(b);
        this.smokeLayers.splice(i, 1);
        continue;
      }

      const t = b.life / b.duration;
      const isCore = b.kind === 'core';
      const drag = isCore ? coreDrag : wispDrag;
      const lift = (isCore ? 0.04 : 0.09) * dt;
      const pos = b.positions;
      const vel = b.velocities;
      for (let p = 0; p < b.count; p++) {
        const p3 = p * 3;
        pos[p3] += vel[p3] * dt;
        pos[p3 + 1] += vel[p3 + 1] * dt;
        pos[p3 + 2] += vel[p3 + 2] * dt;

        vel[p3] *= drag;
        vel[p3 + 2] *= drag;
        vel[p3 + 1] = vel[p3 + 1] * dampY + lift;
      }
      b.posAttr.needsUpdate = true;

      if (isCore) {
        // Hold opaque coverage firmly over the disappearing trap model, then billow away
        const rampIn = Math.min(1, b.life / 0.09);
        const fadeOut =
          t <= 0.38 ? 1 : Math.max(0, 1 - Math.pow((t - 0.38) / 0.62, 1.55));
        b.material.opacity = rampIn * fadeOut * 0.99;
        b.material.size = 0.52 + Math.min(1, t * 2.2) * 0.42 + t * 0.16;
      } else {
        const rampIn = Math.min(1, b.life / 0.12);
        const fadeOut = Math.pow(Math.max(0, 1 - t), 1.45);
        b.material.opacity = rampIn * fadeOut * 0.85;
        b.material.size = 0.22 + t * 0.22;
      }
    }
  }

  /**
   * Advances trap jaw animations, black smoke disappearance, player step-in
   * collision, and spam-click removal progress (works from any look direction).
   */
  public update(
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    isHidden: boolean,
    isVaultingOrClimbing: boolean,
    removeTapCount: number,
  ): { snapped: TrapSnapEvent | null; struggled: TrapStruggleEvent | null; freed: boolean } {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    this.clock += safeDt;

    if (this.smokeLayers.length > 0) {
      this.updateParticles(safeDt);
    }

    let snapped: TrapSnapEvent | null = null;
    let struggled: TrapStruggleEvent | null = null;
    let freed = false;

    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];

      if (t.fading) {
        t.fadeTimer += safeDt;
        // Let the black smoke billow up and engulf the model, then vanish cleanly inside it.
        const hideSpan = Math.max(0.01, TRAP_HIDE_END - TRAP_HIDE_START);
        const p =
          t.fadeTimer <= TRAP_HIDE_START
            ? 0
            : Math.min(1, (t.fadeTimer - TRAP_HIDE_START) / hideSpan);
        const alpha = (1 - p) * (1 - p);
        if (t.fadeMats) {
          t.fadeMats.iron.opacity = alpha;
          t.fadeMats.rust.opacity = alpha;
          t.fadeMats.tooth.opacity = alpha;
        }
        t.group.position.y = t.baseGroupY - p * 0.02;
        const s = 1 - p * 0.14;
        t.group.scale.set(s, s, s);
        t.group.updateMatrix();
        if (t.fadeTimer >= TRAP_HIDE_END) {
          this.releaseFadeMats(t);
          this.scene.remove(t.group);
          this.traps.splice(i, 1);
        }
        continue;
      }

      // Smoothly animate jaws snapping closed or prying open as player spam-clicks Remove.
      if (Math.abs(t.jawAngle - t.targetJawAngle) > 0.001) {
        const rate = t.targetJawAngle > t.jawAngle ? 22 : 16;
        t.jawAngle += (t.targetJawAngle - t.jawAngle) * Math.min(1, safeDt * rate);
        t.jawLeft.rotation.x = t.jawAngle;
        t.jawRight.rotation.x = -t.jawAngle;
        t.jawLeft.updateMatrix();
        t.jawRight.updateMatrix();
      }

      if (t.armed) {
        t.armedTimer += safeDt;
        if (t.armedTimer >= TRAP_DESPAWN_UNTRIGGERED) {
          this.beginTrapFade(t);
          continue;
        }
      } else if (t !== this.activeTrap) {
        t.rearmTimer += safeDt;
        if (t.rearmTimer >= TRAP_DESPAWN_AFTER_SPRING) {
          this.beginTrapFade(t);
          continue;
        }
      }

      if (
        !snapped &&
        !this.activeTrap &&
        t.armed &&
        !isHidden &&
        !isVaultingOrClimbing &&
        Math.abs(playerY - t.y) <= TRAP_VERTICAL_TOLERANCE
      ) {
        const dx = playerX - t.x;
        const dz = playerZ - t.z;
        if (dx * dx + dz * dz <= TRAP_TRIGGER_RADIUS * TRAP_TRIGGER_RADIUS) {
          t.armed = false;
          t.targetJawAngle = JAW_CLOSED_ANGLE;
          t.pan.position.y = 0.008;
          t.pan.updateMatrix();
          t.rearmTimer = 0;
          this.activeTrap = t;
          this.escapeProgress = 0;
          this.timeSinceLastTap = 10;
          this.trappedElapsed = 0;
          snapped = { snapped: true, x: t.x, y: t.y, z: t.z };
        }
      }
    }

    if (this.activeTrap) {
      this.trappedElapsed += safeDt;
      if (this.trappedElapsed >= TRAP_AUTO_RELEASE_SEC) {
        // Hard 10-second safety release: always let the player go no matter what.
        this.beginFadeAndRelease();
        freed = true;
      } else if (removeTapCount > 0) {
        this.timeSinceLastTap = 0;
        struggled = {
          x: this.activeTrap.x,
          y: this.activeTrap.y,
          z: this.activeTrap.z,
        };
        this.escapeProgress = Math.min(1, this.escapeProgress + removeTapCount * ESCAPE_PER_TAP);
        // Visually jerk the jaws apart with each tap.
        this.activeTrap.targetJawAngle = JAW_CLOSED_ANGLE * (1 - this.escapeProgress * 0.9);
        if (this.escapeProgress >= 1) {
          this.beginFadeAndRelease();
          freed = true;
        }
      } else {
        this.timeSinceLastTap += safeDt;
        if (this.timeSinceLastTap > ESCAPE_DECAY_DELAY && this.escapeProgress > 0) {
          this.escapeProgress = Math.max(0, this.escapeProgress - ESCAPE_DECAY_RATE * safeDt);
          this.activeTrap.targetJawAngle = JAW_CLOSED_ANGLE * (1 - this.escapeProgress * 0.9);
        }
      }
    }

    return { snapped, struggled, freed };
  }

  private beginFadeAndRelease(): void {
    const active = this.activeTrap;
    this.activeTrap = null;
    this.escapeProgress = 0;
    this.timeSinceLastTap = 10;
    this.trappedElapsed = 0;
    if (active) {
      this.beginTrapFade(active);
    }
  }

  public releasePlayer(): void {
    this.beginFadeAndRelease();
  }

  private disposeSmokeLayer(layer: TrapSmokeLayerState): void {
    layer.geometry.dispose();
    layer.material.dispose();
  }

  public dispose(): void {
    for (let i = 0; i < this.traps.length; i++) {
      this.releaseFadeMats(this.traps[i]);
      this.scene.remove(this.traps[i].group);
    }
    this.traps.length = 0;
    for (let i = 0; i < this.smokeLayers.length; i++) {
      this.scene.remove(this.smokeLayers[i].points);
      this.disposeSmokeLayer(this.smokeLayers[i]);
    }
    this.smokeLayers.length = 0;
    for (let i = 0; i < this.coreSmokePool.length; i++) {
      this.disposeSmokeLayer(this.coreSmokePool[i]);
    }
    this.coreSmokePool.length = 0;
    for (let i = 0; i < this.wispSmokePool.length; i++) {
      this.disposeSmokeLayer(this.wispSmokePool[i]);
    }
    this.wispSmokePool.length = 0;
    for (let i = 0; i < this.fadeMatPool.length; i++) {
      const m = this.fadeMatPool[i];
      m.iron.dispose();
      m.rust.dispose();
      m.tooth.dispose();
    }
    this.fadeMatPool.length = 0;
    this.activeTrap = null;
    this.escapeProgress = 0;
    this.timeSinceLastTap = 10;
    this.trappedElapsed = 0;
    for (let i = 0; i < this.sharedGeos.length; i++) {
      this.sharedGeos[i].dispose();
    }
    this.particleTex?.dispose();
    this.ironMat.dispose();
    this.rustMat.dispose();
    this.toothMat.dispose();
  }
}
