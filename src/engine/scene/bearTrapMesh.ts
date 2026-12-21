import * as THREE from 'three';

export interface TrapSnapEvent {
  snapped: true;
  x: number;
  y: number;
  z: number;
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
  rearmTimer: number;
}

const MAX_TRAPS = 5;
const MIN_TRAP_SPACING = 2.4;
const TRAP_TRIGGER_RADIUS = 0.42;
const TRAP_VERTICAL_TOLERANCE = 0.45;
const JAW_CLOSED_ANGLE = 1.22;
const ESCAPE_HOLD_DURATION = 2.6; // Granny-exact ~2.6s uninterrupted hold while looking down
const TRAP_DESPAWN_AFTER_SPRING = 180; // ~3 minutes like Granny

/**
 * Manages 3D iron bear traps placed by the AI.
 * Matches Granny's bear trap mechanic: stepping on one roots the player and
 * alerts the AI. To break free, the player must look down directly at the trap
 * and hold the remove/interact key continuously until the red meter fills (~2.6s).
 * Releasing early or looking away resets progress. On completion, the trap vanishes.
 */
export class BearTrapManager {
  private readonly scene: THREE.Scene;
  private readonly traps: BearTrapInstance[] = [];
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly rustMat: THREE.MeshStandardMaterial;
  private readonly toothMat: THREE.MeshStandardMaterial;
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly baseGeo: THREE.TorusGeometry;
  private readonly panGeo: THREE.CylinderGeometry;
  private readonly jawGeo: THREE.TorusGeometry;
  private readonly toothGeo: THREE.ConeGeometry;
  private readonly springBarGeo: THREE.BoxGeometry;
  private readonly hingeGeo: THREE.CylinderGeometry;

  private clock = 0;
  private activeTrap: BearTrapInstance | null = null;
  private escapeProgress = 0;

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

    this.baseGeo = new THREE.TorusGeometry(0.27, 0.022, 6, 16);
    this.baseGeo.rotateX(Math.PI / 2);

    this.panGeo = new THREE.CylinderGeometry(0.11, 0.125, 0.024, 12);

    this.jawGeo = new THREE.TorusGeometry(0.245, 0.018, 6, 14, Math.PI);
    this.jawGeo.rotateX(Math.PI / 2);

