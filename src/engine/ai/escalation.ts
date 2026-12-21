export type EscalationTier = 'calm' | 'suspicious' | 'hunting' | 'paranoid';

export interface EscalationModifiers {
  level: number;
  tier: EscalationTier;
  patrolSpeedMult: number;
  searchSpeedMult: number;
  turnRateMult: number;
  pauseMult: number;
  awarenessRateMult: number;
  trapCooldownMult: number;
  doorDelayMult: number;
}

/**
 * Tracks how worked up / paranoid the enemy has become during the encounter.
 * Rises from sightings, loud noises, creaks, and trap snaps; decays slowly when
 * things stay quiet so tension ebbs and flows fairly.
 */
export class EnemyEscalationSystem {
  private level = 0;
  private readonly calmDecayPerSec = 0.011;
  private readonly quietHoldSec = 4.5;
  private timeSinceEvent = 10;
  private isCooling = false;

  public getLevel(): number {
    return this.level;
  }

  public getQuietHoldSec(): number {
    return this.quietHoldSec;
  }

  public getQuietHoldProgress(): number {
    return Math.min(1, Math.max(0, this.timeSinceEvent / this.quietHoldSec));
  }

  public getQuietHoldRemainingSec(): number {
    return Math.max(0, this.quietHoldSec - this.timeSinceEvent);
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
    this.addHeat(dt * 0.14);
  }

  public onNoise(loudness: number): void {
    const clamped = Math.min(1, Math.max(0, loudness));
    this.addHeat(0.05 + clamped * 0.085);
  }

  public onCreak(): void {
    this.addHeat(0.11);
  }

  public onTrapSnap(): void {
    this.addHeat(0.26);
  }

  public update(dt: number, isQuietState: boolean): void {
    if (dt <= 0) return;
    this.timeSinceEvent += dt;
    if (isQuietState && this.timeSinceEvent >= this.quietHoldSec && this.level > 0) {
      this.level = Math.max(0, this.level - this.calmDecayPerSec * dt);
      this.isCooling = this.level > 0;
    } else {
      this.isCooling = false;
    }
  }

  public getModifiers(): EscalationModifiers {
    const l = this.level;
    return {
      level: l,
      tier: this.getTier(),
      patrolSpeedMult: 1 + l * 0.22,
      searchSpeedMult: 1 + l * 0.26,
      turnRateMult: 1 + l * 0.28,
      pauseMult: 1 - l * 0.32,
      awarenessRateMult: 1 + l * 0.42,
      trapCooldownMult: 1 - l * 0.28,
      doorDelayMult: 1 - l * 0.2,
    };
  }

  public reset(): void {
    this.level = 0;
    this.timeSinceEvent = 10;
    this.isCooling = false;
  }
}
