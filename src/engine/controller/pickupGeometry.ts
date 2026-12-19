import * as THREE from 'three';
import { ColliderBox } from '../types';

export const PICKUP_RAISE_DURATION = 0.28;
export const DEFAULT_ITEM_HALF_HEIGHT = 0.04;
export const DEFAULT_ITEM_RADIUS = 0.135;
export const THROW_SPEED = 3.25;
export const ITEM_GRAVITY = 24.0;
export const ARENA_ITEM_BOUND = 14.55;
export const ARENA_WALK_BOUND = 14.43;
export const MAX_DROP_STALL_TIME = 3.5;

export function wrapAngleDelta(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

export function nearestBoxFaceTarget(angle: number, halfExtent: number, halfH: number): number {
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

export function stepGravityTip(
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

export function computeOrientedHalfHeight(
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

export function findSceneRoot(obj: THREE.Object3D): THREE.Scene | null {
  let cur: THREE.Object3D | null = obj;
  while (cur?.parent) cur = cur.parent;
  return cur && (cur as THREE.Scene).isScene ? (cur as THREE.Scene) : null;
}

function clipRaySlab(
  origin: number,
  delta: number,
  minVal: number,
  maxVal: number,
  range: [number, number],
): boolean {
  if (Math.abs(delta) < 1e-8) {
    return origin >= minVal && origin <= maxVal;
  }
  const inv = 1 / delta;
  let t1 = (minVal - origin) * inv;
  let t2 = (maxVal - origin) * inv;
  if (t1 > t2) {
    const tmp = t1;
    t1 = t2;
    t2 = tmp;
  }
  if (t1 > range[0]) range[0] = t1;
  if (t2 < range[1]) range[1] = t2;
  return range[0] <= range[1];
}

const _rayRange: [number, number] = [0, 1];

export function raySegmentIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
  b: ColliderBox,
): boolean {
  _rayRange[0] = 0;
  _rayRange[1] = 1;
  return (
    clipRaySlab(ox, tx - ox, b.minX, b.maxX, _rayRange) &&
    clipRaySlab(oy, ty - oy, b.minY, b.maxY, _rayRange) &&
    clipRaySlab(oz, tz - oz, b.minZ, b.maxZ, _rayRange)
  );
}

export function hasClearLineOfSight(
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
