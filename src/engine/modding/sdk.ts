import * as THREE from 'three';
import type { EnemyAIPresetId, EnemyTraits } from '../ai/traits';
import type { EnemyAIController, EnemyAISnapshot, EnemyAIState, EnemyNoiseOptions, EnemyWaypoint, SimpleEnemyAIOptions } from '../ai/types';
import type { ControllerConstants } from '../controller/constants';
import type { MapDefinition } from '../scene/maps';
import type { ColliderBox, SceneDoor } from '../types';
import type { CustomEnemyBlueprint } from './aiFactory';
import type {
  CheatsConfig,
  CustomOverlayElement,
  FlashlightConfig,
  MainMenuButton,
  MainMenuConfig,
  ModConfigOverrides,
  PostFxConfig,
} from './config';
import type { EngineEventMap, ModEventHandler } from './events';
import type { ModRuntimeContext } from './registry';
import { createModUiApi, type ModUiApi } from './uiBuilder';

export interface UserModScript {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  code: string;
  updatedAt: number;
}

export interface ModLogEntry {
  id: number;
  scriptName: string;
  level: 'log' | 'warn' | 'error';
  message: string;
  time: string;
}

export interface RuntimeBoxSpec {
  id?: string;
  cx: number;
  cy?: number;
  cz: number;
  sx?: number;
  sy?: number;
  sz?: number;
  color?: number;
  opacity?: number;
  roughness?: number;
  metalness?: number;
  wireframe?: boolean;
  solid?: boolean;
  castShadow?: boolean;
}

export interface RuntimeAiInfo {
  id: string;
  label: string;
  state: EnemyAIState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  dist: number;
  controller: EnemyAIController;
  snapshot: EnemyAISnapshot | null;
}

export interface ModScriptApi {
  readonly scriptId: string;
  readonly player: {
    getPose: () => { posX: number; feetY: number; posZ: number; lookYaw: number; lookPitch: number; isCrouched: boolean };
    getVelocity: () => { vx: number; vy: number; vz: number };
    teleport: (x: number, y: number, z: number, yaw?: number) => void;
    setSpeedMultiplier: (multiplier: number) => void;
    setNoclip: (enabled: boolean) => void;
    setNoFallStun: (enabled: boolean) => void;
    setGodMode: (enabled: boolean) => void;
    setInvisible: (enabled: boolean) => void;
    setSilent: (enabled: boolean) => void;
    setFov: (fov: number) => void;
    setFlags: (patch: Partial<CheatsConfig>) => void;
    getFlags: () => Readonly<CheatsConfig>;
  };
  readonly ai: {
    list: () => RuntimeAiInfo[];
    getNearest: () => RuntimeAiInfo | null;
    spawn: (spec: SpawnAiSpec) => { id: string; controller: EnemyAIController; remove: () => void };
    remove: (id: string) => boolean;
    clearSpawned: () => void;
    setState: (state: EnemyAIState, id?: string) => void;
    setFrozen: (enabled: boolean) => void;
    setEnabled: (enabled: boolean) => void;
    setGhostMode: (enabled: boolean) => void;
    applyConfig: (patch: Partial<SimpleEnemyAIOptions>, id?: string) => void;
    moveTo: (x: number, y: number, z: number, yaw?: number, id?: string) => void;
    resetAll: () => void;
    teleportPlayerToNearest: () => boolean;
    bringAllToPlayer: () => void;
    emitNoise: (x: number, z: number, options?: EnemyNoiseOptions) => boolean;
    pingNoiseAtPlayer: (loudness?: number, radius?: number) => boolean;
  };
  readonly menu: {
    show: () => void;
    hide: () => void;
    isOpen: () => boolean;
    getConfig: () => Readonly<MainMenuConfig>;
    setConfig: (patch: Partial<MainMenuConfig>) => void;
    setButtons: (buttons: readonly MainMenuButton[]) => void;
    onPlay: (handler: () => void) => () => void;
    onButton: (buttonId: string, handler: () => void) => () => void;
  };
  readonly maps: {
    list: () => MapDefinition[];
    getCurrentId: () => string;
    load: (mapOrId: string | MapDefinition) => void;
    register: (map: MapDefinition) => () => void;
    unregister: (id: string) => void;
  };
  readonly world: {
    setLighting: (patch: ModConfigOverrides['lighting']) => void;
    setFullbright: (enabled: boolean) => void;
    setPostFx: (patch: Partial<PostFxConfig>) => void;
    setFlashlight: (patch: Partial<FlashlightConfig>) => void;
    toggleFlashlight: () => boolean;
    setConstants: (patch: Partial<ControllerConstants>) => void;
    spawnBox: (spec: RuntimeBoxSpec) => { id: string; mesh: THREE.Mesh; remove: () => void };
    clearSpawnedBoxes: () => void;
    getDoors: () => readonly SceneDoor[];
    getColliders: () => ColliderBox[];
  };
  readonly hud: {
    setOverlays: (elements: CustomOverlayElement[]) => void;
    addOverlay: (element: CustomOverlayElement) => void;
    removeOverlay: (id: string) => void;
    clearOverlays: () => void;
    setEsp: (enabled: boolean) => void;
    setMinimap: (enabled: boolean) => void;
    setCoords: (enabled: boolean) => void;
    notify: (message: string, durationMs?: number) => void;
    /** Mount a freeform DOM root (optional HTML or Node) that auto-removes when the mod stops. */
    mount: (content?: string | Node) => HTMLDivElement;
    /** Inject a <style> tag that auto-removes when the mod stops. */
    addStyle: (css: string) => HTMLStyleElement;
    /** Release pointer lock so the user can interact with your custom UI. */
    releasePointer: () => void;
  };
  readonly ui: ModUiApi;
  readonly keys: {
    onKey: (code: string, handler: (e: KeyboardEvent) => void) => () => void;
    isDown: (code: string) => boolean;
  };
  readonly events: {
    on: <K extends keyof EngineEventMap>(event: K, handler: ModEventHandler<EngineEventMap[K]>) => () => void;
    once: <K extends keyof EngineEventMap>(event: K, handler: ModEventHandler<EngineEventMap[K]>) => () => void;
    emit: <K extends keyof EngineEventMap>(event: K, payload: EngineEventMap[K]) => void;
  };
  readonly loop: {
    onTick: (handler: (dt: number) => void) => () => void;
  };
  readonly store: {
    get: <T = unknown>(key: string, fallback?: T) => T | undefined;
    set: (key: string, value: unknown) => void;
    delete: (key: string) => void;
  };
  readonly log: (...args: unknown[]) => void;
  readonly warn: (...args: unknown[]) => void;
  readonly onCleanup: (fn: () => void) => void;
  /** Direct access to the underlying runtime context (Three.js scene, camera, renderer, AIs, refs). */
  readonly ctx: ModRuntimeContext;
}

