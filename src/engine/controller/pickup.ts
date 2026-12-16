import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import { circleIntersectsAABB, collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { hasRayHit, RaySyncState } from './math';
import { PlayerMotionState } from './state';

const PICKUP_RAISE_DURATION = 0.28;
const DEFAULT_ITEM_HALF_HEIGHT = 0.04;
const DEFAULT_ITEM_RADIUS = 0.135;
const THROW_SPEED = 3.25;
const ITEM_GRAVITY = 24.0;
const ARENA_ITEM_BOUND = 14.55;
const ARENA_WALK_BOUND = 14.43;
const MAX_DROP_STALL_TIME = 3.5;

const PROBE_RADII = [0.55, 0.95, 1.45, 2.0] as const;
const PROBE_ANGLES = 12;
const PROBE_COS = Array.from({ length: PROBE_ANGLES }, (_, i) =>
  Math.cos((i * Math.PI * 2) / PROBE_ANGLES),
);
const PROBE_SIN = Array.from({ length: PROBE_ANGLES }, (_, i) =>
  Math.sin((i * Math.PI * 2) / PROBE_ANGLES),
);
const RECOVERY_OFFSETS: readonly [number, number][] = [
  [0.42, 0],
  [0.24, 0],
  [0, 0],
  [-0.22, 0],
  [0.28, 0.28],
  [0.28, -0.28],
];

interface SafeAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface ActiveDrop {
  item: PickupItem;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  spinPitch: number;
  spinYaw: number;
  spinRoll: number;
  halfW: number;
  halfH: number;
  halfD: number;
  radius: number;
  onGround: boolean;
  age: number;
}

function wrapAngleDelta(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

function nearestBoxFaceTarget(angle: number, halfExtent: number, halfH: number): number {
  const a = Math.atan2(Math.sin(angle), Math.cos(angle));
  const tipLimit = Math.atan2(halfExtent, halfH);
  let wrappedTarget: number;
  if (Math.abs(a) <= tipLimit) {
    wrappedTarget = 0;
  } else if (Math.abs(a) >= Math.PI - tipLimit) {
    wrappedTarget = a >= 0 ? Math.PI : -Math.PI;
  } else {
    wrappedTarget = a >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
  }
  return angle + wrapAngleDelta(wrappedTarget - angle);
}

function stepGravityTip(
  angle: number,
  spin: number,
  target: number,
  dt: number,
): { angle: number; spin: number; settled: boolean } {
  const err = target - angle;
  if (Math.abs(err) <= 0.004 && Math.abs(spin) <= 0.1) {
    return { angle: target, spin: 0, settled: true };
  }
  const dir = Math.sign(err);
  let nextSpin = spin;
  if (nextSpin * dir < 0) {
    nextSpin *= Math.max(0, 1 - 24 * dt);
  }
  const torque = dir * (18 + 38 * Math.sin(Math.min(Math.PI * 0.5, Math.abs(err))));
  nextSpin += torque * dt;
  const nextAngle = angle + nextSpin * dt;
  if ((target - nextAngle) * dir <= 0) {
    return { angle: target, spin: 0, settled: true };
  }
  return { angle: nextAngle, spin: nextSpin, settled: false };
}

function computeOrientedHalfHeight(
  pitch: number,
  roll: number,
  halfW: number,
  halfH: number,
  halfD: number,
): number {
  const cosP = Math.abs(Math.cos(pitch));
  const sinP = Math.abs(Math.sin(pitch));
  const cosR = Math.abs(Math.cos(roll));
  const sinR = Math.abs(Math.sin(roll));
  return sinR * cosP * halfW + cosR * cosP * halfH + sinP * halfD;
}

function findSceneRoot(obj: THREE.Object3D): THREE.Scene | null {
  let cur: THREE.Object3D | null = obj;
  while (cur?.parent) cur = cur.parent;
  return cur && (cur as THREE.Scene).isScene ? (cur as THREE.Scene) : null;
}

function raySegmentIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  b: ColliderBox,
): boolean {
  let tMin = 0;
  let tMax = 1;

  const dx = tx - ox;
  if (Math.abs(dx) < 1e-8) {
    if (ox < b.minX || ox > b.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (b.minX - ox) * inv;
    let t2 = (b.maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  const dy = ty - oy;
  if (Math.abs(dy) < 1e-8) {
    if (oy < b.minY || oy > b.maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (b.minY - oy) * inv;
    let t2 = (b.maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  const dz = tz - oz;
  if (Math.abs(dz) < 1e-8) {
    if (oz < b.minZ || oz > b.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (b.minZ - oz) * inv;
    let t2 = (b.maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMin <= tMax;
}

function hasClearLineOfSight(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  colliders: ColliderBox[],
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player') continue;
    if (raySegmentIntersectsAABB(ox, oy, oz, tx, ty, tz, b)) return false;
  }
  return true;
}

function isEmbeddedInItemCollider(
  x: number,
  y: number,
  z: number,
  embedR: number,
  colliders: ColliderBox[],
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player') continue;
    if (y >= b.maxY - 0.015 || y <= b.minY + 0.015) continue;
    if (circleIntersectsAABB(x, z, embedR, b)) return true;
  }
  return false;
}

function resolveItemHorizontal(
  drop: { x: number; y: number; z: number; vx: number; vz: number },
  bottomY: number,
  topY: number,
  itemR: number,
  colliders: ColliderBox[],
): { hitWall: boolean; nx: number; nz: number; preVx: number; preVz: number } {
  let hitWall = false;
  let lastNx = 0;
  let lastNz = 0;
  let preVx = drop.vx;
  let preVz = drop.vz;

  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (
        b.disabled ||
        b.collisionMask === 'player' ||
        b.maxY <= bottomY + 0.005 ||
        b.minY >= topY - 0.005
      ) {
        continue;
      }

      const closestX = drop.x < b.minX ? b.minX : drop.x > b.maxX ? b.maxX : drop.x;
      const closestZ = drop.z < b.minZ ? b.minZ : drop.z > b.maxZ ? b.maxZ : drop.z;
      const dx = drop.x - closestX;
      const dz = drop.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= itemR * itemR) continue;

      pushed = true;
      if (!hitWall) {
        preVx = drop.vx;
        preVz = drop.vz;
      }
      hitWall = true;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        lastNx = nx;
        lastNz = nz;
        const push = itemR - dist;
        drop.x += nx * push;
        drop.z += nz * push;
        const vn = drop.vx * nx + drop.vz * nz;
        if (vn < 0) {
          // Zero restitution on walls: cancel inward velocity and damp slide along surface
          drop.vx -= vn * nx;
          drop.vz -= vn * nz;
          drop.vx *= 0.55;
          drop.vz *= 0.55;
        }
      } else {
        const pL = Math.abs(drop.x - b.minX);
        const pR = Math.abs(b.maxX - drop.x);
        const pF = Math.abs(drop.z - b.minZ);
        const pB = Math.abs(b.maxZ - drop.z);
        const m = Math.min(pL, pR, pF, pB);
        if (m === pL) {
          drop.x = b.minX - itemR;
          lastNx = -1;
          lastNz = 0;
          if (drop.vx > 0) drop.vx = 0;
        } else if (m === pR) {
          drop.x = b.maxX + itemR;
          lastNx = 1;
          lastNz = 0;
          if (drop.vx < 0) drop.vx = 0;
        } else if (m === pF) {
          drop.z = b.minZ - itemR;
          lastNx = 0;
          lastNz = -1;
          if (drop.vz > 0) drop.vz = 0;
        } else {
          drop.z = b.maxZ + itemR;
          lastNx = 0;
          lastNz = 1;
          if (drop.vz < 0) drop.vz = 0;
        }
      }
    }
    if (!pushed) break;
  }
  return { hitWall, nx: lastNx, nz: lastNz, preVx, preVz };
}

function probeItemSupportY(
  x: number,
  prevBottomY: number,
  z: number,
  supportR: number,
  colliders: ColliderBox[],
): number {
  let supportY = 0;
  const maxProbeY = prevBottomY + 0.04;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player' || b.maxY > maxProbeY || b.maxY <= supportY) {
      continue;
    }
    if (circleIntersectsAABB(x, z, supportR, b)) {
      supportY = b.maxY;
    }
  }
  return supportY;
}

function probeItemCeilingY(
  x: number,
  prevTopY: number,
  z: number,
  supportR: number,
  colliders: ColliderBox[],
): number {
  let ceilingY = Infinity;
  const minProbeY = prevTopY - 0.04;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'player' || b.minY < minProbeY || b.minY >= ceilingY) {
      continue;
    }
    if (circleIntersectsAABB(x, z, supportR, b)) {
      ceilingY = b.minY;
    }
  }
  return ceilingY;
}