    this.toothGeo = new THREE.ConeGeometry(0.016, 0.055, 5);
    this.springBarGeo = new THREE.BoxGeometry(0.7, 0.024, 0.065);
    this.hingeGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.08, 8);
    this.hingeGeo.rotateZ(Math.PI / 2);

    this.sharedGeos.push(
      this.baseGeo,
      this.panGeo,
      this.jawGeo,
      this.toothGeo,
      this.springBarGeo,
      this.hingeGeo
    );
  }

  public isPlayerTrapped(): boolean {
    return this.activeTrap !== null;
  }

  public getEscapeProgress(): number {
    return this.escapeProgress;
  }

  public getCount(): number {
    return this.traps.length;
  }

  public isCameraLookingAtActiveTrap(
    camX: number,
    camY: number,
    camZ: number,
    dirX: number,
    dirY: number,
    dirZ: number
  ): boolean {
    const t = this.activeTrap;
    if (!t) return false;
    // Looking straight down at feet always counts even if player snapped on trap edge.
    if (dirY <= -0.84) return true;
    if (dirY > -0.42) return false;
    const vx = t.x - camX;
    const vy = t.y + 0.03 - camY;
    const vz = t.z - camZ;
    const len = Math.hypot(vx, vy, vz);
    if (len < 1e-4) return true;
    const dot = (vx * dirX + vy * dirY + vz * dirZ) / len;
    return dot >= 0.78;
  }

  public placeTrap(x: number, y: number, z: number): boolean {
    // Enforce minimum spacing so traps never stack on top of each other.
    for (let i = 0; i < this.traps.length; i++) {
      const t = this.traps[i];
      if (Math.abs(t.y - y) > 1.0) continue;
      const dx = t.x - x;
      const dz = t.z - z;
      if (dx * dx + dz * dz < MIN_TRAP_SPACING * MIN_TRAP_SPACING) {
        return false;
      }
    }

    if (this.traps.length >= MAX_TRAPS) {
      let recycleIdx = -1;
      let oldestTime = Infinity;
      // Prefer recycling a sprung trap (never the one currently holding the player).
      for (let i = 0; i < this.traps.length; i++) {
        const t = this.traps[i];
        if (t === this.activeTrap) continue;
        if (!t.armed && t.placedAt < oldestTime) {
          oldestTime = t.placedAt;
          recycleIdx = i;
        }
      }
      if (recycleIdx === -1) {
        for (let i = 0; i < this.traps.length; i++) {
          const t = this.traps[i];
          if (t === this.activeTrap) continue;
          if (t.placedAt < oldestTime) {
            oldestTime = t.placedAt;
            recycleIdx = i;
          }
        }
      }
      if (recycleIdx >= 0) {
        const removed = this.traps.splice(recycleIdx, 1)[0];
        this.scene.remove(removed.group);
      }
    }

    const trap = this.createTrapMesh(x, y, z);
    this.traps.push(trap);
    this.scene.add(trap.group);
    return true;
  }

  private createTrapMesh(x: number, y: number, z: number): BearTrapInstance {
    const group = new THREE.Group();
    group.name = 'ai_bear_trap';
    group.position.set(x, y + 0.012, z);
    group.rotation.y = ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * Math.PI * 2;
    group.userData.noGlowOcclude = true;

    const base = new THREE.Mesh(this.baseGeo, this.ironMat);
    base.position.y = 0.018;
    base.receiveShadow = true;
    base.castShadow = false;
    base.userData.noGlowOcclude = true;
    base.matrixAutoUpdate = false;
    base.updateMatrix();
    group.add(base);

    const springBar = new THREE.Mesh(this.springBarGeo, this.rustMat);
    springBar.position.y = 0.012;
    springBar.receiveShadow = true;
    springBar.castShadow = false;
    springBar.userData.noGlowOcclude = true;
    springBar.matrixAutoUpdate = false;
    springBar.updateMatrix();
    group.add(springBar);

    const hingeLeft = new THREE.Mesh(this.hingeGeo, this.rustMat);
    hingeLeft.position.set(-0.255, 0.028, 0);
    hingeLeft.userData.noGlowOcclude = true;
    hingeLeft.matrixAutoUpdate = false;
    hingeLeft.updateMatrix();
    group.add(hingeLeft);

    const hingeRight = new THREE.Mesh(this.hingeGeo, this.rustMat);
    hingeRight.position.set(0.255, 0.028, 0);
    hingeRight.userData.noGlowOcclude = true;
    hingeRight.matrixAutoUpdate = false;
    hingeRight.updateMatrix();
    group.add(hingeRight);

    const pan = new THREE.Mesh(this.panGeo, this.rustMat);
    pan.position.y = 0.022;
    pan.receiveShadow = true;
    pan.castShadow = false;
    pan.userData.noGlowOcclude = true;
    group.add(pan);

    const jawLeft = this.buildJawHalf(-1);
    const jawRight = this.buildJawHalf(1);
    group.add(jawLeft, jawRight);

    group.matrixAutoUpdate = false;
    group.updateMatrix();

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
      rearmTimer: 0,
    };
  }

  private buildJawHalf(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.028, 0);
    pivot.userData.noGlowOcclude = true;

    const arc = new THREE.Mesh(this.jawGeo, this.ironMat);
    arc.rotation.y = side === -1 ? Math.PI : 0;
    arc.receiveShadow = true;
    arc.castShadow = false;
    arc.userData.noGlowOcclude = true;
    arc.matrixAutoUpdate = false;
    arc.updateMatrix();
    pivot.add(arc);

    // Serrated teeth pointing upward along the jaw rim.
    const toothCount = 7;
    for (let i = 0; i < toothCount; i++) {
      const u = (i + 0.5) / toothCount;
      const angle = u * Math.PI;
      const r = 0.245;
      const tx = Math.cos(angle) * r;
      const tz = Math.sin(angle) * r * (side === -1 ? -1 : 1);
      const tooth = new THREE.Mesh(this.toothGeo, this.toothMat);
      tooth.position.set(tx, 0.036, tz);
      tooth.userData.noGlowOcclude = true;
      tooth.matrixAutoUpdate = false;
      tooth.updateMatrix();
      pivot.add(tooth);
    }

    return pivot;
  }

  /**
   * Advances trap jaw animations, checks player step-in collision, and drives
   * Granny-style hold-to-remove progress when the player looks down and holds
   * the remove/interact key continuously.
   */
  public update(
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    isHidden: boolean,
    isVaultingOrClimbing: boolean,
    isLookingAtTrap: boolean,
    isHoldingRemove: boolean
  ): { snapped: TrapSnapEvent | null; freed: boolean } {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.clock += safeDt;

    let snapped: TrapSnapEvent | null = null;
    let freed = false;

    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];

      // Smoothly animate jaws snapping closed or prying open as player holds Remove.
      if (Math.abs(t.jawAngle - t.targetJawAngle) > 0.001) {
        const rate = t.targetJawAngle > t.jawAngle ? 22 : 14;
        t.jawAngle += (t.targetJawAngle - t.jawAngle) * Math.min(1, safeDt * rate);
        t.jawLeft.rotation.x = t.jawAngle;
        t.jawRight.rotation.x = -t.jawAngle;
      }

      if (!t.armed && t !== this.activeTrap) {
        t.rearmTimer += safeDt;
        if (t.rearmTimer >= TRAP_DESPAWN_AFTER_SPRING) {
          this.scene.remove(t.group);
          this.traps.splice(i, 1);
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
          t.rearmTimer = 0;
          this.activeTrap = t;
          this.escapeProgress = 0;
          snapped = { snapped: true, x: t.x, y: t.y, z: t.z };
        }
      }
    }

    if (this.activeTrap) {
      if (isLookingAtTrap && isHoldingRemove) {
        this.escapeProgress = Math.min(1, this.escapeProgress + safeDt / ESCAPE_HOLD_DURATION);
        // Visually pry the jaws slightly apart as the red meter fills.
        this.activeTrap.targetJawAngle = JAW_CLOSED_ANGLE * (1 - this.escapeProgress * 0.85);
        if (this.escapeProgress >= 1) {
          this.removeActiveTrapAndRelease();
          freed = true;
        }
      } else if (this.escapeProgress > 0) {
        // Releasing early or looking away resets progress and snaps jaws back shut.
        this.escapeProgress = 0;
        this.activeTrap.targetJawAngle = JAW_CLOSED_ANGLE;
      }
    }

    return { snapped, freed };
  }

  private removeActiveTrapAndRelease(): void {
    const active = this.activeTrap;
    this.activeTrap = null;
    this.escapeProgress = 0;
    if (!active) return;
    const idx = this.traps.indexOf(active);
    if (idx >= 0) {
      this.traps.splice(idx, 1);
    }
    this.scene.remove(active.group);
  }

  public releasePlayer(): void {
    this.removeActiveTrapAndRelease();
  }

  public dispose(): void {
    for (let i = 0; i < this.traps.length; i++) {
      this.scene.remove(this.traps[i].group);
    }
    this.traps.length = 0;
    this.activeTrap = null;
    this.escapeProgress = 0;
    for (let i = 0; i < this.sharedGeos.length; i++) {
      this.sharedGeos[i].dispose();
    }
    this.ironMat.dispose();
    this.rustMat.dispose();
    this.toothMat.dispose();
  }
}
