import * as THREE from 'three';
import { ColliderBox, PickupItem, SceneDoor } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { hasRayHit, RaySyncState } from './math';
import { ActiveDrop, DropImpactEvent, spawnItemDrop, stepWorldDrops } from './pickupDrop';
import { raySegmentIntersectsAABB } from './pickupGeometry';
import {
  computeOrientedHalfHeight,
  DEFAULT_ITEM_HALF_HEIGHT,
  DEFAULT_ITEM_RADIUS,
  findSceneRoot,
  nearestBoxFaceTarget,
} from './pickupPhysics';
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
  private readonly occluderHits: THREE.Intersection[] = [];
  private readonly nearbyColliders: ColliderBox[] = [];
  private readonly recoveryColliders: ColliderBox[] = [];
  private readonly activeDrops: ActiveDrop[] = [];
  private readonly pendingImpacts: DropImpactEvent[] = [];
  private readonly playerDroppedItems = new Set<PickupItem>();
  private readonly droppedListScratch: PickupItem[] = [];
  private readonly viewModel = new HeldViewModelAnimator();
  private readonly verifiedRest = new WeakMap<
    PickupItem,
    { x: number; y: number; z: number; rx: number; rz: number; rev: number; age: number }
  >();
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
    this.pendingImpacts.length = 0;
    this.playerDroppedItems.clear();
    this.droppedListScratch.length = 0;
    this.safeAnchor = null;
    this.recoveryCount = 0;
  }

  public hasActiveDrops(): boolean {
    return this.activeDrops.length > 0;
  }

  public isItemDropping(item: PickupItem): boolean {
    for (let i = 0; i < this.activeDrops.length; i++) {
      if (this.activeDrops[i].item === item) return true;
    }
    return false;
  }

  public getDroppedItems(): readonly PickupItem[] {
    this.droppedListScratch.length = 0;
    this.playerDroppedItems.forEach((item) => {
      if (!item.isHeld && !item.consumed) {
        this.droppedListScratch.push(item);
      }
    });
    return this.droppedListScratch;
  }

  public markItemRelocated(item: PickupItem): void {
    this.verifiedRest.delete(item);
  }

  public forEachActiveDrop(cb: (drop: ActiveDrop) => void): void {
    for (let i = 0; i < this.activeDrops.length; i++) {
      cb(this.activeDrops[i]);
    }
  }

  public immobilizeItemInTrap(
    item: PickupItem,
    trapX: number,
    trapY: number,
    trapZ: number,
  ): void {
    if (item.isHeld) return;
    let yaw = item.mesh.rotation.y;
    let pitch = item.mesh.rotation.x;
    let roll = item.mesh.rotation.z;
    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].item === item) {
        const d = this.activeDrops[i];
        yaw = d.yaw;
        pitch = d.pitch;
        roll = d.roll;
        this.activeDrops.splice(i, 1);
      }
    }

    const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
    const halfW = item.halfWidth ?? itemR * 0.85;
    const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;
    const halfD = item.halfDepth ?? itemR * 0.55;
    // Settle flat onto the depressed trap pan within verifyPickupItemAtRest tolerance (<= 0.035m).
    const flatPitch = nearestBoxFaceTarget(pitch, halfD, halfH);
    const flatRoll = nearestBoxFaceTarget(roll, halfW, halfH);
    const effHalfH = computeOrientedHalfHeight(flatPitch, flatRoll, halfW, halfH, halfD);
    const pinnedY = trapY + 0.024 + effHalfH;

    item.isHeld = false;
    item.hitMesh.visible = true;
    item.mesh.matrixAutoUpdate = true;
    item.mesh.position.set(trapX, pinnedY, trapZ);
    item.mesh.rotation.order = 'YXZ';
    item.mesh.rotation.set(flatPitch, yaw, flatRoll);
    item.mesh.updateMatrixWorld(true);
    item.centerX = trapX;
    item.centerY = pinnedY;
    item.centerZ = trapZ;
    this.verifiedRest.delete(item);
  }

  public applyItemImpulse(
    item: PickupItem,
    dirX: number,
    dirY: number,
    dirZ: number,
    speed: number,
  ): void {
    if (item.isHeld || item.consumed || !Number.isFinite(speed) || speed <= 0) return;

    const dirLen = Math.hypot(dirX, dirY, dirZ);
    if (!Number.isFinite(dirLen) || dirLen < 1e-6) return;
    const nx = dirX / dirLen;
    const ny = dirY / dirLen;
    const nz = dirZ / dirLen;

    const sceneRoot = findSceneRoot(item.mesh);
    if (sceneRoot) this.worldScene = sceneRoot;

    const itemR = item.radius ?? DEFAULT_ITEM_RADIUS;
    const halfW = item.halfWidth ?? itemR * 0.85;
    const halfH = item.halfHeight ?? DEFAULT_ITEM_HALF_HEIGHT;
    const halfD = item.halfDepth ?? itemR * 0.55;

    // Pop slightly upward so shooting an item resting on a floor/table launches it cleanly
    const horizBoost = 1.0;
    const ivx = nx * speed * horizBoost;
    const ivz = nz * speed * horizBoost;
    const ivy = Math.max(ny * speed, 0) * 0.85 + 2.1 + Math.min(speed, 10) * 0.14;

    const spinScale = Math.min(1.8, Math.max(0.7, speed / 6.0));
    const spinSignYaw = Math.random() < 0.5 ? 1 : -1;
    const spinPitchKick = (-nz * 5.2 + (Math.random() - 0.5) * 3.0) * spinScale;
    const spinRollKick = (nx * 5.2 + (Math.random() - 0.5) * 3.0) * spinScale;
    const spinYawKick = spinSignYaw * (4.5 + Math.random() * 5.0) * spinScale;

    let existing: ActiveDrop | null = null;
    for (let i = 0; i < this.activeDrops.length; i++) {
      if (this.activeDrops[i].item === item) {
        existing = this.activeDrops[i];
        break;
      }
    }

    if (existing) {
      existing.vx = THREE.MathUtils.clamp(existing.vx + ivx, -14, 14);
      existing.vy = THREE.MathUtils.clamp(Math.max(existing.vy, 0) + ivy, -12, 11);
      existing.vz = THREE.MathUtils.clamp(existing.vz + ivz, -14, 14);
      existing.spinPitch = THREE.MathUtils.clamp(existing.spinPitch + spinPitchKick, -14, 14);
      existing.spinYaw = THREE.MathUtils.clamp(existing.spinYaw + spinYawKick, -14, 14);
      existing.spinRoll = THREE.MathUtils.clamp(existing.spinRoll + spinRollKick, -14, 14);
      existing.onGround = false;
      existing.age = 0;
      this.verifiedRest.delete(item);
      return;
    }

    item.isHeld = false;
    item.hitMesh.visible = true;
    item.mesh.matrixAutoUpdate = true;
    item.mesh.rotation.order = 'YXZ';

    const dropState: ActiveDrop = {
      item,
      x: item.centerX,
      y: item.centerY + 0.02,
      z: item.centerZ,
      vx: THREE.MathUtils.clamp(ivx, -14, 14),
      vy: THREE.MathUtils.clamp(ivy, -12, 11),
      vz: THREE.MathUtils.clamp(ivz, -14, 14),
      yaw: item.mesh.rotation.y,
      pitch: item.mesh.rotation.x,
      roll: item.mesh.rotation.z,
      spinPitch: THREE.MathUtils.clamp(spinPitchKick, -14, 14),
      spinYaw: THREE.MathUtils.clamp(spinYawKick, -14, 14),
      spinRoll: THREE.MathUtils.clamp(spinRollKick, -14, 14),
      halfW,
      halfH,
      halfD,
      radius: itemR,
      onGround: false,
      age: 0,
    };

    item.centerY = dropState.y;
    item.mesh.position.set(dropState.x, dropState.y, dropState.z);
    item.mesh.updateMatrixWorld(true);
    this.activeDrops.push(dropState);
    this.verifiedRest.delete(item);
  }

  public drainImpactEvents(out: DropImpactEvent[]): number {
    const count = this.pendingImpacts.length;
    if (count === 0) return 0;
    for (let i = 0; i < count; i++) {
      out.push(this.pendingImpacts[i]);
    }
    this.pendingImpacts.length = 0;
    return count;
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
    this.verifiedRest.delete(item);
    this.recoveryCount++;
  }

  public verifyRestingPickups(
    pickups: PickupItem[],
    colliders: ColliderBox[],
    dt = 0,
    worldRevision = 0,
  ): void {
    const RECHECK_INTERVAL = 0.25;
    const dropCount = this.activeDrops.length;
    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld || item.consumed) {
        this.verifiedRest.delete(item);
        continue;
      }

      if (dropCount > 0) {
        let isDropping = false;
        for (let j = 0; j < dropCount; j++) {
          if (this.activeDrops[j].item === item) {
            isDropping = true;
            break;
          }
        }
        if (isDropping) {
          this.verifiedRest.delete(item);
          continue;
        }
      }

      const rx = item.mesh.rotation.x;
      const rz = item.mesh.rotation.z;
      const cached = this.verifiedRest.get(item);
      if (
        cached &&
        cached.rev === worldRevision &&
        cached.x === item.centerX &&
        cached.y === item.centerY &&
        cached.z === item.centerZ &&
        cached.rx === rx &&
        cached.rz === rz &&
        cached.age + dt < RECHECK_INTERVAL
      ) {
        cached.age += dt;
        continue;
      }

      if (!verifyPickupItemAtRest(item, colliders, this.nearbyColliders, this.recoveryColliders)) {
        this.recoverItem(item, colliders);
      } else if (cached) {
        cached.x = item.centerX;
        cached.y = item.centerY;
        cached.z = item.centerZ;
        cached.rx = rx;
        cached.rz = rz;
        cached.rev = worldRevision;
        cached.age = 0;
      } else {
        this.verifiedRest.set(item, {
          x: item.centerX,
          y: item.centerY,
          z: item.centerZ,
          rx,
          rz,
          rev: worldRevision,
          age: 0,
        });
      }
    }
  }

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    pickups: PickupItem[],
    raySync?: RaySyncState,
    colliders?: ColliderBox[],
    doors?: SceneDoor[],
  ): PickupItem | null {
    const heldKind = this.heldItem?.kind;
    const canReloadAmmoWhileHoldingShotgun =
      heldKind === 'shotgun' &&
      (this.heldItem?.usesRemaining ?? 0) < (this.heldItem?.maxUses ?? 2);
    const canLoadHeldShellIntoShotgun = heldKind === 'shotgun_ammo';
    if (
      (this.heldItem && !canReloadAmmoWhileHoldingShotgun && !canLoadHeldShellIntoShotgun) ||
      pickups.length === 0
    ) {
      return null;
    }

    if (!raySync?.ready) {
      camera.updateMatrixWorld();
    }
    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;
    const maxCenterDist = CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE + 0.55;
    const maxCenterDistSq = maxCenterDist * maxCenterDist;

    // Extract camera forward from matrixWorld elements (column 2 negated) for facing cull
    const ce = camera.matrixWorld.elements;
    const fwdX = -ce[8];
    const fwdY = -ce[9];
    const fwdZ = -ce[10];

    let closest: PickupItem | null = null;
    let closestDist = Infinity;

    // Track nearest visible door panel along the view ray so closed or swinging doors
    // strictly block picking up items behind them even when the door collider is momentarily off.
    let nearestDoorDist = Infinity;
    if (doors && doors.length > 0) {
      for (let d = 0; d < doors.length; d++) {
        const door = doors[d];
        const ddx = door.centerX - camX;
        const ddz = door.centerZ - camZ;
        if (ddx * ddx + ddz * ddz > (CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE + 1.5) ** 2) continue;
        if (
          hasRayHit(
            camera,
            raycaster,
            CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE,
            door.interactMeshes,
            this.occluderHits,
            raySync,
          )
        ) {
          const doorHitDist = this.occluderHits[0].distance;
          if (doorHitDist < nearestDoorDist) {
            nearestDoorDist = doorHitDist;
          }
        }
      }
    }

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld || item.consumed) continue;
      if (canReloadAmmoWhileHoldingShotgun && item.kind !== 'shotgun_ammo') continue;
      if (
        canLoadHeldShellIntoShotgun &&
        (item.kind !== 'shotgun' || (item.usesRemaining ?? 0) >= (item.maxUses ?? 2))
      ) {
        continue;
      }

      const dx = item.centerX - camX;
      const dy = item.centerY - camY;
      const dz = item.centerZ - camZ;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxCenterDistSq) continue;

      // Skip items strictly behind camera plane (allow generous -0.55 margin for hit box radius)
      if (dx * fwdX + dy * fwdY + dz * fwdZ < -0.55) continue;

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
        if (hitDist >= closestDist) continue;
        // Block pickup if a closed/animating door leaf is closer along the ray
        if (nearestDoorDist < hitDist - 0.01) continue;
        // Block pickup if any solid wall or closed door collider separates the camera from the item center
        // (skip invisible player-only barriers like the bed rail and item-only hiding shells)
        if (colliders) {
          let blocked = false;
          for (let c = 0; c < colliders.length; c++) {
            const box = colliders[c];
            if (box.disabled || box.collisionMask === 'player' || box.collisionMask === 'item') {
              continue;
            }
            if (
              raySegmentIntersectsAABB(
                camX,
                camY,
                camZ,
                item.centerX,
                item.centerY,
                item.centerZ,
                box,
              )
            ) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
        }
        closestDist = hitDist;
        closest = item;
      }
    }

    return closest;
  }

  public tryInteract(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    pickups: PickupItem[],
    colliders?: ColliderBox[],
    doors?: SceneDoor[],
  ): boolean {
    const item = this.findCandidate(camera, raycaster, pickups, undefined, colliders, doors);
    if (!item) return false;

    const sceneRoot = findSceneRoot(item.mesh);
    if (sceneRoot) this.worldScene = sceneRoot;

    // Reload directly when holding the shotgun and picking up a laying shell
    if (this.heldItem?.kind === 'shotgun' && item.kind === 'shotgun_ammo') {
      const cur = this.heldItem.usesRemaining ?? 0;
      const max = this.heldItem.maxUses ?? 2;
      if (cur >= max) return false;
      this.heldItem.usesRemaining = cur + 1;
      for (let i = this.activeDrops.length - 1; i >= 0; i--) {
        if (this.activeDrops[i].item === item) {
          this.activeDrops.splice(i, 1);
        }
      }
      item.consumed = true;
      item.isHeld = false;
      item.mesh.visible = false;
      item.hitMesh.visible = false;
      item.glow?.update(0, this.glowClock, true, false);
      this.activeCandidate = null;
      this.viewModel.triggerReload();
      return true;
    }

    // Or load a held shell straight into a shotgun resting in the world
    if (this.heldItem?.kind === 'shotgun_ammo' && item.kind === 'shotgun') {
      const cur = item.usesRemaining ?? 0;
      const max = item.maxUses ?? 2;
      if (cur >= max) return false;
      item.usesRemaining = cur + 1;
      const shell = this.heldItem;
      shell.consumed = true;
      shell.isHeld = false;
      shell.mesh.visible = false;
      shell.hitMesh.visible = false;
      shell.glow?.update(0, this.glowClock, true, false);
      shell.mesh.removeFromParent();
      this.heldItem = null;
      this.heldPivot.visible = false;
      this.activeCandidate = null;
      this.viewModel.resetSway();
      return true;
    }

    for (let i = this.activeDrops.length - 1; i >= 0; i--) {
      if (this.activeDrops[i].item === item) {
        this.activeDrops.splice(i, 1);
      }
    }

    item.isHeld = true;
    this.playerDroppedItems.delete(item);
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
    this.playerDroppedItems.add(item);
    return true;
  }

  public updateWorldDrops(dt: number, colliders: ColliderBox[]): void {
    stepWorldDrops(
      dt,
      this.activeDrops,
      colliders,
      this.nearbyColliders,
      (item) => this.recoverItem(item, colliders),
      (event) => {
        if (this.pendingImpacts.length < 16) {
          this.pendingImpacts.push(event);
        }
      },
    );
  }

  public updateGlow(dt: number, pickups: PickupItem[], isConcealed: boolean): void {
    if (dt > 0) this.glowClock += dt;
    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      item.glow?.update(
        dt,
        this.glowClock,
        Boolean(item.isHeld || item.consumed),
        !isConcealed && !item.consumed && this.activeCandidate === item,
      );
    }
  }

  public triggerUseRecoil(): void {
    this.viewModel.triggerRecoil();
  }

  public triggerShotgunKick(): void {
    this.viewModel.triggerShotgunKick();
  }

  public setUseSpraying(active: boolean): void {
    this.viewModel.setSpraying(active);
  }

  public updateHeld(dt: number, state: PlayerMotionState, isConcealed: boolean): void {
    this.viewModel.update(
      this.heldPivot,
      this.heldItem !== null,
      dt,
      state,
      isConcealed,
      this.heldItem?.kind === 'shotgun',
    );
  }
}
