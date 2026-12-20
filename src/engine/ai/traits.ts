import type { SimpleEnemyAIOptions } from './types';

export interface EnemyTraits {
  /** Eyes stay permanently shut; zero sight, FOV cone hidden, relies on hearing/sense. */
  blind?: boolean;
  /** Completely ignores all sounds and distractions. */
  deaf?: boolean;
  /** Greatly amplifies hearing range and sensitivity to faint noises. */
  keenHearing?: boolean;
  /** Extended sight range and wider FOV cone. */
  eagleEye?: boolean;
  /** Narrow focused cone of vision. */
  tunnelVision?: boolean;
  /** Very short vision distance; must be close to spot the player. */
  shortSighted?: boolean;
  /** Senses nearby players within close radius even when facing away or blind. */
  bloodhound?: boolean;
  /** Ignores partial/peripheral glimpses; requires full exposure to detect. */
  noPeripheral?: boolean;
  /** Eyes never blink (always locked wide open). */
  noBlink?: boolean;
  /** Droopy heavy eyelids and slower movement. */
  sleepy?: boolean;
  /** Eyes stay locked straight ahead without sweeping side to side. */
  lockedEyes?: boolean;
  /** Weeping-Angel style: freezes completely while the player looks directly at it with LOS. */
  freezeWhenWatched?: boolean;
  /** Retreats slowly away when the player stares at it; advances only when unseen. */
  shy?: boolean;
  /** Stands still at its spawn post during patrol; activates only when provoked. */
  ambusher?: boolean;
  /** Gradually accelerates while chasing (up to +enrageMaxBonus). */
  enraged?: boolean;
  /** Longer lose-sight grace, longer unreachable patience, faster chase. */
  relentless?: boolean;
  /** Longer search duration and wider room sweep. */
  patient?: boolean;
  /** Very short search and tight lose-sight grace window. */
  impatient?: boolean;
  /** Doubles suspicion/awareness buildup rate on sight. */
  paranoid?: boolean;
  /** Cannot open closed doors automatically. */
  noDoors?: boolean;
  /** Opens doors from a much greater distance. */
  doorBuster?: boolean;
  /** Non-blocking capsule: walks without pushing the player back. */
  intangible?: boolean;
  /** Hides the floor FOV cone while keeping normal vision intact. */
  hideFov?: boolean;
  /** Numeric multipliers & visual customization */
  speedMultiplier?: number;
  sightMultiplier?: number;
  hearingMultiplier?: number;
  senseRadius?: number;
  enrageMaxBonus?: number;
  watchConeRad?: number;
  watchMaxDist?: number;
  scale?: number;
  opacity?: number;
  bodyColor?: number;
  searchBodyColor?: number;
  chaseBodyColor?: number;
  eyeColor?: number;
  fovColor?: number;
}

export type EnemyTraitFlagKey = {
  [K in keyof EnemyTraits]-?: EnemyTraits[K] extends boolean | undefined ? K : never;
}[keyof EnemyTraits];

export interface EnemyTraitMeta {
  key: EnemyTraitFlagKey;
  label: string;
  category: 'Senses' | 'Eyes' | 'Behavior' | 'Doors & Body';
  description: string;
}

export const AI_TRAIT_META: readonly EnemyTraitMeta[] = Object.freeze([
  { key: 'blind', label: 'Blind', category: 'Senses', description: 'Eyes stay shut, zero vision, hunts by sound.' },
  { key: 'deaf', label: 'Deaf', category: 'Senses', description: 'Ignores every noise and distraction.' },
  { key: 'keenHearing', label: 'Keen Hearing', category: 'Senses', description: 'Hears drops & footsteps from far away.' },
  { key: 'eagleEye', label: 'Eagle Eye', category: 'Senses', description: 'Longer sight range and wider FOV cone.' },
  { key: 'tunnelVision', label: 'Tunnel Vision', category: 'Senses', description: 'Narrow focused sight cone.' },
  { key: 'shortSighted', label: 'Short-Sighted', category: 'Senses', description: 'Must be close to see the player.' },
  { key: 'bloodhound', label: 'Bloodhound', category: 'Senses', description: 'Senses nearby players in 360° radius.' },
  { key: 'noPeripheral', label: 'No Peripheral', category: 'Senses', description: 'Needs clear full exposure to spot.' },
  { key: 'noBlink', label: 'No Blink', category: 'Eyes', description: 'Eyes stay permanently wide open.' },
  { key: 'sleepy', label: 'Sleepy', category: 'Eyes', description: 'Heavy droopy lids and slower pace.' },
  { key: 'lockedEyes', label: 'Locked Gaze', category: 'Eyes', description: 'Eyes stare strictly forward.' },
  { key: 'hideFov', label: 'Hide FOV', category: 'Eyes', description: 'Hides the floor vision cone.' },
  { key: 'freezeWhenWatched', label: 'Freeze Watched', category: 'Behavior', description: 'Stops dead when you look at it.' },
  { key: 'shy', label: 'Shy', category: 'Behavior', description: 'Backs away slowly when watched.' },
  { key: 'ambusher', label: 'Ambusher', category: 'Behavior', description: 'Waits motionless until triggered.' },
  { key: 'enraged', label: 'Enraged', category: 'Behavior', description: 'Accelerates the longer it chases.' },
  { key: 'relentless', label: 'Relentless', category: 'Behavior', description: 'Never drops chase easily.' },
  { key: 'patient', label: 'Patient', category: 'Behavior', description: 'Searches longer over a wider area.' },
  { key: 'impatient', label: 'Impatient', category: 'Behavior', description: 'Gives up searching quickly.' },
  { key: 'paranoid', label: 'Paranoid', category: 'Behavior', description: 'Reacts twice as fast to sightings.' },
  { key: 'noDoors', label: 'No Doors', category: 'Doors & Body', description: 'Cannot open closed doors.' },
  { key: 'doorBuster', label: 'Door Buster', category: 'Doors & Body', description: 'Opens doors from far away.' },
  { key: 'intangible', label: 'Intangible', category: 'Doors & Body', description: 'Passes without pushing the player.' },
]);