function probeWalkablePlayerGroundY(
  px: number,
  pz: number,
  itemY: number,
  colliders: ColliderBox[],
): number {
  let maxProbeY = 0.35;
  if (px >= 5.7 && px <= 9.3 && pz >= -1.1 && pz <= 3.9) {
    maxProbeY = 0.85;
  } else if (px >= 9.9 && px <= 14.2 && pz >= -6.0 && pz <= 12.1) {
    maxProbeY = Math.min(3.55, Math.max(0.35, itemY + 0.45));
  }
  let gy = 0;
  const fitR = CONTROLLER_CONSTANTS.RADIUS * 0.92;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY > maxProbeY || b.maxY <= gy) {
      continue;
    }
    if (circleIntersectsAABB(px, pz, fitR, b)) {
      gy = b.maxY;
    }
  }
  return gy;
}

function canPlayerFitPosture(
  px: number,
  gy: number,
  pz: number,
  height: number,
  colliders: ColliderBox[],
): boolean {
  const fitR = CONTROLLER_CONSTANTS.RADIUS * 0.92;
  const minY = gy + 0.04;
  const maxY = gy + height;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;
    if (circleIntersectsAABB(px, pz, fitR, b)) return false;
  }
  return true;
}

export class PickupHandler {
  public activeCandidate: PickupItem | null = null;
  public heldItem: PickupItem | null = null;
  public readonly heldPivot = new THREE.Group();
  public recoveryCount = 0;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly recoveryColliders: ColliderBox[] = [];
  private readonly activeDrops: ActiveDrop[] = [];
  private worldScene: THREE.Scene | null = null;
  private safeAnchor: SafeAnchor | null = null;
  private raiseAlpha = 1;
  private tuckAlpha = 0;

  private hasPrevAngles = false;
  private prevYaw = 0;
  private prevPitch = 0;

  private lookTargetX = 0;
  private lookTargetY = 0;
  private lookSwayX = 0;
  private lookSwayY = 0;

  private walkPhase = 0;
  private walkAmp = 0;
  private strafeLag = 0;
  private fwdLag = 0;
  private airLag = 0;

  constructor() {
    this.heldPivot.rotation.order = 'YXZ';
    this.heldPivot.visible = false;
  }

