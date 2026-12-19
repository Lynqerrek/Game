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
): boolean {
  if (doors.length === 0) return false;
  const maxDistSq = openRange * openRange;
  const fwdX = Math.sin(moveAngle);
  const fwdZ = Math.cos(moveAngle);

  let openedAny = false;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.isOpen || d.isAnimating) continue;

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
    openedAny = true;
  }

  return openedAny;
}