export type SpawnAiSpec = Partial<CustomEnemyBlueprint> & {
  preset?: EnemyAIPresetId;
  traits?: EnemyTraits;
  x?: number;
  z?: number;
  yaw?: number;
  waypoints?: readonly EnemyWaypoint[];
};

export interface ModEngineBridge {
  getContext: () => ModRuntimeContext;
  getPlayerPose: () => { posX: number; feetY: number; posZ: number; lookYaw: number; lookPitch: number; isCrouched: boolean };
  getPlayerVelocity: () => { vx: number; vy: number; vz: number };
  teleportPlayer: (x: number, y: number, z: number, yaw?: number) => void;
  setCameraFov: (fov: number) => void;
  setFlags: (patch: Partial<CheatsConfig>) => void;
  getFlags: () => Readonly<CheatsConfig>;
  setLighting: (patch: ModConfigOverrides['lighting']) => void;
  setPostFx: (patch: Partial<PostFxConfig>) => void;
  setFlashlight: (patch: Partial<FlashlightConfig>) => void;
  toggleFlashlight: () => boolean;
  setConstants: (patch: Partial<ControllerConstants>) => void;
  setAiEnabled: (enabled: boolean) => void;
  setGhostMode: (ghost: boolean) => void;
  spawnAI: (spec: CustomEnemyBlueprint) => EnemyAIController;
  removeAI: (id: string) => boolean;
  forceAllAiState: (state: EnemyAIState) => void;
  resetAllAIs: () => void;
  teleportPlayerToNearestAi: () => boolean;
  bringAllAIsToPlayer: () => void;
  emitNoise: (x: number, z: number, options?: EnemyNoiseOptions) => boolean;
  pingNoiseAtPlayer: (loudness?: number, radius?: number) => boolean;
  getOverlays: () => CustomOverlayElement[];
  setOverlays: (elements: CustomOverlayElement[]) => void;
  notify: (message: string, durationMs?: number) => void;
  showMenu: () => void;
  hideMenu: () => void;
  isMenuOpen: () => boolean;
  getMenuConfig: () => Readonly<MainMenuConfig>;
  setMenuConfig: (patch: Partial<MainMenuConfig>) => void;
  onMenuPlay: (cb: () => void) => () => void;
  onMenuButton: (id: string, cb: () => void) => () => void;
  listMaps: () => MapDefinition[];
  getCurrentMapId: () => string;
  loadMap: (mapOrId: string | MapDefinition) => void;
  registerMap: (map: MapDefinition) => () => void;
  unregisterMap: (id: string) => void;
}

export interface ModApiDocGroup {
  group: string;
  items: ReadonlyArray<{ sig: string; desc: string }>;
}

