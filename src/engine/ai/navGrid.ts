import { isSegmentClearForEnemy } from './collision';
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
 * Fast, pre-allocated 2-layer height-aware A* navigation grid with binary min-heap
 * and elevation-safe string-pulling smoothing.
 * - Uses 0.25m cell-center sampling so standard 1.02m doorways remain cleanly navigable.
 * - Layer 0 tracks ground floor + step-up stairs + solid multi-step staircases (up to balconies).
 * - Layer 1 tracks elevated overlapping decks (e.g., upper balcony above ground floor).
 * - Enforces |Δy| <= 0.36m between adjacent cells so the AI walks cleanly up/down 0.24m stairs
 *   without ever climbing tables, vault walls, or walking off balcony ledges.
 * - Explicitly carves doorway portal corridors for registered SceneDoor objects.
 * - Treats solid `collisionMask === 'item'` hiding-spot shells as impassable.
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
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private readonly openHeap: Int32Array;
  private readonly heapPos: Int32Array;
  private searchId = 1;
  private heapSize = 0;

  private readonly rawIndices: number[] = [];
  private readonly rawCells: Array<{ x: number; z: number; y: number }> = [];
  private hasElevatedLayer = false;
  private lastDoorHash = -1;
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
    this.gScore = new Float32Array(this.total);
    this.fScore = new Float32Array(this.total);
    this.cameFrom = new Int32Array(this.total);
    this.stamp = new Uint32Array(this.total);
    this.closedStamp = new Uint32Array(this.total);
    this.openHeap = new Int32Array(this.total);
    this.heapPos = new Int32Array(this.total);
    this.heapPos.fill(-1);
  }

  private computeDynamicHash(): number {
    let hash = 17;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (this.doorColliders.has(b)) continue;
      hash = (hash * 31 + (b.disabled ? 1 : 0)) | 0;
    }
    return hash;
  }

  public ensureBaked(): void {
    const hash = this.computeDynamicHash();
    if (this.baked && hash === this.lastDoorHash) return;
    this.bake();
    this.lastDoorHash = hash;
  }

  public markDirty(): void {
    this.baked = false;
  }

  public bake(): void {
    const ls = this.layerSize;
    this.walkable.fill(0);
    this.surfaceY.fill(-999);
    this.hasElevatedLayer = false;

    const pad = this.config.radius + this.config.navAgentMargin;
    const stepClear = this.config.stepClearance;
    const agentH = this.config.height;

    // Pass 1: Initialize layer 0 ground inside arena bounds
    for (let r = 0; r < this.rows; r++) {
      const wz = this.cellCenterZ(r);
      const outZ = wz < this.config.arenaMin || wz > this.config.arenaMax;
      if (outZ) continue;
      const rowOff = r * this.cols;
      for (let c = 0; c < this.cols; c++) {
        const wx = this.cellCenterX(c);
        if (wx < this.config.arenaMin || wx > this.config.arenaMax) continue;
        this.surfaceY[rowOff + c] = 0;
        this.walkable[rowOff + c] = 1;
      }
    }

    // Pass 2: Populate surface elevations from solid non-item, non-door geometry
    // Layer 0 collects grounded blocks (stairs, low platforms, walls — walls are isolated by |Δy| > 0.36).
    // Layer 1 collects elevated overhang slabs (e.g. balcony deck above walkable ground).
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
    // (Door leaves are excluded because the AI opens closed doors ahead.)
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

    this.baked = true;
  }

  public isWorldWalkable(x: number, z: number, y = 0): boolean {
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
    const goalCell = goalIdx >= ls ? goalIdx - ls : goalIdx;
    const goalC = goalCell % this.cols;
    const goalR = (goalCell - goalC) / this.cols;

    if (startIdx === goalIdx) {
      outPath.push({ x: this.cellCenterX(goalC), z: this.cellCenterZ(goalR) });
      return true;
    }

    const startCell = startIdx >= ls ? startIdx - ls : startIdx;
    const startC = startCell % this.cols;
    const startR = (startCell - startC) / this.cols;

    // Fast path: flat clear corridor at matching elevation skips A* completely
    const pad = this.config.radius + this.config.navAgentMargin;
    if (
      Math.abs(goalY - startY) <= 0.24 &&
      Math.abs(this.surfaceY[goalIdx] - this.surfaceY[startIdx]) <= 0.24 &&
      isSegmentClearForEnemy(
        startX,
        startZ,
        goalX,
        goalZ,
        startY,
        pad,
        this.colliders,
        this.queryBuffer,
        this.config,
        this.doorColliders,
      ) &&
      this.isSegmentSurfaceFlat(startX, startZ, goalX, goalZ, this.surfaceY[startIdx])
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

    this.stamp[startIdx] = sid;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = octileHeuristic(startC, startR, goalC, goalR);
    this.cameFrom[startIdx] = -1;
    this.heapPush(startIdx);

    let bestIdx = startIdx;
    let bestH = this.fScore[startIdx] + Math.abs(this.surfaceY[goalIdx] - this.surfaceY[startIdx]) * 2.5;
    let found = false;
    const maxExpansions = 14000;
    let expansions = 0;
    const maxLayer = this.hasElevatedLayer ? 1 : 0;
    const targetH = this.surfaceY[goalIdx];

    while (this.heapSize > 0 && expansions < maxExpansions) {
      const cur = this.heapPop();
      if (cur === goalIdx) {
        found = true;
        bestIdx = cur;
        break;
      }
      this.closedStamp[cur] = sid;
      expansions++;

      const curCell = cur >= ls ? cur - ls : cur;
      const curC = curCell % this.cols;
      const curR = (curCell - curC) / this.cols;
      const curG = this.gScore[cur];
      const curH = this.surfaceY[cur];

      for (let d = 0; d < 8; d++) {
        const nc = curC + DIRS_X[d];
        const nr = curR + DIRS_Z[d];
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
        const nBase = nr * this.cols + nc;

        for (let nl = 0; nl <= maxLayer; nl++) {
          const ni = nl * ls + nBase;
          if (this.walkable[ni] === 0) continue;
          if (this.closedStamp[ni] === sid) continue;

          const nh = this.surfaceY[ni];
          if (Math.abs(nh - curH) > STEP_EDGE_TOLERANCE) continue;

          if (d >= 4) {
            // Require both adjacent orthogonal cells to be walkable & step-compatible
            if (
              !this.hasCompatibleNode(curR * this.cols + nc, curH, maxLayer) ||
              !this.hasCompatibleNode(nr * this.cols + curC, curH, maxLayer)
            ) {
              continue;
            }
          }

          const dyPenalty = Math.abs(nh - curH) * 0.65;
          const tentativeG = curG + DIRS_COST[d] + dyPenalty;
          if (this.stamp[ni] !== sid || tentativeG < this.gScore[ni]) {
            this.cameFrom[ni] = cur;
            this.gScore[ni] = tentativeG;
            const h = octileHeuristic(nc, nr, goalC, goalR) + Math.abs(targetH - nh) * 1.4;
            this.fScore[ni] = tentativeG + h;
            if (h < bestH) {
              bestH = h;
              bestIdx = ni;
            }
            if (this.stamp[ni] !== sid) {
              this.stamp[ni] = sid;
              this.heapPush(ni);
            } else {
              this.heapSiftUp(this.heapPos[ni]);
            }
          }
        }
      }
    }

    if (!found && bestIdx === startIdx) return false;

    this.rawIndices.length = 0;
    let node = found ? goalIdx : bestIdx;
    while (node !== -1 && node !== startIdx) {
      this.rawIndices.push(node);
      node = this.cameFrom[node];
    }
    if (this.rawIndices.length === 0) return false;

    this.rawCells.length = 0;
    for (let i = this.rawIndices.length - 1; i >= 0; i--) {
      const idx = this.rawIndices[i];
      const cell = idx >= ls ? idx - ls : idx;
      const c = cell % this.cols;
      const r = (cell - c) / this.cols;
      this.rawCells.push({
        x: this.cellCenterX(c),
        z: this.cellCenterZ(r),
        y: this.surfaceY[idx],
      });
    }

    // Elevation-safe string-pulling smoothing (keeps staircases crisp, never cuts off ledges)
    let anchorX = startX;
    let anchorZ = startZ;
    let anchorY = this.surfaceY[startIdx];
    let i = 0;
    const rawLen = this.rawCells.length;
    while (i < rawLen) {
      let furthest = i;
      for (let j = rawLen - 1; j > i; j--) {
        const pt = this.rawCells[j];
        if (Math.abs(pt.y - anchorY) > 0.24) continue;
        if (
          isSegmentClearForEnemy(
            anchorX,
            anchorZ,
            pt.x,
            pt.z,
            anchorY,
            pad,
            this.colliders,
            this.queryBuffer,
            this.config,
            this.doorColliders,
          ) &&
          this.isSegmentSurfaceFlat(anchorX, anchorZ, pt.x, pt.z, anchorY)
        ) {
          furthest = j;
          break;
        }
      }
      const next = this.rawCells[furthest];
      outPath.push({ x: next.x, z: next.z });
      anchorX = next.x;
      anchorZ = next.z;
      anchorY = next.y;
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
        const c = cell % this.cols;
        const row = (cell - c) / this.cols;
        return { x: this.cellCenterX(c), z: this.cellCenterZ(row) };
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

  private isSegmentSurfaceFlat(ax: number, az: number, bx: number, bz: number, expectedY: number): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / (this.cellSize * 0.85)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const c = this.worldToCol(px);
      const r = this.worldToRow(pz);
      if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
      const base = r * this.cols + c;
      const baseOk =
        this.walkable[base] === 1 && Math.abs(this.surfaceY[base] - expectedY) <= 0.24;
      if (baseOk) continue;
      if (this.hasElevatedLayer) {
        const top = this.layerSize + base;
        if (this.walkable[top] === 1 && Math.abs(this.surfaceY[top] - expectedY) <= 0.24) {
          continue;
        }
      }
      return false;
    }
    return true;
  }

  private findNearestWalkableAtY(c0: number, r0: number, targetY: number, maxRing: number): number {
    const sc = clamp(c0, 0, this.cols - 1);
    const sr = clamp(r0, 0, this.rows - 1);
    const ls = this.layerSize;
    const maxLayer = this.hasElevatedLayer ? 1 : 0;

    // Exact cell check first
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
            const score = dc * dc + dr * dr + dy * dy * 18;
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
