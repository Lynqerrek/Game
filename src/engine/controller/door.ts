import * as THREE from 'three';
import { ColliderBox, SceneDoor } from '../types';
import { circleIntersectsAABB, resolveHorizontalCollisions } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { DEG2RAD, hasRayHit, RaySyncState } from './math';
import { PlayerMotionState } from './state';

const HANDLE_PRESS_RAD = 16 * DEG2RAD;

export class DoorHandler {
  public activeCandidate: SceneDoor | null = null;
  public isAnyAnimating = false;
  public revision = 0;

  private readonly rayHits: THREE.Intersection[] = [];

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    doors: SceneDoor[],
    raySync?: RaySyncState,
  ): SceneDoor | null {
    if (doors.length === 0) return null;
    if (!raySync?.ready) {
      camera.updateMatrixWorld();
    }
    const camX = camera.position.x;
    const camZ = camera.position.z;
    const maxCenterDist = CONTROLLER_CONSTANTS.DOOR_RAY_RANGE + 0.85;
    const maxCenterDistSq = maxCenterDist * maxCenterDist;

    const ce = camera.matrixWorld.elements;
    const fwdX = -ce[8];
    const fwdZ = -ce[10];

    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isAnimating) continue;
      const dx = d.centerX - camX;
      const dz = d.centerZ - camZ;
      if (dx * dx + dz * dz > maxCenterDistSq) continue;
      if (dx * fwdX + dz * fwdZ < -0.95) continue;
      if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.DOOR_RAY_RANGE, d.interactMeshes, this.rayHits, raySync)) {
        return d;
      }
    }
    return null;
  }

  public tryToggle(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    doors: SceneDoor[],
    state: PlayerMotionState,
  ): boolean {
    const d = this.findCandidate(camera, raycaster, doors);
    if (!d) return false;

    const opening = !d.isOpen;
    if (opening) {
      // Cabinet doors declare fixedOpenAngle so they always swing outward from the interior;
      // room doors swing away from whichever side the player stands on.
      if (d.fixedOpenAngle !== undefined) {
        d.openAngle = d.fixedOpenAngle;
      } else {
        const relZ = (state.posX - d.centerX) * d.fwdX + (state.posZ - d.centerZ) * d.fwdZ;
        d.openAngle = relZ >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      }
      d.fromAngle = 0;
      d.toAngle = d.openAngle;
    } else {
      d.fromAngle = d.doorPivot.rotation.y;
      d.toAngle = 0;
    }

    d.isAnimating = true;
    d.isOpeningAnim = opening;
    d.animTime = 0;
    d.closedCollider.disabled = true;
    d.openPosCollider.disabled = true;
    d.openNegCollider.disabled = true;
    d.pendingCollider = null;
    this.activeCandidate = null;
    this.isAnyAnimating = true;
    this.revision++;
    return true;
  }

  public update(dt: number, doors: SceneDoor[], state: PlayerMotionState): boolean {
    let any = false;
    const r = CONTROLLER_CONSTANTS.RADIUS;

    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (!d.isAnimating) continue;

      d.animTime += dt;
      const u = Math.min(1, d.animTime / CONTROLLER_CONSTANTS.DOOR_DURATION);
      const eased = u * u * (3 - 2 * u);
      d.doorPivot.rotation.y = THREE.MathUtils.lerp(d.fromAngle, d.toAngle, eased);

      if (d.isOpeningAnim && u < 0.4) {
        d.handlePivot.rotation.z = Math.sin((u / 0.4) * Math.PI) * HANDLE_PRESS_RAD;
      } else {
        d.handlePivot.rotation.z = 0;
      }

      if (u >= 1) {
        d.isAnimating = false;
        d.isOpen = d.isOpeningAnim;
        d.doorPivot.rotation.y = d.toAngle;
        d.handlePivot.rotation.z = 0;

        const targetCol = d.isOpen
          ? d.fixedOpenAngle !== undefined
            ? d.openPosCollider
            : d.openAngle >= 0
              ? d.openNegCollider
              : d.openPosCollider
          : d.closedCollider;

        d.closedCollider.disabled = true;
        d.openPosCollider.disabled = true;
        d.openNegCollider.disabled = true;

        // If the player is standing inside the door when it settles, push out smoothly instead of snapping
        const verticallyOverlaps =
          targetCol.maxY > state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET &&
          targetCol.minY < state.feetY + state.currentHeight;
        if (verticallyOverlaps && circleIntersectsAABB(state.posX, state.posZ, r, targetCol)) {
          targetCol.disabled = true;
          d.pendingCollider = targetCol;
        } else {
          targetCol.disabled = false;
          d.pendingCollider = null;
        }
        this.revision++;
      } else {
        any = true;
      }
    }
    this.isAnyAnimating = any;
    return any;
  }

  public resolveSoftPush(
    dt: number,
    doors: SceneDoor[],
    state: PlayerMotionState,
    activeColliders: ColliderBox[],
  ): void {
    const r = CONTROLLER_CONSTANTS.RADIUS;
    const maxStep = CONTROLLER_CONSTANTS.DOOR_PUSH_SPEED * dt;

    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      const b = d.pendingCollider;
      if (!b) continue;

      const verticallyOverlaps =
        b.maxY > state.feetY + CONTROLLER_CONSTANTS.STEP_OFFSET &&
        b.minY < state.feetY + state.currentHeight;
      if (!verticallyOverlaps) {
        b.disabled = false;
        d.pendingCollider = null;
        this.revision++;
        continue;
      }

      const closestX = state.posX < b.minX ? b.minX : state.posX > b.maxX ? b.maxX : state.posX;
      const closestZ = state.posZ < b.minZ ? b.minZ : state.posZ > b.maxZ ? b.maxZ : state.posZ;
      const dx = state.posX - closestX;
      const dz = state.posZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= r * r) {
        b.disabled = false;
        d.pendingCollider = null;
        this.revision++;
        continue;
      }

      let nx: number;
      let nz: number;
      let needed: number;
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        nz = dz / dist;
        needed = r - dist;
      } else {
        const pL = state.posX - b.minX;
        const pR = b.maxX - state.posX;
        const pF = state.posZ - b.minZ;
        const pB = b.maxZ - state.posZ;
        const m = Math.min(pL, pR, pF, pB);
        if (m === pL) {
          nx = -1;
          nz = 0;
        } else if (m === pR) {
          nx = 1;
          nz = 0;
        } else if (m === pF) {
          nx = 0;
          nz = -1;
        } else {
          nx = 0;
          nz = 1;
        }
        needed = m + r;
      }

      const step = Math.min(needed, maxStep);
      state.posX += nx * step;
      state.posZ += nz * step;

      // Cancel inward velocity against push normal while letting player strafe freely
      const vn = state.velX * nx + state.velZ * nz;
      if (vn < 0) {
        state.velX -= vn * nx;
        state.velZ -= vn * nz;
      }

      if (activeColliders.length > 0) {
        resolveHorizontalCollisions(state, activeColliders);
      }

      if (needed - step <= 1e-4) {
        b.disabled = false;
        d.pendingCollider = null;
        this.revision++;
      }
    }
  }
}
