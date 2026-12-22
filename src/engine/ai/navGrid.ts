import { collectNearbyColliders } from '../controller/collision';
import { isCircleBlockedForEnemy, isSegmentClearForEnemy } from './collision';
import { clamp } from './math';
import type { ColliderBox, SceneDoor } from '../types';
import type { EnemyAIConfig, Vec2 } from './types';

const SQRT2 = Math.SQRT2;
const DIRS_X = [1, -1, 0, 0, 1, 1, -1, -1];
const DIRS_Z = [0, 0, 1, -1, 1, -1, 1, -1];
const DIRS_COST = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];
const STEP_EDGE_TOLERANCE = 0.36;
const ELEVATED_SLAB_MIN_Y = 1.8;

/**
 * Fast, pre-allocated 2-layer height-aware A* navigation grid with:
 * - Precomputed elevation-aware wall/ledge clearance distance field so paths naturally
 *   run down the center of doorways, corridors, and staircases (zero wall scraping or
 *   stair-edge snagging).
 * - Binary min-heap A* with gentle tie-breaking heuristic for fast expansions.
 * - Slope-aware fast-path and string-pulling smoothing so straight 14-step staircases
 *   collapse to crisp center-aligned lines instead of dozens of zig-zag cell waypoints.
 * - Doorway portal carving for registered SceneDoor objects.
 * - Solid `collisionMask === 'item'` hiding-spot shells treated as impassable.
 */
export class EnemyNavGrid {
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly minX: number;
  private readonly maxX: number;
  private readonly minZ: number;
  private readonly maxZ: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly layerSize: number;
  private readonly total: number;
  private readonly config: EnemyAIConfig;
  private readonly colliders: ColliderBox[];
  private readonly doors: readonly SceneDoor[];
  private readonly doorColliders: ReadonlySet<ColliderBox>;
  private readonly queryBuffer: ColliderBox[] = [];

  private readonly walkable: Uint8Array;
  private readonly surfaceY: Float32Array;
  private readonly clearance: Uint8Array;
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private readonly openHeap: Int32Array;
  private readonly heapPos: Int32Array;
  private readonly cellC: Uint16Array;
  private readonly cellR: Uint16Array;
  private searchId = 1;
  private heapSize = 0;

  private rawIndices = new Int32Array(256);
  private rawCellX = new Float64Array(256);
  private rawCellZ = new Float64Array(256);
  private rawCellY = new Float64Array(256);
  private readonly nonDoorColliders: ColliderBox[] = [];
  private nonDoorCacheLen = -1;
  private hasElevatedLayer = false;
  private lastDoorHash = -1;
  private cachedTickHash = -1;
  private inTick = false;
  public bakeVersion = 0;
  private baked = false;

  constructor(
    colliders: ColliderBox[],
    config: EnemyAIConfig,
    doorColliders?: ReadonlySet<ColliderBox>,
    doors?: readonly SceneDoor[],
  ) {
    this.colliders = colliders;
    this.config = config;
    this.doors = doors ?? [];
    this.doorColliders = doorColliders ?? new Set();

    this.cellSize = Math.max(0.2, config.navCellSize);
    this.invCellSize = 1 / this.cellSize;
    this.minX = config.arenaMin - 0.5;
    this.maxX = config.arenaMax + 0.5;
    this.minZ = config.arenaMin - 0.5;
    this.maxZ = config.arenaMax + 0.5;

    this.cols = Math.max(4, Math.ceil((this.maxX - this.minX) * this.invCellSize));
    this.rows = Math.max(4, Math.ceil((this.maxZ - this.minZ) * this.invCellSize));
    this.layerSize = this.cols * this.rows;
    this.total = this.layerSize * 2;

    this.walkable = new Uint8Array(this.total);
    this.surfaceY = new Float32Array(this.total);
    this.clearance = new Uint8Array(this.total);
    this.gScore = new Float32Array(this.total);
    this.fScore = new Float32Array(this.total);
    this.cameFrom = new Int32Array(this.total);
    this.stamp = new Uint32Array(this.total);
    this.closedStamp = new Uint32Array(this.total);
    this.openHeap = new Int32Array(this.total);
    this.heapPos = new Int32Array(this.total);
    this.heapPos.fill(-1);

    this.cellC = new Uint16Array(this.layerSize);
    this.cellR = new Uint16Array(this.layerSize);
    for (let r = 0; r < this.rows; r++) {
      const rowOff = r * this.cols;
      for (let c = 0; c < this.cols; c++) {
        this.cellC[rowOff + c] = c;
        this.cellR[rowOff + c] = r;
      }
    }
  }