  public attachToCamera(camera: THREE.PerspectiveCamera): void {
    camera.add(this.heldPivot);
  }

  public dispose(): void {
    this.heldPivot.removeFromParent();
    this.activeDrops.length = 0;
    this.safeAnchor = null;
    this.recoveryCount = 0;
  }

  public hasActiveDrops(): boolean {
    return this.activeDrops.length > 0;
  }

  public recordSafeAnchor(state: PlayerMotionState, colliders: ColliderBox[]): void {
    if (
      !state.isGrounded ||
      !Number.isFinite(state.posX) ||
      !Number.isFinite(state.feetY) ||
      !Number.isFinite(state.posZ) ||
      !Number.isFinite(state.yaw)
    ) {
      return;
    }
    if (
      Math.abs(state.posX) > ARENA_WALK_BOUND ||
      Math.abs(state.posZ) > ARENA_WALK_BOUND ||
      state.feetY < -0.02 ||
      state.feetY > 3.6
    ) {
      return;
    }

    collectNearbyColliders(
      state.posX - 0.8,
      state.posX + 0.8,
      state.posZ - 0.8,
      state.posZ + 0.8,
      colliders,
      this.nearbyColliders,
    );
    if (isEmbeddedInItemCollider(state.posX, state.feetY + 0.1, state.posZ, 0.05, this.nearbyColliders)) {
      return;
    }

    if (!this.safeAnchor) {
      this.safeAnchor = { x: state.posX, y: state.feetY, z: state.posZ, yaw: state.yaw };
    } else {
      this.safeAnchor.x = state.posX;
      this.safeAnchor.y = state.feetY;
      this.safeAnchor.z = state.posZ;
      this.safeAnchor.yaw = state.yaw;
    }
  }

  private isPickupReachable(
    x: number,
    y: number,
    z: number,
    halfH: number,
    itemR: number,
    colliders: ColliderBox[],
  ): boolean {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      Math.abs(x) > ARENA_ITEM_BOUND ||
      Math.abs(z) > ARENA_ITEM_BOUND ||
      y < 0.01 ||
      y > 4.5
    ) {
      return false;
    }

    collectNearbyColliders(
      x - 2.6,
      x + 2.6,
      z - 2.6,
      z + 2.6,
      colliders,
      this.nearbyColliders,
    );

    if (
      isEmbeddedInItemCollider(
        x,
        y,
        z,
        Math.max(0.03, itemR * 0.42),
        this.nearbyColliders,
      )
    ) {
      return false;
    }

    const maxReach = CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE - 0.12;
    const targetY = y + 0.015;
    const itemBottomY = y - halfH;

    // Check spot directly beneath item first, then radial walkable rings
    const checkSpot = (px: number, pz: number): boolean => {
      if (Math.abs(px) > ARENA_WALK_BOUND || Math.abs(pz) > ARENA_WALK_BOUND) return false;
      const gy = probeWalkablePlayerGroundY(px, pz, y, this.nearbyColliders);
      if (itemBottomY > gy + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT + 0.12) return false;

      if (
        canPlayerFitPosture(
          px,
          gy,
          pz,
          CONTROLLER_CONSTANTS.STAND_HEIGHT,
          this.nearbyColliders,
        )
      ) {
        const eyeY = gy + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
        if (Math.hypot(x - px, targetY - eyeY, z - pz) <= maxReach) {
          if (hasClearLineOfSight(px, eyeY, pz, x, targetY, z, this.nearbyColliders)) {
            return true;
          }
        }
      }

      if (
        canPlayerFitPosture(
          px,
          gy,
          pz,
          CONTROLLER_CONSTANTS.CROUCH_HEIGHT,
          this.nearbyColliders,
        )
      ) {
        const eyeY = gy + CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT;
        if (Math.hypot(x - px, targetY - eyeY, z - pz) <= maxReach) {
          if (hasClearLineOfSight(px, eyeY, pz, x, targetY, z, this.nearbyColliders)) {
            return true;
          }
        }
      }

      return false;
    };

    if (checkSpot(x, z)) return true;

    for (let rIdx = 0; rIdx < PROBE_RADII.length; rIdx++) {
      const r = PROBE_RADII[rIdx];
      for (let aIdx = 0; aIdx < PROBE_ANGLES; aIdx++) {
        const px = x + PROBE_COS[aIdx] * r;
        const pz = z + PROBE_SIN[aIdx] * r;
        if (checkSpot(px, pz)) return true;
      }
    }

