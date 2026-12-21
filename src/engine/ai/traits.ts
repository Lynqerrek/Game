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
  /** 360-degree vision cone (still respects LOS walls/doors). */
  omniVision?: boolean;
  /** Sees the player through walls and doors (ignores LOS occlusion). */
  xrayVision?: boolean;
  /** Instant chase lock the moment any pixel is seen (skips awareness buildup and stare pause). */
  alertOnSight?: boolean;
  /** Hunts, searches, and stares dramatically but never enters attack/caught state. */
  pacifist?: boolean;
  /** Blazing chase speed, instant lock, and never gives up on unreachable spots. */
  berserker?: boolean;
  /** Creeps slowly on patrol/search, then sprints fast during chase. */
  stalkerPace?: boolean;
  /** Unpredictably surges speed up/down and keeps jittery alertness. */
  erratic?: boolean;
  /** Never pauses at waypoints; prowls continuously without stopping. */
  tireless?: boolean;
  /** Almost instantly forgets where the player ran once LOS breaks. */
  memoryLoss?: boolean;
  /** Breaks off chase/search and returns home if lured beyond territorialRadius. */
  territorial?: boolean;
  /** Runs away from loud noises instead of rushing toward them. */
  coward?: boolean;
  /** Blinks frequently, creating short blind windows for stealth players. */
  rapidBlink?: boolean;
  /** Permanently wide-eyed manic stare. */
  wideEyes?: boolean;
  /** Blank, emotionless doll stare with zero focus or shock. */
  deadEyes?: boolean;
  /** Unsettling inward-converged gaze even from afar. */
  crossEyed?: boolean;
  /** Low, crouched silhouette with lowered eye height. */
  crawler?: boolean;
  /** Towering silhouette with raised eye height. */
  giant?: boolean;
  /** Pitch-dark silhouette body with muted pale eyes. */
  shadowForm?: boolean;
  /** Cannot see crouching players at all. */
  motionBlind?: boolean;
  /** Blind within 2m point-blank range (relies on spotting from afar). */
  farSightOnly?: boolean;
  /** Ignores quiet noises; only reacts to loud events (loudness >= 0.72). */
  tunnelHearing?: boolean;
  /** Doubles search duration whenever investigating a sound event. */
  echoHunter?: boolean;
  /** Boosted night/crouch vision with extended sight range. */
  nightVision?: boolean;
  /** Keeps eyes slowly tracking toward the player's direction even behind cover. */
  sixthSense?: boolean;
  /** Glowing crimson pupils even during patrol. */
  glowingRedEyes?: boolean;
  /** Nervous erratic eye darts and pulsing focus. */
  twitchyEyes?: boolean;
  /** Permanently angles gaze sideways (creepy side-eye). */
  sideEye?: boolean;
  /** Keeps gaze pitched upward toward balconies and rafters. */
  upwardGaze?: boolean;
  /** Keeps gaze pitched downward scanning floors and crouch lanes. */
  downwardGaze?: boolean;
  /** Slow eerie long blinks leaving wider blind windows. */
  slowBlink?: boolean;
  /** Freezes while the player stands still (T-Rex style detection). */
  stalkerFreeze?: boolean;
  /** Holds a dramatic 1.8s stare on spot before starting chase sprint. */
  sniperChase?: boolean;
  /** Breaks off briefly after closing inside 2.2m to loop back around. */
  hitAndRun?: boolean;
  /** Weaves unpredictably side-to-side while chasing. */
  zigzag?: boolean;
  /** Takes extra-long calm pauses at patrol waypoints. */
  lazy?: boolean;
  /** Ultra-fast restless prowl with zero waypoint pause and snappy turns. */
  hyper?: boolean;
  /** Mirrors the player's look direction when nearby. */
  mirrorGaze?: boolean;
  /** Creeps slowly when watched, sprints fast when your back is turned. */
  stalkFromBehind?: boolean;
  /** Opens doors from an extra-long distance (3.8m). */
  doorHunter?: boolean;
  /** Extremely tiny 0.48x silhouette with low eye height. */
  tinyTerror?: boolean;
  /** Towering 1.48x giant silhouette. */
  titan?: boolean;
  /** Ghostly ultra-translucent body (28% opacity). */
  spectral?: boolean;
  /** Haunted hologram flicker toggling visibility on/off rhythmically. */
  flicker?: boolean;
  /** Occasional explosive speed lunge burst every few seconds in chase. */
  leaper?: boolean;
  /** Intangible ghost that also ignores doors completely. */
  ghostWalk?: boolean;
  /** Numeric multipliers & visual customization */
  speedMultiplier?: number;
  sightMultiplier?: number;
  hearingMultiplier?: number;
  senseRadius?: number;
  enrageMaxBonus?: number;
  territorialRadius?: number;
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
  { key: 'omniVision', label: '360° Vision', category: 'Senses', description: 'Sees all around itself with LOS.' },
  { key: 'xrayVision', label: 'X-Ray Sight', category: 'Senses', description: 'Sees the player straight through walls.' },
  { key: 'alertOnSight', label: 'Instant Alert', category: 'Senses', description: 'Locks chase instantly with zero buildup.' },
  { key: 'noBlink', label: 'No Blink', category: 'Eyes', description: 'Eyes stay permanently wide open.' },
  { key: 'rapidBlink', label: 'Rapid Blink', category: 'Eyes', description: 'Blinks often, opening brief blind windows.' },
  { key: 'sleepy', label: 'Sleepy', category: 'Eyes', description: 'Heavy droopy lids and slower pace.' },
  { key: 'lockedEyes', label: 'Locked Gaze', category: 'Eyes', description: 'Eyes stare strictly forward.' },
  { key: 'wideEyes', label: 'Wide Eyes', category: 'Eyes', description: 'Permanently wide manic stare.' },
  { key: 'deadEyes', label: 'Dead Eyes', category: 'Eyes', description: 'Blank emotionless doll gaze.' },
  { key: 'crossEyed', label: 'Cross-Eyed', category: 'Eyes', description: 'Inward converged unsettling stare.' },
  { key: 'hideFov', label: 'Hide FOV', category: 'Eyes', description: 'Hides the floor vision cone.' },
  { key: 'freezeWhenWatched', label: 'Freeze Watched', category: 'Behavior', description: 'Stops dead when you look at it.' },
  { key: 'shy', label: 'Shy', category: 'Behavior', description: 'Backs away slowly when watched.' },
  { key: 'ambusher', label: 'Ambusher', category: 'Behavior', description: 'Waits motionless until triggered.' },
  { key: 'territorial', label: 'Territorial', category: 'Behavior', description: 'Returns home if lured too far away.' },
  { key: 'coward', label: 'Coward', category: 'Behavior', description: 'Flees away from loud noises.' },
  { key: 'pacifist', label: 'Pacifist', category: 'Behavior', description: 'Chases & stares without attacking.' },
  { key: 'berserker', label: 'Berserker', category: 'Behavior', description: 'Blazing chase speed, never backs off.' },
  { key: 'stalkerPace', label: 'Stalker Pace', category: 'Behavior', description: 'Slow creep patrolling, fast sprint chasing.' },
  { key: 'erratic', label: 'Erratic', category: 'Behavior', description: 'Surges speed unpredictably.' },
  { key: 'tireless', label: 'Tireless', category: 'Behavior', description: 'Never pauses at patrol waypoints.' },
  { key: 'memoryLoss', label: 'Short Memory', category: 'Behavior', description: 'Forgets you quickly when sight breaks.' },
  { key: 'enraged', label: 'Enraged', category: 'Behavior', description: 'Accelerates the longer it chases.' },
  { key: 'relentless', label: 'Relentless', category: 'Behavior', description: 'Never drops chase easily.' },
  { key: 'patient', label: 'Patient', category: 'Behavior', description: 'Searches longer over a wider area.' },
  { key: 'impatient', label: 'Impatient', category: 'Behavior', description: 'Gives up searching quickly.' },
  { key: 'paranoid', label: 'Paranoid', category: 'Behavior', description: 'Reacts twice as fast to sightings.' },
  { key: 'noDoors', label: 'No Doors', category: 'Doors & Body', description: 'Cannot open closed doors.' },
  { key: 'doorBuster', label: 'Door Buster', category: 'Doors & Body', description: 'Opens doors from far away.' },
  { key: 'intangible', label: 'Intangible', category: 'Doors & Body', description: 'Passes without pushing the player.' },
  { key: 'crawler', label: 'Crawler', category: 'Doors & Body', description: 'Low crouching body and eye height.' },
  { key: 'giant', label: 'Giant', category: 'Doors & Body', description: 'Towering silhouette and raised eyes.' },
  { key: 'shadowForm', label: 'Shadow Form', category: 'Doors & Body', description: 'Pitch-dark silhouette appearance.' },
  { key: 'motionBlind', label: 'Crouch-Blind', category: 'Senses', description: 'Cannot see crouching players at all.' },
  { key: 'farSightOnly', label: 'Far-Sight Only', category: 'Senses', description: 'Blind closer than 2m point-blank.' },
  { key: 'tunnelHearing', label: 'Loud Only', category: 'Senses', description: 'Only hears loud noises (>= 0.72).' },
  { key: 'echoHunter', label: 'Echo Hunter', category: 'Senses', description: 'Searches twice as long after noises.' },
  { key: 'nightVision', label: 'Night Vision', category: 'Senses', description: 'Enhanced crouch & long-range vision.' },
  { key: 'sixthSense', label: 'Sixth Sense', category: 'Senses', description: 'Eyes drift subtly toward player behind cover.' },
  { key: 'glowingRedEyes', label: 'Red Eyes', category: 'Eyes', description: 'Glowing crimson pupils in all moods.' },
  { key: 'twitchyEyes', label: 'Twitchy Eyes', category: 'Eyes', description: 'Rapid nervous eye darts and shock pulses.' },
  { key: 'sideEye', label: 'Side-Eye', category: 'Eyes', description: 'Permanently looks sideways obliquely.' },
  { key: 'upwardGaze', label: 'Upward Gaze', category: 'Eyes', description: 'Scans upward toward high balconies.' },
  { key: 'downwardGaze', label: 'Downward Gaze', category: 'Eyes', description: 'Scans downward toward crouch paths.' },
  { key: 'slowBlink', label: 'Slow Blink', category: 'Eyes', description: 'Longer eerie blinks with wider blind gaps.' },
  { key: 'stalkerFreeze', label: 'T-Rex Vision', category: 'Behavior', description: 'Freezes when you stand completely still.' },
  { key: 'sniperChase', label: 'Long Stare', category: 'Behavior', description: 'Holds a 1.8s dread stare before sprinting.' },
  { key: 'hitAndRun', label: 'Hit & Run', category: 'Behavior', description: 'Loops away briefly after closing near.' },
  { key: 'zigzag', label: 'Zigzag', category: 'Behavior', description: 'Weaves side-to-side while chasing.' },
  { key: 'lazy', label: 'Lazy', category: 'Behavior', description: 'Takes long idle pauses at waypoints.' },
  { key: 'hyper', label: 'Hyper', category: 'Behavior', description: 'Fast relentless prowl with snappy turns.' },
  { key: 'mirrorGaze', label: 'Mirror Gaze', category: 'Behavior', description: 'Matches your look angle when nearby.' },
  { key: 'stalkFromBehind', label: 'Backstabber', category: 'Behavior', description: 'Slow when watched, sprints when unseen.' },
  { key: 'leaper', label: 'Leaper', category: 'Behavior', description: 'Surges forward in sudden lunge bursts.' },
  { key: 'doorHunter', label: 'Door Hunter', category: 'Doors & Body', description: 'Opens doors from 3.8m away.' },
  { key: 'tinyTerror', label: 'Tiny', category: 'Doors & Body', description: 'Tiny 0.48x hard-to-spot ankle stalker.' },
  { key: 'titan', label: 'Titan', category: 'Doors & Body', description: 'Massive 1.48x towering colossus.' },
  { key: 'spectral', label: 'Spectral', category: 'Doors & Body', description: 'Ultra-translucent ghostly body (28%).' },
  { key: 'flicker', label: 'Flicker', category: 'Doors & Body', description: 'Blinks in & out like a haunted tape.' },
  { key: 'ghostWalk', label: 'Ghost Walk', category: 'Doors & Body', description: 'Intangible body that ignores doors.' },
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
  | 'sleepyGuard'
  | 'omniWatcher'
  | 'xrayReaper'
  | 'berserkerBrute'
  | 'shadowCrawler'
  | 'cowardGhost'
  | 'pacifistStalker'
  | 'tinyMenace'
  | 'titanColossus'
  | 'flickerSpecter'
  | 'backstabber'
  | 'trexHunter'
  | 'hyperZigzag'
  | 'sniperPhantom'
  | 'redEyeMirror';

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
  omniWatcher: {
    id: 'omniWatcher',
    name: 'Omni-Watcher',
    description: 'Sees 360° all around itself with wide manic unblinking eyes.',
    traits: {
      omniVision: true,
      wideEyes: true,
      noBlink: true,
      crossEyed: true,
      hideFov: true,
      bodyColor: 0xa694c9,
      chaseBodyColor: 0x563982,
      eyeColor: 0xf7e8ff,
    },
  },
  xrayReaper: {
    id: 'xrayReaper',
    name: 'X-Ray Reaper',
    description: 'Sees you through walls and doors with dead, emotionless eyes.',
    traits: {
      xrayVision: true,
      deadEyes: true,
      shortSighted: true,
      stalkerPace: true,
      hideFov: true,
      shadowForm: true,
      bodyColor: 0x1e222b,
      searchBodyColor: 0x262c38,
      chaseBodyColor: 0x3b151a,
      eyeColor: 0xdce6f5,
    },
  },
  berserkerBrute: {
    id: 'berserkerBrute',
    name: 'Giant Berserker',
    description: 'Towering brute that locks chase instantly and busts doors wide.',
    traits: {
      giant: true,
      berserker: true,
      doorBuster: true,
      alertOnSight: true,
      wideEyes: true,
      bodyColor: 0x7d3b32,
      chaseBodyColor: 0x521610,
      scale: 1.28,
    },
  },
  shadowCrawler: {
    id: 'shadowCrawler',
    name: 'Shadow Crawler',
    description: 'Low, fast dark stalker that creeps quietly then sprints.',
    traits: {
      crawler: true,
      shadowForm: true,
      stalkerPace: true,
      tireless: true,
      rapidBlink: true,
      keenHearing: true,
      bodyColor: 0x181b22,
      searchBodyColor: 0x232732,
      chaseBodyColor: 0x2f181c,
      eyeColor: 0xe6e6e6,
      scale: 0.72,
    },
  },
  cowardGhost: {
    id: 'cowardGhost',
    name: 'Skittish Phantom',
    description: 'Translucent spirit that flees away from loud sounds and drops.',
    traits: {
      coward: true,
      shy: true,
      intangible: true,
      rapidBlink: true,
      keenHearing: true,
      opacity: 0.52,
      bodyColor: 0x8ad6c7,
      searchBodyColor: 0x5bb5a5,
      chaseBodyColor: 0x397a70,
    },
  },
  pacifistStalker: {
    id: 'pacifistStalker',
    name: 'Harmless Observer',
    description: 'Stalks, searches, and stares at you endlessly but never attacks.',
    traits: {
      pacifist: true,
      patient: true,
      crossEyed: true,
      noBlink: true,
      bodyColor: 0x9aa4b2,
      chaseBodyColor: 0x62738c,
    },
  },
  tinyMenace: {
    id: 'tinyMenace',
    name: 'Tiny Menace',
    description: 'Half-size hyper ankle-biter that zigzags fast and leaps.',
    traits: {
      tinyTerror: true,
      hyper: true,
      zigzag: true,
      leaper: true,
      glowingRedEyes: true,
      scale: 0.48,
      bodyColor: 0x6e2b2b,
      chaseBodyColor: 0x451212,
    },
  },
  titanColossus: {
    id: 'titanColossus',
    name: 'Titan Colossus',
    description: 'Massive 1.48x giant with long reach, heavy stride, and door-hunter.',
    traits: {
      titan: true,
      doorHunter: true,
      relentless: true,
      downwardGaze: true,
      speedMultiplier: 0.85,
      scale: 1.48,
      bodyColor: 0x47423d,
      chaseBodyColor: 0x331c1a,
    },
  },
  flickerSpecter: {
    id: 'flickerSpecter',
    name: 'Corrupted Specter',
    description: 'Flickering spectral ghost that phases quietly through crowds.',
    traits: {
      flicker: true,
      spectral: true,
      ghostWalk: true,
      sixthSense: true,
      twitchyEyes: true,
      hideFov: true,
      opacity: 0.3,
      bodyColor: 0x94c4ff,
      chaseBodyColor: 0x5282c4,
    },
  },
  backstabber: {
    id: 'backstabber',
    name: 'Backstabber',
    description: 'Creeps slowly when you watch it, sprints fast when your back turns.',
    traits: {
      stalkFromBehind: true,
      alertOnSight: true,
      sideEye: true,
      shadowForm: true,
      hideFov: true,
    },
  },
  trexHunter: {
    id: 'trexHunter',
    name: 'T-Rex Hunter',
    description: 'Freezes when you stand dead still; hunts ruthlessly if you move.',
    traits: {
      stalkerFreeze: true,
      motionBlind: true,
      echoHunter: true,
      keenHearing: true,
      wideEyes: true,
      bodyColor: 0x6b7054,
      chaseBodyColor: 0x3f472c,
    },
  },
  hyperZigzag: {
    id: 'hyperZigzag',
    name: 'Manic Jitter',
    description: 'Hyperactive, twitchy, erratic zigzagging nightmare.',
    traits: {
      hyper: true,
      zigzag: true,
      erratic: true,
      twitchyEyes: true,
      rapidBlink: true,
      leaper: true,
      bodyColor: 0xc2994a,
      chaseBodyColor: 0x8f3a1e,
    },
  },
  sniperPhantom: {
    id: 'sniperPhantom',
    name: 'Dread Stare',
    description: 'Spots from afar, locks a terrifying 1.8s stare, then lunges.',
    traits: {
      sniperChase: true,
      eagleEye: true,
      nightVision: true,
      glowingRedEyes: true,
      noBlink: true,
      bodyColor: 0x2b2d38,
      chaseBodyColor: 0x59151d,
    },
  },
  redEyeMirror: {
    id: 'redEyeMirror',
    name: 'Puppet Mirror',
    description: 'Eerie red-eyed mimic that mirrors your look direction nearby.',
    traits: {
      mirrorGaze: true,
      glowingRedEyes: true,
      deadEyes: true,
      pacifist: true,
      sixthSense: true,
      bodyColor: 0xbdb9b2,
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
  const safeNonNeg = (v: number | undefined, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : fallback;
  let speedMult = safeNonNeg(traits.speedMultiplier, 1);
  let sightMult = safeNonNeg(traits.sightMultiplier, 1);
  let hearingMult = safeNonNeg(traits.hearingMultiplier, safeNonNeg(out.hearingMultiplier, 1));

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
    out.sightRangeStand = (out.sightRangeStand ?? 19.5) * sightMult;
    out.sightRangeCrouch = (out.sightRangeCrouch ?? 10.5) * sightMult;
  }

  if (traits.deaf) {
    hearingMult = 0;
  } else if (traits.keenHearing) {
    hearingMult *= 1.85;
  }
  out.hearingMultiplier = hearingMult;

  if (traits.bloodhound || traits.senseRadius !== undefined) {
    const r = safeNonNeg(traits.senseRadius, 2.4);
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
    out.doorOpenDelay = 0;
  }

  if (traits.omniVision) {
    out.fovHalfAngleRad = Math.PI;
  }
  if (traits.stalkerPace) {
    out.patrolSpeed = (out.patrolSpeed ?? 1.05) * 0.72;
    out.searchSpeed = (out.searchSpeed ?? 1.72) * 0.85;
    out.chaseSpeed = (out.chaseSpeed ?? 2.02) * 1.38;
  }
  if (traits.berserker) {
    out.chaseSpeed = (out.chaseSpeed ?? 2.02) * 1.48;
    out.turnRateChase = Math.max(out.turnRateChase ?? 7.0, 10.5);
    out.unreachableGiveUpTime = Math.max(out.unreachableGiveUpTime ?? 1.35, 9.0);
    out.loseSightGrace = Math.max(out.loseSightGrace ?? 0.9, 2.8);
  }
  if (traits.memoryLoss) {
    out.loseSightGrace = Math.min(out.loseSightGrace ?? 0.9, 0.15);
    out.searchDuration = Math.min(out.searchDuration ?? 3.2, 0.95);
    out.searchSubSpots = 0;
  }
  if (traits.crawler && traits.giant !== true) {
    out.eyeHeight = Math.min(out.eyeHeight ?? 1.48, 0.96);
    if (traits.scale === undefined) out.traits = { ...out.traits, scale: 0.72 };
  } else if (traits.giant && traits.crawler !== true) {
    out.eyeHeight = Math.max(out.eyeHeight ?? 1.48, 1.88);
    if (traits.scale === undefined) out.traits = { ...out.traits, scale: 1.28 };
  }
  if (traits.shadowForm) {
    out.traits = {
      ...out.traits,
      bodyColor: traits.bodyColor ?? 0x181b22,
      searchBodyColor: traits.searchBodyColor ?? 0x222632,
      chaseBodyColor: traits.chaseBodyColor ?? 0x2f181c,
    };
  }
  if (traits.motionBlind) {
    out.sightRangeCrouch = 0;
  }
  if (traits.nightVision) {
    out.sightRangeStand = (out.sightRangeStand ?? 19.5) * 1.45;
    out.sightRangeCrouch = (out.sightRangeCrouch ?? 10.5) * 1.65;
  }
  if (traits.echoHunter) {
    out.searchDuration = Math.max(out.searchDuration ?? 3.2, 6.4);
  }
  if (traits.hyper) {
    out.patrolSpeed = (out.patrolSpeed ?? 1.05) * 1.55;
    out.searchSpeed = (out.searchSpeed ?? 1.72) * 1.45;
    out.chaseSpeed = (out.chaseSpeed ?? 2.02) * 1.38;
    out.turnRatePatrol = (out.turnRatePatrol ?? 2.9) * 1.6;
    out.turnRateSearch = (out.turnRateSearch ?? 5.0) * 1.6;
    out.turnRateChase = (out.turnRateChase ?? 7.0) * 1.6;
  }
  if (traits.doorHunter) {
    out.autoOpenDoors = true;
    out.doorOpenRange = Math.max(out.doorOpenRange ?? 1.65, 3.8);
    out.doorOpenDelay = Math.min(out.doorOpenDelay ?? 0.35, 0.35);
  }
  if (traits.ghostWalk) {
    out.autoOpenDoors = false;
  }
  if (traits.tinyTerror && traits.titan !== true) {
    out.eyeHeight = Math.min(out.eyeHeight ?? 1.48, 0.72);
    if (traits.scale === undefined) out.traits = { ...out.traits, scale: 0.48 };
  } else if (traits.titan && traits.tinyTerror !== true) {
    out.eyeHeight = Math.max(out.eyeHeight ?? 1.48, 2.15);
    if (traits.scale === undefined) out.traits = { ...out.traits, scale: 1.48 };
  }
  if (traits.spectral && traits.opacity === undefined) {
    out.traits = { ...out.traits, opacity: 0.28 };
  }
  if (traits.glowingRedEyes && traits.eyeColor === undefined) {
    out.traits = { ...out.traits, eyeColor: 0xff2b2b };
  }

  return out;
}
