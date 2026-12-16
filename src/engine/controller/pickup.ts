import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { hasRayHit, RaySyncState } from './math';
import { ActiveDrop, spawnItemDrop, stepWorldDrops } from './pickupDrop';
import { findSceneRoot } from './pickupPhysics';
import {
  recoverPickupItem,
  SafeAnchor,
  updateSafeAnchor,
  verifyPickupItemAtRest,
} from './pickupRecovery';
import { HeldViewModelAnimator } from './pickupViewModel';
import { PlayerMotionState } from './state';

export class PickupHandler {
  public activeCandidate: PickupItem | null = null;
  public heldItem: PickupItem | null = null;
  public readonly heldPivot = new THREE.Group();
  public recoveryCount = 0;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly recoveryColliders: ColliderBox[] = [];
  private readonly activeDrops: ActiveDrop[] = [];
  private readonly viewModel = new HeldViewModelAnimator();
  private worldScene: THREE.Scene | null = null;
  private safeAnchor: SafeAnchor | null = null;
  private glowClock = 0;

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
    this.safeAnchor = updateSafeAnchor(this.safeAnchor, state, colliders, this.nearbyColliders);
  }

  private recoverItem(item: PickupItem, colliders: ColliderBox[]): void {
    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].item === item) {
        this.activeDrops.splice(i, 1);
      }
    }
    this.worldScene = recoverPickupItem(
      item,
      colliders,
      this.safeAnchor,
      this.worldScene,
      this.nearbyColliders,
      this.recoveryColliders,
    );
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

      if (!verifyPickupItemAtRest(item, colliders, this.nearbyColliders, this.recoveryColliders)) {
        this.recoverItem(item, colliders);
      }
    }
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

    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].item === item) {
        this.activeDrops.splice(i, 1);
      }
    }

    item.isHeld = true;
    item.hitMesh.visible = false;
    item.glow?.update(0, this.glowClock, true, false);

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
    this.viewModel.startRaise();
    return true;
  }

  public tryDrop(state: PlayerMotionState, colliders: ColliderBox[]): boolean {
    const item = this.heldItem;
    if (!item || !this.worldScene) return false;

    const dropState = spawnItemDrop(item, state, this.worldScene, colliders, this.nearbyColliders);
    this.heldItem = null;
    this.heldPivot.visible = false;
    this.activeCandidate = null;
    this.viewModel.resetSway();
    this.activeDrops.push(dropState);
    return true;
  }

  public updateWorldDrops(dt: number, colliders: ColliderBox[]): void {
    stepWorldDrops(dt, this.activeDrops, colliders, this.nearbyColliders, (item) =>
      this.recoverItem(item, colliders),
    );
  }

  public updateGlow(dt: number, pickups: PickupItem[], isConcealed: boolean): void {
    if (dt > 0) this.glowClock += dt;
    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      item.glow?.update(
        dt,
        this.glowClock,
        Boolean(item.isHeld),
        !isConcealed && this.activeCandidate === item,
      );
    }
  }

  public updateHeld(dt: number, state: PlayerMotionState, isConcealed: boolean): void {
    this.viewModel.update(this.heldPivot, this.heldItem !== null, dt, state, isConcealed);
  }
}
