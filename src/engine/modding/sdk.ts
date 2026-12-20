import * as THREE from 'three';
import type { EnemyAIPresetId, EnemyTraits } from '../ai/traits';
import type { EnemyAIController, EnemyAISnapshot, EnemyAIState, EnemyNoiseOptions, EnemyWaypoint, SimpleEnemyAIOptions } from '../ai/types';
import type { ControllerConstants } from '../controller/constants';
import type {
  CameraMode,
  CameraModPatch,
  CameraModSnapshot,
  MovementModifiers,
} from '../controller/modOverrides';
import {
  buildUniformsRecord,
  DEFAULT_OBJECT_VERTEX_SHADER,
  normalizeUniformValue,
  SHADER_PRESETS,
  type MaterialPatchSpec,
  type ShaderMaterialSpec,
  type ShaderPassHandle,
  type ShaderPassInfo,
  type ShaderPassSpec,
  type ShaderPipeline,
  type ShaderPresetDefinition,
  type ShaderUniformInput,
} from '../renderer/shaderPipeline';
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
    isGrounded: () => boolean;
    teleport: (x: number, y: number, z: number, yaw?: number) => void;
    setVelocity: (vx?: number, vy?: number, vz?: number) => void;
    addVelocity: (dvx: number, dvy: number, dvz: number) => void;
    impulse: (dx: number, dy: number, dz: number) => void;
    jump: (strength?: number) => boolean;
    setSpeedMultiplier: (multiplier: number) => void;
    setGravity: (gravity: number) => void;
    setGravityScale: (scale: number) => void;
    setJump: (enabled: boolean, strength?: number, airJump?: boolean, maxAirJumps?: number) => void;
    setSprint: (enabled: boolean, multiplier?: number, keyCode?: string) => void;
    setFrozen: (enabled: boolean) => void;
    setCrouch: (crouched: boolean | null) => void;
    setYaw: (yaw: number) => void;
    setPitch: (pitch: number) => void;
    clearStun: () => void;
    setMovementConfig: (patch: Partial<MovementModifiers>) => void;
    getMovementConfig: () => Readonly<MovementModifiers>;
    resetMovement: () => void;
    setNoclip: (enabled: boolean) => void;
    setNoFallStun: (enabled: boolean) => void;
    setGodMode: (enabled: boolean) => void;
    setInvisible: (enabled: boolean) => void;
    setSilent: (enabled: boolean) => void;
    setFov: (fov: number) => void;
    setFlags: (patch: Partial<CheatsConfig>) => void;
    getFlags: () => Readonly<CheatsConfig>;
  };
  readonly camera: {
    getState: () => CameraModSnapshot;
    setMode: (mode: CameraMode) => void;
    setFov: (fov: number | null) => void;
    setViewModelFov: (fov: number | null) => void;
    setNear: (near: number | null) => void;
    setFar: (far: number | null) => void;
    setZoom: (zoom: number | null) => void;
    setAspect: (aspect: number | null) => void;
    setOffset: (x: number, y: number, z: number) => void;
    setRotation: (yaw?: number, pitch?: number, roll?: number) => void;
    addRotation: (dYaw: number, dPitch?: number, dRoll?: number) => void;
    setRoll: (rad: number) => void;
    setPosition: (x: number, y: number, z: number) => void;
    lookAt: (x: number, y: number, z: number) => void;
    setThirdPersonDistance: (distance: number, collision?: boolean) => void;
    setFreecamSpeed: (speed: number) => void;
    setShake: (intensity: number, durationSec?: number, freq?: number) => void;
    setHideViewModel: (hide: boolean | null) => void;
    setBobScale: (scale: number) => void;
    setFovDynamicScale: (scale: number) => void;
    setSensitivity: (scale: number) => void;
    setInvertX: (invert: boolean) => void;
    setInvertY: (invert: boolean) => void;
    lockLook: (locked: boolean) => void;
    setMaxPitch: (rad: number | null) => void;
    configure: (patch: CameraModPatch) => void;
    reset: () => void;
  };
  readonly shaders: {
    listPresets: () => Readonly<Record<string, ShaderPresetDefinition>>;
    addPreset: (
      presetId: string,
      options?: { id?: string; strength?: number; order?: number; enabled?: boolean; uniforms?: Record<string, ShaderUniformInput> },
    ) => ShaderPassHandle;
    addPass: (spec: ShaderPassSpec) => ShaderPassHandle;
    removePass: (id: string) => boolean;
    clearPasses: () => void;
    setPassEnabled: (id: string, enabled: boolean) => boolean;
    setPassUniform: (id: string, name: string, value: ShaderUniformInput) => boolean;
    setPassUniforms: (id: string, uniforms: Record<string, ShaderUniformInput>) => boolean;
    getPasses: () => ShaderPassInfo[];
    createMaterial: (spec: ShaderMaterialSpec) => THREE.ShaderMaterial;
    applyToMesh: (mesh: THREE.Mesh, materialOrSpec: THREE.Material | ShaderMaterialSpec) => () => void;
    applyToAllMeshes: (
      materialOrSpec: THREE.Material | ShaderMaterialSpec,
      filter?: (mesh: THREE.Mesh) => boolean,
    ) => () => void;
    patchMaterial: (material: THREE.Material, patch: MaterialPatchSpec) => () => void;
    restoreMaterials: () => void;
    clearAll: () => void;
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
  getCameraState?: () => CameraModSnapshot;
  setCameraMod?: (patch: CameraModPatch) => void;
  setCameraPosition?: (x: number, y: number, z: number) => void;
  lookCameraAt?: (x: number, y: number, z: number) => void;
  triggerCameraShake?: (intensity: number, durationSec?: number, freq?: number) => void;
  resetCamera?: () => void;
  setMovementModifiers?: (patch: Partial<MovementModifiers>) => void;
  resetMovementModifiers?: () => void;
  shaders?: ShaderPipeline;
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
      { sig: 'getPose() / getVelocity() / isGrounded()', desc: 'Read live coordinates, yaw/pitch, crouch, velocity & grounded' },
      { sig: 'teleport(x, y, z, yaw?) / setYaw(y) / setPitch(p)', desc: 'Move player or aim look angles immediately' },
      { sig: 'setVelocity(vx?,vy?,vz?) / addVelocity(dx,dy,dz) / jump(s?)', desc: 'Apply direct velocity, knockback impulses & jumping' },
      { sig: 'setJump(on, str?, airJump?, maxAir?) / setSprint(on, mul?, key?)', desc: 'Enable jumping, double-jump, bunny-hop & sprinting' },
      { sig: 'setGravityScale(s) / setGravity(g) / setMovementConfig(patch)', desc: 'Moon/zero/reverse gravity, ice friction, air control, invert WASD' },
      { sig: 'setFrozen(bool) / setCrouch(bool|null) / clearStun()', desc: 'Freeze movement, force posture, or clear landing stun' },
      { sig: 'setSpeedMultiplier(n) / resetMovement()', desc: 'Scale movement speed (0.1–10) or reset all movement mods' },
      { sig: 'setNoclip(bool) / setNoFallStun(bool) / setGodMode(bool)', desc: 'Control phasing, fall-stun immunity & damage flags' },
    ],
  },
  {
    group: 'api.camera',
    items: [
      { sig: 'setMode("first-person"|"third-person"|"freecam"|"fixed")', desc: 'Switch camera perspective (auto-resets on stop)' },
      { sig: 'setFov(deg) / setViewModelFov(deg) / setZoom(z) / setAspect(a)', desc: 'Live optics, fisheye/telephoto, letterboxing & viewmodel FOV' },
      { sig: 'setNear(n) / setFar(f) / setHideViewModel(bool|null)', desc: 'Clipping planes and viewmodel visibility' },
      { sig: 'setOffset(x,y,z) / setRoll(rad) / setRotation(y?,p?,r?)', desc: 'Over-the-shoulder offset, dutch angle tilt & rotation' },
      { sig: 'setPosition(x,y,z) / lookAt(x,y,z)', desc: 'Security/cutscene fixed cameras or look-at tracking' },
      { sig: 'setThirdPersonDistance(dist, col?) / setFreecamSpeed(mps)', desc: 'Orbit pullback distance/wall collision & freecam speed' },
      { sig: 'setShake(intensity, dur?, freq?) / setBobScale(s)', desc: 'Decaying trauma camera shake & head-bob scaling' },
      { sig: 'setSensitivity(s) / setInvertX/Y(b) / lockLook(b) / reset()', desc: 'Look feel, inversions, lock & full reset' },
    ],
  },
  {
    group: 'api.shaders',
    items: [
      { sig: 'listPresets() / addPreset(id, { strength, order, uniforms })', desc: 'Apply any of 16 built-in post-process shaders (vhs, crt, psx, nightvision, thermal, edge, ...)' },
      { sig: 'addPass({ id?, fragmentShader, vertexShader?, uniforms?, order?, strength? })', desc: 'Chain custom full-screen GLSL post-processing passes (auto-removed on stop)' },
      { sig: 'removePass(id) / clearPasses() / setPassEnabled(id, bool)', desc: 'Manage active post-processing passes live' },
      { sig: 'setPassUniform(id, name, val) / setPassUniforms(id, map) / getPasses()', desc: 'Update GLSL uniforms in real time & inspect active passes' },
      { sig: 'createMaterial({ fragmentShader, vertexShader?, uniforms?, ... })', desc: 'Create a THREE.ShaderMaterial with auto-updated uTime & uResolution' },
      { sig: 'applyToMesh(mesh, matOrSpec) / applyToAllMeshes(matOrSpec, filter?)', desc: 'Override mesh materials (auto-restored on stop)' },
      { sig: 'patchMaterial(material, { fragmentMain?, vertexMain?, uniforms?, ... })', desc: 'Inject GLSL into existing Three.js materials via onBeforeCompile' },
      { sig: 'restoreMaterials() / clearAll()', desc: 'Restore modified materials or clear all script shaders' },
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
  {
    id: 'camera-movement-rig',
    label: 'Camera & Movement Rig',
    name: 'Camera & Movement Rig',
    code: `// Camera & Movement starter — auto-resets everything when stopped!
// Keys: [V] First/Third person, [B] Freecam, [G] Camera Shake, [H] Moon Gravity

api.player.setJump(true, 7.2, true, 1); // Space to jump + 1 air jump
api.player.setSprint(true, 1.85);      // ShiftLeft to sprint
api.player.setNoFallStun(true);

let mode = 'first-person';
let moon = false;

const panel = api.ui.panel({ title: 'Camera & Movement', width: 250, x: 16, y: 120 });
panel.select('Camera Mode', [
  { label: 'First Person', value: 'first-person' },
  { label: 'Third Person', value: 'third-person' },
  { label: 'Freecam (WASD/E/Q)', value: 'freecam' },
], mode, (v) => {
  mode = v;
  api.camera.setMode(v);
  if (v === 'third-person') {
    api.camera.setThirdPersonDistance(3.6, true);
    api.camera.setOffset(0.45, 0.35, 0);
  } else {
    api.camera.setOffset(0, 0, 0);
  }
});
panel.slider('FOV', 35, 130, 65, 1, (v) => api.camera.setFov(v));
panel.slider('Roll (deg)', -35, 35, 0, 1, (v) => api.camera.setRoll(v * Math.PI / 180));
panel.slider('Head Bob', 0, 2, 1, 0.1, (v) => api.camera.setBobScale(v));
panel.slider('Gravity', -0.5, 2.5, 1, 0.05, (v) => api.player.setGravityScale(v));
panel.toggle('Moon Mode', false, (on) => {
  moon = on;
  api.player.setGravityScale(on ? 0.32 : 1);
});
panel.toggle('Ice Friction', false, (on) => {
  api.player.setMovementConfig({ frictionScale: on ? 0.12 : 1, accelScale: on ? 0.25 : 1 });
});
panel.button('Shake Camera', () => api.camera.setShake(0.9, 0.45, 30), 'danger');
panel.button('Reset All', () => { api.camera.reset(); api.player.resetMovement(); });

api.keys.onKey('KeyV', () => {
  mode = mode === 'first-person' ? 'third-person' : 'first-person';
  api.camera.setMode(mode);
  if (mode === 'third-person') api.camera.setOffset(0.45, 0.35, 0);
  else api.camera.setOffset(0, 0, 0);
  api.hud.notify('Camera: ' + mode);
});
api.keys.onKey('KeyB', () => {
  mode = mode === 'freecam' ? 'first-person' : 'freecam';
  api.camera.setMode(mode);
  api.hud.notify('Camera: ' + mode);
});
api.keys.onKey('KeyG', () => api.camera.setShake(0.85, 0.4, 28));
api.keys.onKey('KeyH', () => {
  moon = !moon;
  api.player.setGravityScale(moon ? 0.32 : 1);
  api.hud.notify(moon ? 'Moon Gravity ON' : 'Normal Gravity');
});
`,
  },
  {
    id: 'shader-lab',
    label: 'Shader Lab (Post-FX & GLSL)',
    name: 'Shader Lab',
    code: `// Shader Lab starter — chain post-process presets or custom GLSL!
// Everything auto-removes and restores original materials when stopped.

let activeHandle = null;
const panel = api.ui.panel({ title: 'Shader Lab', width: 255, x: 16, y: 120 });

const presetNames = Object.keys(api.shaders.listPresets());
let chosen = 'vhs';
let strength = 1.0;

panel.select('Preset', [{ label: 'None', value: 'none' }, ...presetNames.map((k) => ({ label: k, value: k }))], chosen, (v) => {
  if (activeHandle) { activeHandle.remove(); activeHandle = null; }
  chosen = v;
  if (v !== 'none') {
    activeHandle = api.shaders.addPreset(v, { id: 'lab-main', strength });
  }
});
panel.slider('Strength', 0, 1.5, 1.0, 0.05, (v) => {
  strength = v;
  if (activeHandle) activeHandle.setStrength(v);
});
panel.toggle('Custom Vignette Pass', false, (on) => {
  if (on) {
    api.shaders.addPass({
      id: 'lab-vig',
      order: 100,
      uniforms: { uPulse: 0.25 },
      fragmentShader: \`
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uPulse;
        varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          float d = length(vUv - 0.5);
          float pulse = 1.0 + sin(uTime * 3.0) * uPulse * 0.2;
          float vig = smoothstep(0.88 * pulse, 0.30, d);
          gl_FragColor = vec4(c.rgb * vig, c.a);
        }
      \`,
    });
  } else {
    api.shaders.removePass('lab-vig');
  }
});
panel.button('Horror Wireframe On', () => {
  api.shaders.applyToAllMeshes({
    wireframe: true,
    transparent: false,
    fragmentShader: \`
      uniform float uTime;
      varying vec3 vPosWorld;
      void main() {
        float w = 0.5 + 0.5 * sin(vPosWorld.y * 6.0 - uTime * 3.0);
        gl_FragColor = vec4(mix(vec3(0.05, 0.9, 0.45), vec3(0.95, 0.15, 0.2), w), 1.0);
      }
    \`,
  });
});
panel.button('Restore Materials', () => api.shaders.restoreMaterials());

activeHandle = api.shaders.addPreset(chosen, { id: 'lab-main', strength });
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
    let cameraTouched = false;
    let movementTouched = false;
    const ownedPassIds = new Set<string>();
    const ownedMaterialUntracks: Array<() => void> = [];
    const ownedCreatedMaterials: THREE.ShaderMaterial[] = [];
    const savedMeshMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const savedPatchedMaterials = new Map<
      THREE.Material,
      {
        onBeforeCompile: THREE.Material['onBeforeCompile'];
        customProgramCacheKey: THREE.Material['customProgramCacheKey'];
      }
    >();
    const resolveMaterial = (matOrSpec: THREE.Material | ShaderMaterialSpec): THREE.Material =>
      matOrSpec instanceof THREE.Material ? matOrSpec : api.shaders.createMaterial(matOrSpec);
    const restoreOwnedMaterials = () => {
      savedMeshMaterials.forEach((orig, mesh) => {
        mesh.material = orig;
      });
      savedMeshMaterials.clear();
      savedPatchedMaterials.forEach((orig, mat) => {
        mat.onBeforeCompile = orig.onBeforeCompile;
        mat.customProgramCacheKey = orig.customProgramCacheKey;
        mat.needsUpdate = true;
      });
      savedPatchedMaterials.clear();
      while (ownedMaterialUntracks.length > 0) {
        ownedMaterialUntracks.pop()?.();
      }
      while (ownedCreatedMaterials.length > 0) {
        ownedCreatedMaterials.pop()?.dispose();
      }
    };
    const clearOwnedPasses = () => {
      if (activeBridge.shaders && ownedPassIds.size > 0) {
        for (const id of Array.from(ownedPassIds)) {
          activeBridge.shaders.removePass(id);
        }
      }
      ownedPassIds.clear();
    };
    const ctrl = () =>
      (activeBridge.getContext() as ModRuntimeContext & {
        controller?: {
          isGrounded?: () => boolean;
          setVelocity?: (vx?: number, vy?: number, vz?: number) => void;
          addVelocity?: (dvx: number, dvy: number, dvz: number) => void;
          jump?: (strength?: number) => boolean;
          clearStun?: () => void;
          setLookAngles?: (yaw?: number, pitch?: number) => void;
          getLookAngles?: () => { yaw: number; pitch: number };
          getMovementModifiers?: () => Readonly<MovementModifiers>;
          setForceCrouch?: (crouch: boolean | null) => void;
          setMovementFrozen?: (frozen: boolean) => void;
        };
      }).controller;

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
        isGrounded: () => ctrl()?.isGrounded?.() ?? activeBridge.getContext().state?.isGrounded ?? true,
        teleport: (x, y, z, yaw) => activeBridge.teleportPlayer(x, y, z, yaw),
        setVelocity: (vx, vy, vz) => {
          const c = ctrl();
          if (c?.setVelocity) {
            c.setVelocity(vx, vy, vz);
          } else {
            const st = activeBridge.getContext().state;
            if (st) {
              if (typeof vx === 'number' && Number.isFinite(vx)) st.velX = vx;
              if (typeof vy === 'number' && Number.isFinite(vy)) { st.velY = vy; if (vy > 0) st.isGrounded = false; }
              if (typeof vz === 'number' && Number.isFinite(vz)) st.velZ = vz;
            }
          }
        },
        addVelocity: (dvx, dvy, dvz) => {
          const c = ctrl();
          if (c?.addVelocity) {
            c.addVelocity(dvx, dvy, dvz);
          } else {
            const st = activeBridge.getContext().state;
            if (st) {
              if (Number.isFinite(dvx)) st.velX += dvx;
              if (Number.isFinite(dvy)) { st.velY += dvy; if (dvy > 0) st.isGrounded = false; }
              if (Number.isFinite(dvz)) st.velZ += dvz;
            }
          }
        },
        impulse: (dx, dy, dz) => {
          api.player.addVelocity(dx, dy, dz);
        },
        jump: (strength) => ctrl()?.jump?.(strength) ?? false,
        setSpeedMultiplier: (m) => activeBridge.setFlags({ speedHack: m }),
        setGravity: (g) => {
          if (!Number.isFinite(g)) return;
          movementTouched = true;
          activeBridge.setConstants({ GRAVITY: g });
        },
        setGravityScale: (scale) => {
          movementTouched = true;
          activeBridge.setMovementModifiers?.({ gravityScale: scale });
        },
        setJump: (enabled, strength, airJump, maxAirJumps) => {
          movementTouched = true;
          activeBridge.setMovementModifiers?.({
            jumpEnabled: Boolean(enabled),
            ...(strength !== undefined ? { jumpStrength: strength } : {}),
            ...(airJump !== undefined ? { airJumpEnabled: Boolean(airJump) } : {}),
            ...(maxAirJumps !== undefined ? { maxAirJumps } : {}),
          });
        },
        setSprint: (enabled, multiplier, keyCode) => {
          movementTouched = true;
          activeBridge.setMovementModifiers?.({
            sprintEnabled: Boolean(enabled),
            ...(multiplier !== undefined ? { sprintMultiplier: multiplier } : {}),
            ...(keyCode !== undefined ? { sprintKey: keyCode } : {}),
          });
        },
        setFrozen: (enabled) => {
          movementTouched = true;
          activeBridge.setMovementModifiers?.({ frozen: Boolean(enabled) });
        },
        setCrouch: (crouched) => {
          movementTouched = true;
          activeBridge.setMovementModifiers?.({ forceCrouch: crouched });
        },
        setYaw: (yaw) => {
          if (!Number.isFinite(yaw)) return;
          const c = ctrl();
          if (c?.setLookAngles) c.setLookAngles(yaw, undefined);
          else if (activeBridge.getContext().state) activeBridge.getContext().state.yaw = yaw;
        },
        setPitch: (pitch) => {
          if (!Number.isFinite(pitch)) return;
          const c = ctrl();
          if (c?.setLookAngles) c.setLookAngles(undefined, pitch);
          else if (activeBridge.getContext().state) activeBridge.getContext().state.pitch = pitch;
        },
        clearStun: () => ctrl()?.clearStun?.(),
        setMovementConfig: (patch) => {
          movementTouched = true;
          activeBridge.setMovementModifiers?.(patch);
        },
        getMovementConfig: () =>
          ctrl()?.getMovementModifiers?.() ?? ({
            frozen: false,
            gravityScale: 1,
            jumpEnabled: false,
            jumpStrength: 6.8,
            airJumpEnabled: false,
            maxAirJumps: 1,
            autoBunnyHop: false,
            jumpKey: 'Space',
            sprintEnabled: false,
            sprintMultiplier: 1.65,
            sprintKey: 'ShiftLeft',
            speedScale: 1,
            crouchSpeedScale: 1,
            accelScale: 1,
            frictionScale: 1,
            airControlScale: 1,
            airDragScale: 1,
            forceCrouch: null,
            allowCrouch: true,
            bobScale: 1,
            fovDynamicScale: 1,
            invertMoveX: false,
            invertMoveZ: false,
          } as const),
        resetMovement: () => {
          activeBridge.resetMovementModifiers?.();
        },
        setNoclip: (on) => activeBridge.setFlags({ noclip: on }),
        setNoFallStun: (on) => activeBridge.setFlags({ noFallStun: on }),
        setGodMode: (on) => activeBridge.setFlags({ godMode: on }),
        setInvisible: (on) => activeBridge.setFlags({ invisible: on }),
        setSilent: (on) => activeBridge.setFlags({ silent: on }),
        setFov: (fov) => {
          cameraTouched = true;
          activeBridge.setCameraFov(fov);
        },
        setFlags: (patch) => activeBridge.setFlags(patch),
        getFlags: () => activeBridge.getFlags(),
      },
      camera: {
        getState: () =>
          activeBridge.getCameraState?.() ?? {
            mode: 'first-person',
            x: ctx.camera.position.x,
            y: ctx.camera.position.y,
            z: ctx.camera.position.z,
            yaw: ctx.camera.rotation.y,
            pitch: ctx.camera.rotation.x,
            roll: ctx.camera.rotation.z,
            fov: ctx.camera.fov,
            viewModelFov: ctx.viewModelCamera.fov,
            near: ctx.camera.near,
            far: ctx.camera.far,
            zoom: ctx.camera.zoom,
            aspect: ctx.camera.aspect,
            offsetX: 0,
            offsetY: 0,
            offsetZ: 0,
            thirdPersonDistance: 3.6,
            thirdPersonCollision: true,
            freecamSpeed: 6.5,
            shakeActive: false,
            bobScale: 1,
            sensitivityScale: 1,
            invertX: false,
            invertY: false,
            lockLook: false,
          },
        setMode: (mode) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ mode });
        },
        setFov: (fov) => {
          cameraTouched = true;
          if (fov !== null && activeBridge.setCameraMod) activeBridge.setCameraMod({ fov });
          else if (fov !== null) activeBridge.setCameraFov(fov);
          else activeBridge.setCameraMod?.({ fov: null });
        },
        setViewModelFov: (fov) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ viewModelFov: fov });
        },
        setNear: (near) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ near });
        },
        setFar: (far) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ far });
        },
        setZoom: (zoom) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ zoom });
        },
        setAspect: (aspect) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ aspect });
        },
        setOffset: (x, y, z) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ offsetX: x, offsetY: y, offsetZ: z });
        },
        setRotation: (yaw, pitch, roll) => {
          cameraTouched = true;
          if (yaw !== undefined || pitch !== undefined) {
            const c = ctrl();
            if (c?.setLookAngles) c.setLookAngles(yaw, pitch);
            else if (ctx.state) {
              if (yaw !== undefined && Number.isFinite(yaw)) ctx.state.yaw = yaw;
              if (pitch !== undefined && Number.isFinite(pitch)) ctx.state.pitch = pitch;
            }
          }
          if (roll !== undefined) {
            activeBridge.setCameraMod?.({ roll });
          }
        },
        addRotation: (dYaw, dPitch = 0, dRoll = 0) => {
          cameraTouched = true;
          const pose = activeBridge.getPlayerPose();
          const nextYaw = pose.lookYaw + (Number.isFinite(dYaw) ? dYaw : 0);
          const nextPitch = pose.lookPitch + (Number.isFinite(dPitch) ? dPitch : 0);
          const curRoll = activeBridge.getCameraState?.().roll ?? 0;
          api.camera.setRotation(nextYaw, nextPitch, dRoll !== 0 ? curRoll + dRoll : undefined);
        },
        setRoll: (rad) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ roll: rad });
        },
        setPosition: (x, y, z) => {
          cameraTouched = true;
          activeBridge.setCameraPosition?.(x, y, z);
        },
        lookAt: (x, y, z) => {
          cameraTouched = true;
          activeBridge.lookCameraAt?.(x, y, z);
        },
        setThirdPersonDistance: (distance, collision) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({
            thirdPersonDistance: distance,
            ...(collision !== undefined ? { thirdPersonCollision: collision } : {}),
          });
        },
        setFreecamSpeed: (speed) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ freecamSpeed: speed });
        },
        setShake: (intensity, durationSec, freq) => {
          cameraTouched = true;
          activeBridge.triggerCameraShake?.(intensity, durationSec, freq);
        },
        setHideViewModel: (hide) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ hideViewModel: hide });
        },
        setBobScale: (scale) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ bobScale: scale });
        },
        setFovDynamicScale: (scale) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ fovDynamicScale: scale });
        },
        setSensitivity: (scale) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ sensitivityScale: scale });
        },
        setInvertX: (invert) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ invertX: invert });
        },
        setInvertY: (invert) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ invertY: invert });
        },
        lockLook: (locked) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ lockLook: locked });
        },
        setMaxPitch: (rad) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.({ maxPitchRad: rad });
        },
        configure: (patch) => {
          cameraTouched = true;
          activeBridge.setCameraMod?.(patch);
        },
        reset: () => {
          activeBridge.resetCamera?.();
        },
      },
      shaders: {
        listPresets: () => SHADER_PRESETS,
        addPreset: (presetId, opts = {}) => {
          const preset = SHADER_PRESETS[presetId];
          if (!preset) {
            throw new Error(`Unknown shader preset "${presetId}". Available: ${Object.keys(SHADER_PRESETS).join(', ')}`);
          }
          return api.shaders.addPass({
            id: opts.id ?? `${scriptId}:preset:${presetId}`,
            name: preset.name,
            fragmentShader: preset.fragmentShader,
            strength: opts.strength ?? preset.strength ?? 1,
            order: opts.order ?? 0,
            enabled: opts.enabled,
            uniforms: { ...(preset.uniforms ?? {}), ...(opts.uniforms ?? {}) },
          });
        },
        addPass: (spec) => {
          if (!activeBridge.shaders) {
            throw new Error('Shader pipeline is unavailable.');
          }
          const handle = activeBridge.shaders.addPass(spec);
          ownedPassIds.add(handle.id);
          return {
            ...handle,
            remove: () => {
              ownedPassIds.delete(handle.id);
              handle.remove();
            },
          };
        },
        removePass: (id) => {
          ownedPassIds.delete(id);
          return activeBridge.shaders?.removePass(id) ?? false;
        },
        clearPasses: () => clearOwnedPasses(),
        setPassEnabled: (id, enabled) => activeBridge.shaders?.setPassEnabled(id, enabled) ?? false,
        setPassUniform: (id, name, value) => activeBridge.shaders?.setPassUniform(id, name, value) ?? false,
        setPassUniforms: (id, uniforms) => activeBridge.shaders?.setPassUniforms(id, uniforms) ?? false,
        getPasses: () => activeBridge.shaders?.getPasses() ?? [],
        createMaterial: (spec) => {
          const uniforms = buildUniformsRecord(spec.uniforms, false, 1, 1, 1);
          if (!uniforms.uTime) uniforms.uTime = { value: 0 };
          if (!uniforms.uDelta) uniforms.uDelta = { value: 0 };
          if (!uniforms.uResolution) uniforms.uResolution = { value: new THREE.Vector2(1, 1) };
          const mat = new THREE.ShaderMaterial({
            vertexShader: spec.vertexShader ?? DEFAULT_OBJECT_VERTEX_SHADER,
            fragmentShader: spec.fragmentShader,
            uniforms,
            transparent: spec.transparent ?? false,
            blending: spec.blending ?? THREE.NormalBlending,
            side: spec.side ?? THREE.FrontSide,
            depthWrite: spec.depthWrite ?? true,
            depthTest: spec.depthTest ?? true,
            wireframe: spec.wireframe ?? false,
            fog: spec.fog ?? false,
          });
          ownedCreatedMaterials.push(mat);
          if (activeBridge.shaders) {
            ownedMaterialUntracks.push(activeBridge.shaders.trackMaterial(mat));
          }
          return mat;
        },
        applyToMesh: (mesh, materialOrSpec) => {
          if (!(mesh instanceof THREE.Mesh)) return () => {};
          if (!savedMeshMaterials.has(mesh)) {
            savedMeshMaterials.set(mesh, mesh.material);
          }
          const mat = resolveMaterial(materialOrSpec);
          mesh.material = mat;
          return () => {
            const orig = savedMeshMaterials.get(mesh);
            if (orig !== undefined) {
              mesh.material = orig;
              savedMeshMaterials.delete(mesh);
            }
          };
        },
        applyToAllMeshes: (materialOrSpec, filter) => {
          const scene = ctx.scene;
          if (!scene) return () => {};
          const mat = resolveMaterial(materialOrSpec);
          const touched: THREE.Mesh[] = [];
          scene.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            if (!obj.visible) return;
            if (filter && !filter(obj)) return;
            if (!savedMeshMaterials.has(obj)) {
              savedMeshMaterials.set(obj, obj.material);
            }
            obj.material = mat;
            touched.push(obj);
          });
          return () => {
            for (let i = 0; i < touched.length; i++) {
              const m = touched[i];
              const orig = savedMeshMaterials.get(m);
              if (orig !== undefined) {
                m.material = orig;
                savedMeshMaterials.delete(m);
              }
            }
          };
        },
        patchMaterial: (material, patch) => {
          if (!material) return () => {};
          if (!savedPatchedMaterials.has(material)) {
            savedPatchedMaterials.set(material, {
              onBeforeCompile: material.onBeforeCompile,
              customProgramCacheKey: material.customProgramCacheKey,
            });
          }
          const prevCompile = savedPatchedMaterials.get(material)!.onBeforeCompile;
          const patchKey = patch.key ?? `${scriptId}:patch:${savedPatchedMaterials.size}`;
          material.onBeforeCompile = (shader, renderer) => {
            prevCompile?.(shader, renderer);
            if (patch.uniforms) {
              for (const k of Object.keys(patch.uniforms)) {
                shader.uniforms[k] = { value: normalizeUniformValue(patch.uniforms[k]) };
              }
            }
            if (patch.vertexDefines) {
              shader.vertexShader = `${patch.vertexDefines}\n${shader.vertexShader}`;
            }
            if (patch.vertexPars) {
              shader.vertexShader = shader.vertexShader.replace(
                '#include <common>',
                `#include <common>\n${patch.vertexPars}`,
              );
            }
            if (patch.vertexMain) {
              shader.vertexShader = shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>\n${patch.vertexMain}`,
              );
            }
            if (patch.fragmentDefines) {
              shader.fragmentShader = `${patch.fragmentDefines}\n${shader.fragmentShader}`;
            }
            if (patch.fragmentPars) {
              shader.fragmentShader = shader.fragmentShader.replace(
                '#include <common>',
                `#include <common>\n${patch.fragmentPars}`,
              );
            }
            if (patch.fragmentMain) {
              shader.fragmentShader = shader.fragmentShader.replace(
                '#include <dithering_fragment>',
                `${patch.fragmentMain}\n#include <dithering_fragment>`,
              );
            }
          };
          material.customProgramCacheKey = () => patchKey;
          material.needsUpdate = true;
          return () => {
            const orig = savedPatchedMaterials.get(material);
            if (orig) {
              material.onBeforeCompile = orig.onBeforeCompile;
              material.customProgramCacheKey = orig.customProgramCacheKey;
              material.needsUpdate = true;
              savedPatchedMaterials.delete(material);
            }
          };
        },
        restoreMaterials: () => restoreOwnedMaterials(),
        clearAll: () => {
          clearOwnedPasses();
          restoreOwnedMaterials();
        },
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
      if (cameraTouched) {
        activeBridge.resetCamera?.();
        cameraTouched = false;
      }
      if (movementTouched) {
        activeBridge.resetMovementModifiers?.();
        movementTouched = false;
      }
      clearOwnedPasses();
      restoreOwnedMaterials();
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
