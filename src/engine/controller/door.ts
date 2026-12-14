import * as THREE from 'three';
import { ColliderBox, SceneDoor } from '../types';
import { circleIntersectsAABB, resolveHorizontalCollisions } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import { setCameraRay } from './math';
import { PlayerMotionState } from './state';

export class DoorHandler {
  public activeCandidate: SceneDoor | null = null;
  public isAnyAnimating = false;

  private readonly rayHits: THREE.Intersection[] = [];

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    doors: SceneDoor[],
  ): SceneDoor | null {
    let rayReady = false;
    const camX = camera.position.x;
    const camZ = camera.position.z;

    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isAnimating) continue;
      if (Math.hypot(camX - d.centerX, camZ - d.centerZ) > CONTROLLER_CONSTANTS.DOOR_RAY_RANGE + 0.85) {
        continue;
      }

      if (!rayReady) {
        setCameraRay(camera, raycaster, CONTROLLER_CONSTANTS.DOOR_RAY_RANGE);
        rayReady = true;
      }

      this.rayHits.length = 0;
      raycaster.intersectObjects(d.interactMeshes, false, this.rayHits);
      if (this.rayHits.length > 0) return d;
    }
    return null;
  }

  public tryToggle(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    doors: SceneDoor[],
  ): boolean {
    const d = this.findCandidate(camera, raycaster, doors);
    if (!d) return false;

    d.isAnimating = true;
    d.animTime = 0;
    d.fromAngle = d.isOpen ? d.openAngle : 0;
    d.toAngle = d.isOpen ? 0 : d.openAngle;
    d.closedCollider.disabled = true;
    d.openCollider.disabled = true;
    d.pendingCollider = null;
    this.activeCandidate = null;
    this.isAnyAnimating = true;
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
      const eased = 1 - Math.pow(1 - u, 2.35);
      d.doorPivot.rotation.y = THREE.MathUtils.lerp(d.fromAngle, d.toAngle, eased);

      if (u >= 1) {
        d.isAnimating = false;
        d.isOpen = !d.isOpen;
        d.doorPivot.rotation.y = d.toAngle;

        const targetCol = d.isOpen ? d.openCollider : d.closedCollider;
        const otherCol = d.isOpen ? d.closedCollider : d.openCollider;
        otherCol.disabled = true;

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
      }
    }
  }
}