export type EnemyAIPresetId =
  | 'stalker'
  | 'blindListener'
  | 'deafSentinel'
  | 'weepingWatcher'
  | 'bloodhound'
  | 'ambusher'
  | 'sprinter'
  | 'ghostWraith'
  | 'paranoidHunter'
  | 'sleepyGuard';

export interface EnemyAIPreset {
  id: EnemyAIPresetId;
  name: string;
  description: string;
  traits: EnemyTraits;
  options?: Partial<SimpleEnemyAIOptions>;
}

export const AI_PRESETS: Readonly<Record<EnemyAIPresetId, EnemyAIPreset>> = Object.freeze({
  stalker: {
    id: 'stalker',
    name: 'Stalker (Default)',
    description: 'Standard house-horror patrol and chase behavior.',
    traits: {},
  },
  blindListener: {
    id: 'blindListener',
    name: 'Blind Listener',
    description: 'Eyes permanently shut. Zero sight, extreme hearing.',
    traits: {
      blind: true,
      keenHearing: true,
      bloodhound: true,
      senseRadius: 1.8,
      patient: true,
      bodyColor: 0x8d8983,
      chaseBodyColor: 0x5c4742,
    },
  },
  deafSentinel: {
    id: 'deafSentinel',
    name: 'Deaf Sentinel',
    description: 'Completely deaf, sharp long-range vision, never blinks.',
    traits: {
      deaf: true,
      eagleEye: true,
      noBlink: true,
      eyeColor: 0xcbe8ff,
      bodyColor: 0x9aa9bd,
    },
  },
  weepingWatcher: {
    id: 'weepingWatcher',
    name: 'Weeping Watcher',
    description: 'Freezes whenever you look directly at it. Fast when unseen.',
    traits: {
      freezeWhenWatched: true,
      noBlink: true,
      lockedEyes: true,
      speedMultiplier: 1.45,
      hideFov: true,
      bodyColor: 0xbec5cf,
      chaseBodyColor: 0x717985,
      eyeColor: 0xffffff,
    },
  },
  bloodhound: {
    id: 'bloodhound',
    name: 'Bloodhound',
    description: 'Short-sighted but tracks nearby players with 360° sense and strong hearing.',
    traits: {
      shortSighted: true,
      keenHearing: true,
      bloodhound: true,
      senseRadius: 3.4,
      relentless: true,
      speedMultiplier: 1.1,
      bodyColor: 0x9e5e54,
      chaseBodyColor: 0x6b2820,
      fovColor: 0xffb3a7,
    },
  },
  ambusher: {
    id: 'ambusher',
    name: 'Ambusher',
    description: 'Stands silently at its post until provoked, then sprints.',
    traits: {
      ambusher: true,
      paranoid: true,
      tunnelVision: true,
      enraged: true,
      impatient: true,
      bodyColor: 0x6c7566,
      chaseBodyColor: 0x3b4d37,
    },
  },
  sprinter: {
    id: 'sprinter',
    name: 'Enraged Sprinter',
    description: 'Builds terrifying speed the longer it keeps chasing you.',
    traits: {
      enraged: true,
      enrageMaxBonus: 0.75,
      relentless: true,
      doorBuster: true,
      speedMultiplier: 1.2,
      bodyColor: 0xa87c5b,
      chaseBodyColor: 0x733224,
    },
  },
  ghostWraith: {
    id: 'ghostWraith',
    name: 'Blind Phantom',
    description: 'Translucent intangible wraith with shut eyes that drifts toward noise.',
    traits: {
      blind: true,
      keenHearing: true,
      intangible: true,
      opacity: 0.48,
      scale: 1.06,
      bodyColor: 0xa5b4fc,
      searchBodyColor: 0x818cf8,
      chaseBodyColor: 0x6366f1,
      speedMultiplier: 0.92,
    },
  },
  paranoidHunter: {
    id: 'paranoidHunter',
    name: 'Paranoid Hunter',
    description: 'Spotlights every movement fast and searches relentlessly.',
    traits: {
      paranoid: true,
      patient: true,
      keenHearing: true,
      eagleEye: true,
      bodyColor: 0xb8a378,
    },
  },
  sleepyGuard: {
    id: 'sleepyGuard',
    name: 'Sleepy Guard',
    description: 'Heavy drooping lids, slow patrol, easy to slip past quietly.',
    traits: {
      sleepy: true,
      shortSighted: true,
      impatient: true,
      speedMultiplier: 0.78,
      bodyColor: 0x8e929e,
    },
  },
});

