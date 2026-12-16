import * as THREE from 'three';
import { PickupItem } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { hasRayHit, RaySyncState } from './math';

export class PickupHandler {
  public activeCandidate: PickupItem | null = null;

  private readonly rayHits: THREE.Intersection[] = [];

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    pickups: PickupItem[],
    raySync?: RaySyncState,
  ): PickupItem | null {
    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;
    const maxCenterDist = CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE + 0.55;

    let closest: PickupItem | null = null;
    let closestDist = Infinity;

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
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
    // Test item placeholder: prompt + F/LMB detection only (no pickup yet).
    this.activeCandidate = item;
    return true;
  }
}
