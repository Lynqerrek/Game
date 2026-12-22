import type { SceneDoor } from '../types';

/**
 * Swings open closed doors ahead of the stalker enemy so she chases and patrols
 * seamlessly between rooms. Uses the exact same SceneDoor animation state driven
 * by DoorHandler.update().
 */
export function tryOpenDoorAhead(
  x: number,
  z: number,
  moveAngle: number,
  doors: readonly SceneDoor[],
  openRange: number,
  outPeek?: { x: number; z: number },
): boolean {
  if (doors.length === 0) return false;
  const maxDistSq = openRange * openRange;
  const fwdX = Math.sin(moveAngle);
  const fwdZ = Math.cos(moveAngle);

  let openedAny = false;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.isCabinetDoor || d.isOpen || d.isAnimating) continue;

    const dx = d.centerX - x;
    const dz = d.centerZ - z;
    const distSq = dx * dx + dz * dz;
    if (distSq > maxDistSq) continue;

    const dist = Math.sqrt(distSq);
    if (dist > 0.1) {
      const dot = (dx * fwdX + dz * fwdZ) / dist;
      // Generous approach angle so she opens doors even when rounding a doorframe corner
      if (dot < -0.1) continue;
    }

    // Swing away from the side the enemy is approaching from
    const relZ = (x - d.centerX) * d.fwdX + (z - d.centerZ) * d.fwdZ;
    d.openAngle = relZ >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    d.fromAngle = 0;
    d.toAngle = d.openAngle;
    d.isAnimating = true;
    d.isOpeningAnim = true;
    d.animTime = 0;
    d.closedCollider.disabled = true;
    d.openPosCollider.disabled = true;
    d.openNegCollider.disabled = true;
    d.pendingCollider = null;
    if (outPeek && !openedAny) {
      // Aim into the room interior on the side AWAY from the swinging door hinge
      const dirSign = relZ >= 0 ? -1 : 1;
      const pivotDx = d.centerX - d.doorPivot.position.x;
      const pivotDz = d.centerZ - d.doorPivot.position.z;
      const pLen = Math.sqrt(pivotDx * pivotDx + pivotDz * pivotDz) || 1;
      const awayHingeX = (pivotDx / pLen) * 0.55;
      const awayHingeZ = (pivotDz / pLen) * 0.55;
      outPeek.x = d.centerX + d.fwdX * dirSign * 2.1 + awayHingeX;
      outPeek.z = d.centerZ + d.fwdZ * dirSign * 2.1 + awayHingeZ;
    }
    openedAny = true;
  }

  return openedAny;
}

/**
 * Returns the nearest closed, non-animating door ahead within `openRange`
 * without opening it. Used by the AI to pause briefly before opening doors.
 */
export function findClosedDoorAhead(
  x: number,
  z: number,
  moveAngle: number,
  doors: readonly SceneDoor[],
  openRange: number,
): SceneDoor | null {
  if (doors.length === 0) return null;
  const maxDistSq = openRange * openRange;
  const fwdX = Math.sin(moveAngle);
  const fwdZ = Math.cos(moveAngle);

  let best: SceneDoor | null = null;
  let bestDistSq = maxDistSq;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.isCabinetDoor || d.isOpen || d.isAnimating) continue;

    const dx = d.centerX - x;
    const dz = d.centerZ - z;
    const distSq = dx * dx + dz * dz;
    if (distSq > bestDistSq) continue;

    const dist = Math.sqrt(distSq);
    if (dist > 0.1) {
      const dot = (dx * fwdX + dz * fwdZ) / dist;
      if (dot < -0.1) continue;
    }

    bestDistSq = distSq;
    best = d;
  }

  return best;
}

