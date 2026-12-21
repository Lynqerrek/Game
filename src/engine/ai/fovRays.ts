import type { ColliderBox, SceneDoor } from '../types';
import { collectVisionBlockersInBox } from './vision';

const TWO_PI = Math.PI * 2;
const RAY_COUNT = 129;
const RAY_SEGMENTS = 128;
const SECTOR_COUNT = 8;

function wrapAngleDiff(angle: number, ref: number): number {
  let d = angle - ref;
  while (d > Math.PI) d -= TWO_PI;
  while (d < -Math.PI) d += TWO_PI;
  return d;
}

/**
 * Zero-allocation 2D sector FOV raycaster with:
 * - Pose/state caching (zero raycasts when stationary)
 * - Contiguous Float32Array blocker slabs relative to eye origin
 * - 8-sector angular bucketing so each ray tests only overlapping blockers (3-6x fewer tests)
 */
export class EnemyFovRaycaster {
  public readonly rayDists = new Float32Array(RAY_COUNT);

  private blockerCap = 128;
  private blockerMinX = new Float32Array(128);
  private blockerMaxX = new Float32Array(128);
  private blockerMinZ = new Float32Array(128);
  private blockerMaxZ = new Float32Array(128);

  private readonly sectorCounts = new Int32Array(SECTOR_COUNT);
  private sectorData = new Int32Array(SECTOR_COUNT * 128);
  private sectorStride = 128;

  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastZ = Number.NaN;
  private lastYaw = Number.NaN;
  private lastPitch = Number.NaN;
  private lastStateHash = -1;

  public reset(sightRangeStand: number): void {
    this.rayDists.fill(sightRangeStand);
    this.invalidate();
  }

  public invalidate(): void {
    this.lastX = Number.NaN;
    this.lastY = Number.NaN;
    this.lastZ = Number.NaN;
    this.lastYaw = Number.NaN;
    this.lastPitch = Number.NaN;
    this.lastStateHash = -1;
  }

  public computeStateHash(dynamicHash: number, doors: readonly SceneDoor[]): number {
    let hash = dynamicHash;
    for (let i = 0; i < doors.length; i++) {
      hash = (hash * 31 + (doors[i].closedCollider.disabled ? 1 : 0)) | 0;
    }
    return hash;
  }

  private ensureBlockerCapacity(needed: number): void {
    if (needed <= this.blockerCap) return;
    let cap = this.blockerCap;
    while (cap < needed) cap *= 2;
    this.blockerCap = cap;
    this.blockerMinX = new Float32Array(cap);
    this.blockerMaxX = new Float32Array(cap);
    this.blockerMinZ = new Float32Array(cap);
    this.blockerMaxZ = new Float32Array(cap);
  }

  private ensureSectorStride(needed: number): Int32Array<ArrayBuffer> {
    if (needed <= this.sectorStride) return this.sectorData;
    const nextStride = Math.max(needed, this.sectorStride * 2);
    const grown = new Int32Array(SECTOR_COUNT * nextStride);
    this.sectorData = grown;
    this.sectorStride = nextStride;
    return grown;
  }