export const MOD_API_REFERENCE: readonly ModApiDocGroup[] = Object.freeze([
  {
    group: 'api.player',
    items: [
      { sig: 'getPose() / getVelocity()', desc: 'Read live coordinates, yaw/pitch, crouch & velocity' },
      { sig: 'teleport(x, y, z, yaw?)', desc: 'Move player immediately to any coordinates' },
      { sig: 'setSpeedMultiplier(n)', desc: 'Scale movement speed (0.1 – 10)' },
      { sig: 'setNoclip(bool) / setNoFallStun(bool)', desc: 'Toggle wall phasing / fall-stun immunity' },
      { sig: 'setGodMode(bool) / setInvisible(bool) / setSilent(bool)', desc: 'Control damage, sight & noise flags' },
      { sig: 'setFov(deg)', desc: 'Change camera field of view live' },
    ],
  },
  {
    group: 'api.ai',
    items: [
      { sig: 'spawn({ preset, traits, name, x, z, yaw, waypoints })', desc: 'Spawn a new AI live in the scene (auto-cleaned)' },
      { sig: 'remove(id) / clearSpawned()', desc: 'Despawn a specific AI or all script-spawned AIs' },
      { sig: 'list() / getNearest()', desc: 'Inspect every active AI (state, pos, dist, controller)' },
      { sig: 'setState("patrol"|"search"|"chase", id?)', desc: 'Force AI state for one or all enemies' },
      { sig: 'setFrozen(bool) / setEnabled(bool) / setGhostMode(bool)', desc: 'Pause, disable, or ghost enemies' },
      { sig: 'applyConfig(patch, id?) / moveTo(x,y,z,yaw?,id?)', desc: 'Live-tune AI speed/sight/traits or move' },
      { sig: 'emitNoise(x, z, { radius, loudness })', desc: 'Emit custom sound events' },
      { sig: 'resetAll() / teleportPlayerToNearest() / bringAllToPlayer()', desc: 'AI positioning utilities' },
    ],
  },
  {
    group: 'api.menu & api.maps',
    items: [
      { sig: 'api.menu.show() / hide() / setConfig(patch)', desc: 'Show, hide, or customize the Main Menu' },
      { sig: 'api.menu.setButtons(list) / onPlay(fn) / onButton(id, fn)', desc: 'Add custom buttons & react to menu events' },
      { sig: 'api.maps.list() / getCurrentId() / load(idOrMap)', desc: 'List, inspect, or switch maps dynamically' },
      { sig: 'api.maps.register(mapDef) / unregister(id)', desc: 'Register a brand-new custom map with walls/props/lights' },
    ],
  },
  {
    group: 'api.world',
    items: [
      { sig: 'setLighting(patch) / setFullbright(bool)', desc: 'Fog, sky, exposure, key & rim lights' },
      { sig: 'setPostFx(patch)', desc: 'Brightness, contrast, grain, scanlines, tint, vignette' },
      { sig: 'setFlashlight(patch) / toggleFlashlight()', desc: 'Camera-mounted spotlight control' },
      { sig: 'setConstants(patch)', desc: 'Live-patch physics/movement constants' },
      { sig: 'spawnBox({ cx,cy,cz,sx,sy,sz,color,solid,wireframe })', desc: 'Spawn 3D meshes + colliders (auto-cleaned)' },
      { sig: 'getDoors() / getColliders()', desc: 'Direct access to level geometry & doors' },
    ],
  },
  {
    group: 'api.ui (High-Level UI Builder)',
    items: [
      { sig: 'panel({ title, anchor, width, draggable, collapsible, closable, theme })', desc: 'Build a themed draggable panel (gothic | minimal | neon)' },
      { sig: '.text() / .stat() / .bar() / .divider()', desc: 'Add live readouts, stats & progress bars' },
      { sig: '.button() / .toggle() / .slider() / .select() / .input() / .row()', desc: 'Interactive controls with zero HTML boilerplate' },
      { sig: 'modal({ title, body, buttons }) / confirm(msg) / prompt(msg)', desc: 'Pointer-safe in-game dialogs & prompts (returns Promise)' },
      { sig: 'theme({ accent, surface, border, text, radius }) / toast(msg)', desc: 'Override UI colors/radius & show notifications' },
    ],
  },
  {
    group: 'api.hud (Overlays & Raw DOM)',
    items: [
      { sig: 'addOverlay(el) / removeOverlay(id) / setOverlays(list)', desc: 'Declarative HUD badges, bars, radars, buttons' },
      { sig: 'setEsp(bool) / setMinimap(bool) / setCoords(bool)', desc: 'Toggle telemetry overlays from your script' },
      { sig: 'mount(htmlOrNode?) / addStyle(css) / releasePointer()', desc: 'Unlimited custom DOM/Canvas/CSS UI with auto-cleanup' },
      { sig: 'notify(message, ms?)', desc: 'Show a toast notification in-game' },
    ],
  },
  {
    group: 'Hooks & Utilities',
    items: [
      { sig: 'api.keys.onKey("KeyX", fn) / api.keys.isDown("ShiftLeft")', desc: 'Bind custom hotkeys (auto-unbound on stop)' },
      { sig: 'api.loop.onTick((dt) => ...)', desc: 'Run custom logic every frame (auto-stopped)' },
      { sig: 'api.events.on(name, fn) / emit(name, data)', desc: 'Subscribe to ai:noise, ai:stateChange, item:impact, etc.' },
      { sig: 'api.store.get(k) / set(k, v)', desc: 'Per-script persistent state across runs' },
      { sig: 'api.log(...) / api.onCleanup(fn)', desc: 'Log to Lab console & register teardown hooks' },
      { sig: 'api.ctx', desc: 'Raw Three.js scene, camera, renderer, refs & systems' },
    ],
  },
]);

export interface ModScriptTemplate {
  id: string;
  label: string;
  name: string;
  code: string;
}