  public beginTick(): void {
    this.inTick = true;
    this.cachedTickHash = this.computeLiveDynamicHash();
  }

  public endTick(): void {
    this.inTick = false;
    this.cachedTickHash = -1;
  }

  private computeLiveDynamicHash(): number {
    const len = this.colliders.length;
    if (len !== this.nonDoorCacheLen) {
      this.nonDoorColliders.length = 0;
      for (let i = 0; i < len; i++) {
        const b = this.colliders[i];
        if (!this.doorColliders.has(b)) {
          this.nonDoorColliders.push(b);
        }
      }
      this.nonDoorCacheLen = len;
    }
    let hash = (17 * 31 + len) | 0;
    const list = this.nonDoorColliders;
    for (let i = 0; i < list.length; i++) {
      hash = (hash * 31 + (list[i].disabled ? 1 : 0)) | 0;
    }
    return hash;
  }

  public getDynamicHash(): number {
    if (this.inTick && this.cachedTickHash !== -1) {
      return this.cachedTickHash;
    }
    return this.computeLiveDynamicHash();
  }

  public ensureBaked(): void {
    const hash = this.getDynamicHash();
    if (this.baked && hash === this.lastDoorHash) return;
    this.bake();
    this.lastDoorHash = hash;
  }

  public markDirty(): void {
    this.baked = false;
    this.cachedTickHash = -1;
  }

  public bake(): void {
    const ls = this.layerSize;
    this.walkable.fill(0);
    this.surfaceY.fill(-999);
    this.clearance.fill(0);
    this.hasElevatedLayer = false;

    const pad = this.config.radius + this.config.navAgentMargin;
    const stepClear = this.config.stepClearance;
    const agentH = this.config.height;

    // Pass 1: Initialize layer 0 ground inside arena bounds
    for (let r = 0; r < this.rows; r++) {
      const wz = this.cellCenterZ(r);
      if (wz < this.config.arenaMin || wz > this.config.arenaMax) continue;
      const rowOff = r * this.cols;
      for (let c = 0; c < this.cols; c++) {
        const wx = this.cellCenterX(c);
        if (wx < this.config.arenaMin || wx > this.config.arenaMax) continue;
        this.surfaceY[rowOff + c] = 0;
        this.walkable[rowOff + c] = 1;
      }
    }

    // Pass 2: Populate surface elevations from solid non-item, non-door geometry
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.disabled || b.collisionMask === 'item' || this.doorColliders.has(b)) continue;

      const isGrounded = b.minY <= 0.05 && b.maxY > 0.05;
      const isElevatedDeck = b.minY >= ELEVATED_SLAB_MIN_Y && b.maxY > b.minY + 0.05;
      if (!isGrounded && !isElevatedDeck) continue;

      const c0 = clamp(Math.floor((b.minX - this.minX) * this.invCellSize), 0, this.cols - 1);
      const c1 = clamp(Math.floor((b.maxX - this.minX) * this.invCellSize), 0, this.cols - 1);
      const r0 = clamp(Math.floor((b.minZ - this.minZ) * this.invCellSize), 0, this.rows - 1);
      const r1 = clamp(Math.floor((b.maxZ - this.minZ) * this.invCellSize), 0, this.rows - 1);

