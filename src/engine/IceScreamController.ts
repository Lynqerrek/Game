import * as THREE from 'three';
import { ColliderBox, ControllerState, VaultWall } from './types';

// Pre-allocated scratch helpers (zero GC in render loop)
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

/**
 * Raw, old-school 1:1 Ice Scream Unity movement controller:
 * - 0.7x walk/crouch speed (2.13 m/s standing, 1.09 m/s crouched)
 * - Fast acceleration (28 m/s²), instant zero-decel stop on release
 * - Subtle camera bobbing, linear crouch height with overhead clearance block
 * - 65° base FOV with subtle speed/crouch FOV modulation
 * - Capsule-vs-AABB collision with wall sliding, step-up & step-down snap
 * - Granny-style scripted vault: requires looking directly at the wall,
 *   snaps to fixed front/back anchors, immediately forces camera forward,
 *   relocates body to far side, and plays a keyframed Unity Animator-style camera arc
 */
export class IceScreamController {
  public readonly camera: THREE.PerspectiveCamera;

  public static readonly RADIUS = 0.32;
  public static readonly STAND_HEIGHT = 1.58;
  public static readonly CROUCH_HEIGHT = 0.88;
  public static readonly STAND_EYE_HEIGHT = 1.40;
  public static readonly CROUCH_EYE_HEIGHT = 0.74;
  public static readonly STEP_OFFSET = 0.32;
  public static readonly WALK_SPEED = 2.13;
  public static readonly CROUCH_SPEED = 1.09;
  public static readonly ACCEL_RATE = 28.0;
  public static readonly CROUCH_LINEAR_RATE = 3.6;
  public static readonly GRAVITY = 20.0;
  public static readonly FOV = 65;
  public static readonly FOV_WALK_BOOST = 2.2;
  public static readonly FOV_CROUCH_SHIFT = -1.8;
  public static readonly MOUSE_SENS = 0.0022;
  public static readonly MAX_PITCH = THREE.MathUtils.degToRad(76);
  public static readonly VAULT_RAY_RANGE = 1.45; // 1.3x further
  public static readonly VAULT_DURATION = 1.38;

  private readonly domElement: HTMLElement;
  private readonly colliders: ColliderBox[];
  private readonly vaultWalls: VaultWall[];
  private readonly raycaster = new THREE.Raycaster();

  private posX = 0;
  private feetY = 0;
  private posZ = 8;
  private velX = 0;
  private velY = 0;
  private velZ = 0;
  private isGrounded = true;

  private yaw = 0;
  private pitch = 0;

  private wantCrouch = false;
  private isCrouchBlocked = false;
  private currentHeight = IceScreamController.STAND_HEIGHT;
  private currentEyeHeight = IceScreamController.STAND_EYE_HEIGHT;
  private stepSmoothOffset = 0;
  private currentFov = IceScreamController.FOV;
  private bobPhase = 0;
  private bobOffset = 0;

  // Granny-style scripted vault state
  private isVaulting = false;
  private vaultTimer = 0;
  private vaultBodyRelocated = false;
  private vaultOriginX = 0;
  private vaultOriginY = 1.40;
  private vaultOriginZ = 0;
  private vaultStartYaw = 0;
  private vaultTargetYaw = 0;
  private vaultStartPitch = 0;
  private vaultAnchorX = 0;
  private vaultStartZ = 0;
  private vaultEndZ = 0;
  private vaultApexY = 1.60;
  private vaultCamX = 0;
  private vaultCamY = 0;
  private vaultCamZ = 0;
  private vaultPitchOffset = 0;
  private vaultYawOffset = 0;
  private vaultRollOffset = 0;
  private activeVaultCandidate: VaultWall | null = null;

  private keys = new Set<string>();
  private isPointerLocked = false;
  private isDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private dragMoved = false;
  private activePointerId: number | null = null;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundBlur: () => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundPointerLockChange: () => void;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    colliders: ColliderBox[],
    vaultWalls: VaultWall[],
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.colliders = colliders;
    this.vaultWalls = vaultWalls;

    this.camera.fov = IceScreamController.FOV;
    this.camera.rotation.order = 'YXZ';
    this.camera.updateProjectionMatrix();