export function hasAnyTrait(traits?: EnemyTraits): boolean {
  if (!traits) return false;
  for (const key in traits) {
    const v = traits[key as keyof EnemyTraits];
    if (v !== undefined && v !== false) return true;
  }
  return false;
}

export function getActiveTraitFlags(traits?: EnemyTraits): EnemyTraitFlagKey[] {
  if (!traits) return [];
  const out: EnemyTraitFlagKey[] = [];
  for (let i = 0; i < AI_TRAIT_META.length; i++) {
    const k = AI_TRAIT_META[i].key;
    if (traits[k]) out.push(k);
  }
  return out;
}

/**
 * Pure translation from trait flags/multipliers into SimpleEnemyAIOptions.
 * Leaves every field untouched when traits are empty so vanilla AI stays 1:1.
 */
export function applyTraitsToAIOptions(
  base: SimpleEnemyAIOptions,
  traits?: EnemyTraits,
): SimpleEnemyAIOptions {
  if (!traits || !hasAnyTrait(traits)) return base;

  const out: SimpleEnemyAIOptions = { ...base, traits: { ...traits } };
  let speedMult = traits.speedMultiplier ?? 1;
  let sightMult = traits.sightMultiplier ?? 1;
  let hearingMult = traits.hearingMultiplier ?? (out.hearingMultiplier ?? 1);

  if (traits.sleepy) speedMult *= 0.84;
  if (traits.relentless) speedMult *= 1.08;
  if (traits.eagleEye) {
    sightMult *= 1.38;
    out.fovHalfAngleRad = Math.min(1.45, (out.fovHalfAngleRad ?? 1.08) * 1.22);
  }
  if (traits.tunnelVision) {
    out.fovHalfAngleRad = Math.max(0.32, (out.fovHalfAngleRad ?? 1.08) * 0.56);
  }
  if (traits.shortSighted) {
    sightMult *= 0.52;
  }

  if (speedMult !== 1) {
    out.patrolSpeed = (out.patrolSpeed ?? 1.05) * speedMult;
    out.searchSpeed = (out.searchSpeed ?? 1.72) * speedMult;
    out.chaseSpeed = (out.chaseSpeed ?? 2.02) * speedMult;
  }

  if (traits.blind) {
    out.sightRangeStand = 0;
    out.sightRangeCrouch = 0;
  } else if (sightMult !== 1) {
    out.sightRangeStand = (out.sightRangeStand ?? 12.2) * sightMult;
    out.sightRangeCrouch = (out.sightRangeCrouch ?? 6.8) * sightMult;
  }

  if (traits.deaf) {
    hearingMult = 0;
  } else if (traits.keenHearing) {
    hearingMult *= 1.85;
  }
  out.hearingMultiplier = hearingMult;

  if (traits.bloodhound || traits.senseRadius !== undefined) {
    const r = traits.senseRadius ?? 2.4;
    out.senseRangeStand = Math.max(out.senseRangeStand ?? 0, r);
    out.senseRangeCrouch = Math.max(out.senseRangeCrouch ?? 0, r * 0.72);
  }

  if (traits.relentless) {
    out.loseSightGrace = Math.max(out.loseSightGrace ?? 0.9, 2.2);
    out.unreachableGiveUpTime = Math.max(out.unreachableGiveUpTime ?? 1.35, 3.0);
  }
  if (traits.patient) {
    out.searchDuration = Math.max(out.searchDuration ?? 3.2, 6.2);
    out.searchSweepRadius = Math.max(out.searchSweepRadius ?? 2.6, 4.2);
  }
  if (traits.impatient) {
    out.searchDuration = Math.min(out.searchDuration ?? 3.2, 1.4);
    out.loseSightGrace = Math.min(out.loseSightGrace ?? 0.9, 0.45);
  }
  if (traits.noDoors) {
    out.autoOpenDoors = false;
  } else if (traits.doorBuster) {
    out.autoOpenDoors = true;
    out.doorOpenRange = Math.max(out.doorOpenRange ?? 1.65, 2.6);
  }

  return out;
}
