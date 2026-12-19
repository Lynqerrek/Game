import { isEnemyMovementBlocker, isSegmentClearForEnemy } from './collision';
import { clamp } from './math';
import type { ColliderBox, SceneDoor } from '../types';
import type { EnemyAIConfig, Vec2 } from './types';

const SQRT2 = Math.SQRT2;
const DIRS_X = [1, -1, 0, 0, 1, 1, -1, -1];
const DIRS_Z = [0, 0, 1, -1, 1, -1, 1, -1];
const DIRS_COST = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];

/**
 * Fast, pre-allocated 2D A* navigation grid with binary min-heap and string-pulling smoothing.
 * - Uses 0.25m cell-center sampling so standard 1.02m doorways always remain cleanly navigable.
 * - Explicitly carves doorway portal corridors for registered SceneDoor objects so the enemy
 *   routes directly through closed OR open doors instead of getting stuck outside rooms.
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
  private readonly total: number;
  private readonly config: EnemyAIConfig;
  private readonly colliders: ColliderBox[];
  private readonly doors: readonly SceneDoor[];
  private readonly doorColliders: ReadonlySet<ColliderBox>;
  private readonly queryBuffer: ColliderBox[] = [];

  private readonly walkable: Uint8Array;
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
  private readonly rawPoints: Vec2[] = [];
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
    this.total = this.cols * this.rows;

    this.walkable = new Uint8Array(this.total);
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
    this.walkable.fill(1);
    const pad = this.config.radius + this.config.navAgentMargin;
    const minY = this.config.stepClearance;
    const maxY = this.config.height;

    // Mark arena margin cells outside [arenaMin, arenaMax] unwalkable
    for (let r = 0; r < this.rows; r++) {
      const wz = this.cellCenterZ(r);
      const outZ = wz < this.config.arenaMin || wz > this.config.arenaMax;
      const rowOff = r * this.cols;
      for (let c = 0; c < this.cols; c++) {
        if (outZ) {
          this.walkable[rowOff + c] = 0;
          continue;
        }
        const wx = this.cellCenterX(c);
        if (wx < this.config.arenaMin || wx > this.config.arenaMax) {
          this.walkable[rowOff + c] = 0;
        }
      }
    }

    // Exact cell-center sampling against expanded AABBs (prevents over-inflating doorways!)
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      // Door leaves (closed & swung-open) never block doorway routing; the AI opens/navigates them
      if (this.doorColliders.has(b)) continue;
      if (!isEnemyMovementBlocker(b, minY, maxY)) continue;

      const bMinX = b.minX - pad;
      const bMaxX = b.maxX + pad;
      const bMinZ = b.minZ - pad;
      const bMaxZ = b.maxZ + pad;

      const c0 = clamp(Math.floor((bMinX - this.minX) * this.invCellSize), 0, this.cols - 1);
      const c1 = clamp(Math.floor((bMaxX - this.minX) * this.invCellSize), 0, this.cols - 1);
      const r0 = clamp(Math.floor((bMinZ - this.minZ) * this.invCellSize), 0, this.rows - 1);
      const r1 = clamp(Math.floor((bMaxZ - this.minZ) * this.invCellSize), 0, this.rows - 1);

      for (let r = r0; r <= r1; r++) {
        const wz = this.cellCenterZ(r);
        if (wz < bMinZ || wz > bMaxZ) continue;
        const rowOff = r * this.cols;
        for (let c = c0; c <= c1; c++) {
          const wx = this.cellCenterX(c);
          if (wx >= bMinX && wx <= bMaxX) {
            this.walkable[rowOff + c] = 0;
          }
        }
      }
    }

    // Guarantee a crisp walkable portal corridor straight through the center of every SceneDoor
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
            this.walkable[r * this.cols + c] = 1;
          }
        }
      }
    }

    this.baked = true;
  }

  public isWorldWalkable(x: number, z: number): boolean {
    this.ensureBaked();
    const c = this.worldToCol(x);
    const r = this.worldToRow(z);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
    return this.walkable[r * this.cols + c] === 1;
  }

  public findPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    y: number,
    outPath: Vec2[],
  ): boolean {
    outPath.length = 0;
    this.ensureBaked();

    const startIdx = this.findNearestWalkable(
      this.worldToCol(startX),
      this.worldToRow(startZ),
      8,
    );
    const goalIdx = this.findNearestWalkable(
      this.worldToCol(goalX),
      this.worldToRow(goalZ),
      10,
    );
    if (startIdx < 0 || goalIdx < 0) return false;

    const goalC = goalIdx % this.cols;
    const goalR = (goalIdx - goalC) / this.cols;

    if (startIdx === goalIdx) {
      outPath.push({ x: this.cellCenterX(goalC), z: this.cellCenterZ(goalR) });
      return true;
    }

    const startC = startIdx % this.cols;
    const startR = (startIdx - startC) / this.cols;

    // Fast path: direct clear corridor skips A* entirely
    const pad = this.config.radius + this.config.navAgentMargin;
    if (
      isSegmentClearForEnemy(
        startX,
        startZ,
        goalX,
        goalZ,
        y,
        pad,
        this.colliders,
        this.queryBuffer,
        this.config,
        this.doorColliders,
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

    this.stamp[startIdx] = sid;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = octileHeuristic(startC, startR, goalC, goalR);
    this.cameFrom[startIdx] = -1;
    this.heapPush(startIdx);

    let bestIdx = startIdx;
    let bestH = this.fScore[startIdx];
    let found = false;
    const maxExpansions = 4200;
    let expansions = 0;

    while (this.heapSize > 0 && expansions < maxExpansions) {
      const cur = this.heapPop();
      if (cur === goalIdx) {
        found = true;
        bestIdx = cur;
        break;
      }
      this.closedStamp[cur] = sid;
      expansions++;

      const curC = cur % this.cols;
      const curR = (cur - curC) / this.cols;
      const curG = this.gScore[cur];

      for (let d = 0; d < 8; d++) {
        const nc = curC + DIRS_X[d];
        const nr = curR + DIRS_Z[d];
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
        const ni = nr * this.cols + nc;
        if (this.walkable[ni] === 0) continue;
        if (this.closedStamp[ni] === sid) continue;

        if (d >= 4) {
          if (
            this.walkable[curR * this.cols + nc] === 0 ||
            this.walkable[nr * this.cols + curC] === 0
          ) {
            continue;
          }
        }

        const tentativeG = curG + DIRS_COST[d];
        if (this.stamp[ni] !== sid || tentativeG < this.gScore[ni]) {
          this.cameFrom[ni] = cur;
          this.gScore[ni] = tentativeG;
          const h = octileHeuristic(nc, nr, goalC, goalR);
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

    if (!found && bestIdx === startIdx) return false;

    this.rawIndices.length = 0;
    let node = found ? goalIdx : bestIdx;
    while (node !== -1 && node !== startIdx) {
      this.rawIndices.push(node);
      node = this.cameFrom[node];
    }
    if (this.rawIndices.length === 0) return false;

    this.rawPoints.length = 0;
    for (let i = this.rawIndices.length - 1; i >= 0; i--) {
      const idx = this.rawIndices[i];
      const c = idx % this.cols;
      const r = (idx - c) / this.cols;
      this.rawPoints.push({ x: this.cellCenterX(c), z: this.cellCenterZ(r) });
    }

    // String-pulling smoothing
    let anchorX = startX;
    let anchorZ = startZ;
    let i = 0;
    const rawLen = this.rawPoints.length;
    while (i < rawLen) {
      let furthest = i;
      for (let j = rawLen - 1; j > i; j--) {
        const pt = this.rawPoints[j];
        if (
          isSegmentClearForEnemy(
            anchorX,
            anchorZ,
            pt.x,
            pt.z,
            y,
            pad,
            this.colliders,
            this.queryBuffer,
            this.config,
            this.doorColliders,
          )
        ) {
          furthest = j;
          break;
        }
      }
      const next = this.rawPoints[furthest];
      outPath.push({ x: next.x, z: next.z });
      anchorX = next.x;
      anchorZ = next.z;
      i = furthest + 1;
    }

    return outPath.length > 0;
  }

  public findWalkableNear(x: number, z: number, radius: number, angleHint: number): Vec2 | null {
    this.ensureBaked();
    const tries = 6;
    for (let i = 0; i < tries; i++) {
      const a = angleHint + (i - 2.5) * 0.85;
      const r = radius * (0.55 + (i % 3) * 0.2);
      const tx = clamp(x + Math.sin(a) * r, this.config.arenaMin + 0.4, this.config.arenaMax - 0.4);
      const tz = clamp(z + Math.cos(a) * r, this.config.arenaMin + 0.4, this.config.arenaMax - 0.4);
      const idx = this.findNearestWalkable(this.worldToCol(tx), this.worldToRow(tz), 4);
      if (idx >= 0) {
        const c = idx % this.cols;
        const row = (idx - c) / this.cols;
        return { x: this.cellCenterX(c), z: this.cellCenterZ(row) };
      }
    }
    return null;
  }

  private findNearestWalkable(c0: number, r0: number, maxRing: number): number {
    const sc = clamp(c0, 0, this.cols - 1);
    const sr = clamp(r0, 0, this.rows - 1);
    const sIdx = sr * this.cols + sc;
    if (this.walkable[sIdx] === 1) return sIdx;

    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let ring = 1; ring <= maxRing; ring++) {
      const rMin = Math.max(0, sr - ring);
      const rMax = Math.min(this.rows - 1, sr + ring);
      const cMin = Math.max(0, sc - ring);
      const cMax = Math.min(this.cols - 1, sc + ring);
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          if (r !== rMin && r !== rMax && c !== cMin && c !== cMax) continue;
          const idx = r * this.cols + c;
          if (this.walkable[idx] !== 1) continue;
          const dc = c - sc;
          const dr = r - sr;
          const dSq = dc * dc + dr * dr;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = idx;
          }
        }
      }
      if (bestIdx >= 0) return bestIdx;
    }
    return -1;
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