    this.boundKeyDown = this.onKeyDown.bind(this);
    this.boundKeyUp = this.onKeyUp.bind(this);
    this.boundBlur = this.onBlur.bind(this);
    this.boundMouseMove = this.onMouseMove.bind(this);
    this.boundPointerDown = this.onPointerDown.bind(this);
    this.boundPointerMove = this.onPointerMove.bind(this);
    this.boundPointerUp = this.onPointerUp.bind(this);
    this.boundPointerLockChange = this.onPointerLockChange.bind(this);

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    document.addEventListener('mousemove', this.boundMouseMove);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    this.domElement.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);

    this.syncCamera();
  }

  public requestPointerLock(): void {
    try {
      const p = this.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Drag fallback stays active
    }
  }

  public dispose(): void {
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock();
    }
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    document.removeEventListener('mousemove', this.boundMouseMove);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
  }

  private onBlur(): void {
    this.keys.clear();
    this.isDragging = false;
    this.activePointerId = null;
  }

  private onPointerLockChange(): void {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    if (this.isPointerLocked) {
      this.isDragging = false;
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    this.keys.add(e.code);
    if ((e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight') && !e.repeat && !this.isVaulting) {
      this.wantCrouch = !this.wantCrouch;
    }
    if ((e.code === 'Space' || e.code === 'KeyE') && !e.repeat && !this.isVaulting) {
      if (e.code === 'Space') e.preventDefault();
      this.tryStartVault();
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.isPointerLocked || this.isVaulting) return;
    this.yaw -= e.movementX * IceScreamController.MOUSE_SENS;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - e.movementY * IceScreamController.MOUSE_SENS,
      -IceScreamController.MAX_PITCH,
      IceScreamController.MAX_PITCH,
    );
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.isPointerLocked) return;
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.dragMoved = false;
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.isPointerLocked || !this.isDragging || e.pointerId !== this.activePointerId || this.isVaulting) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.dragMoved = true;

    this.yaw -= dx * IceScreamController.MOUSE_SENS;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * IceScreamController.MOUSE_SENS,
      -IceScreamController.MAX_PITCH,
      IceScreamController.MAX_PITCH,
    );

    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  }

  private onPointerUp(e: PointerEvent): void {
    if (e.pointerId !== this.activePointerId) return;
    const wasClick = !this.dragMoved;
    this.isDragging = false;
    this.activePointerId = null;
    if (wasClick && !this.isPointerLocked) {
      this.requestPointerLock();
    }
  }

  private findVaultCandidate(): VaultWall | null {
    if (this.isVaulting || !this.isGrounded) return null;

    _rayOrigin.copy(this.camera.position);
    this.camera.getWorldDirection(_rayDir);
    this.raycaster.set(_rayOrigin, _rayDir);
    this.raycaster.near = 0.05;
    this.raycaster.far = IceScreamController.VAULT_RAY_RANGE;

    for (let i = 0; i < this.vaultWalls.length; i++) {
      const w = this.vaultWalls[i];
      if (this.posX < w.minX - 0.2 || this.posX > w.maxX + 0.2) continue;
      const centerZ = (w.minZ + w.maxZ) * 0.5;
      const distOutside = this.posZ > centerZ ? this.posZ - w.maxZ : w.minZ - this.posZ;
      if (distOutside < 0 || distOutside > 0.85) continue;

      const hits = this.raycaster.intersectObjects(w.meshes, false);
      if (hits.length > 0) {
        return w;
      }
    }
    return null;
  }

  private tryStartVault(): void {
    const w = this.findVaultCandidate();
    if (!w) return;

    const centerZ = (w.minZ + w.maxZ) * 0.5;
    const fromSouth = this.posZ > centerZ;

    // Symmetric scripted anchors (0.54m from either face of the wall)
    const anchorOffset = 0.54;
    const frontAnchorZ = fromSouth ? w.maxZ + anchorOffset : w.minZ - anchorOffset;
    const endAnchorZ = fromSouth ? w.minZ - anchorOffset : w.maxZ + anchorOffset;

    // Save exact current eye & body state for smooth opening alignment (zero 1-frame snap)
    this.vaultOriginX = this.posX;
    this.vaultOriginY = this.feetY + this.currentEyeHeight + this.stepSmoothOffset + this.bobOffset;
    this.vaultOriginZ = this.posZ;

    const rawTargetYaw = fromSouth ? 0 : Math.PI;
    const yawDiff = Math.atan2(Math.sin(rawTargetYaw - this.yaw), Math.cos(rawTargetYaw - this.yaw));
    this.vaultStartYaw = this.yaw;
    this.vaultTargetYaw = this.yaw + yawDiff;
    this.vaultStartPitch = this.pitch;

    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.wantCrouch = false;
    this.isCrouchBlocked = false;
    this.bobPhase = 0;
    this.bobOffset = 0;

    this.vaultAnchorX = w.centerX;
    this.vaultStartZ = frontAnchorZ;
    this.vaultEndZ = endAnchorZ;
    this.vaultApexY = w.topY + 0.58;

    this.vaultCamX = this.vaultOriginX;
    this.vaultCamY = this.vaultOriginY;
    this.vaultCamZ = this.vaultOriginZ;
    this.vaultPitchOffset = 0;
    this.vaultYawOffset = 0;
    this.vaultRollOffset = 0;

    this.vaultBodyRelocated = false;
    this.isVaulting = true;
    this.vaultTimer = 0;
  }

  private catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  }

  private updateVaultCamera(dt: number): void {
    this.vaultTimer += dt;
    const t = Math.min(1, this.vaultTimer / IceScreamController.VAULT_DURATION);

    const standEye = IceScreamController.STAND_EYE_HEIGHT;
    const deg = THREE.MathUtils.degToRad;
    const alignEnd = 0.15;

    // Phase 0 (0.00 -> 0.15): smooth entry alignment of body & view into front anchor
    if (t < alignEnd) {
      const p = t / alignEnd;
      const smooth = p * p * (3 - 2 * p);

      this.yaw = THREE.MathUtils.lerp(this.vaultStartYaw, this.vaultTargetYaw, smooth);
      this.pitch = THREE.MathUtils.lerp(this.vaultStartPitch, 0, smooth);

      this.posX = THREE.MathUtils.lerp(this.vaultOriginX, this.vaultAnchorX, smooth);
      this.posZ = THREE.MathUtils.lerp(this.vaultOriginZ, this.vaultStartZ, smooth);
      this.feetY = 0;

      this.vaultCamX = this.posX;
      this.vaultCamZ = this.posZ;
      this.vaultCamY = THREE.MathUtils.lerp(this.vaultOriginY, standEye, smooth);
      this.vaultPitchOffset = THREE.MathUtils.lerp(0, deg(-4), smooth);
      this.vaultYawOffset = 0;
      this.vaultRollOffset = 0;
      return;
    }

    // Relocate body collider to landing spot on far side once climb begins (Granny behavior)
    if (!this.vaultBodyRelocated) {
      this.vaultBodyRelocated = true;
      this.yaw = this.vaultTargetYaw;
      this.pitch = 0;
      this.posX = this.vaultAnchorX;
      this.posZ = this.vaultEndZ;
      this.feetY = 0;
      this.isGrounded = true;
      this.currentHeight = IceScreamController.STAND_HEIGHT;
      this.currentEyeHeight = standEye;
    }

    // 11-keyframe 6-DOF Granny climb-over choreography evaluated via Catmull-Rom spline:
    // [ct, zProg, camY, pitchRad, rollRad, yawOffsetRad, xOffsetM]
    const ct = (t - alignEnd) / (1 - alignEnd);
    const topY = this.vaultApexY - 0.58;
    const xSign = this.vaultTargetYaw === 0 ? 1 : -1;

    const frames: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
      [0.00, 0.00, standEye, deg(-4.0), 0, 0, 0],
      [0.10, 0.05, standEye - 0.18, deg(-16.0), deg(-3.5), deg(2.5), -0.03],
      [0.22, 0.18, topY + 0.30, deg(-21.0), deg(-7.0), deg(4.5), -0.06],
      [0.34, 0.34, topY + 0.56, deg(-19.0), deg(-8.5), deg(3.0), -0.08],
      [0.48, 0.52, topY + 0.62, deg(-13.0), deg(1.0), deg(-3.5), 0.02],
      [0.60, 0.68, topY + 0.54, deg(-9.0), deg(7.5), deg(-5.0), 0.07],
      [0.72, 0.86, topY + 0.28, deg(-12.0), deg(4.0), deg(-2.0), 0.04],
      [0.84, 0.98, standEye - 0.04, deg(-4.0), deg(1.0), deg(0.0), 0.01],
      [0.90, 1.00, standEye - 0.19, deg(5.5), deg(-2.5), deg(0.0), -0.01],
      [0.95, 1.00, standEye - 0.06, deg(1.5), deg(-0.8), deg(0.0), 0.00],
      [1.00, 1.00, standEye, 0, 0, 0, 0],
    ];

    let idx = 0;
    while (idx < frames.length - 2 && ct > frames[idx + 1][0]) {
      idx++;
    }

    const f0 = frames[Math.max(0, idx - 1)];
    const f1 = frames[idx];
    const f2 = frames[idx + 1];
    const f3 = frames[Math.min(frames.length - 1, idx + 2)];

    const span = Math.max(0.0001, f2[0] - f1[0]);
    const u = THREE.MathUtils.clamp((ct - f1[0]) / span, 0, 1);

    const zProgress = THREE.MathUtils.clamp(this.catmullRom(f0[1], f1[1], f2[1], f3[1], u), 0, 1.01);
    const camY = this.catmullRom(f0[2], f1[2], f2[2], f3[2], u);
    const pitchOff = this.catmullRom(f0[3], f1[3], f2[3], f3[3], u);
    const rollOff = this.catmullRom(f0[4], f1[4], f2[4], f3[4], u);
    const yawOff = this.catmullRom(f0[5], f1[5], f2[5], f3[5], u);
    const xOff = this.catmullRom(f0[6], f1[6], f2[6], f3[6], u);

    this.vaultCamX = this.vaultAnchorX + xOff * xSign;
    this.vaultCamZ = THREE.MathUtils.lerp(this.vaultStartZ, this.vaultEndZ, zProgress);
    this.vaultCamY = camY;
    this.vaultPitchOffset = pitchOff;
    this.vaultRollOffset = rollOff;
    this.vaultYawOffset = yawOff;

    // Subtle tension FOV tighten during climb & crest, returning smoothly on touchdown
    const vaultFovTarget = IceScreamController.FOV - 2.4 * Math.sin(ct * Math.PI);
    this.currentFov = THREE.MathUtils.damp(this.currentFov, vaultFovTarget, 14, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.005) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (t >= 1) {
      this.isVaulting = false;
      this.vaultPitchOffset = 0;
      this.vaultYawOffset = 0;
      this.vaultRollOffset = 0;
    }
  }

  private circleIntersectsAABB(cx: number, cz: number, r: number, b: ColliderBox): boolean {
    const closestX = Math.max(b.minX, Math.min(cx, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(cz, b.maxZ));
    const dx = cx - closestX;
    const dz = cz - closestZ;
    return dx * dx + dz * dz < r * r;
  }

  private checkOverheadBlocked(): boolean {
    const minY = this.feetY + IceScreamController.CROUCH_HEIGHT + 0.04;
    const maxY = this.feetY + IceScreamController.STAND_HEIGHT;
    const r = IceScreamController.RADIUS * 0.9;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.maxY <= minY || b.minY >= maxY) continue;
      if (this.circleIntersectsAABB(this.posX, this.posZ, r, b)) return true;
    }
    return false;
  }

  private canFitAtHeight(x: number, y: number, z: number, height: number): boolean {
    const minY = y + 0.04;
    const maxY = y + height;
    const r = IceScreamController.RADIUS * 0.92;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.maxY <= minY || b.minY >= maxY) continue;
      if (this.circleIntersectsAABB(x, z, r, b)) return false;
    }
    return true;
  }

  private tryStepUp(): void {
    let highestStepY = this.feetY;
    const r = IceScreamController.RADIUS * 0.9;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.maxY <= this.feetY + 0.01 || b.maxY > this.feetY + IceScreamController.STEP_OFFSET) continue;
      if (this.circleIntersectsAABB(this.posX, this.posZ, r, b) && b.maxY > highestStepY) {
        highestStepY = b.maxY;
      }
    }
    if (highestStepY > this.feetY + 0.005) {
      if (this.canFitAtHeight(this.posX, highestStepY, this.posZ, this.currentHeight)) {
        const delta = highestStepY - this.feetY;
        this.feetY = highestStepY;
        this.velY = 0;
        this.isGrounded = true;
        this.stepSmoothOffset -= delta;
      }
    }
  }

  private resolveHorizontalCollisions(): void {
    const r = IceScreamController.RADIUS;
    for (let pass = 0; pass < 3; pass++) {
      const minY = this.feetY + IceScreamController.STEP_OFFSET;
      const maxY = this.feetY + this.currentHeight;

      for (let i = 0; i < this.colliders.length; i++) {
        const b = this.colliders[i];
        if (b.maxY <= minY || b.minY >= maxY) continue;

        const closestX = Math.max(b.minX, Math.min(this.posX, b.maxX));
        const closestZ = Math.max(b.minZ, Math.min(this.posZ, b.maxZ));
        const dx = this.posX - closestX;
        const dz = this.posZ - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq >= r * r) continue;

        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = r - dist;
          this.posX += (dx / dist) * push;
          this.posZ += (dz / dist) * push;
        } else {
          const pL = Math.abs(this.posX - b.minX);
          const pR = Math.abs(b.maxX - this.posX);
          const pF = Math.abs(this.posZ - b.minZ);
          const pB = Math.abs(b.maxZ - this.posZ);
          const m = Math.min(pL, pR, pF, pB);
          if (m === pL) this.posX = b.minX - r;
          else if (m === pR) this.posX = b.maxX + r;
          else if (m === pF) this.posZ = b.minZ - r;
          else this.posZ = b.maxZ + r;
        }
      }
    }
  }

  private probeGroundY(): number {
    let groundY = 0;
    const r = IceScreamController.RADIUS * 0.82;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.maxY <= this.feetY + 0.08 && b.maxY > groundY) {
        if (this.circleIntersectsAABB(this.posX, this.posZ, r, b)) {
          groundY = b.maxY;
        }
      }
    }
    return groundY;
  }

  private syncCamera(): void {
    if (this.isVaulting) {
      this.camera.position.set(this.vaultCamX, this.vaultCamY, this.vaultCamZ);
      const clampedPitch = THREE.MathUtils.clamp(
        this.pitch + this.vaultPitchOffset,
        -IceScreamController.MAX_PITCH,
        IceScreamController.MAX_PITCH,
      );
      this.camera.rotation.set(clampedPitch, this.yaw + this.vaultYawOffset, this.vaultRollOffset, 'YXZ');
      return;
    }

    this.camera.position.set(
      this.posX,
      this.feetY + this.currentEyeHeight + this.stepSmoothOffset + this.bobOffset,
      this.posZ,
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  public update(rawDelta: number): ControllerState {
    const dt = Math.min(rawDelta, 0.05);

    if (this.isVaulting) {
      this.updateVaultCamera(dt);
      this.syncCamera();
      return {
        isCrouched: false,
        isCrouchBlocked: false,
        isPointerLocked: this.isPointerLocked,
        canVault: false,
        isVaulting: true,
      };
    }

    // 1. Raw linear crouch & overhead clearance check
    const currentlyCrouched = this.currentHeight < IceScreamController.STAND_HEIGHT - 0.12;
    this.isCrouchBlocked = !this.wantCrouch && currentlyCrouched && this.checkOverheadBlocked();
    const effectiveCrouch = this.wantCrouch || this.isCrouchBlocked;

    const targetHeight = effectiveCrouch
      ? IceScreamController.CROUCH_HEIGHT
      : IceScreamController.STAND_HEIGHT;
    const targetEye = effectiveCrouch
      ? IceScreamController.CROUCH_EYE_HEIGHT
      : IceScreamController.STAND_EYE_HEIGHT;

    this.currentHeight = moveTowards(
      this.currentHeight,
      targetHeight,
      IceScreamController.CROUCH_LINEAR_RATE * dt,
    );
    this.currentEyeHeight = moveTowards(
      this.currentEyeHeight,
      targetEye,
      IceScreamController.CROUCH_LINEAR_RATE * dt,
    );
    this.stepSmoothOffset = moveTowards(this.stepSmoothOffset, 0, 3.2 * dt);

    // 2. Circular-normalized WASD + fast accel on start, zero decel (instant stop) on release
    let inZ =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    let inX =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const len = Math.hypot(inX, inZ);
    if (len > 1) {
      inX /= len;
      inZ /= len;
    }

    const maxSpeed = effectiveCrouch
      ? IceScreamController.CROUCH_SPEED
      : IceScreamController.WALK_SPEED;

    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const wishVx = (forwardX * inZ + rightX * inX) * maxSpeed;
    const wishVz = (forwardZ * inZ + rightZ * inX) * maxSpeed;

    if (len > 0) {
      const dvX = wishVx - this.velX;
      const dvZ = wishVz - this.velZ;
      const dvLen = Math.hypot(dvX, dvZ);
      const maxDelta = IceScreamController.ACCEL_RATE * dt;

      if (dvLen <= maxDelta || dvLen < 1e-6) {
        this.velX = wishVx;
        this.velZ = wishVz;
      } else {
        this.velX += (dvX / dvLen) * maxDelta;
        this.velZ += (dvZ / dvLen) * maxDelta;
      }
    } else {
      this.velX = 0;
      this.velZ = 0;
    }

    // 3. Substepped movement + step-up + smooth wall slide
    const moveDx = this.velX * dt;
    const moveDz = this.velZ * dt;
    const steps = Math.max(1, Math.min(4, Math.ceil(Math.hypot(moveDx, moveDz) / 0.08)));

    for (let s = 0; s < steps; s++) {
      this.posX += moveDx / steps;
      this.posZ += moveDz / steps;
      this.tryStepUp();
      this.resolveHorizontalCollisions();
    }

    // 4. Grounding, step-down snap & gravity
    const wasGrounded = this.isGrounded;
    const groundY = this.probeGroundY();
    const dropGap = this.feetY - groundY;

    if (wasGrounded && dropGap > 0.002 && dropGap <= IceScreamController.STEP_OFFSET) {
      this.feetY = groundY;
      this.velY = 0;
      this.isGrounded = true;
      this.stepSmoothOffset += dropGap;
    } else if (dropGap > 0.004) {
      this.velY -= IceScreamController.GRAVITY * dt;
      this.feetY += this.velY * dt;
      if (this.feetY <= groundY) {
        this.feetY = groundY;
        this.velY = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else {
      this.feetY = groundY;
      this.velY = 0;
      this.isGrounded = true;
    }

    // 5. Subtle camera bobbing while walking + subtle FOV changes around 65°
    const horizSpeed = Math.hypot(this.velX, this.velZ);
    const isMoving = horizSpeed > 0.15 && this.isGrounded;
    if (isMoving) {
      const bobFreq = effectiveCrouch ? 6.8 : 10.2;
      const bobAmp = effectiveCrouch ? 0.011 : 0.021;
      this.bobPhase += dt * bobFreq * Math.min(1, horizSpeed / maxSpeed);
      this.bobOffset = THREE.MathUtils.damp(this.bobOffset, Math.sin(this.bobPhase) * bobAmp, 22, dt);
    } else {
      this.bobPhase = 0;
      this.bobOffset = THREE.MathUtils.damp(this.bobOffset, 0, 14, dt);
    }

    const speedNorm = Math.min(1, horizSpeed / IceScreamController.WALK_SPEED);
    const targetFov =
      IceScreamController.FOV +
      speedNorm * IceScreamController.FOV_WALK_BOOST +
      (effectiveCrouch ? IceScreamController.FOV_CROUCH_SHIFT : 0);
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 10, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.005) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.syncCamera();
    this.activeVaultCandidate = this.findVaultCandidate();

    return {
      isCrouched: effectiveCrouch,
      isCrouchBlocked: this.isCrouchBlocked,
      isPointerLocked: this.isPointerLocked,
      canVault: this.activeVaultCandidate !== null,
      isVaulting: false,
    };
  }
}
