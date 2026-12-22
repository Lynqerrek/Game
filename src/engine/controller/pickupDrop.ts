import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import { collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import type { ActiveDrop } from './pickupDropSpawn';
import {
  ARENA_ITEM_BOUND,
  computeOrientedHalfHeight,
  ITEM_GRAVITY,
  MAX_DROP_STALL_TIME,
  nearestBoxFaceTarget,
  probeItemCeilingY,
  probeItemSupportY,
  resolveItemHorizontal,
  stepGravityTip,
} from './pickupPhysics';
import { isPickupReachable } from './pickupRecovery';

export type { ActiveDrop } from './pickupDropSpawn';
export { spawnItemDrop } from './pickupDropSpawn';

export interface DropImpactEvent {
  x: number;
  y: number;
  z: number;
  speed: number;
  kind: 'surface' | 'wall';
  item?: PickupItem;
}

export function stepWorldDrops(
  dt: number,
  activeDrops: ActiveDrop[],
  colliders: ColliderBox[],
  nearbyScratch: ColliderBox[],
  onRecover: (item: PickupItem) => void,
  onImpact?: (event: DropImpactEvent) => void,
): void {
  if (activeDrops.length === 0 || dt <= 0) return;

  for (let i = activeDrops.length - 1; i >= 0; i--) {
    const d = activeDrops[i];
    d.age += dt;
    const travel = Math.sqrt(d.vx * d.vx + d.vz * d.vz) * dt + Math.abs(d.vy) * dt;
    const substeps = Math.max(1, Math.min(48, Math.ceil(travel / 0.025)));
    const subDt = dt / substeps;

    const broadHalf = Math.max(1.0, travel + 0.5);
    collectNearbyColliders(
      d.x - broadHalf,
      d.x + broadHalf,
      d.z - broadHalf,
      d.z + broadHalf,
      colliders,
      nearbyScratch,
    );

    let settled = false;
    let emittedSurfaceImpact = false;
    let emittedWallImpact = false;
    for (let s = 0; s < substeps; s++) {
      let effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);
      const prevBottomY = d.y - effHalfH;
      const prevTopY = d.y + effHalfH;

      d.x += d.vx * subDt;
      d.z += d.vz * subDt;
      const wallRes = resolveItemHorizontal(d, d.y - effHalfH, d.y + effHalfH, d.radius, nearbyScratch);
      if (wallRes.hitWall) {
        const wallNormalSpeed = Math.abs(wallRes.preVx * wallRes.nx + wallRes.preVz * wallRes.nz);
        if (onImpact && !emittedWallImpact && wallNormalSpeed >= 1.2) {
          emittedWallImpact = true;
          onImpact({ x: d.x, y: d.y, z: d.z, speed: wallNormalSpeed, kind: 'wall', item: d.item });
        }
        const glanceTorque = (wallRes.nx * wallRes.preVz - wallRes.nz * wallRes.preVx) * 2.1;
        d.spinYaw = THREE.MathUtils.clamp(d.spinYaw * 0.5 + glanceTorque, -5.5, 5.5);
        d.spinPitch *= 0.48;
        d.spinRoll *= 0.48;
      }

      let targetPitch = 0;
      let targetRoll = 0;
      const preVy = d.vy;
      if (!d.onGround) {
        d.vy = Math.max(CONTROLLER_CONSTANTS.TERMINAL_FALL_SPEED, d.vy - ITEM_GRAVITY * subDt);
        d.y += d.vy * subDt;

        if (d.vy > 0) {
          const ceilingY = probeItemCeilingY(d.x, prevTopY, d.z, d.radius * 0.78, nearbyScratch);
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
        const horizSpeed = Math.sqrt(d.vx * d.vx + d.vz * d.vz);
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

        const prevTargetPitch = nearestBoxFaceTarget(d.pitch, d.halfD, d.halfH);
        const prevTargetRoll = nearestBoxFaceTarget(d.roll, d.halfW, d.halfH);
        const nextP = stepGravityTip(d.pitch, d.spinPitch, prevTargetPitch, subDt);
        const nextR = stepGravityTip(d.roll, d.spinRoll, prevTargetRoll, subDt);
        d.pitch = nextP.angle;
        d.spinPitch = nextP.spin;
        d.roll = nextR.angle;
        d.spinRoll = nextR.spin;
        targetPitch = nextP.settled ? prevTargetPitch : nearestBoxFaceTarget(d.pitch, d.halfD, d.halfH);
        targetRoll = nextR.settled ? prevTargetRoll : nearestBoxFaceTarget(d.roll, d.halfW, d.halfH);
      }

      effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);

      const supportY = probeItemSupportY(d.x, prevBottomY, d.z, 0.018, nearbyScratch);
      const contactTol = d.onGround ? 0.008 : 0;
      if ((d.onGround || d.vy <= 0) && d.y - effHalfH <= supportY + contactTol) {
        const impactVy = Math.abs(d.vy || preVy);
        d.y = supportY + effHalfH;
        d.vy = 0;
        if (!d.onGround) {
          d.onGround = true;
          if (onImpact && !emittedSurfaceImpact && impactVy >= 0.85) {
            emittedSurfaceImpact = true;
            onImpact({ x: d.x, y: supportY, z: d.z, speed: impactVy, kind: 'surface', item: d.item });
          }
          const cornerTwist = (Math.sin(d.roll) * d.vz - Math.sin(d.pitch) * d.vx) * 2.2;
          const slideKeep = 0.44 + Math.random() * 0.12;
          d.vx *= slideKeep;
          d.vz *= slideKeep;
          d.spinYaw = THREE.MathUtils.clamp(d.spinYaw * 0.58 + cornerTwist, -5.5, 5.5);
          d.spinPitch *= 0.35;
          d.spinRoll *= 0.35;
        } else if (
          d.vx * d.vx + d.vz * d.vz < 0.000064 &&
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
      } else {
        d.onGround = false;
        const postWallRes = resolveItemHorizontal(d, d.y - effHalfH, d.y + effHalfH, d.radius, nearbyScratch);
        if (postWallRes.hitWall) {
          const wallNormalSpeed = Math.abs(postWallRes.preVx * postWallRes.nx + postWallRes.preVz * postWallRes.nz);
          if (onImpact && !emittedWallImpact && wallNormalSpeed >= 1.2) {
            emittedWallImpact = true;
            onImpact({ x: d.x, y: d.y, z: d.z, speed: wallNormalSpeed, kind: 'wall', item: d.item });
          }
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
      d.y > 7.5 ||
      d.age > MAX_DROP_STALL_TIME
    ) {
      activeDrops.splice(i, 1);
      onRecover(d.item);
      continue;
    }

    d.item.centerX = d.x;
    d.item.centerY = d.y;
    d.item.centerZ = d.z;
    d.item.mesh.position.set(d.x, d.y, d.z);
    d.item.mesh.rotation.set(d.pitch, d.yaw, d.roll);
    d.item.mesh.updateMatrixWorld(true);

    if (settled) {
      activeDrops.splice(i, 1);
      const effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);
      if (!isPickupReachable(d.x, d.y, d.z, effHalfH, d.radius, colliders, nearbyScratch)) {
        onRecover(d.item);
      }
    }
  }
}