export const MOD_SCRIPT_TEMPLATES: readonly ModScriptTemplate[] = Object.freeze([
  {
    id: 'ui-panel',
    label: 'UI Panel',
    name: 'Quick Control Panel',
    code: `// Draggable, collapsible UI panel using api.ui (auto-cleaned on stop)
// Press U to toggle & unlock the mouse.
const panel = api.ui.panel({
  title: 'Control Panel',
  subtitle: 'Press U to toggle',
  anchor: 'bottom-left',
  x: 16,
  y: 16,
  width: 245,
  closable: true,
  releasePointerOnOpen: true,
});

const distStat = panel.stat('Nearest AI', '--');
const stateStat = panel.stat('State', 'PATROL');
const fovSlider = panel.slider('FOV', {
  min: 45,
  max: 110,
  value: 75,
  suffix: '°',
  onChange: (v) => api.player.setFov(v),
});
panel.toggle('AI ESP', false, (on) => api.hud.setEsp(on));
panel.toggle('Minimap', false, (on) => api.hud.setMinimap(on));
panel.divider();
panel.row((r) => {
  r.button('Ping Noise', () => api.ai.pingNoiseAtPlayer(1, 24), { variant: 'primary' });
  r.button('Spawn AI', () => {
    api.ai.spawn({ preset: 'blindListener', name: 'Listener', x: 5, z: -5 });
    api.ui.toast('Spawned blindListener');
  });
});

api.keys.onKey('KeyU', () => {
  if (panel.toggleOpen()) api.hud.releasePointer();
});

api.loop.onTick(() => {
  const ai = api.ai.getNearest();
  distStat.set(ai ? ai.dist.toFixed(1) + 'm' : '--');
  stateStat.set(ai ? ai.state.toUpperCase() : 'NONE');
});
`,
  },
  {
    id: 'main-menu',
    label: 'Main Menu',
    name: 'Custom Main Menu',
    code: `// Customize & open the Main Menu with custom buttons.
api.menu.setConfig({
  title: 'THE WARD',
  subtitle: 'Modded Edition',
  playLabel: 'Enter',
  showMapSelect: true,
  showModsButton: true,
  accentColor: 0xd9b378,
  backgroundColor: 0x07090f,
  backgroundOpacity: 0.88,
  footerText: 'Press U anytime to reopen the menu',
  extraButtons: [
    { id: 'spawn-rush', label: 'Spawn Stalker', accent: '#f87171' },
    { id: 'toggle-fullbright', label: 'Toggle Fullbright', action: 'toggleFullbright' },
  ],
});

api.menu.onPlay(() => api.ui.toast('Good luck.'));
api.menu.onButton('spawn-rush', () => {
  api.ai.spawn({ preset: 'stalker', name: 'Menu Stalker', x: 0, z: -8 });
  api.menu.hide();
  api.ui.toast('A stalker appeared!');
});

api.keys.onKey('KeyU', () => api.menu.show());
api.menu.show();
`,
  },
  {
    id: 'custom-map',
    label: 'Custom Map',
    name: 'Pillared Crypt Map',
    code: `// Register a brand-new playable map and load it.
const myMap = {
  id: 'pillared-crypt',
  name: 'Pillared Crypt',
  description: 'A moody stone chamber with pillars and a central altar.',
  includeArena: false,
  includeDefaultProps: false,
  floorSize: 28,
  floorColor: 0x1d2129,
  ceilingHeight: 4.2,
  arenaMin: -11,
  arenaMax: 11,
  playerSpawn: { posX: 0, feetY: 0, posZ: 9, yaw: 0, pitch: 0 },
  waypoints: [
    { x: -6, z: -6, pause: 1.5 },
    { x: 6, z: -6, pause: 1.5 },
    { x: 6, z: 4, pause: 1.2 },
    { x: -6, z: 4, pause: 1.2 },
  ],
  blocks: [
    // Perimeter walls
    { cx: 0, cy: 2.1, cz: -12, sx: 25, sy: 4.2, sz: 0.8, material: 'wall' },
    { cx: 0, cy: 2.1, cz: 12, sx: 25, sy: 4.2, sz: 0.8, material: 'wall' },
    { cx: -12, cy: 2.1, cz: 0, sx: 0.8, sy: 4.2, sz: 25, material: 'wall' },
    { cx: 12, cy: 2.1, cz: 0, sx: 0.8, sy: 4.2, sz: 25, material: 'wall' },
    // Interior pillars
    { cx: -5, cy: 2.1, cz: -3, sx: 1.4, sy: 4.2, sz: 1.4, material: 'wall' },
    { cx: 5, cy: 2.1, cz: -3, sx: 1.4, sy: 4.2, sz: 1.4, material: 'wall' },
    { cx: -5, cy: 2.1, cz: 4, sx: 1.4, sy: 4.2, sz: 1.4, material: 'wall' },
    { cx: 5, cy: 2.1, cz: 4, sx: 1.4, sy: 4.2, sz: 1.4, material: 'wall' },
    // Central altar
    { cx: 0, cy: 0.55, cz: -1, sx: 2.4, sy: 1.1, sz: 1.2, material: 'step', color: 0x3b352e },
  ],
  lights: [
    { x: 0, y: 3.4, z: -1, color: 0xffc680, intensity: 14, distance: 16 },
    { x: -7, y: 3.2, z: -7, color: 0x7aa2f7, intensity: 7, distance: 14 },
    { x: 7, y: 3.2, z: 7, color: 0x7aa2f7, intensity: 7, distance: 14 },
  ],
  aiSpawns: [
    { id: 'crypt-watcher', name: 'Crypt Watcher', preset: 'blindListener', spawn: { x: 0, z: -8 } },
  ],
};

api.maps.register(myMap);
api.ui.toast('Registered "Pillared Crypt" — open Maps tab or run api.maps.load("pillared-crypt")');
`,
  },
  {
    id: 'spawn-ai',
    label: 'Spawn AI',
    name: 'Live AI Spawner',
    code: `// Spawn custom AIs live with presets or trait flags (auto-removed on stop).
const hunter = api.ai.spawn({
  id: 'live-blind-hunter',
  name: 'Blind Listener',
  preset: 'blindListener',
  x: 6,
  z: -6,
  waypoints: [
    { x: -6, z: -6, pause: 1.2 },
    { x: 6, z: -6, pause: 1.2 },
    { x: 0, z: 4, pause: 1.5 },
  ],
});

api.log('Spawned:', hunter.id);
api.ui.toast('Spawned Blind Listener at (6, -6)');
`,
  },
  {
    id: 'hud-overlay',
    label: 'HUD Overlay',
    name: 'Stealth HUD Overlays',
    code: `// Declarative overlays with blur, fonts, pulse, and conditional visibility.
api.hud.setOverlays([
  {
    id: 'map-badge',
    type: 'badge',
    anchor: 'top-left',
    offsetX: 14,
    offsetY: 14,
    text: '{map} · {posture} · {fps} FPS',
    fontFamily: 'mono',
    fontSize: 11,
    backdropBlur: true,
    shadow: true,
  },
  {
    id: 'chase-banner',
    type: 'badge',
    anchor: 'top-center',
    offsetY: 20,
    text: 'HUNTED — {dist}m',
    fontFamily: 'fell',
    fontSize: 18,
    letterSpacing: 3,
    color: '#fecaca',
    borderColor: 'rgba(248,113,113,0.75)',
    background: 'rgba(69,10,10,0.68)',
    backdropBlur: true,
    pulse: true,
    visibleWhen: 'chase',
  },
  {
    id: 'hud-radar',
    type: 'radar',
    anchor: 'bottom-left',
    offsetX: 14,
    offsetY: -14,
    width: 124,
  },
]);
`,
  },
]);

