import * as THREE from 'three';
import { ColliderBox, PickupItem } from '../types';
import { circleIntersectsAABB, collectNearbyColliders } from './collision';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  computeOrientedHalfHeight,
  DEFAULT_ITEM_HALF_HEIGHT,
  DEFAULT_ITEM_RADIUS,
  probeItemCeilingY,
  probeItemSupportY,
  resolveItemHorizontal,
  THROW_SPEED,
} from './pickupPhysics';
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
