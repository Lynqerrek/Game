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
 *
 * Heat scaling prevents single-source spam (e.g., repeated bounces/noises/creaks or corner
 * flickering) from rocketing straight to Deranged, while real chases, witnessed hides, and
 * bear traps reliably drive escalation upward.
 */
export class EnemyEscalationSystem {
  private level = 0;
  private clock = 0;
  private timeSinceEvent = 12;
  private isCooling = false;

  // Per-source cooldowns & burst fatigue so tension climbs naturally from varied threats
  private lastNoiseHeatTime = -999;
  private noiseBurst = 0;
  private lastCreakHeatTime = -999;
  private creakBurst = 0;
  private lastSpotHeatTime = -999;
  private lastHideHeatTime = -999;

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
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (!Number.isFinite(this.level)) this.level = 0;
    this.level = Math.min(1, Math.max(0, this.level + amount));
    this.timeSinceEvent = 0;
    this.isCooling = false;
  }

  private refreshAlertHold(): void {
    this.timeSinceEvent = 0;
    this.isCooling = false;
  }

  public onSight(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Sustained sightings charge 2%/sec below 55% (27.5s to 0.55) and 3%/sec at/above 55% (15s to max; 42.5s total)
    const rate = this.level >= 0.55 ? 0.03 : 0.02;
    this.addHeat(dt * rate);
  }

  public onSpotLock(): void {
    if (this.clock - this.lastSpotHeatTime < 4.0) {
      this.refreshAlertHold();
      return;
    }
    this.lastSpotHeatTime = this.clock;
    this.addHeat(0.045);
  }

  public onWitnessHide(): void {
    if (this.clock - this.lastHideHeatTime < 3.0) {
      this.refreshAlertHold();
      return;
    }
    this.lastHideHeatTime = this.clock;
    this.addHeat(0.18);
  }

  public onNoise(loudness: number): void {
    if (!Number.isFinite(loudness)) return;
    const clamped = Math.min(1, Math.max(0, loudness));
    // Multi-bounce rattles within 1.2s keep her alerted without stacking full heat per bounce
    if (this.clock - this.lastNoiseHeatTime < 1.2) {
      this.refreshAlertHold();
      return;
    }
    this.lastNoiseHeatTime = this.clock;
    const base = 0.02 + clamped * 0.035; // ~0.02 to 0.055 before fatigue
    const fatigue = 1 / (1 + this.noiseBurst * 0.65);
    // Minor noises alone struggle to push past Agitated into Deranged
    const topResistance = this.level >= 0.78 ? 0.35 : this.level >= 0.55 ? 0.65 : 1.0;
    this.noiseBurst = Math.min(6, this.noiseBurst + 1);
    this.addHeat(base * fatigue * topResistance);
  }

  public onCreak(): void {
    if (this.clock - this.lastCreakHeatTime < 2.0) {
      this.refreshAlertHold();
      return;
    }
    this.lastCreakHeatTime = this.clock;
    const fatigue = 1 / (1 + this.creakBurst * 0.55);
    const topResistance = this.level >= 0.78 ? 0.45 : 1.0;
    this.creakBurst = Math.min(5, this.creakBurst + 1);
    this.addHeat(0.055 * fatigue * topResistance);
  }

  public onTrapSnap(): void {
    this.addHeat(0.18);
  }

  public update(dt: number, isQuietState: boolean): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!Number.isFinite(this.level)) this.level = 0;
    this.clock += dt;
    this.timeSinceEvent += dt;
    if (this.noiseBurst > 0 && this.clock - this.lastNoiseHeatTime > 6.0) {
      this.noiseBurst = Math.max(0, this.noiseBurst - dt * 0.55);
    }
    if (this.creakBurst > 0 && this.clock - this.lastCreakHeatTime > 7.0) {
      this.creakBurst = Math.max(0, this.creakBurst - dt * 0.5);
    }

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

  public updateStunned(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!Number.isFinite(this.level)) this.level = 0;
    this.clock += dt;
    this.timeSinceEvent = Math.max(this.timeSinceEvent, this.getQuietHoldSec());
    if (this.noiseBurst > 0) {
      this.noiseBurst = Math.max(0, this.noiseBurst - dt * 0.55);
    }
    if (this.creakBurst > 0) {
      this.creakBurst = Math.max(0, this.creakBurst - dt * 0.5);
    }
    if (this.level > 0) {
      // Stun cools escalation down immediately (4s pepper spray drops ~10%, 45s shotgun resets Deranged -> Calm).
      this.level = Math.max(0, this.level - 0.024 * dt);
      this.isCooling = this.level > 0;
    } else {
      this.isCooling = false;
    }
  }

  public coolDown(dt: number, rate: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(rate) || rate <= 0) return;
    if (!Number.isFinite(this.level)) this.level = 0;
    this.clock += dt;
    this.timeSinceEvent = Math.max(this.timeSinceEvent, this.getQuietHoldSec());
    if (this.noiseBurst > 0) {
      this.noiseBurst = Math.max(0, this.noiseBurst - dt * 0.75);
    }
    if (this.creakBurst > 0) {
      this.creakBurst = Math.max(0, this.creakBurst - dt * 0.7);
    }
    if (this.level > 0) {
      this.level = Math.max(0, this.level - rate * dt);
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
      patrolSpeedMult: 1 + alertT * 0.25 + agitatedT * 0.82 + derangedT * 0.35, // 1.00 -> 2.42 (2.20 m/s at 0.80)
      searchSpeedMult: 1 + alertT * 0.12 + agitatedT * 0.22 + derangedT * 0.26, // 1.00 -> 1.60 (sub-spot 2.20 m/s at 0.80)
      chaseSpeedMult: 1 + agitatedT * 0.075 + derangedT * 0.125, // 1.00 -> 1.20 (2.20 m/s at 0.80)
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
    this.clock = 0;
    this.timeSinceEvent = 12;
    this.isCooling = false;
    this.lastNoiseHeatTime = -999;
    this.noiseBurst = 0;
    this.lastCreakHeatTime = -999;
    this.creakBurst = 0;
    this.lastSpotHeatTime = -999;
    this.lastHideHeatTime = -999;
  }
}