export const BLANK_SCRIPT_TEMPLATE = `// Write your own mod using \`api\` and \`THREE\`, or pick a Template above.
// Everything registered via api.ui, api.hud, api.ai.spawn, api.keys, api.loop,
// api.events, and api.world.spawnBox automatically cleans up on stop.

api.log('Mod loaded.');
`;

function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.message;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

export interface ModScriptHost {
  attachBridge: (bridge: ModEngineBridge | null) => void;
  runScript: (script: UserModScript) => { ok: boolean; error?: string };
  stopScript: (id: string) => void;
  stopAll: () => void;
  syncScripts: (scripts: readonly UserModScript[]) => void;
  getRunningIds: () => string[];
  getLogs: () => readonly ModLogEntry[];
  clearLogs: () => void;
  onLogChange: (cb: (logs: readonly ModLogEntry[]) => void) => () => void;
  getErrors: () => Readonly<Record<string, string>>;
  dispose: () => void;
}

declare global {
  interface Window {
    __GAME_MOD_API__?: ModScriptApi | null;
    __GAME_MOD_BRIDGE__?: ModEngineBridge | null;
  }
}

export function createModScriptHost(): ModScriptHost {
  let bridge: ModEngineBridge | null = null;
  const runningCleanups = new Map<string, () => void>();
  const scriptStores = new Map<string, Map<string, unknown>>();
  const scriptErrors: Record<string, string> = {};
  const logs: ModLogEntry[] = [];
  const logListeners = new Set<(next: readonly ModLogEntry[]) => void>();
  let logSeq = 1;
  const pressedKeys = new Set<string>();
  const tickHandlers = new Set<{ id: string; fn: (dt: number) => void }>();
  let rafId = 0;
  let lastFrameTime = performance.now();

  const onWindowKeyDown = (e: KeyboardEvent) => pressedKeys.add(e.code);
  const onWindowKeyUp = (e: KeyboardEvent) => pressedKeys.delete(e.code);
  const onWindowBlur = () => pressedKeys.clear();
  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('keyup', onWindowKeyUp);
  window.addEventListener('blur', onWindowBlur);

  const pushLog = (scriptName: string, level: ModLogEntry['level'], args: unknown[]) => {
    const entry: ModLogEntry = {
      id: logSeq++,
      scriptName,
      level,
      message: args.map(formatLogArg).join(' '),
      time: new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    logs.push(entry);
    if (logs.length > 150) logs.splice(0, logs.length - 150);
    const snapshot = logs.slice();
    logListeners.forEach((cb) => cb(snapshot));
  };

  const pumpTick = () => {
    rafId = requestAnimationFrame(pumpTick);
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) * 0.001));
    lastFrameTime = now;
    if (!bridge || tickHandlers.size === 0) return;
    const list = Array.from(tickHandlers);
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      try {
        entry.fn(dt);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        scriptErrors[entry.id] = msg;
        pushLog(entry.id, 'error', [`Tick error: ${msg}`]);
        tickHandlers.delete(entry);
      }
    }
  };
  rafId = requestAnimationFrame(pumpTick);

  const buildApi = (scriptId: string, scriptName: string, activeBridge: ModEngineBridge): { api: ModScriptApi; cleanup: () => void } => {
    const cleanups: Array<() => void> = [];
    const spawnedBoxes = new Map<string, { mesh: THREE.Mesh; collider?: ColliderBox }>();
    const spawnedAiIds = new Set<string>();
    const menuUnsubs: Array<() => void> = [];
    const ownedOverlayIds = new Set<string>();
    const mountedNodes: HTMLElement[] = [];
    const ownedStyles: HTMLStyleElement[] = [];
    const keyListeners: Array<{ code: string; listener: (e: KeyboardEvent) => void }> = [];
    const eventUnsubs: Array<() => void> = [];
    const ownedTicks: Array<{ id: string; fn: (dt: number) => void }> = [];
    let boxSeq = 1;
    let aiSeq = 1;

    let store = scriptStores.get(scriptId);
    if (!store) {
      store = new Map();
      scriptStores.set(scriptId, store);
    }

    const ctx = activeBridge.getContext();

    const removeBox = (id: string) => {
      const rec = spawnedBoxes.get(id);
      if (!rec) return;
      ctx.scene?.remove(rec.mesh);
      rec.mesh.geometry.dispose();
      const mat = rec.mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
      if (rec.collider) {
        const idx = ctx.refs.colliders.indexOf(rec.collider);
        if (idx >= 0) ctx.refs.colliders.splice(idx, 1);
      }
      spawnedBoxes.delete(id);
    };

    const resolveTargetAIs = (id?: string): EnemyAIController[] => {
      const all = ctx.allAIs ?? (ctx.enemyAI ? [ctx.enemyAI] : []);
      if (!id) return [...all];
      return all.filter((ai) => ai.getId() === id);
    };

    const api: ModScriptApi = {
      scriptId,
      player: {
        getPose: () => activeBridge.getPlayerPose(),
        getVelocity: () => activeBridge.getPlayerVelocity(),
        teleport: (x, y, z, yaw) => activeBridge.teleportPlayer(x, y, z, yaw),
        setSpeedMultiplier: (m) => activeBridge.setFlags({ speedHack: m }),
        setNoclip: (on) => activeBridge.setFlags({ noclip: on }),
        setNoFallStun: (on) => activeBridge.setFlags({ noFallStun: on }),
        setGodMode: (on) => activeBridge.setFlags({ godMode: on }),
        setInvisible: (on) => activeBridge.setFlags({ invisible: on }),
        setSilent: (on) => activeBridge.setFlags({ silent: on }),
        setFov: (fov) => activeBridge.setCameraFov(fov),
        setFlags: (patch) => activeBridge.setFlags(patch),
        getFlags: () => activeBridge.getFlags(),
      },
      ai: {
        list: () => {
          const pose = activeBridge.getPlayerPose();
          const all = ctx.allAIs ?? (ctx.enemyAI ? [ctx.enemyAI] : []);
          const snaps = ctx.getAllAiSnapshots?.() ?? [];
          return all.map((ai, i) => {
            const p = ai.getPosition();
            return {
              id: ai.getId(),
              label: ai.getLabel() ?? ai.getId(),
              state: ai.getState(),
              x: p.x,
              y: p.y,
              z: p.z,
              yaw: p.yaw,
              dist: Math.hypot(p.x - pose.posX, p.z - pose.posZ),
              controller: ai,
              snapshot: snaps[i] ?? null,
            };
          });
        },
        getNearest: () => {
          const items = api.ai.list();
          if (items.length === 0) return null;
          items.sort((a, b) => a.dist - b.dist);
          return items[0];
        },
        spawn: (spec) => {
          const id = spec.id?.trim() || `${scriptId}-ai-${aiSeq++}`;
          const spawn = spec.spawn ?? (spec.x !== undefined && spec.z !== undefined ? { x: spec.x, z: spec.z, yaw: spec.yaw } : undefined);
          const bp: CustomEnemyBlueprint = {
            ...spec,
            id,
            ...(spawn ? { spawn } : {}),
            replaceDefault: false,
          };
          const controller = activeBridge.spawnAI(bp);
          spawnedAiIds.add(id);
          return {
            id,
            controller,
            remove: () => {
              spawnedAiIds.delete(id);
              activeBridge.removeAI(id);
            },
          };
        },
        remove: (id) => {
          spawnedAiIds.delete(id);
          return activeBridge.removeAI(id);
        },
        clearSpawned: () => {
          for (const id of Array.from(spawnedAiIds)) {
            activeBridge.removeAI(id);
          }
          spawnedAiIds.clear();
        },
        setState: (state, id) => {
          if (!id) {
            activeBridge.forceAllAiState(state);
            return;
          }
          resolveTargetAIs(id).forEach((ai) => ai.forceState?.(state));
        },
        setFrozen: (on) => activeBridge.setFlags({ freezeAIs: on }),
        setEnabled: (on) => activeBridge.setAiEnabled(on),
        setGhostMode: (on) => activeBridge.setGhostMode(on),
        applyConfig: (patch, id) => {
          resolveTargetAIs(id).forEach((ai) => ai.applyConfig?.(patch));
        },
        moveTo: (x, y, z, yaw = 0, id) => {
          resolveTargetAIs(id).forEach((ai) => ai.syncPose?.(x, y, z, yaw));
        },
        resetAll: () => activeBridge.resetAllAIs(),
        teleportPlayerToNearest: () => activeBridge.teleportPlayerToNearestAi(),
        bringAllToPlayer: () => activeBridge.bringAllAIsToPlayer(),
        emitNoise: (x, z, opts) => activeBridge.emitNoise(x, z, opts),
        pingNoiseAtPlayer: (loudness, radius) => activeBridge.pingNoiseAtPlayer(loudness, radius),
      },
      menu: {
        show: () => activeBridge.showMenu(),
        hide: () => activeBridge.hideMenu(),
        isOpen: () => activeBridge.isMenuOpen(),
        getConfig: () => activeBridge.getMenuConfig(),
        setConfig: (patch) => activeBridge.setMenuConfig(patch),
        setButtons: (buttons) => activeBridge.setMenuConfig({ extraButtons: buttons }),
        onPlay: (handler) => {
          const u = activeBridge.onMenuPlay(handler);
          menuUnsubs.push(u);
          return u;
        },
        onButton: (buttonId, handler) => {
          const u = activeBridge.onMenuButton(buttonId, handler);
          menuUnsubs.push(u);
          return u;
        },
      },
      maps: {
        list: () => activeBridge.listMaps(),
        getCurrentId: () => activeBridge.getCurrentMapId(),
        load: (mapOrId) => activeBridge.loadMap(mapOrId),
        register: (map) => {
          const u = activeBridge.registerMap(map);
          cleanups.push(u);
          return u;
        },
        unregister: (id) => activeBridge.unregisterMap(id),
      },
      world: {
        setLighting: (patch) => activeBridge.setLighting(patch),
        setFullbright: (on) => activeBridge.setFlags({ fullbright: on }),
        setPostFx: (patch) => activeBridge.setPostFx(patch),
        setFlashlight: (patch) => activeBridge.setFlashlight(patch),
        toggleFlashlight: () => activeBridge.toggleFlashlight(),
        setConstants: (patch) => activeBridge.setConstants(patch),
        spawnBox: (spec) => {
          const id = spec.id ?? `${scriptId}-box-${boxSeq++}`;
          if (spawnedBoxes.has(id)) removeBox(id);
          const sx = spec.sx ?? 1;
          const sy = spec.sy ?? 1;
          const sz = spec.sz ?? 1;
          const cy = spec.cy ?? sy * 0.5;
          const geom = new THREE.BoxGeometry(sx, sy, sz);
          const opacity = spec.opacity ?? 1;
          const mat = new THREE.MeshStandardMaterial({
            color: spec.color ?? 0xd9b378,
            roughness: spec.roughness ?? 0.65,
            metalness: spec.metalness ?? 0.1,
            wireframe: Boolean(spec.wireframe),
            transparent: opacity < 1,
            opacity,
          });
          const mesh = new THREE.Mesh(geom, mat);
          mesh.position.set(spec.cx, cy, spec.cz);
          mesh.castShadow = spec.castShadow ?? false;
          mesh.receiveShadow = true;
          ctx.scene?.add(mesh);
          let collider: ColliderBox | undefined;
          if (spec.solid) {
            collider = {
              minX: spec.cx - sx * 0.5,
              maxX: spec.cx + sx * 0.5,
              minY: cy - sy * 0.5,
              maxY: cy + sy * 0.5,
              minZ: spec.cz - sz * 0.5,
              maxZ: spec.cz + sz * 0.5,
            };
            ctx.refs.colliders.push(collider);
          }
          spawnedBoxes.set(id, { mesh, collider });
          return { id, mesh, remove: () => removeBox(id) };
        },
        clearSpawnedBoxes: () => {
          Array.from(spawnedBoxes.keys()).forEach((id) => removeBox(id));
        },
        getDoors: () => ctx.refs.doors,
        getColliders: () => ctx.refs.colliders,
      },
      hud: {
        setOverlays: (elements) => {
          ownedOverlayIds.clear();
          elements.forEach((e) => ownedOverlayIds.add(e.id));
          activeBridge.setOverlays(elements);
        },
        addOverlay: (element) => {
          ownedOverlayIds.add(element.id);
          const existing = activeBridge.getOverlays().filter((o) => o.id !== element.id);
          activeBridge.setOverlays([...existing, element]);
        },
        removeOverlay: (id) => {
          ownedOverlayIds.delete(id);
          activeBridge.setOverlays(activeBridge.getOverlays().filter((o) => o.id !== id));
        },
        clearOverlays: () => {
          const toRemove = new Set(ownedOverlayIds);
          ownedOverlayIds.clear();
          activeBridge.setOverlays(activeBridge.getOverlays().filter((o) => !toRemove.has(o.id)));
        },
        setEsp: (on) => activeBridge.setFlags({ aiEsp: on }),
        setMinimap: (on) => activeBridge.setFlags({ showMinimap: on }),
        setCoords: (on) => activeBridge.setFlags({ showCoords: on }),
        notify: (msg, ms) => activeBridge.notify(msg, ms),
        mount: (content) => {
          const root = document.createElement('div');
          root.dataset.modId = scriptId;
          root.style.position = 'fixed';
          root.style.inset = '0';
          root.style.pointerEvents = 'none';
          root.style.zIndex = '35';
          if (typeof content === 'string') root.innerHTML = content;
          else if (content) root.appendChild(content);
          document.body.appendChild(root);
          mountedNodes.push(root);
          return root;
        },
        addStyle: (css) => {
          const style = document.createElement('style');
          style.dataset.modId = scriptId;
          style.textContent = css;
          document.head.appendChild(style);
          ownedStyles.push(style);
          return style;
        },
        releasePointer: () => {
          if (document.pointerLockElement) document.exitPointerLock();
        },
      },
      ui: createModUiApi({
        mount: (content) => api.hud.mount(content),
        addStyle: (css) => api.hud.addStyle(css),
        releasePointer: () => api.hud.releasePointer(),
        notify: (msg, ms) => activeBridge.notify(msg, ms),
        onCleanup: (fn) => cleanups.push(fn),
      }),
      keys: {
        onKey: (code, handler) => {
          const listener = (e: KeyboardEvent) => {
            if (e.repeat) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
            if (e.code === code) {
              try {
                handler(e);
              } catch (err) {
                pushLog(scriptName, 'error', [`Key(${code}) error:`, err]);
              }
            }
          };
          window.addEventListener('keydown', listener);
          keyListeners.push({ code, listener });
          return () => window.removeEventListener('keydown', listener);
        },
        isDown: (code) => pressedKeys.has(code),
      },
      events: {
        on: (event, handler) => {
          const unsub = ctx.events?.on(event, handler) ?? (() => {});
          eventUnsubs.push(unsub);
          return unsub;
        },
        once: (event, handler) => {
          const unsub = ctx.events?.once(event, handler) ?? (() => {});
          eventUnsubs.push(unsub);
          return unsub;
        },
        emit: (event, payload) => {
          ctx.events?.emit(event, payload);
        },
      },
      loop: {
        onTick: (handler) => {
          const rec = { id: scriptId, fn: handler };
          tickHandlers.add(rec);
          ownedTicks.push(rec);
          return () => tickHandlers.delete(rec);
        },
      },
      store: {
        get: <T = unknown>(key: string, fallback?: T) =>
          (store!.has(key) ? (store!.get(key) as T) : fallback),
        set: (key, value) => {
          store!.set(key, value);
        },
        delete: (key) => {
          store!.delete(key);
        },
      },
      log: (...args) => pushLog(scriptName, 'log', args),
      warn: (...args) => pushLog(scriptName, 'warn', args),
      onCleanup: (fn) => {
        cleanups.push(fn);
      },
      ctx,
    };

    const cleanup = () => {
      for (let i = cleanups.length - 1; i >= 0; i--) {
        try {
          cleanups[i]();
        } catch (err) {
          pushLog(scriptName, 'warn', ['Cleanup error:', err]);
        }
      }
      keyListeners.forEach((k) => window.removeEventListener('keydown', k.listener));
      eventUnsubs.forEach((u) => u());
      menuUnsubs.forEach((u) => u());
      ownedTicks.forEach((t) => tickHandlers.delete(t));
      Array.from(spawnedBoxes.keys()).forEach((id) => removeBox(id));
      if (spawnedAiIds.size > 0 && bridge) {
        for (const id of Array.from(spawnedAiIds)) {
          bridge.removeAI(id);
        }
        spawnedAiIds.clear();
      }
      mountedNodes.forEach((n) => n.remove());
      mountedNodes.length = 0;
      ownedStyles.forEach((s) => s.remove());
      ownedStyles.length = 0;
      if (ownedOverlayIds.size > 0 && bridge) {
        const current = bridge.getOverlays();
        bridge.setOverlays(current.filter((o) => !ownedOverlayIds.has(o.id)));
        ownedOverlayIds.clear();
      }
    };

    return { api, cleanup };
  };

  const stopScript = (id: string) => {
    const fn = runningCleanups.get(id);
    if (!fn) return;
    runningCleanups.delete(id);
    fn();
  };

  const stopAll = () => {
    const ids = Array.from(runningCleanups.keys());
    for (let i = 0; i < ids.length; i++) {
      stopScript(ids[i]);
    }
  };

  const runScript = (script: UserModScript): { ok: boolean; error?: string } => {
    stopScript(script.id);
    delete scriptErrors[script.id];
    if (!bridge) {
      const error = 'Engine is not ready yet.';
      scriptErrors[script.id] = error;
      return { ok: false, error };
    }
    const { api, cleanup } = buildApi(script.id, script.name, bridge);
    try {
      // eslint-disable-next-line no-new-func
      const runner = new Function('api', 'THREE', script.code) as (a: ModScriptApi, t: typeof THREE) => unknown;
      const result = runner(api, THREE);
      const extraCleanup = typeof result === 'function' ? (result as () => void) : null;
      runningCleanups.set(script.id, () => {
        if (extraCleanup) {
          try {
            extraCleanup();
          } catch (err) {
            pushLog(script.name, 'warn', ['Cleanup error:', err]);
          }
        }
        cleanup();
      });
      return { ok: true };
    } catch (err) {
      cleanup();
      const msg = err instanceof Error ? err.message : String(err);
      scriptErrors[script.id] = msg;
      pushLog(script.name, 'error', [msg]);
      return { ok: false, error: msg };
    }
  };

  return {
    attachBridge: (next) => {
      stopAll();
      bridge = next;
      window.__GAME_MOD_BRIDGE__ = next;
      if (next) {
        const { api } = buildApi('__console__', 'DevTools', next);
        window.__GAME_MOD_API__ = api;
      } else {
        window.__GAME_MOD_API__ = null;
      }
    },
    runScript,
    stopScript,
    stopAll,
    syncScripts: (scripts) => {
      const enabledIds = new Set(scripts.filter((s) => s.enabled).map((s) => s.id));
      for (const runningId of Array.from(runningCleanups.keys())) {
        if (!enabledIds.has(runningId)) stopScript(runningId);
      }
      if (!bridge) return;
      for (let i = 0; i < scripts.length; i++) {
        const s = scripts[i];
        if (s.enabled && !runningCleanups.has(s.id)) {
          runScript(s);
        }
      }
    },
    getRunningIds: () => Array.from(runningCleanups.keys()),
    getLogs: () => logs.slice(),
    clearLogs: () => {
      logs.length = 0;
      logListeners.forEach((cb) => cb([]));
    },
    onLogChange: (cb) => {
      logListeners.add(cb);
      return () => logListeners.delete(cb);
    },
    getErrors: () => ({ ...scriptErrors }),
    dispose: () => {
      cancelAnimationFrame(rafId);
      stopAll();
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.__GAME_MOD_API__ = null;
      window.__GAME_MOD_BRIDGE__ = null;
      logListeners.clear();
    },
  };
}

export const USER_SCRIPTS_STORAGE_KEY = 'stealth-game:user-scripts:v1';

export function loadUserScripts(): UserModScript[] {
  try {
    const raw = window.localStorage.getItem(USER_SCRIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is UserModScript =>
        typeof s === 'object' &&
        s !== null &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        typeof s.code === 'string' &&
        typeof s.enabled === 'boolean',
    );
  } catch {
    return [];
  }
}

export function saveUserScripts(scripts: readonly UserModScript[]): void {
  try {
    window.localStorage.setItem(USER_SCRIPTS_STORAGE_KEY, JSON.stringify(scripts));
  } catch {
    // Ignore storage quota errors
  }
}
