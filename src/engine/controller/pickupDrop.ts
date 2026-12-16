import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import { circleIntersectsAABB, collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  ARENA_ITEM_BOUND,
  computeOrientedHalfHeight,
  DEFAULT_ITEM_HALF_HEIGHT,
  DEFAULT_ITEM_RADIUS,
  ITEM_GRAVITY,
  MAX_DROP_STALL_TIME,
  nearestBoxFaceTarget,
  probeItemCeilingY,
  probeItemSupportY,
  resolveItemHorizontal,
  stepGravityTip,
  THROW_SPEED,
} from './pickupPhysics';
import { isPickupReachable } from './pickupRecovery';
import { PlayerMotionState } from './state';

export interface ActiveDrop {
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

export function spawnItemDrop(
  item: PickupItem,
  state: PlayerMotionState,
  worldScene: THREE.Scene,
  colliders: ColliderBox[],
  nearbyScratch: ColliderBox[],
): ActiveDrop {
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
    nearbyScratch,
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

  const SWEEP_STEPS = 16;
  let clearX = state.posX;
  let clearZ = state.posZ;
  let clearSteps = 0;

  for (let step = 1; step <= SWEEP_STEPS; step++) {
    const frac = step / SWEEP_STEPS;
    const testX = state.posX + desiredOffX * frac;
    const testZ = state.posZ + desiredOffZ * frac;
    let blocked = false;
    for (let i = 0; i < nearbyScratch.length; i++) {
      const b = nearbyScratch[i];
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

  const unobstructed = clearSteps / SWEEP_STEPS >= 0.85;
  const throwScale = unobstructed ? 1 : 0.22;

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
    spinRoll: rollSign * spinRollMag,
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
    nearbyScratch,
  );

  const maxCeilingY = probeItemCeilingY(
    dropState.x,
    dropState.y + effHalfH,
    dropState.z,
    itemR * 0.78,
    nearbyScratch,
  );
  if (dropState.y + effHalfH > maxCeilingY) {
    dropState.y = maxCeilingY - effHalfH;
  }

  const minSupportY = probeItemSupportY(
    dropState.x,
    dropState.y - effHalfH,
    dropState.z,
    0.018,
    nearbyScratch,
  );
  if (dropState.y - effHalfH < minSupportY) {
    dropState.y = minSupportY + effHalfH;
  }

  item.isHeld = false;
  item.hitMesh.visible = true;
  item.mesh.matrixAutoUpdate = true;
  item.mesh.traverse((child) => {
    if ((child as THREE.Mesh).isMesh && child !== item.hitMesh && !child.userData.noShadow) {
      child.castShadow = true;
    }
  });
  item.mesh.position.set(dropState.x, dropState.y, dropState.z);
  item.mesh.rotation.order = 'YXZ';
  item.mesh.rotation.set(dropState.pitch, dropState.yaw, dropState.roll);
  worldScene.add(item.mesh);
  item.mesh.updateMatrixWorld(true);

  item.centerX = dropState.x;
  item.centerY = dropState.y;
  item.centerZ = dropState.z;
  return dropState;
}

export function stepWorldDrops(
  dt: number,
  activeDrops: ActiveDrop[],
  colliders: ColliderBox[],
  nearbyScratch: ColliderBox[],
  onRecover: (item: PickupItem) => void,
): void {
  if (activeDrops.length === 0 || dt <= 0) return;

  for (let i = activeDrops.length - 1; i >= 0; i--) {
    const d = activeDrops[i];
    d.age += dt;
    const travel = Math.hypot(d.vx, d.vz) * dt + Math.abs(d.vy) * dt;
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
    for (let s = 0; s < substeps; s++) {
      let effHalfH = computeOrientedHalfHeight(d.pitch, d.roll, d.halfW, d.halfH, d.halfD);
      const prevBottomY = d.y - effHalfH;
      const prevTopY = d.y + effHalfH;

      d.x += d.vx * subDt;
      d.z += d.vz * subDt;
      const wallRes = resolveItemHorizontal(d, d.y - effHalfH, d.y + effHalfH, d.radius, nearbyScratch);
      if (wallRes.hitWall) {
        const glanceTorque = (wallRes.nx * wallRes.preVz - wallRes.nz * wallRes.preVx) * 2.1;
        d.spinYaw = THREE.MathUtils.clamp(d.spinYaw * 0.5 + glanceTorque, -5.5, 5.5);
        d.spinPitch *= 0.48;
        d.spinRoll *= 0.48;
      }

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

      const supportY = probeItemSupportY(d.x, prevBottomY, d.z, 0.018, nearbyScratch);
      const contactTol = d.onGround ? 0.008 : 0;
      if (d.y - effHalfH <= supportY + contactTol) {
        d.y = supportY + effHalfH;
        d.vy = 0;
        if (!d.onGround) {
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
        const postWallRes = resolveItemHorizontal(d, d.y - effHalfH, d.y + effHalfH, d.radius, nearbyScratch);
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
