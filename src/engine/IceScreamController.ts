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
  public static readonly CROUCH_LINEAR_RATE = 5.0;
  public static readonly GRAVITY = 18.8;
  public static readonly LEDGE_INITIAL_PULL = -0.35;
  public static readonly TERMINAL_FALL_SPEED = -22.0;
  public static readonly AIR_ACCEL_RATE = 4.2;
  public static readonly AIR_DRAG = 1.6;
  public static readonly STUN_MIN_HEIGHT = 1.45;
  public static readonly STUN_MIN_HOLD = 0.35;
  public static readonly STUN_MAX_HOLD = 1.50;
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
  private idleBreathPhase = 0;
  private bobOffset = 0;
  private bobOffsetX = 0;
  private bobRoll = 0;
  private bobPitch = 0;
  private landingDip = 0;
  private landingDipTarget = 0;
  private landingPitch = 0;
  private landingPitchTarget = 0;
  private landingRoll = 0;
  private landingRollTarget = 0;
  private airPitch = 0;
  private landingRecoveryTimer = 0;
  private fallPeakY = 0;

  // Big-height exhausted landing stun state (real-time constant speed)
  private isStunned = false;
  private stunTimer = 0;
  private stunHoldDuration = IceScreamController.STUN_MIN_HOLD;
  private stunRecovering = false;
  private stunRecSide = 0;
  private stunRecEye = 0;
  private stunRecPitch = 0;
  private stunRecYaw = 0;
  private stunRecRoll = 0;
  private stunRecFov = 0;
  private stunBaseEye = IceScreamController.STAND_EYE_HEIGHT;
  private stunStartPitch = 0;
  private stunSideOffset = 0;
  private stunEyeOffset = 0;
  private stunPitchOffset = 0;
  private stunYawOffset = 0;
  private stunRollOffset = 0;
  private stunFovOffset = 0;
  private stunDropScale = 1;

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
    if ((e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'ControlRight') && !e.repeat && !this.isVaulting && !this.isStunned) {
      this.wantCrouch = !this.wantCrouch;
    }
    if ((e.code === 'Space' || e.code === 'KeyE') && !e.repeat && !this.isVaulting && !this.isStunned) {
      if (e.code === 'Space') e.preventDefault();
      this.tryStartVault();
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.isPointerLocked || this.isVaulting || this.isStunned) return;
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
    if (this.isPointerLocked || !this.isDragging || e.pointerId !== this.activePointerId || this.isVaulting || this.isStunned) return;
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
    if (this.isVaulting || this.isStunned || !this.isGrounded) return null;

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
    this.vaultOriginX = this.posX + Math.cos(this.yaw) * this.bobOffsetX;
    this.vaultOriginY =
      this.feetY + this.currentEyeHeight + this.stepSmoothOffset + this.bobOffset + this.landingDip;
    this.vaultOriginZ = this.posZ - Math.sin(this.yaw) * this.bobOffsetX;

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
    this.bobOffsetX = 0;
    this.bobRoll = 0;
    this.bobPitch = 0;
    this.landingDip = 0;
    this.landingDipTarget = 0;
    this.landingPitch = 0;
    this.landingPitchTarget = 0;
    this.landingRoll = 0;
    this.landingRollTarget = 0;
    this.airPitch = 0;
    this.landingRecoveryTimer = 0;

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

  private startExhaustedStun(fallHeight: number): void {
    const heightNorm = THREE.MathUtils.clamp(
      (fallHeight - IceScreamController.STUN_MIN_HEIGHT) / 2.6,
      0,
      1,
    );
    // Speed stays identical every fall; only how far through the floor daze you go scales with height
    this.stunHoldDuration = THREE.MathUtils.lerp(
      IceScreamController.STUN_MIN_HOLD,
      IceScreamController.STUN_MAX_HOLD,
      heightNorm,
    );
    const severity = THREE.MathUtils.lerp(0.84, 1.0, heightNorm);

    this.isStunned = true;
    this.stunTimer = 0;
    this.stunRecovering = false;
    this.stunBaseEye =
      this.currentEyeHeight + this.stepSmoothOffset + this.bobOffset + this.landingDip;
    this.stunStartPitch = this.pitch;

    this.velX = 0;
    this.velZ = 0;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.bobOffsetX = 0;
    this.bobRoll = 0;
    this.bobPitch = 0;
    this.landingDip = 0;
    this.landingDipTarget = 0;
    this.landingPitch = 0;
    this.landingPitchTarget = 0;
    this.landingRoll = 0;
    this.landingRollTarget = 0;
    this.airPitch = 0;
    this.landingRecoveryTimer = 0;
    this.stunSideOffset = 0;
    this.stunEyeOffset = 0;
    this.stunPitchOffset = 0;
    this.stunYawOffset = 0;
    this.stunRollOffset = 0;
    this.stunFovOffset = 0;

    // Scale vertical drop so crouched falls still hit cleanly without clipping below 0.30m
    const maxSafeDrop = Math.max(0.24, this.currentEyeHeight - 0.30);
    this.stunDropScale = Math.min(1, maxSafeDrop / 0.90) * severity;
  }

  private evalTimeHermite(
    frames: ReadonlyArray<readonly number[]>,
    idx: number,
    col: number,
    ct: number,
  ): number {
    const f1 = frames[idx];
    const f2 = frames[idx + 1];
    const dt12 = Math.max(0.0001, f2[0] - f1[0]);
    const u = THREE.MathUtils.clamp((ct - f1[0]) / dt12, 0, 1);

    const v1 = f1[col];
    const v2 = f2[col];

    let m1: number;
    if (idx === 0) {
      m1 = v2 - v1;
    } else {
      const f0 = frames[idx - 1];
      const dt01 = Math.max(0.0001, f1[0] - f0[0]);
      m1 = 0.5 * ((v1 - f0[col]) / dt01 + (v2 - v1) / dt12) * dt12;
    }

    let m2: number;
    if (idx >= frames.length - 2) {
      m2 = v2 - v1;
    } else {
      const f3 = frames[idx + 2];
      const dt23 = Math.max(0.0001, f3[0] - f2[0]);
      m2 = 0.5 * ((v2 - v1) / dt12 + (f3[col] - v2) / dt23) * dt12;
    }

    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * v1 +
      (u3 - 2 * u2 + u) * m1 +
      (-2 * u3 + 3 * u2) * v2 +
      (u3 - u2) * m2
    );
  }

  private updateStunCamera(dt: number): void {
    this.stunTimer += dt;
    const deg = THREE.MathUtils.degToRad;

    const collapseTime = 0.22;
    const recoveryStart = collapseTime + this.stunHoldDuration;
    const recoverTime = 0.44;

    // Keep the player's facing yaw direction untouched; level vertical pitch briskly on impact
    const alignP = Math.min(1, this.stunTimer / 0.14);
    const alignSmooth = alignP * (2 - alignP);
    this.pitch = THREE.MathUtils.lerp(this.stunStartPitch, 0, alignSmooth);

    if (this.stunTimer < recoveryStart) {
      // Heavy, grounded collapse & floor recovery evaluated in real seconds:
      // [timeSec, eyeDropM, pitchRad, rollRad, yawRad, sideOffsetM, fovDelta]
      const frames: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
        [0.00,  0.00,  deg(0.0),   deg(0.0),   deg(0.0),  0.000,  0.0], // Impact contact
        [0.06, -0.50,  deg(-19.0), deg(-9.0),  deg(3.2), -0.040, -3.0], // Knees buckle hard
        [0.14, -0.90,  deg(-33.0), deg(-17.5), deg(6.8), -0.095, -5.5], // Slam into floor on shoulder
        [0.21, -0.83,  deg(-28.0), deg(-14.5), deg(5.8), -0.080, -4.4], // Crisp floor rebound
        [0.32, -0.88,  deg(-31.5), deg(-16.2), deg(6.5), -0.088, -4.8], // Heavy dead-weight settle
        [0.68, -0.70,  deg(-16.5), deg(-9.0),  deg(-3.6), -0.045, -3.0], // Groggy head lift & glance right
        [1.04, -0.54,  deg(-19.5), deg(5.2),   deg(-4.8),  0.042, -2.2], // Plant hand & shift weight
        [1.38, -0.40,  deg(-10.5), deg(5.6),   deg(1.8),   0.030, -1.2], // Heave onto knees
        [1.68, -0.30,  deg(-7.0),  deg(1.8),   deg(0.6),   0.010, -0.6], // Poised to push upright
      ];

      const ct = Math.min(this.stunTimer, frames[frames.length - 1][0]);
      let idx = 0;
      while (idx < frames.length - 2 && ct > frames[idx + 1][0]) {
        idx++;
      }

      // Sharp decaying impact trauma jolt right on floor contact & shoulder slam
      const impactEnv =
        this.stunTimer < 0.28
          ? Math.sin(Math.min(1, this.stunTimer / 0.04) * Math.PI * 0.5) *
            Math.exp(-Math.max(0, this.stunTimer - 0.04) * 18)
          : 0;
      const shakeY = impactEnv * Math.sin(this.stunTimer * 78) * 0.022 * this.stunDropScale;
      const shakePitch = impactEnv * Math.cos(this.stunTimer * 68) * deg(2.6);
      const shakeRoll = impactEnv * Math.sin(this.stunTimer * 58) * deg(2.2);

      this.stunEyeOffset = this.evalTimeHermite(frames, idx, 1, ct) * this.stunDropScale + shakeY;
      this.stunPitchOffset = this.evalTimeHermite(frames, idx, 2, ct) + shakePitch;
      this.stunRollOffset = this.evalTimeHermite(frames, idx, 3, ct) + shakeRoll;
      this.stunYawOffset = this.evalTimeHermite(frames, idx, 4, ct);
      this.stunSideOffset = this.evalTimeHermite(frames, idx, 5, ct);
      this.stunFovOffset = this.evalTimeHermite(frames, idx, 6, ct);
    } else {
      // Crisp upright push-up (0.44s) back to clean forward stance
      if (!this.stunRecovering) {
        this.stunRecovering = true;
        this.stunRecSide = this.stunSideOffset;
        this.stunRecEye = this.stunEyeOffset;
        this.stunRecPitch = this.stunPitchOffset;
        this.stunRecRoll = this.stunRollOffset;
        this.stunRecYaw = this.stunYawOffset;
        this.stunRecFov = this.stunFovOffset;
      }
      const p = Math.min(1, (this.stunTimer - recoveryStart) / recoverTime);
      const s = p * p * (3 - 2 * p);
      const braceArc = Math.sin(p * Math.PI);

      this.stunSideOffset = THREE.MathUtils.lerp(this.stunRecSide, 0, s);
      this.stunEyeOffset = THREE.MathUtils.lerp(this.stunRecEye, 0, s);
      this.stunPitchOffset = THREE.MathUtils.lerp(this.stunRecPitch, 0, s) - deg(2.4) * braceArc;
      this.stunRollOffset = THREE.MathUtils.lerp(this.stunRecRoll, 0, s) - deg(1.5) * braceArc;
      this.stunYawOffset = THREE.MathUtils.lerp(this.stunRecYaw, 0, s);
      this.stunFovOffset = THREE.MathUtils.lerp(this.stunRecFov, 0, s);

      if (p >= 1) {
        this.isStunned = false;
        this.pitch = 0;
        this.stunSideOffset = 0;
        this.stunEyeOffset = 0;
        this.stunPitchOffset = 0;
        this.stunYawOffset = 0;
        this.stunRollOffset = 0;
        this.stunFovOffset = 0;
      }
    }

    const targetFov =
      IceScreamController.FOV +
      (this.wantCrouch ? IceScreamController.FOV_CROUCH_SHIFT : 0) +
      this.stunFovOffset;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 24, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.005) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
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
    if (!this.isGrounded && this.velY < -0.25) return;
    let highestStepY = this.feetY;
    const r = IceScreamController.RADIUS * 0.85;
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
    const r = IceScreamController.RADIUS * 0.92;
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

    if (this.isStunned) {
      const rightX = Math.cos(this.yaw);
      const rightZ = -Math.sin(this.yaw);
      this.camera.position.set(
        this.posX + rightX * this.stunSideOffset,
        this.feetY + this.stunBaseEye + this.stunEyeOffset,
        this.posZ + rightZ * this.stunSideOffset,
      );
      const clampedPitch = THREE.MathUtils.clamp(
        this.pitch + this.stunPitchOffset,
        -IceScreamController.MAX_PITCH,
        IceScreamController.MAX_PITCH,
      );
      this.camera.rotation.set(clampedPitch, this.yaw + this.stunYawOffset, this.stunRollOffset, 'YXZ');
      return;
    }

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    this.camera.position.set(
      this.posX + rightX * this.bobOffsetX,
      this.feetY + this.currentEyeHeight + this.stepSmoothOffset + this.bobOffset + this.landingDip,
      this.posZ + rightZ * this.bobOffsetX,
    );
    const finalPitch = THREE.MathUtils.clamp(
      this.pitch + this.bobPitch + this.landingPitch + this.airPitch,
      -IceScreamController.MAX_PITCH,
      IceScreamController.MAX_PITCH,
    );
    this.camera.rotation.set(finalPitch, this.yaw, this.bobRoll + this.landingRoll, 'YXZ');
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

    if (this.isStunned) {
      this.updateStunCamera(dt);
      this.syncCamera();
      return {
        isCrouched: this.wantCrouch || this.isCrouchBlocked,
        isCrouchBlocked: this.isCrouchBlocked,
        isPointerLocked: this.isPointerLocked,
        canVault: false,
        isVaulting: false,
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
    this.stepSmoothOffset = THREE.MathUtils.damp(this.stepSmoothOffset, 0, 16, dt);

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

    if (this.landingRecoveryTimer > 0) {
      this.landingRecoveryTimer = Math.max(0, this.landingRecoveryTimer - dt);
    }

    const baseMaxSpeed = effectiveCrouch
      ? IceScreamController.CROUCH_SPEED
      : IceScreamController.WALK_SPEED;
    const recoveryPenalty = 1 - 0.35 * Math.min(1, this.landingRecoveryTimer / 0.15);
    const maxSpeed = baseMaxSpeed * recoveryPenalty;

    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const wishVx = (forwardX * inZ + rightX * inX) * maxSpeed;
    const wishVz = (forwardZ * inZ + rightZ * inX) * maxSpeed;

    if (this.isGrounded) {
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
    } else {
      // Granny / Ice Scream mid-air behavior: momentum carries off ledges, limited air steering
      if (len > 0) {
        const dvX = wishVx - this.velX;
        const dvZ = wishVz - this.velZ;
        const dvLen = Math.hypot(dvX, dvZ);
        const airDelta = IceScreamController.AIR_ACCEL_RATE * dt;
        if (dvLen <= airDelta || dvLen < 1e-6) {
          this.velX = wishVx;
          this.velZ = wishVz;
        } else {
          this.velX += (dvX / dvLen) * airDelta;
          this.velZ += (dvZ / dvLen) * airDelta;
        }
      } else {
        const drag = Math.exp(-IceScreamController.AIR_DRAG * dt);
        this.velX *= drag;
        this.velZ *= drag;
      }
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

    // 4. Grounding, step-down snap, heavy Unity-style falling & impact landing thud
    const wasGrounded = this.isGrounded;
    const preLandVelY = this.velY;
    const groundY = this.probeGroundY();
    const dropGap = this.feetY - groundY;

    if (wasGrounded && dropGap > 0.002 && dropGap <= IceScreamController.STEP_OFFSET) {
      this.feetY = groundY;
      this.velY = 0;
      this.isGrounded = true;
      this.fallPeakY = groundY;
      this.stepSmoothOffset += dropGap;
      this.landingDipTarget = Math.max(this.landingDipTarget - dropGap * 0.08, -0.025);
    } else if (dropGap > 0.004) {
      if (wasGrounded) {
        this.velY = Math.min(this.velY, IceScreamController.LEDGE_INITIAL_PULL);
        this.fallPeakY = this.feetY;
      } else {
        this.fallPeakY = Math.max(this.fallPeakY, this.feetY);
      }
      this.velY = Math.max(
        IceScreamController.TERMINAL_FALL_SPEED,
        this.velY - IceScreamController.GRAVITY * dt,
      );
      this.feetY += this.velY * dt;
      if (this.feetY <= groundY) {
        this.feetY = groundY;
        const impactVelY = this.velY;
        const fallHeight = Math.max(0, this.fallPeakY - groundY);
        this.velY = 0;
        this.isGrounded = true;
        this.fallPeakY = groundY;
        if (!wasGrounded && fallHeight >= IceScreamController.STUN_MIN_HEIGHT) {
          this.startExhaustedStun(fallHeight);
        } else if (!wasGrounded && impactVelY < -1.8) {
          const impactNorm = Math.min(1, Math.max(0, (-impactVelY - 2.0) / 10.0));
          this.landingDipTarget = Math.max(-0.12, impactVelY * 0.013);
          this.landingPitchTarget = Math.max(-0.065, impactVelY * 0.0065);
          this.landingRollTarget = (Math.random() < 0.5 ? -1 : 1) * Math.min(0.014, -impactVelY * 0.0014);
          if (impactNorm > 0.12) {
            const dampMul = 1 - 0.45 * impactNorm;
            this.velX *= dampMul;
            this.velZ *= dampMul;
            this.landingRecoveryTimer = 0.15 * impactNorm;
          }
        }
      } else {
        this.isGrounded = false;
      }
    } else {
      const fallHeight = Math.max(0, this.fallPeakY - groundY);
      this.feetY = groundY;
      this.velY = 0;
      this.isGrounded = true;
      this.fallPeakY = groundY;
      if (!wasGrounded && fallHeight >= IceScreamController.STUN_MIN_HEIGHT) {
        this.startExhaustedStun(fallHeight);
      } else if (!wasGrounded && preLandVelY < -1.8) {
        this.landingDipTarget = Math.max(-0.12, preLandVelY * 0.013);
        this.landingPitchTarget = Math.max(-0.065, preLandVelY * 0.0065);
      }
    }

    this.landingDip = THREE.MathUtils.damp(this.landingDip, this.landingDipTarget, 28, dt);
    this.landingDipTarget = THREE.MathUtils.damp(this.landingDipTarget, 0, 11, dt);
    this.landingPitch = THREE.MathUtils.damp(this.landingPitch, this.landingPitchTarget, 28, dt);
    this.landingPitchTarget = THREE.MathUtils.damp(this.landingPitchTarget, 0, 13, dt);
    this.landingRoll = THREE.MathUtils.damp(this.landingRoll, this.landingRollTarget, 28, dt);
    this.landingRollTarget = THREE.MathUtils.damp(this.landingRollTarget, 0, 14, dt);

    const airPitchTarget = !this.isGrounded
      ? -THREE.MathUtils.clamp((-this.velY - 2.0) * 0.0032, 0, 0.036)
      : 0;
    this.airPitch = THREE.MathUtils.damp(this.airPitch, airPitchTarget, 8, dt);

    // 5. Detailed multi-axis figure-8 headbobbing (stride harmonic + lateral sway + roll/pitch + subtle idle breath)
    const horizSpeed = Math.hypot(this.velX, this.velZ);
    const speedRatio = Math.min(1, horizSpeed / Math.max(0.01, maxSpeed));
    const isMoving = horizSpeed > 0.12 && this.isGrounded;

    this.idleBreathPhase += dt * 1.65;

    if (isMoving) {
      const strideFreq = effectiveCrouch ? 3.7 : 5.3; // Full L-R gait cycle; vertical steps at 2x
      this.bobPhase += dt * strideFreq * (0.45 + 0.55 * speedRatio);

      const ampScale = (effectiveCrouch ? 0.52 : 1.0) * speedRatio;
      const vertTarget =
        (Math.sin(this.bobPhase * 2) - 0.18 * Math.sin(this.bobPhase * 4)) * 0.019 * ampScale;
      const horizTarget = Math.sin(this.bobPhase) * 0.013 * ampScale;
      const rollTarget = Math.sin(this.bobPhase - 0.35) * 0.0085 * ampScale;
      const pitchTarget = Math.cos(this.bobPhase * 2 + 0.25) * 0.0048 * ampScale;

      this.bobOffset = THREE.MathUtils.damp(this.bobOffset, vertTarget, 22, dt);
      this.bobOffsetX = THREE.MathUtils.damp(this.bobOffsetX, horizTarget, 20, dt);
      this.bobRoll = THREE.MathUtils.damp(this.bobRoll, rollTarget, 18, dt);
      this.bobPitch = THREE.MathUtils.damp(this.bobPitch, pitchTarget, 18, dt);
    } else {
      this.bobPhase = 0;
      const breathAmp = this.isGrounded ? (effectiveCrouch ? 0.0018 : 0.003) : 0;
      const idleVert = Math.sin(this.idleBreathPhase) * breathAmp;
      const idlePitch = Math.cos(this.idleBreathPhase - 0.4) * (breathAmp * 0.42);
      this.bobOffset = THREE.MathUtils.damp(this.bobOffset, idleVert, 10, dt);
      this.bobOffsetX = THREE.MathUtils.damp(this.bobOffsetX, 0, 12, dt);
      this.bobRoll = THREE.MathUtils.damp(this.bobRoll, 0, 12, dt);
      this.bobPitch = THREE.MathUtils.damp(this.bobPitch, idlePitch, 10, dt);
    }

    const speedNorm = Math.min(1, horizSpeed / IceScreamController.WALK_SPEED);
    const fallFovShift = !this.isGrounded
      ? -THREE.MathUtils.clamp((-this.velY - 2.2) * 0.18, 0, 1.5)
      : 0;
    const targetFov =
      IceScreamController.FOV +
      speedNorm * IceScreamController.FOV_WALK_BOOST +
      (effectiveCrouch ? IceScreamController.FOV_CROUCH_SHIFT : 0) +
      fallFovShift;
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