  /**
   * Updates `rayDists` if position, gaze, pitch, or dynamic obstacle hash changed.
   * Returns `true` if `mesh.setFovRays(rayDists)` should be called.
   */
  public update(
    x: number,
    y: number,
    z: number,
    gazeYaw: number,
    gazePitch: number,
    sightRange: number,
    eyeHeight: number,
    halfFov: number,
    stateHash: number,
    colliders: ColliderBox[],
    losScratch: ColliderBox[],
  ): boolean {
    const unchanged =
      stateHash === this.lastStateHash &&
      Math.abs(x - this.lastX) < 1e-4 &&
      Math.abs(y - this.lastY) < 1e-4 &&
      Math.abs(z - this.lastZ) < 1e-4 &&
      Math.abs(gazeYaw - this.lastYaw) < 1e-4;
    if (unchanged) {
      if (Math.abs(gazePitch - this.lastPitch) > 1e-4) {
        this.lastPitch = gazePitch;
        return true;
      }
      return false;
    }

    this.lastX = x;
    this.lastY = y;
    this.lastZ = z;
    this.lastYaw = gazeYaw;
    this.lastPitch = gazePitch;
    this.lastStateHash = stateHash;

    const eyeY = y + eyeHeight;
    const startAng = gazeYaw - halfFov;
    const endAng = gazeYaw + halfFov;
    const angSpan = endAng - startAng;

    const sStart = Math.sin(startAng);
    const cStart = Math.cos(startAng);
    const sEnd = Math.sin(endAng);
    const cEnd = Math.cos(endAng);
    let minX = x;
    let maxX = x;
    let minZ = z;
    let maxZ = z;
    const lx = x + sStart * sightRange;
    const lz = z + cStart * sightRange;
    const rx = x + sEnd * sightRange;
    const rz = z + cEnd * sightRange;
    if (lx < minX) minX = lx;
    if (lx > maxX) maxX = lx;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (lz < minZ) minZ = lz;
    if (lz > maxZ) maxZ = lz;
    if (rz < minZ) minZ = rz;
    if (rz > maxZ) maxZ = rz;

    const checkCardinal = (cardinal: number, sx: number, cz: number): void => {
      let d = (cardinal - startAng) % TWO_PI;
      if (d < 0) d += TWO_PI;
      if (d <= angSpan) {
        const px = x + sx * sightRange;
        const pz = z + cz * sightRange;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
    };
    checkCardinal(0, 0, 1);
    checkCardinal(Math.PI * 0.5, 1, 0);
    checkCardinal(Math.PI, 0, -1);
    checkCardinal(-Math.PI * 0.5, -1, 0);

    collectVisionBlockersInBox(
      minX,
      maxX,
      eyeY - 0.01,
      eyeY + 0.01,
      minZ,
      maxZ,
      colliders,
      losScratch,
    );

    const srcLen = losScratch.length;
    this.ensureBlockerCapacity(srcLen);
    const bMinX = this.blockerMinX;
    const bMaxX = this.blockerMaxX;
    const bMinZ = this.blockerMinZ;
    const bMaxZ = this.blockerMaxZ;
    const sightRangeSq = sightRange * sightRange;
    let blockerCount = 0;

    for (let j = 0; j < srcLen; j++) {
      const b = losScratch[j];
      if (eyeY < b.minY || eyeY > b.maxY) continue;
      const cx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
      const cz = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
      if (cx * cx + cz * cz > sightRangeSq) continue;
      bMinX[blockerCount] = b.minX - x;
      bMaxX[blockerCount] = b.maxX - x;
      bMinZ[blockerCount] = b.minZ - z;
      bMaxZ[blockerCount] = b.maxZ - z;
      blockerCount++;
    }

    if (blockerCount === 0) {
      this.rayDists.fill(sightRange);
      return true;
    }

    // Bucket each blocker into only the angular FOV sectors its 4 corners can span
    const useSectors = blockerCount >= 3 && angSpan > 0.05 && angSpan < TWO_PI - 0.05;
    const secCounts = this.sectorCounts;
    let secData = this.sectorData;
    let secStride = this.sectorStride;
    const invSectorSpan = SECTOR_COUNT / angSpan;

    if (useSectors) {
      secCounts.fill(0);
      secData = this.ensureSectorStride(blockerCount);
      secStride = this.sectorStride;

      for (let j = 0; j < blockerCount; j++) {
        const bx0 = bMinX[j];
        const bx1 = bMaxX[j];
        const bz0 = bMinZ[j];
        const bz1 = bMaxZ[j];

        // If origin lies inside or extremely close to the AABB, conservatively put in all sectors
        if (bx0 <= 0.05 && bx1 >= -0.05 && bz0 <= 0.05 && bz1 >= -0.05) {
          for (let s = 0; s < SECTOR_COUNT; s++) {
            secData[s * secStride + secCounts[s]++] = j;
          }
          continue;
        }

        const a0 = wrapAngleDiff(Math.atan2(bx0, bz0), gazeYaw);
        const a1 = wrapAngleDiff(Math.atan2(bx1, bz0), gazeYaw);
        const a2 = wrapAngleDiff(Math.atan2(bx0, bz1), gazeYaw);
        const a3 = wrapAngleDiff(Math.atan2(bx1, bz1), gazeYaw);
        let minA = a0;
        let maxA = a0;
        if (a1 < minA) minA = a1;
        if (a1 > maxA) maxA = a1;
        if (a2 < minA) minA = a2;
        if (a2 > maxA) maxA = a2;
        if (a3 < minA) minA = a3;
        if (a3 > maxA) maxA = a3;

        // If box straddles the rear ±π seam relative to gazeYaw, put in all sectors safely
        if (maxA - minA > Math.PI) {
          for (let s = 0; s < SECTOR_COUNT; s++) {
            secData[s * secStride + secCounts[s]++] = j;
          }
          continue;
        }

        // Expand slightly so edge rays never miss a grazing corner
        const s0 = Math.max(0, Math.floor((minA + halfFov - 0.02) * invSectorSpan));
        const s1 = Math.min(SECTOR_COUNT - 1, Math.floor((maxA + halfFov + 0.02) * invSectorSpan));
        for (let s = s0; s <= s1; s++) {
          secData[s * secStride + secCounts[s]++] = j;
        }
      }
    }

    const dAng = angSpan / RAY_SEGMENTS;
    const cosD = Math.cos(dAng);
    const sinD = Math.sin(dAng);
    let dirX = sStart;
    let dirZ = cStart;
    const rayDists = this.rayDists;

    for (let i = 0; i < RAY_COUNT; i++) {
      const invX = Math.abs(dirX) > 1e-8 ? 1 / dirX : 1e12;
      const invZ = Math.abs(dirZ) > 1e-8 ? 1 / dirZ : 1e12;
      let best = sightRange;

      if (useSectors) {
        const s = Math.min(SECTOR_COUNT - 1, (i * SECTOR_COUNT) / RAY_SEGMENTS | 0);
        const sOff = s * secStride;
        const cnt = secCounts[s];
        for (let k = 0; k < cnt; k++) {
          const j = secData[sOff + k];
          const bx0 = bMinX[j];
          const bx1 = bMaxX[j];
          const bz0 = bMinZ[j];
          const bz1 = bMaxZ[j];
          if (
            (dirX >= 0 && bx1 < 0) ||
            (dirX <= 0 && bx0 > 0) ||
            (dirZ >= 0 && bz1 < 0) ||
            (dirZ <= 0 && bz0 > 0) ||
            bx0 > best ||
            bx1 < -best ||
            bz0 > best ||
            bz1 < -best
          ) {
            continue;
          }
          let tx1 = bx0 * invX;
          let tx2 = bx1 * invX;
          if (tx1 > tx2) {
            const tmp = tx1;
            tx1 = tx2;
            tx2 = tmp;
          }
          let tz1 = bz0 * invZ;
          let tz2 = bz1 * invZ;
          if (tz1 > tz2) {
            const tmp = tz1;
            tz1 = tz2;
            tz2 = tmp;
          }
          const tEnter = tx1 > tz1 ? tx1 : tz1;
          const tExit = tx2 < tz2 ? tx2 : tz2;
          if (tExit >= 0 && tEnter <= tExit && tEnter >= 0 && tEnter < best) {
            best = tEnter;
          }
        }
      } else {
        for (let j = 0; j < blockerCount; j++) {
          const bx0 = bMinX[j];
          const bx1 = bMaxX[j];
          const bz0 = bMinZ[j];
          const bz1 = bMaxZ[j];
          if (
            (dirX >= 0 && bx1 < 0) ||
            (dirX <= 0 && bx0 > 0) ||
            (dirZ >= 0 && bz1 < 0) ||
            (dirZ <= 0 && bz0 > 0) ||
            bx0 > best ||
            bx1 < -best ||
            bz0 > best ||
            bz1 < -best
          ) {
            continue;
          }
          let tx1 = bx0 * invX;
          let tx2 = bx1 * invX;
          if (tx1 > tx2) {
            const tmp = tx1;
            tx1 = tx2;
            tx2 = tmp;
          }
          let tz1 = bz0 * invZ;
          let tz2 = bz1 * invZ;
          if (tz1 > tz2) {
            const tmp = tz1;
            tz1 = tz2;
            tz2 = tmp;
          }
          const tEnter = tx1 > tz1 ? tx1 : tz1;
          const tExit = tx2 < tz2 ? tx2 : tz2;
          if (tExit >= 0 && tEnter <= tExit && tEnter >= 0 && tEnter < best) {
            best = tEnter;
          }
        }
      }

      rayDists[i] = best;
      const nextX = dirX * cosD + dirZ * sinD;
      dirZ = dirZ * cosD - dirX * sinD;
      dirX = nextX;
    }
    return true;
  }
}
