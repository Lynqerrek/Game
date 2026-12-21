/**
 * Decaying spatial grid tracking where the player has been seen or heard.
 * Intentionally used as a *soft* probabilistic weighting factor rather than a
 * hard magnet so the AI continues patrolling cold rooms naturally.
 */
export class PlayerHeatMap {
  private readonly size: number;
  private readonly minX: number;
  private readonly maxX: number;
  private readonly minZ: number;
  private readonly maxZ: number;
  private readonly invSpanX: number;
  private readonly invSpanZ: number;
  private readonly cells: Float32Array;
  private readonly decayPerSec: number;

  constructor(
    arenaMin = -14.2,
    arenaMax = 14.2,
    gridSize = 6,
    decayPerSec = 0.032
  ) {
    this.size = Math.max(2, gridSize);
    this.minX = arenaMin;
    this.maxX = arenaMax;
    this.minZ = arenaMin;
    this.maxZ = arenaMax;
    this.invSpanX = 1 / Math.max(0.001, this.maxX - this.minX);
    this.invSpanZ = 1 / Math.max(0.001, this.maxZ - this.minZ);
    this.cells = new Float32Array(this.size * this.size);
    this.decayPerSec = decayPerSec;
  }

  private toCell(x: number, z: number): { cx: number; cz: number } {
    const nx = Math.min(0.9999, Math.max(0, (x - this.minX) * this.invSpanX));
    const nz = Math.min(0.9999, Math.max(0, (z - this.minZ) * this.invSpanZ));
    return {
      cx: Math.floor(nx * this.size),
      cz: Math.floor(nz * this.size),
    };
  }

  public recordHeat(x: number, z: number, amount: number): void {
    if (amount <= 0) return;
    const { cx, cz } = this.toCell(x, z);
    // Deposit full amount into the center cell and soft spillover into orthogonal neighbors.
    const idx = cz * this.size + cx;
    this.cells[idx] = Math.min(1, this.cells[idx] + amount);

    const spill = amount * 0.35;
    if (cx > 0) this.cells[idx - 1] = Math.min(1, this.cells[idx - 1] + spill);
    if (cx < this.size - 1) this.cells[idx + 1] = Math.min(1, this.cells[idx + 1] + spill);
    if (cz > 0) this.cells[idx - this.size] = Math.min(1, this.cells[idx - this.size] + spill);
    if (cz < this.size - 1) this.cells[idx + this.size] = Math.min(1, this.cells[idx + this.size] + spill);
  }

  public decay(dt: number): void {
    if (dt <= 0) return;
    const factor = Math.exp(-this.decayPerSec * dt);
    for (let i = 0; i < this.cells.length; i++) {
      const v = this.cells[i] * factor;
      this.cells[i] = v < 0.002 ? 0 : v;
    }
  }

  public sampleHeat(x: number, z: number): number {
    const { cx, cz } = this.toCell(x, z);
    return this.cells[cz * this.size + cx];
  }

  public reset(): void {
    this.cells.fill(0);
  }
}
