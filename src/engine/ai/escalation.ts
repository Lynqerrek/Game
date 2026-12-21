export type EscalationTier = 'calm' | 'suspicious' | 'hunting' | 'paranoid';

export interface EscalationModifiers {
  level: number;
  tier: EscalationTier;
  patrolSpeedMult: number;
  searchSpeedMult: number;
  chaseSpeedMult: number;
  turnRateMult: number;
  pauseMult: number;
  awarenessRateMult: number;
  sightRangeMult: number;
  hearingMult: number;
  spotStareMult: number;
  loseSightGraceMult: number;
  searchDurationMult: number;
  extraSearchSubSpots: number;
  sweepRateMult: number;
  patrolErraticAmp: number;
  trapCooldownMult: number;
  trapArmMult: number;
  doorDelayMult: number;
}

const smooth01 = (t: number): number => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};

/**
 * Tracks how worked up the enemy has become during the encounter across 4 distinct tiers:
 * - calm (0.00-0.25): methodical baseline patrol, fair stare beat & cooldown.
 * - suspicious / Alert (0.25-0.55): sharper senses, shorter pauses, brisker sweeps.
 * - hunting / Agitated (0.55-0.80): relentless pressure, faster chase & doors, extra search spot.
 * - paranoid / Deranged (0.80-1.00): unhinged danger — outpaces walk speed, erratic surges,
 *   near-instant spot lock, ruthless extended searches, aggressive traps, and slow cooldown.
 */
export class EnemyEscalationSystem {
  private level = 0;
  private timeSinceEvent = 12;
  private isCooling = false;

  public getLevel(): number {
    return this.level;
  }

  public getQuietHoldSec(): number {
    const l = this.level;
    if (l < 0.25) return 5.5;
    if (l < 0.55) return 7.0;
    if (l < 0.80) return 9.0;
    return 11.5;
  }

  public getQuietHoldProgress(): number {
    return Math.min(1, Math.max(0, this.timeSinceEvent / this.getQuietHoldSec()));
  }

  public getQuietHoldRemainingSec(): number {
    return Math.max(0, this.getQuietHoldSec() - this.timeSinceEvent);
  }

  public isCoolingDown(): boolean {
    return this.isCooling;
  }

  public getTier(): EscalationTier {
    if (this.level < 0.25) return 'calm';
    if (this.level < 0.55) return 'suspicious';
    if (this.level < 0.8) return 'hunting';
    return 'paranoid';
  }

  public addHeat(amount: number): void {
    if (amount <= 0) return;
    this.level = Math.min(1, this.level + amount);
    this.timeSinceEvent = 0;
    this.isCooling = false;
  }

  public onSight(dt: number): void {
    // Sustained line of sight ramps tension harder once she is already worked up
    const tierBoost = this.level >= 0.55 ? 1.25 : 1.0;
    this.addHeat(dt * 0.20 * tierBoost);
  }

  public onSpotLock(): void {
    this.addHeat(0.08);
  }

  public onWitnessHide(): void {
    this.addHeat(0.11);
  }

  public onNoise(loudness: number): void {
    const clamped = Math.min(1, Math.max(0, loudness));
    this.addHeat(0.06 + clamped * 0.10);
  }

  public onCreak(): void {
    this.addHeat(0.13);
  }

  public onTrapSnap(): void {
    this.addHeat(0.30);
  }

  public update(dt: number, isQuietState: boolean): void {
    if (dt <= 0) return;
    this.timeSinceEvent += dt;
    const holdSec = this.getQuietHoldSec();
    if (isQuietState && this.timeSinceEvent >= holdSec && this.level > 0) {
      // Higher tiers cling to adrenaline longer and bleed down more slowly
      const decayRate =
        this.level >= 0.8 ? 0.007 : this.level >= 0.55 ? 0.009 : this.level >= 0.25 ? 0.012 : 0.015;
      this.level = Math.max(0, this.level - decayRate * dt);
      this.isCooling = this.level > 0;
    } else {
      this.isCooling = false;
    }
  }

  public getModifiers(): EscalationModifiers {
    const l = this.level;
    const tier = this.getTier();
    // Normalized progress inside key escalation bands for crisp tier transitions
    const alertT = smooth01((l - 0.15) / 0.4);
    const agitatedT = smooth01((l - 0.48) / 0.32);
    const derangedT = smooth01((l - 0.76) / 0.24);

    return {
      level: l,
      tier,
      patrolSpeedMult: 1 + alertT * 0.12 + agitatedT * 0.16 + derangedT * 0.14, // 1.00 -> 1.42
      searchSpeedMult: 1 + alertT * 0.10 + agitatedT * 0.16 + derangedT * 0.14, // 1.00 -> 1.40
      chaseSpeedMult: 1 + agitatedT * 0.055 + derangedT * 0.055, // 1.00 -> 1.11 (2.03 -> 2.25 > 2.13 walk)
      turnRateMult: 1 + alertT * 0.14 + agitatedT * 0.20 + derangedT * 0.22, // 1.00 -> 1.56
      pauseMult: Math.max(0.18, 1 - alertT * 0.24 - agitatedT * 0.32 - derangedT * 0.26), // 1.00 -> 0.18
      awarenessRateMult: 1 + alertT * 0.25 + agitatedT * 0.38 + derangedT * 0.42, // 1.00 -> 2.05
      sightRangeMult: 1 + alertT * 0.07 + agitatedT * 0.07 + derangedT * 0.06, // 1.00 -> 1.20
      hearingMult: 1 + alertT * 0.14 + agitatedT * 0.14 + derangedT * 0.12, // 1.00 -> 1.40
      spotStareMult: Math.max(0.18, 1 - alertT * 0.22 - agitatedT * 0.34 - derangedT * 0.26), // 1.00 -> 0.18
      loseSightGraceMult: 1 + alertT * 0.12 + agitatedT * 0.22 + derangedT * 0.24, // 1.00 -> 1.58
      searchDurationMult: 1 + alertT * 0.12 + agitatedT * 0.22 + derangedT * 0.24, // 1.00 -> 1.58
      extraSearchSubSpots: tier === 'paranoid' ? 2 : tier === 'hunting' ? 1 : 0,
      sweepRateMult: 1 + alertT * 0.15 + agitatedT * 0.28 + derangedT * 0.45, // 1.00 -> 1.88
      patrolErraticAmp: derangedT * 0.24 + agitatedT * 0.06, // noticeable restless surges when unhinged
      trapCooldownMult: Math.max(0.42, 1 - alertT * 0.14 - agitatedT * 0.22 - derangedT * 0.22), // 1.00 -> 0.42
      trapArmMult: Math.max(0.55, 1 - agitatedT * 0.22 - derangedT * 0.23), // 1.00 -> 0.55
      doorDelayMult: Math.max(0.22, 1 - alertT * 0.20 - agitatedT * 0.30 - derangedT * 0.28), // 1.00 -> 0.22
    };
  }

  public reset(): void {
    this.level = 0;
    this.timeSinceEvent = 12;
    this.isCooling = false;
  }
}