    return false;
  }

  private recoverItem(item: PickupItem, colliders: ColliderBox[]): void {
    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].item === item) {
        this.activeDrops.splice(i, 1);
      }
    }

    const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
    const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;

    let rx = item.spawnX ?? -2.6;
    let ry = item.spawnY ?? 0.76 + halfH;
    let rz = item.spawnZ ?? 5.2;
    let rYaw = item.spawnYaw ?? 0.35;
    let found = false;

    if (this.safeAnchor) {
      const anchor = this.safeAnchor;
      const fwdX = -Math.sin(anchor.yaw);
      const fwdZ = -Math.cos(anchor.yaw);
      const rightX = Math.cos(anchor.yaw);
      const rightZ = -Math.sin(anchor.yaw);

      for (let i = 0; i < RECOVERY_OFFSETS.length; i++) {
        const [fwdDist, latDist] = RECOVERY_OFFSETS[i];
        const cx = anchor.x + fwdX * fwdDist + rightX * latDist;
        const cz = anchor.z + fwdZ * fwdDist + rightZ * latDist;
        if (Math.abs(cx) > ARENA_WALK_BOUND - 0.1 || Math.abs(cz) > ARENA_WALK_BOUND - 0.1) {
          continue;
        }
        collectNearbyColliders(cx - 1.0, cx + 1.0, cz - 1.0, cz + 1.0, colliders, this.recoveryColliders);
        const supportY = probeItemSupportY(cx, anchor.y + 0.35, cz, 0.018, this.recoveryColliders);
        if (Math.abs(supportY - anchor.y) > 0.3) continue;

        const cy = supportY + halfH;
        if (this.isPickupReachable(cx, cy, cz, halfH, itemR, colliders)) {
          rx = cx;
          ry = cy;
          rz = cz;
          rYaw = anchor.yaw - 0.35;
          found = true;
          break;
        }
      }
    }

    if (!found) {
      const sx = item.spawnX ?? -2.6;
      const sy = item.spawnY ?? 0.76 + halfH;
      const sz = item.spawnZ ?? 5.2;
      if (this.isPickupReachable(sx, sy, sz, halfH, itemR, colliders)) {
        rx = sx;
        ry = sy;
        rz = sz;
        rYaw = item.spawnYaw ?? 0.35;
      } else {
        rx = 0;
        ry = halfH;
        rz = 4.5;
        rYaw = 0.35;
      }
    }

    const sceneRoot = this.worldScene ?? findSceneRoot(item.mesh);
    if (sceneRoot) {
      this.worldScene = sceneRoot;
      if (item.mesh.parent !== sceneRoot) {
        sceneRoot.add(item.mesh);
      }
    }

    item.isHeld = false;
    item.hitMesh.visible = true;
    item.mesh.matrixAutoUpdate = true;
    item.mesh.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && child !== item.hitMesh) {
        child.castShadow = true;
      }
    });
    item.mesh.position.set(rx, ry, rz);
    item.mesh.rotation.order = 'YXZ';
    item.mesh.rotation.set(0, rYaw, 0);
    item.mesh.updateMatrixWorld(true);

    item.centerX = rx;
    item.centerY = ry;
    item.centerZ = rz;
    this.recoveryCount++;
  }

  public verifyRestingPickups(pickups: PickupItem[], colliders: ColliderBox[]): void {
    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld) continue;

      let isDropping = false;
      for (let j = 0; j < this.activeDrops.length; j++) {
        if (this.activeDrops[j].item === item) {
          isDropping = true;
          break;
        }
      }
      if (isDropping) continue;

      const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
      const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;
      const effHalfH = computeOrientedHalfHeight(
        item.mesh.rotation.x,
        item.mesh.rotation.z,
        item.halfWidth ?? itemR * 0.85,
        halfH,
        item.halfDepth ?? itemR * 0.55,
      );

      if (
        !Number.isFinite(item.centerX) ||
        !Number.isFinite(item.centerY) ||
        !Number.isFinite(item.centerZ) ||
        Math.abs(item.centerX) > ARENA_ITEM_BOUND ||
        Math.abs(item.centerZ) > ARENA_ITEM_BOUND ||
        item.centerY < 0.01 ||
        item.centerY > 4.5
      ) {
        this.recoverItem(item, colliders);
        continue;
      }

      collectNearbyColliders(
        item.centerX - 1.2,
        item.centerX + 1.2,
        item.centerZ - 1.2,
        item.centerZ + 1.2,
        colliders,
        this.recoveryColliders,
      );

      const supportY = probeItemSupportY(
        item.centerX,
        item.centerY - effHalfH + 0.04,
        item.centerZ,
        0.018,
        this.recoveryColliders,
      );
      if (item.centerY - effHalfH > supportY + 0.035) {
        this.recoverItem(item, colliders);
        continue;
      }

      if (!this.isPickupReachable(item.centerX, item.centerY, item.centerZ, effHalfH, itemR, colliders)) {
        this.recoverItem(item, colliders);
      }
    }
  }

  private resetSway(): void {
    this.hasPrevAngles = false;
    this.lookTargetX = 0;
    this.lookTargetY = 0;
    this.lookSwayX = 0;
    this.lookSwayY = 0;
    this.walkPhase = 0;
    this.walkAmp = 0;
    this.strafeLag = 0;
    this.fwdLag = 0;
    this.airLag = 0;
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    pickups: PickupItem[],
    raySync?: RaySyncState,
  ): PickupItem | null {
    if (this.heldItem) return null;

    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;
    const maxCenterDist = CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE + 0.55;

    let closest: PickupItem | null = null;
    let closestDist = Infinity;

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld) continue;

      const distToCenter = Math.hypot(
        camX - item.centerX,
        camY - item.centerY,
        camZ - item.centerZ,
      );
      if (distToCenter > maxCenterDist) continue;

      if (
        hasRayHit(
          camera,
          raycaster,
          CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE,
          item.interactMeshes,
          this.rayHits,
          raySync,
        )
      ) {
        const hitDist = this.rayHits[0].distance;
        if (hitDist < closestDist) {
          closestDist = hitDist;
          closest = item;
        }
      }
    }

    return closest;
  }

  public tryInteract(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    pickups: PickupItem[],
  ): boolean {
    const item = this.findCandidate(camera, raycaster, pickups);
    if (!item) return false;

    const sceneRoot = findSceneRoot(item.mesh);
    if (sceneRoot) this.worldScene = sceneRoot;

    // Cancel any in-flight drop animation if grabbed mid-fall
    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].item === item) {
        this.activeDrops.splice(i, 1);
      }
    }

    item.isHeld = true;
    item.hitMesh.visible = false;

    item.mesh.matrixAutoUpdate = true;
    item.mesh.position.set(0, 0, 0);
    item.mesh.rotation.set(0, 0, 0);
    item.mesh.scale.setScalar(1);
    item.mesh.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = false;
      }
    });

    this.heldPivot.add(item.mesh);
    this.heldPivot.visible = true;
    this.heldItem = item;
    this.activeCandidate = null;
    this.raiseAlpha = 0;
    this.tuckAlpha = 0;
    this.resetSway();
    return true;
  }

  public tryDrop(state: PlayerMotionState, colliders: ColliderBox[]): boolean {
    const item = this.heldItem;
    if (!item || !this.worldScene) return false;

    const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
    const halfW = item.halfWidth ?? itemR * 0.85;
    const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;
    const halfD = item.halfDepth ?? itemR * 0.55;

    collectNearbyColliders(
      state.posX - 1.6,
      state.posX + 1.6,
      state.posZ - 1.6,
      state.posZ + 1.6,
      colliders,
      this.nearbyColliders,
    );

    const fwdX = -Math.sin(state.yaw);
    const fwdZ = -Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);
    const startY = state.feetY + state.currentEyeHeight - 0.14;

    const initYaw = state.yaw + (Math.random() - 0.5) * 1.15;
    const initPitch = THREE.MathUtils.clamp(
      state.pitch * 0.35 + (Math.random() - 0.5) * 0.42,
      -0.24,
      0.24,
    );
    const initRoll = (Math.random() - 0.5) * 0.44;
    const effHalfH = computeOrientedHalfHeight(initPitch, initRoll, halfW, halfH, halfD);
    const bandMinY = startY - effHalfH - 0.01;
    const bandMaxY = startY + effHalfH + 0.02;

    const lookDownNorm = Math.max(0, -state.pitch) / CONTROLLER_CONSTANTS.MAX_PITCH;
    const desiredFwd = THREE.MathUtils.lerp(0.42, 0.24, lookDownNorm);
    const desiredOffX = fwdX * desiredFwd + rightX * 0.08;
    const desiredOffZ = fwdZ * desiredFwd + rightZ * 0.08;

    // Swept circle cast from player's collision-safe center so item never spawns inside or beyond walls
    const SWEEP_STEPS = 16;
    let clearX = state.posX;
    let clearZ = state.posZ;
    let clearSteps = 0;

    for (let step = 1; step <= SWEEP_STEPS; step++) {
      const frac = step / SWEEP_STEPS;
      const testX = state.posX + desiredOffX * frac;
      const testZ = state.posZ + desiredOffZ * frac;
      let blocked = false;
      for (let i = 0; i < this.nearbyColliders.length; i++) {
        const b = this.nearbyColliders[i];
        if (b.disabled || b.collisionMask === 'player' || b.maxY <= bandMinY || b.minY >= bandMaxY) {
          continue;
        }
        if (circleIntersectsAABB(testX, testZ, itemR, b)) {
          blocked = true;
          break;
        }
      }
      if (blocked) break;
      clearX = testX;
      clearZ = testZ;
      clearSteps = step;
    }

    const clearRatio = clearSteps / SWEEP_STEPS;
    const unobstructed = clearRatio >= 0.85;
    const throwScale = unobstructed ? 1 : 0.22;

    // Per-drop Granny-style physics variation (trajectory, orientation, multi-axis spin)
    const speedVar = THROW_SPEED * (0.93 + Math.random() * 0.14);
    const aimYaw = state.yaw + (unobstructed ? (Math.random() - 0.5) * 0.06 : 0);
    const aimPitch = THREE.MathUtils.clamp(
      state.pitch + (unobstructed ? (Math.random() - 0.5) * 0.05 : 0),
      -CONTROLLER_CONSTANTS.MAX_PITCH,
      CONTROLLER_CONSTANTS.MAX_PITCH,
    );
    const throwFwdX = -Math.sin(aimYaw);
    const throwFwdZ = -Math.cos(aimYaw);
    const cosPitch = Math.cos(aimPitch);
    const sinPitch = Math.sin(aimPitch);
    const horizThrow = speedVar * cosPitch * throwScale;

    const spinYaw = (Math.random() < 0.5 ? 1 : -1) * (2.2 + Math.random() * 2.8);
    const spinPitch = (Math.random() < 0.68 ? -1 : 1) * (1.2 + Math.random() * 0.65);
    let rollSign = Math.random() < 0.5 ? 1 : -1;
    const spinRollMag = 1.5 + Math.random() * 1.15;
    if (
      Math.abs(initPitch + spinPitch * 0.25) < 0.12 &&
      Math.abs(initRoll + rollSign * spinRollMag * 0.25) < 0.12
    ) {
      rollSign = initRoll >= 0 ? 1 : -1;
    }
    const spinRoll = rollSign * spinRollMag;

    const dropState: ActiveDrop = {
      item,
      x: clearX,
      y: startY,
      z: clearZ,
      vx: throwFwdX * horizThrow + state.velX * 0.35,
      vy: speedVar * sinPitch * (unobstructed ? 1 : 0.4) + Math.max(0, state.velY) * 0.15,
      vz: throwFwdZ * horizThrow + state.velZ * 0.35,
      yaw: initYaw,
      pitch: initPitch,
      roll: initRoll,
      spinPitch,
      spinYaw,
      spinRoll,
      halfW,
      halfH,
      halfD,
      radius: itemR,
      onGround: false,
      age: 0,
    };

    resolveItemHorizontal(
      dropState,
      dropState.y - effHalfH,
      dropState.y + effHalfH,
      itemR,
      this.nearbyColliders,
    );

    const maxCeilingY = probeItemCeilingY(
      dropState.x,
      dropState.y + effHalfH,
      dropState.z,
      itemR * 0.78,
      this.nearbyColliders,
    );
    if (dropState.y + effHalfH > maxCeilingY) {
      dropState.y = maxCeilingY - effHalfH;
    }

    // Prevent spawning below floor/surface support
    const minSupportY = probeItemSupportY(
      dropState.x,
      dropState.y - effHalfH,
      dropState.z,
      0.018,
      this.nearbyColliders,
    );
    if (dropState.y - effHalfH < minSupportY) {
      dropState.y = minSupportY + effHalfH;
    }

    item.isHeld = false;
    item.hitMesh.visible = true;
    item.mesh.matrixAutoUpdate = true;
    item.mesh.traverse((child) => {
      if ((child as THREE.Mesh).isMesh && child !== item.hitMesh) {
        child.castShadow = true;
      }
    });
    item.mesh.position.set(dropState.x, dropState.y, dropState.z);
    item.mesh.rotation.order = 'YXZ';
    item.mesh.rotation.set(dropState.pitch, dropState.yaw, dropState.roll);
    this.worldScene.add(item.mesh);
    item.mesh.updateMatrixWorld(true);

    item.centerX = dropState.x;
    item.centerY = dropState.y;
    item.centerZ = dropState.z;

    this.heldItem = null;
    this.heldPivot.visible = false;
    this.activeCandidate = null;
    this.resetSway();
    this.activeDrops.push(dropState);
    return true;
  }

  public updateWorldDrops(dt: number, colliders: ColliderBox[]): void {
    if (this.activeDrops.length === 0 || dt <= 0) return;

    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      const d = this.activeDrops[i];
      d.age += dt;
      const travel = Math.hypot(d.vx, d.vz) * dt + Math.abs(d.vy) * dt;
      const substeps = Math.max(1, Math.min(24, Math.ceil(travel / 0.025)));
      const subDt = dt / substeps;

      const broadHalf = Math.max(1.0, travel + 0.5);
      collectNearbyColliders(
        d.x - broadHalf,
        d.x + broadHalf,
        d.z - broadHalf,
        d.z + broadHalf,
        colliders,
        this.nearbyColliders,
      );

      let settled = false;
      for (let s = 0; s < substeps; s++) {
        let effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);
        const prevBottomY = d.y - effHalfH;
        const prevTopY = d.y + effHalfH;

        d.x += d.vx * subDt;
        d.z += d.vz * subDt;
        const wallRes = resolveItemHorizontal(
          d,
          d.y - effHalfH,
          d.y + effHalfH,
          d.radius,
          this.nearbyColliders,
        );
        if (wallRes.hitWall) {
          // Glancing edge deflection torque on wall hit
          const glanceTorque = (wallRes.nx * wallRes.preVz - wallRes.nz * wallRes.preVx) * 2.1;
          d.spinYaw = THREE.MathUtils.clamp(d.spinYaw * 0.5 + glanceTorque, -5.5, 5.5);
          d.spinPitch *= 0.48;
          d.spinRoll *= 0.48;
        }

        if (!d.onGround) {
          d.vy = Math.max(
            CONTROLLER_CONSTANTS.TERMINAL_FALL_SPEED,
            d.vy - ITEM_GRAVITY * subDt,
          );
          d.y += d.vy * subDt;

          if (d.vy > 0) {
            const ceilingY = probeItemCeilingY(
              d.x,
              prevTopY,
              d.z,
              d.radius * 0.78,
              this.nearbyColliders,
            );
            if (d.y + effHalfH >= ceilingY) {
              d.y = ceilingY - effHalfH;
              d.vy = 0;
              d.vx *= 0.55;
              d.vz *= 0.55;
            }
          }

          d.yaw += d.spinYaw * subDt;
          d.pitch += d.spinPitch * subDt;
          d.roll += d.spinRoll * subDt;
          d.spinYaw = THREE.MathUtils.damp(d.spinYaw, 0, 0.85, subDt);
        } else {
          // Dry Coulomb surface friction + natural yaw skid + gravity-accelerated tip onto nearest box face
          const horizSpeed = Math.hypot(d.vx, d.vz);
          if (horizSpeed > 0) {
            const decel = 14.5 * subDt;
            if (horizSpeed <= decel) {
              d.vx = 0;
              d.vz = 0;
            } else {
              const scale = (horizSpeed - decel) / horizSpeed;
              d.vx *= scale;
              d.vz *= scale;
            }
          }
          const yawDrag = horizSpeed > 0.08 ? 6.5 : 11.5;
          d.spinYaw = THREE.MathUtils.damp(d.spinYaw, 0, yawDrag, subDt);
          d.yaw += d.spinYaw * subDt;

          const targetPitch = nearestBoxFaceTarget(d.pitch, d.halfD, d.halfH);
          const targetRoll = nearestBoxFaceTarget(d.roll, d.halfW, d.halfH);
          const nextP = stepGravityTip(d.pitch, d.spinPitch, targetPitch, subDt);
          const nextR = stepGravityTip(d.roll, d.spinRoll, targetRoll, subDt);
          d.pitch = nextP.angle;
          d.spinPitch = nextP.spin;
          d.roll = nextR.angle;
          d.spinRoll = nextR.spin;
        }

        effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);

        const supportY = probeItemSupportY(
          d.x,
          prevBottomY,
          d.z,
          0.018,
          this.nearbyColliders,
        );

        const contactTol = d.onGround ? 0.008 : 0;
        if (d.y - effHalfH <= supportY + contactTol) {
          d.y = supportY + effHalfH;
          d.vy = 0;
          if (!d.onGround) {
            // Absorb impact without bouncing or snapping flat, transferring corner tilt into yaw twist
            d.onGround = true;
            const cornerTwist = (Math.sin(d.roll) * d.vz - Math.sin(d.pitch) * d.vx) * 2.2;
            const slideKeep = 0.44 + Math.random() * 0.12;
            d.vx *= slideKeep;
            d.vz *= slideKeep;
            d.spinYaw = THREE.MathUtils.clamp(d.spinYaw * 0.58 + cornerTwist, -5.5, 5.5);
            d.spinPitch *= 0.35;
            d.spinRoll *= 0.35;
          } else {
            const targetPitch = nearestBoxFaceTarget(d.pitch, d.halfD, d.halfH);
            const targetRoll = nearestBoxFaceTarget(d.roll, d.halfW, d.halfH);
            if (
              Math.hypot(d.vx, d.vz) < 0.008 &&
              Math.abs(d.spinYaw) <= 0.14 &&
              Math.abs(targetPitch - d.pitch) <= 0.004 &&
              Math.abs(targetRoll - d.roll) <= 0.004 &&
              Math.abs(d.spinPitch) <= 0.05 &&
              Math.abs(d.spinRoll) <= 0.05
            ) {
              d.vx = 0;
              d.vy = 0;
              d.vz = 0;
              d.spinPitch = 0;
              d.spinYaw = 0;
              d.spinRoll = 0;
              d.pitch = targetPitch;
              d.roll = targetRoll;
              effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);
              d.y = supportY + effHalfH;
              settled = true;
              break;
            }
          }
        } else {
          d.onGround = false;
          const postWallRes = resolveItemHorizontal(
            d,
            d.y - effHalfH,
            d.y + effHalfH,
            d.radius,
            this.nearbyColliders,
          );
          if (postWallRes.hitWall) {
            const glanceTorque =
              (postWallRes.nx * postWallRes.preVz - postWallRes.nz * postWallRes.preVx) * 2.1;
            d.spinYaw = THREE.MathUtils.clamp(d.spinYaw * 0.5 + glanceTorque, -5.5, 5.5);
            d.spinPitch *= 0.48;
            d.spinRoll *= 0.48;
          }
        }
      }

      if (
        !Number.isFinite(d.x) ||
        !Number.isFinite(d.y) ||
        !Number.isFinite(d.z) ||
        Math.abs(d.x) > ARENA_ITEM_BOUND ||
        Math.abs(d.z) > ARENA_ITEM_BOUND ||
        d.y < -0.05 ||
        d.y > 4.6 ||
        d.age > MAX_DROP_STALL_TIME
      ) {
        this.activeDrops.splice(i, 1);
        this.recoverItem(d.item, colliders);
        continue;
      }

      d.item.centerX = d.x;
      d.item.centerY = d.y;
      d.item.centerZ = d.z;
      d.item.mesh.position.set(d.x, d.y, d.z);
      d.item.mesh.rotation.set(d.pitch, d.yaw, d.roll);
      d.item.mesh.updateMatrixWorld(true);

      if (settled) {
        this.activeDrops.splice(i, 1);
        const effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);
        if (!this.isPickupReachable(d.x, d.y, d.z, effHalfH, d.radius, colliders)) {
          this.recoverItem(d.item, colliders);
        }
      }
    }
  }

  public updateHeld(dt: number, state: PlayerMotionState, isConcealed: boolean): void {
    if (!this.heldItem) {
      this.heldPivot.visible = false;
      this.hasPrevAngles = false;
      return;
    }

    if (dt > 0) {
      this.raiseAlpha = Math.min(1, this.raiseAlpha + dt / PICKUP_RAISE_DURATION);
      this.tuckAlpha = THREE.MathUtils.damp(this.tuckAlpha, isConcealed ? 1 : 0, 14, dt);
      if (this.tuckAlpha < 1e-4 && !isConcealed) this.tuckAlpha = 0;

      // 1) Camera-look inertia / lag sway (yaw & pitch)
      if (!isConcealed && this.hasPrevAngles) {
        const dYaw = wrapAngleDelta(state.yaw - this.prevYaw);
        const dPitch = state.pitch - this.prevPitch;
        if (Math.abs(dYaw) < 0.65 && Math.abs(dPitch) < 0.65) {
          const squintSwayScale = THREE.MathUtils.lerp(1, 0.55, state.squintAlpha);
          this.lookTargetX = THREE.MathUtils.clamp(
            this.lookTargetX + dYaw * 0.14 * squintSwayScale,
            -0.042,
            0.042,
          );
          this.lookTargetY = THREE.MathUtils.clamp(
            this.lookTargetY - dPitch * 0.13 * squintSwayScale,
            -0.036,
            0.036,
          );
        }
      }

      if (isConcealed) {
        this.hasPrevAngles = false;
        this.lookTargetX = THREE.MathUtils.damp(this.lookTargetX, 0, 12, dt);
        this.lookTargetY = THREE.MathUtils.damp(this.lookTargetY, 0, 12, dt);
      } else {
        this.prevYaw = state.yaw;
        this.prevPitch = state.pitch;
        this.hasPrevAngles = true;
        this.lookTargetX = THREE.MathUtils.damp(this.lookTargetX, 0, 9.5, dt);
        this.lookTargetY = THREE.MathUtils.damp(this.lookTargetY, 0, 9.5, dt);
      }

      this.lookSwayX = THREE.MathUtils.damp(this.lookSwayX, this.lookTargetX, 18, dt);
      this.lookSwayY = THREE.MathUtils.damp(this.lookSwayY, this.lookTargetY, 18, dt);

      // 2) Continuous stride pendulum & directional momentum
      const cosYaw = Math.cos(state.yaw);
      const sinYaw = Math.sin(state.yaw);
      const localRight = state.velX * cosYaw - state.velZ * sinYaw;
      const localFwd = -state.velX * sinYaw - state.velZ * cosYaw;
      const horizSpeed = Math.hypot(state.velX, state.velZ);
      const speedNorm = Math.min(1, horizSpeed / CONTROLLER_CONSTANTS.WALK_SPEED);
      const isCrouched = state.currentHeight < CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.12;
      const squintWalkMul = THREE.MathUtils.lerp(1, 0.58, state.squintAlpha);

      const targetWalkAmp =
        !isConcealed && state.isGrounded && horizSpeed > 0.08
          ? speedNorm * (isCrouched ? 0.58 : 1.0) * squintWalkMul
          : 0;
      this.walkAmp = THREE.MathUtils.damp(
        this.walkAmp,
        targetWalkAmp,
        targetWalkAmp > this.walkAmp ? 11 : 7.5,
        dt,
      );

      if (this.walkAmp > 0.003) {
        const strideFreq = isCrouched ? 3.8 : localFwd < -0.25 ? 4.85 : 5.35;
        this.walkPhase =
          (this.walkPhase + dt * strideFreq * (0.38 + 0.62 * speedNorm)) % (Math.PI * 2);
      }

      const targetStrafe = !isConcealed
        ? THREE.MathUtils.clamp(-localRight / CONTROLLER_CONSTANTS.WALK_SPEED, -1, 1) *
          0.017 *
          squintWalkMul
        : 0;
      const targetFwd = !isConcealed
        ? THREE.MathUtils.clamp(-localFwd / CONTROLLER_CONSTANTS.WALK_SPEED, -1, 1) *
          0.012 *
          squintWalkMul
        : 0;
      const targetAir =
        !isConcealed && !state.isGrounded
          ? THREE.MathUtils.clamp(-state.velY * 0.0042, -0.024, 0.032)
          : 0;

      this.strafeLag = THREE.MathUtils.damp(this.strafeLag, targetStrafe, 10, dt);
      this.fwdLag = THREE.MathUtils.damp(this.fwdLag, targetFwd, 10, dt);
      this.airLag = THREE.MathUtils.damp(this.airLag, targetAir, 12, dt);
    }

    const raise = 1 - Math.pow(1 - this.raiseAlpha, 3);
    const raiseRemain = 1 - raise;

    // Gentle dual-frequency idle breathing when standing still
    const breathScale = THREE.MathUtils.lerp(1, 0.45, state.squintAlpha);
    const breathX = Math.sin(state.idleBreathPhase * 0.5 + 0.6) * 0.0032 * breathScale;
    const breathY = Math.sin(state.idleBreathPhase) * 0.0045 * breathScale;
    const breathPitch = Math.cos(state.idleBreathPhase - 0.4) * 0.011 * breathScale;
    const breathRoll = Math.sin(state.idleBreathPhase * 0.5) * 0.016 * breathScale;

    // Granny-style hand swing arc (phase-lagged behind headbob so the hand feels weighted)
    const walkSin = Math.sin(this.walkPhase - 0.25);
    const walkCos2 = Math.cos(this.walkPhase * 2 - 0.45);
    const walkSin2 = Math.sin(this.walkPhase * 2 - 0.55);
    const limpScale = state.limpTimer > 0 ? 1.28 : 1.0;

    const swingX = walkSin * 0.017 * this.walkAmp * limpScale;
    const swingY = -walkCos2 * 0.013 * this.walkAmp * limpScale;
    const swingZ = Math.cos(this.walkPhase - 0.2) * 0.006 * this.walkAmp;

    const walkPitch = walkSin2 * 0.032 * this.walkAmp * limpScale;
    const walkYaw = Math.cos(this.walkPhase - 0.3) * 0.036 * this.walkAmp * limpScale;
    const walkRoll = -walkSin * 0.04 * this.walkAmp * limpScale;

    // Weighted landing bounce & crouch settle
    const weightY = this.airLag + state.landingDip * 0.55;
    const weightPitch = state.landingPitch * 0.85 - this.airLag * 0.9;
    const weightRoll = state.landingRoll * 0.8 + this.strafeLag * 2.4;

    this.heldPivot.position.set(
      0.205 +
        breathX +
        swingX +
        this.strafeLag +
        this.lookSwayX,
      -0.155 +
        breathY +
        swingY +
        weightY +
        this.lookSwayY -
        0.16 * raiseRemain -
        0.13 * this.tuckAlpha,
      -0.36 + swingZ + this.fwdLag + 0.08 * raiseRemain,
    );
    this.heldPivot.rotation.set(
      0.2 +
        breathPitch +
        walkPitch +
        weightPitch +
        this.lookSwayY * 2.1 -
        0.35 * raiseRemain,
      -0.48 + walkYaw - this.lookSwayX * 2.3 + state.turnRoll * 0.35,
      0.12 + breathRoll + walkRoll + weightRoll - this.lookSwayX * 1.4,
    );
    this.heldPivot.visible = this.tuckAlpha < 0.96;
  }
}