      for (let r = r0; r <= r1; r++) {
        const wz = this.cellCenterZ(r);
        if (wz < b.minZ || wz > b.maxZ) continue;
        if (wz < this.config.arenaMin || wz > this.config.arenaMax) continue;
        const rowOff = r * this.cols;
        for (let c = c0; c <= c1; c++) {
          const wx = this.cellCenterX(c);
          if (wx < b.minX || wx > b.maxX) continue;
          if (wx < this.config.arenaMin || wx > this.config.arenaMax) continue;
          if (isGrounded) {
            const idx = rowOff + c;
            if (b.maxY > this.surfaceY[idx]) {
              this.surfaceY[idx] = b.maxY;
            }
          } else {
            const idx = ls + rowOff + c;
            if (b.maxY > this.surfaceY[idx]) {
              this.surfaceY[idx] = b.maxY;
              this.walkable[idx] = 1;
              this.hasElevatedLayer = true;
            }
          }
        }
      }
    }

    // Pass 3: Block cells occupied by solid obstacles relative to each node's own elevation
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (b.disabled || this.doorColliders.has(b)) continue;

      const bMinX = b.minX - pad;
      const bMaxX = b.maxX + pad;
      const bMinZ = b.minZ - pad;
      const bMaxZ = b.maxZ + pad;

      const c0 = clamp(Math.floor((bMinX - this.minX) * this.invCellSize), 0, this.cols - 1);
      const c1 = clamp(Math.floor((bMaxX - this.minX) * this.invCellSize), 0, this.cols - 1);
      const r0 = clamp(Math.floor((bMinZ - this.minZ) * this.invCellSize), 0, this.rows - 1);
      const r1 = clamp(Math.floor((bMaxZ - this.minZ) * this.invCellSize), 0, this.rows - 1);

      const maxLayer = this.hasElevatedLayer ? 1 : 0;
      for (let layer = 0; layer <= maxLayer; layer++) {
        const layerOff = layer * ls;
        for (let r = r0; r <= r1; r++) {
          const wz = this.cellCenterZ(r);
          if (wz < bMinZ || wz > bMaxZ) continue;
          const rowOff = layerOff + r * this.cols;
          for (let c = c0; c <= c1; c++) {
            const idx = rowOff + c;
            if (this.walkable[idx] === 0) continue;
            const h = this.surfaceY[idx];
            if (b.maxY <= h + stepClear || b.minY >= h + agentH) continue;
            const wx = this.cellCenterX(c);
            if (wx >= bMinX && wx <= bMaxX && wz >= bMinZ && wz <= bMaxZ) {
              this.walkable[idx] = 0;
            }
          }
        }
      }
    }

    // Pass 4: Guarantee crisp walkable portal corridors straight through every SceneDoor (layer 0)
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.isCabinetDoor) continue;
      const fx = d.fwdX;
      const fz = d.fwdZ;
      const sx = -fz;
      const sz = fx;
      for (let step = -0.65; step <= 0.65; step += 0.16) {
        for (let side = -0.14; side <= 0.14; side += 0.14) {
          const wx = d.centerX + fx * step + sx * side;
          const wz = d.centerZ + fz * step + sz * side;
          const c = this.worldToCol(wx);
          const r = this.worldToRow(wz);
          if (c >= 0 && c < this.cols && r >= 0 && r < this.rows) {
            const idx = r * this.cols + c;
            this.walkable[idx] = 1;
            if (this.surfaceY[idx] < 0) this.surfaceY[idx] = 0;
          }
        }
      }
    }

    // Pass 5: Compute elevation-aware clearance field (0 = blocked, 1 = wall/ledge edge, 2..4 = open)
    // Treating vertical drop-offs as boundary edges naturally centers A* paths on stairs & balconies.
    const maxLayer = this.hasElevatedLayer ? 1 : 0;
    const cols = this.cols;
    const rows = this.rows;
    for (let layer = 0; layer <= maxLayer; layer++) {
      const layerOff = layer * ls;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = layerOff + r * cols + c;
          if (this.walkable[idx] === 0) {
            this.clearance[idx] = 0;
            continue;
          }
          const h = this.surfaceY[idx];
          let isEdge = false;
          for (let d = 0; d < 4; d++) {
            const nc = c + DIRS_X[d];
            const nr = r + DIRS_Z[d];
            if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) {
              isEdge = true;
              break;
            }
            if (!this.hasCompatibleNode(nr * cols + nc, h, maxLayer)) {
              isEdge = true;
              break;
            }
          }
          this.clearance[idx] = isEdge ? 1 : 4;
        }
      }

      // Forward & backward Manhattan relaxation passes (caps at 4 cells from any wall/edge)
      for (let r = 1; r < rows; r++) {
        for (let c = 1; c < cols; c++) {
          const idx = layerOff + r * cols + c;
          const cur = this.clearance[idx];
          if (cur <= 1) continue;
          const up = this.clearance[idx - cols] + 1;
          const left = this.clearance[idx - 1] + 1;
          const best = up < left ? up : left;
          if (best < cur) this.clearance[idx] = best;
        }
      }
      for (let r = rows - 2; r >= 0; r--) {
        for (let c = cols - 2; c >= 0; c--) {
          const idx = layerOff + r * cols + c;
          const cur = this.clearance[idx];
          if (cur <= 1) continue;
          const down = this.clearance[idx + cols] + 1;
          const right = this.clearance[idx + 1] + 1;
          const best = down < right ? down : right;
          if (best < cur) this.clearance[idx] = best;
        }
      }
    }

    this.bakeVersion++;
    this.baked = true;
  }

  public isWorldWalkable(x: number, z: number, y = 0): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y)) return false;
    this.ensureBaked();
    const c = this.worldToCol(x);
    const r = this.worldToRow(z);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
    const base = r * this.cols + c;
    if (this.walkable[base] === 1 && Math.abs(this.surfaceY[base] - y) <= STEP_EDGE_TOLERANCE + 0.18) {
      return true;
    }
    if (this.hasElevatedLayer) {
      const top = this.layerSize + base;
      if (this.walkable[top] === 1 && Math.abs(this.surfaceY[top] - y) <= STEP_EDGE_TOLERANCE + 0.18) {
        return true;
      }
    }
    return false;
  }

  /**
   * Finds the closest walkable cell center within `maxDist` horizontally at the same elevation
   * (`STEP_EDGE_TOLERANCE + 0.18`). Used to distinguish standing flush against a wall/furniture/stair
   * rim from genuinely unreachable spots (overhead crawlspaces, isolated elevated tops).
   */
  public findClosestWalkableAtSameElevation(
    x: number,
    z: number,
    y: number,
    maxDist: number,
    out: Vec2,
  ): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y) || maxDist <= 0) {
      return false;
    }
    this.ensureBaked();
    const maxRing = Math.max(1, Math.ceil(maxDist * this.invCellSize));
    const c0 = clamp(this.worldToCol(x), 0, this.cols - 1);
    const r0 = clamp(this.worldToRow(z), 0, this.rows - 1);
    const cMin = Math.max(0, c0 - maxRing);
    const cMax = Math.min(this.cols - 1, c0 + maxRing);
    const rMin = Math.max(0, r0 - maxRing);
    const rMax = Math.min(this.rows - 1, r0 + maxRing);
    const maxLayer = this.hasElevatedLayer ? 1 : 0;
    const elevTol = STEP_EDGE_TOLERANCE + 0.18;
    const maxDistSq = maxDist * maxDist;
    let bestDistSq = maxDistSq;
    let found = false;

    for (let r = rMin; r <= rMax; r++) {
      const cz = this.cellCenterZ(r);
      const dz = cz - z;
      const dzSq = dz * dz;
      if (dzSq > bestDistSq) continue;
      const rowOff = r * this.cols;
      for (let c = cMin; c <= cMax; c++) {
        const cx = this.cellCenterX(c);
        const dx = cx - x;
        const dSq = dx * dx + dzSq;
        if (dSq > bestDistSq) continue;
        const base = rowOff + c;
        for (let l = 0; l <= maxLayer; l++) {
          const idx = l * this.layerSize + base;
          if (this.walkable[idx] === 1 && Math.abs(this.surfaceY[idx] - y) <= elevTol) {
            bestDistSq = dSq;
            out.x = cx;
            out.z = cz;
            found = true;
            break;
          }
        }
      }
    }
    return found;
  }

  /**
   * Resolves the real walkable floor/stair-tread elevation at (x, z) closest to `hintY`.
   * Prevents noises/goals dropped on solid stair treads without an explicit `y` from
   * snapping to ground level beside the staircase.
   */
  public resolveGroundY(x: number, z: number, hintY = 0): number {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
    const safeHint = Number.isFinite(hintY) ? hintY : 0;
    this.ensureBaked();
    const c = this.worldToCol(x);
    const r = this.worldToRow(z);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return safeHint;
    const base = r * this.cols + c;

    // Check elevated layer first if hintY matches closely
    if (this.hasElevatedLayer) {
      const top = this.layerSize + base;
      if (this.walkable[top] === 1 && Math.abs(this.surfaceY[top] - safeHint) <= 1.2) {
        return this.surfaceY[top];
      }
    }

    // Only snap grounded layer when hintY is near/under a solid tread (never drag balcony/air noises down to 0)
    if (this.walkable[base] === 1) {
      const h = this.surfaceY[base];
      if (Math.abs(h - safeHint) <= 0.65 || (safeHint < h && h > 0.05)) {
        return h;
      }
    }
    return safeHint;
  }

  /**
   * Returns true if the straight line from (ax, ay, az) to (bx, by, bz) stays over
   * walkable cells with smooth step-compatible elevation changes and zero obstacle collisions.
   * Handles both flat corridors and straight staircases cleanly.
   */
  public isSegmentWalkableSlope(
    ax: number,
    az: number,
    ay: number,
    bx: number,
    bz: number,
    by: number,
    pad = this.config.radius + this.config.navAgentMargin,
  ): boolean {
    this.ensureBaked();
    return this.isSegmentWalkableSlopeBaked(ax, az, ay, bx, bz, by, pad);
  }

  private isSegmentWalkableSlopeBaked(
    ax: number,
    az: number,
    ay: number,
    bx: number,
    bz: number,
    by: number,
    pad: number,
  ): boolean {
    const ddx = bx - ax;
    const ddz = bz - az;
    const dist = Math.sqrt(ddx * ddx + ddz * ddz);
    const stepLen = this.cellSize * 0.65;
    const steps = Math.max(2, Math.ceil(dist / stepLen));
    let curY = ay;
    const maxLayer = this.hasElevatedLayer ? 1 : 0;
    const ls = this.layerSize;

    let slopeCollected = false;
    const mayBeSlope = Math.abs(by - ay) > 0.05;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = ax + ddx * t;
      const pz = az + ddz * t;
      const c = this.worldToCol(px);
      const r = this.worldToRow(pz);
      if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;

      const base = r * this.cols + c;
      let nextY = -999;
      let nextIdx = -1;
      let bestDy = Infinity;
      for (let l = 0; l <= maxLayer; l++) {
        const idx = l * ls + base;
        if (this.walkable[idx] !== 1) continue;
        const h = this.surfaceY[idx];
        const dy = Math.abs(h - curY);
        if (dy <= STEP_EDGE_TOLERANCE && dy < bestDy) {
          bestDy = dy;
          nextY = h;
          nextIdx = idx;
        }
      }
      if (nextIdx < 0) return false;

      // Keep elevated stair shortcuts strictly inside the stair width (clearance >= 2)
      // so the AI never clips high side risers, while still permitting smooth side entry onto
      // the low 0.24m bottom step (h <= 0.28m) from floor level.
      const isSlope = mayBeSlope || Math.abs(nextY - curY) > 0.05;
      const isHighSlope = nextY > 0.28 || curY > 0.28;
      if (isSlope && isHighSlope && s < steps && this.clearance[nextIdx] < 2) {
        return false;
      }

      if (isSlope) {
        if (!slopeCollected) {
          slopeCollected = true;
          const sPad = pad + 0.1;
          collectNearbyColliders(
            (ax < bx ? ax : bx) - sPad,
            (ax > bx ? ax : bx) + sPad,
            (az < bz ? az : bz) - sPad,
            (az > bz ? az : bz) + sPad,
            this.colliders,
            this.queryBuffer,
          );
        }
        if (
          isCircleBlockedForEnemy(
            px,
            pz,
            nextY,
            pad,
            this.colliders,
            this.queryBuffer,
            this.config,
            this.doorColliders,
            true,
          )
        ) {
          return false;
        }
      }
      curY = nextY;
    }

    if (Math.abs(curY - by) > STEP_EDGE_TOLERANCE) return false;

    // For flat segments, verify continuous swept segment clearance directly
    if (Math.abs(by - ay) <= 0.24) {
      return isSegmentClearForEnemy(
        ax,
        az,
        bx,
        bz,
        ay,
        pad,
        this.colliders,
        this.queryBuffer,
        this.config,
        this.doorColliders,
      );
    }
    return true;
  }

  public findPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    startY: number,
    outPath: Vec2[],
    goalY = startY,
  ): boolean {
    outPath.length = 0;
    if (
      !Number.isFinite(startX) ||
      !Number.isFinite(startZ) ||
      !Number.isFinite(goalX) ||
      !Number.isFinite(goalZ) ||
      !Number.isFinite(startY) ||
      !Number.isFinite(goalY)
    ) {
      return false;
    }
    this.ensureBaked();

    const startIdx = this.findNearestWalkableAtY(
      this.worldToCol(startX),
      this.worldToRow(startZ),
      startY,
      8,
    );
    const goalIdx = this.findNearestWalkableAtY(
      this.worldToCol(goalX),
      this.worldToRow(goalZ),
      goalY,
      10,
    );
    if (startIdx < 0 || goalIdx < 0) return false;

    const ls = this.layerSize;
    const cols = this.cols;
    const rows = this.rows;
    const cellC = this.cellC;
    const cellR = this.cellR;
    const goalCell = goalIdx >= ls ? goalIdx - ls : goalIdx;
    const goalC = cellC[goalCell];
    const goalR = cellR[goalCell];

    if (startIdx === goalIdx) {
      outPath.push({ x: this.cellCenterX(goalC), z: this.cellCenterZ(goalR) });
      return true;
    }

    const startCell = startIdx >= ls ? startIdx - ls : startIdx;
    const startC = cellC[startCell];
    const startR = cellR[startCell];
    const pad = this.config.radius + this.config.navAgentMargin;

    // Fast path: unobstructed straight flat corridor OR straight staircase skips A* completely
    if (
      this.isSegmentWalkableSlopeBaked(
        startX,
        startZ,
        this.surfaceY[startIdx],
        goalX,
        goalZ,
        this.surfaceY[goalIdx],
        pad,
      )
    ) {
      outPath.push({ x: goalX, z: goalZ });
      return true;
    }

    this.searchId++;
    if (this.searchId >= 0xffffffff) {
      this.stamp.fill(0);
      this.closedStamp.fill(0);
      this.searchId = 1;
    }
    const sid = this.searchId;
    this.heapSize = 0;

    const targetH = this.surfaceY[goalIdx];
    const startH = this.surfaceY[startIdx];
    const startHScore = octileHeuristic(startC, startR, goalC, goalR) * 1.04 + Math.abs(targetH - startH) * 1.5;

    this.stamp[startIdx] = sid;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = startHScore;
    this.cameFrom[startIdx] = -1;
    this.heapPush(startIdx);

    let bestIdx = startIdx;
    let bestH = startHScore;
    let found = false;
    const maxExpansions = 12000;
    let expansions = 0;
    const hasElev = this.hasElevatedLayer;
    const maxLayer = hasElev ? 1 : 0;
    const walkable = this.walkable;
    const surfaceY = this.surfaceY;
    const clearance = this.clearance;
    const closedStamp = this.closedStamp;
    const stamp = this.stamp;
    const gScore = this.gScore;
    const fScore = this.fScore;
    const cameFrom = this.cameFrom;

    while (this.heapSize > 0 && expansions < maxExpansions) {
      const cur = this.heapPop();
      if (cur === goalIdx) {
        found = true;
        bestIdx = cur;
        break;
      }
      closedStamp[cur] = sid;
      expansions++;

      const curCell = cur >= ls ? cur - ls : cur;
      const curC = cellC[curCell];
      const curR = cellR[curCell];
      const curG = gScore[cur];
      const curH = surfaceY[cur];
      const parent = cameFrom[cur];
      let pDx = 999;
      let pDz = 999;
      if (parent !== -1) {
        const pCell = parent >= ls ? parent - ls : parent;
        pDx = curC - cellC[pCell];
        pDz = curR - cellR[pCell];
      }

      for (let d = 0; d < 8; d++) {
        const dx = DIRS_X[d];
        const dz = DIRS_Z[d];
        const nc = curC + dx;
        const nr = curR + dz;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nBase = nr * cols + nc;
        const turnPenalty = pDx !== dx || pDz !== dz ? (parent !== -1 ? 0.05 : 0) : 0;
        const stepCost = DIRS_COST[d] + turnPenalty;

        if (!hasElev) {
          const ni = nBase;
          if (walkable[ni] === 0 || closedStamp[ni] === sid) continue;
          const nh = surfaceY[ni];
          const dyAbs = Math.abs(nh - curH);
          if (dyAbs > STEP_EDGE_TOLERANCE) continue;

          if (d >= 4) {
            const adj1 = curR * cols + nc;
            const adj2 = nr * cols + curC;
            if (
              walkable[adj1] !== 1 ||
              Math.abs(surfaceY[adj1] - curH) > STEP_EDGE_TOLERANCE ||
              walkable[adj2] !== 1 ||
              Math.abs(surfaceY[adj2] - curH) > STEP_EDGE_TOLERANCE
            ) {
              continue;
            }
          }

          const clr = clearance[ni];
          const isLowStep = nh <= 0.28 && curH <= 0.28;
          const edgePenalty =
            clr <= 1 ? (isLowStep ? 0.35 : 1.15) : clr === 2 ? (isLowStep ? 0.12 : 0.30) : clr === 3 ? 0.06 : 0;
          const tentativeG = curG + stepCost + dyAbs * 0.45 + edgePenalty;

          if (stamp[ni] !== sid || tentativeG < gScore[ni]) {
            cameFrom[ni] = cur;
            gScore[ni] = tentativeG;
            const h = octileHeuristic(nc, nr, goalC, goalR) * 1.04 + Math.abs(targetH - nh) * 1.5;
            fScore[ni] = tentativeG + h;
            if (h < bestH) {
              bestH = h;
              bestIdx = ni;
            }
            if (stamp[ni] !== sid) {
              stamp[ni] = sid;
              this.heapPush(ni);
            } else {
              this.heapSiftUp(this.heapPos[ni]);
            }
          }
        } else {
          for (let nl = 0; nl <= maxLayer; nl++) {
            const ni = nl * ls + nBase;
            if (walkable[ni] === 0 || closedStamp[ni] === sid) continue;

            const nh = surfaceY[ni];
            const dyAbs = Math.abs(nh - curH);
            if (dyAbs > STEP_EDGE_TOLERANCE) continue;

            if (d >= 4) {
              if (
                !this.hasCompatibleNode(curR * cols + nc, curH, maxLayer) ||
                !this.hasCompatibleNode(nr * cols + curC, curH, maxLayer)
              ) {
                continue;
              }
            }

            const clr = clearance[ni];
            const isLowStep = nh <= 0.28 && curH <= 0.28;
            const edgePenalty =
              clr <= 1 ? (isLowStep ? 0.35 : 1.15) : clr === 2 ? (isLowStep ? 0.12 : 0.30) : clr === 3 ? 0.06 : 0;
            const tentativeG = curG + stepCost + dyAbs * 0.45 + edgePenalty;

            if (stamp[ni] !== sid || tentativeG < gScore[ni]) {
              cameFrom[ni] = cur;
              gScore[ni] = tentativeG;
              const h = octileHeuristic(nc, nr, goalC, goalR) * 1.04 + Math.abs(targetH - nh) * 1.5;
              fScore[ni] = tentativeG + h;
              if (h < bestH) {
                bestH = h;
                bestIdx = ni;
              }
              if (stamp[ni] !== sid) {
                stamp[ni] = sid;
                this.heapPush(ni);
              } else {
                this.heapSiftUp(this.heapPos[ni]);
              }
            }
          }
        }
      }
    }

    if (!found && bestIdx === startIdx) return false;

    let rawLen = 0;
    let node = found ? goalIdx : bestIdx;
    while (node !== -1 && node !== startIdx) {
      if (rawLen >= this.rawIndices.length) {
        const cap = this.rawIndices.length * 2;
        const grown = new Int32Array(cap);
        grown.set(this.rawIndices);
        this.rawIndices = grown;
      }
      this.rawIndices[rawLen++] = node;
      node = this.cameFrom[node];
    }
    if (rawLen === 0) return false;

    if (rawLen > this.rawCellX.length) {
      const cap = Math.max(rawLen, this.rawCellX.length * 2);
      this.rawCellX = new Float64Array(cap);
      this.rawCellZ = new Float64Array(cap);
      this.rawCellY = new Float64Array(cap);
    }
    for (let k = 0; k < rawLen; k++) {
      const idx = this.rawIndices[rawLen - 1 - k];
      const cell = idx >= ls ? idx - ls : idx;
      this.rawCellX[k] = this.cellCenterX(cellC[cell]);
      this.rawCellZ[k] = this.cellCenterZ(cellR[cell]);
      this.rawCellY[k] = surfaceY[idx];
    }

    // Slope-aware string-pulling smoothing:
    // merges both flat corridors AND straight staircase runs into minimal crisp waypoints.
    let anchorX = startX;
    let anchorZ = startZ;
    let anchorY = startH;
    let i = 0;
    while (i < rawLen) {
      let furthest = i;
      for (let j = rawLen - 1; j > i; j--) {
        if (
          this.isSegmentWalkableSlopeBaked(
            anchorX,
            anchorZ,
            anchorY,
            this.rawCellX[j],
            this.rawCellZ[j],
            this.rawCellY[j],
            pad,
          )
        ) {
          furthest = j;
          break;
        }
      }
      const nx = this.rawCellX[furthest];
      const nz = this.rawCellZ[furthest];
      outPath.push({ x: nx, z: nz });
      anchorX = nx;
      anchorZ = nz;
      anchorY = this.rawCellY[furthest];
      i = furthest + 1;
    }

    return outPath.length > 0;
  }

  public findWalkableNear(x: number, z: number, radius: number, angleHint: number, y = 0): Vec2 | null {
    this.ensureBaked();
    const tries = 6;
    const ls = this.layerSize;
    for (let i = 0; i < tries; i++) {
      const a = angleHint + (i - 2.5) * 0.85;
      const r = radius * (0.55 + (i % 3) * 0.2);
      const tx = clamp(x + Math.sin(a) * r, this.config.arenaMin + 0.4, this.config.arenaMax - 0.4);
      const tz = clamp(z + Math.cos(a) * r, this.config.arenaMin + 0.4, this.config.arenaMax - 0.4);
      const idx = this.findNearestWalkableAtY(this.worldToCol(tx), this.worldToRow(tz), y, 4);
      if (idx >= 0) {
        const cell = idx >= ls ? idx - ls : idx;
        return { x: this.cellCenterX(this.cellC[cell]), z: this.cellCenterZ(this.cellR[cell]) };
      }
    }
    return null;
  }

  private hasCompatibleNode(baseCell: number, refH: number, maxLayer: number): boolean {
    if (this.walkable[baseCell] === 1 && Math.abs(this.surfaceY[baseCell] - refH) <= STEP_EDGE_TOLERANCE) {
      return true;
    }
    if (maxLayer === 1) {
      const top = this.layerSize + baseCell;
      if (this.walkable[top] === 1 && Math.abs(this.surfaceY[top] - refH) <= STEP_EDGE_TOLERANCE) {
        return true;
      }
    }
    return false;
  }

  private findNearestWalkableAtY(c0: number, r0: number, targetY: number, maxRing: number): number {
    const sc = clamp(c0, 0, this.cols - 1);
    const sr = clamp(r0, 0, this.rows - 1);
    const ls = this.layerSize;
    const maxLayer = this.hasElevatedLayer ? 1 : 0;

    let exactIdx = -1;
    let exactDy = Infinity;
    const exactBase = sr * this.cols + sc;
    for (let l = 0; l <= maxLayer; l++) {
      const idx = l * ls + exactBase;
      if (this.walkable[idx] !== 1) continue;
      const dy = Math.abs(this.surfaceY[idx] - targetY);
      if (dy < exactDy) {
        exactDy = dy;
        exactIdx = idx;
      }
    }
    if (exactIdx >= 0 && exactDy <= 0.65) return exactIdx;

    let bestIdx = -1;
    let bestScore = Infinity;
    for (let ring = 1; ring <= maxRing; ring++) {
      const rMin = Math.max(0, sr - ring);
      const rMax = Math.min(this.rows - 1, sr + ring);
      const cMin = Math.max(0, sc - ring);
      const cMax = Math.min(this.cols - 1, sc + ring);
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          if (r !== rMin && r !== rMax && c !== cMin && c !== cMax) continue;
          const base = r * this.cols + c;
          for (let l = 0; l <= maxLayer; l++) {
            const idx = l * ls + base;
            if (this.walkable[idx] !== 1) continue;
            const dy = Math.abs(this.surfaceY[idx] - targetY);
            if (dy > 1.2) continue;
            const dc = c - sc;
            const dr = r - sr;
            // Slightly prefer cells away from tight ledges/corners when snapping
            const clrBonus = this.clearance[idx] <= 1 ? 0.6 : 0;
            const score = dc * dc + dr * dr + dy * dy * 18 + clrBonus;
            if (score < bestScore) {
              bestScore = score;
              bestIdx = idx;
            }
          }
        }
      }
      if (bestIdx >= 0) return bestIdx;
    }
    return exactIdx;
  }

  private worldToCol(x: number): number {
    return Math.floor((x - this.minX) * this.invCellSize);
  }

  private worldToRow(z: number): number {
    return Math.floor((z - this.minZ) * this.invCellSize);
  }

  private cellCenterX(c: number): number {
    return this.minX + (c + 0.5) * this.cellSize;
  }

  private cellCenterZ(r: number): number {
    return this.minZ + (r + 0.5) * this.cellSize;
  }

  private heapPush(node: number): void {
    const pos = this.heapSize++;
    this.openHeap[pos] = node;
    this.heapPos[node] = pos;
    this.heapSiftUp(pos);
  }

  private heapPop(): number {
    const top = this.openHeap[0];
    this.heapPos[top] = -1;
    const last = this.openHeap[--this.heapSize];
    if (this.heapSize > 0) {
      this.openHeap[0] = last;
      this.heapPos[last] = 0;
      this.heapSiftDown(0);
    }
    return top;
  }

  private heapSiftUp(idx: number): void {
    let i = idx;
    const node = this.openHeap[i];
    const score = this.fScore[node];
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const pNode = this.openHeap[parent];
      if (this.fScore[pNode] <= score) break;
      this.openHeap[i] = pNode;
      this.heapPos[pNode] = i;
      i = parent;
    }
    this.openHeap[i] = node;
    this.heapPos[node] = i;
  }

  private heapSiftDown(idx: number): void {
    let i = idx;
    const node = this.openHeap[i];
    const score = this.fScore[node];
    const size = this.heapSize;
    const half = size >> 1;
    while (i < half) {
      let child = (i << 1) + 1;
      let cNode = this.openHeap[child];
      let cScore = this.fScore[cNode];
      const right = child + 1;
      if (right < size) {
        const rNode = this.openHeap[right];
        const rScore = this.fScore[rNode];
        if (rScore < cScore) {
          child = right;
          cNode = rNode;
          cScore = rScore;
        }
      }
      if (score <= cScore) break;
      this.openHeap[i] = cNode;
      this.heapPos[cNode] = i;
      i = child;
    }
    this.openHeap[i] = node;
    this.heapPos[node] = i;
  }
}

function octileHeuristic(c0: number, r0: number, c1: number, r1: number): number {
  const dc = Math.abs(c1 - c0);
  const dr = Math.abs(r1 - r0);
  const min = dc < dr ? dc : dr;
  const max = dc > dr ? dc : dr;
  return max + (SQRT2 - 1) * min;
}
