import * as THREE from 'three';
import { setCabinetDoorAngles } from '../controller/cabinetFrames';
import {
  applyControllerConstants,
  CONTROLLER_CONSTANTS,
} from '../controller/constants';
import type { DropImpactEvent } from '../controller/pickupDrop';
import {
  type CameraMode,
  type CameraModPatch,
  type CameraModSnapshot,
  finiteClamp,
  type MovementModifiers,
} from '../controller/modOverrides';
import { StealthController } from '../controller/StealthController';
import { createDefaultControllerState } from '../controller/state';
import {
  CheatsConfig,
  FlashlightConfig,
  LightingConfig,
  ModConfigOverrides,
  ResolvedWorldConfig,
} from '../modding/config';
import { createModEventBus, ModEventBus } from '../modding/events';
import {
  buildEnemyMeshForBlueprint,
  createEnemyAIFromBlueprint,
  type CustomEnemyBlueprint,
} from '../modding/aiFactory';
import { composeMods, GameMod, ModRuntimeContext, ModSceneContext } from '../modding/registry';
import { EnemyAIState, SimpleEnemyAI } from '../ai/SimpleEnemyAI';
import { computeItemImpactNoise } from '../ai/sound';
import { hasLineOfSight3D } from '../ai/vision';
import type {
  EnemyAIController,
  EnemyAISnapshot,
  EnemyNoiseOptions,
  SimpleEnemyAIOptions,
} from '../ai/types';
import { buildEnemyMesh, EnemyMeshHandle } from '../scene/enemyMesh';
import { getMap, type MapDefinition } from '../scene/maps';
import { ScenePropDescriptor } from '../scene/propRegistry';
import { buildMovementTestScene } from '../scene/SceneBuilder';
import { ColliderBox, ControllerState } from '../types';
import { detectSoftwareGl, scheduleAfterDraw } from './glUtils';
import { applySceneFog, setupSceneLighting, setupViewModelLighting } from './lighting';
import { createPickupGlowPass } from './pickupGlowPass';
import { createShaderPipeline, type ShaderPipeline } from './shaderPipeline';

const STATE_KEYS: ReadonlyArray<keyof ControllerState> = [
  'isPointerLocked',
  'isCrouched',
  'isFalling',
  'isHardLanding',
  'isCrouchBlocked',
  'canVault',
  'isVaulting',
  'canClimb',
  'isClimbing',
  'canHide',
  'isHiding',
  'isBedHiding',
  'isChestHiding',
  'isLockerAnimating',
  'isCabinetAnimating',
  'isBedAnimating',
  'isChestAnimating',
  'canPickup',
  'hasHeldItem',
  'canDoorOpen',
  'canDoorClose',
  'isDoorAnimating',
  'isSquinting',
];

export type CaughtPhase = 'none' | 'hit' | 'fall' | 'down';
export type CaughtVariant = 'sideswing' | 'overhead' | 'uppercut' | 'rush' | 'underbed';

const CAUGHT_VARIANTS: readonly CaughtVariant[] = [
  'sideswing',
  'overhead',
  'uppercut',
  'rush',
];
let lastCaughtVariant: CaughtVariant | null = null;

function pickCaughtVariant(): CaughtVariant {
  const pool =
    lastCaughtVariant !== null
      ? CAUGHT_VARIANTS.filter((v) => v !== lastCaughtVariant)
      : CAUGHT_VARIANTS;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  lastCaughtVariant = chosen;
  return chosen;
}

export interface AiHudState {
  enabled: boolean;
  state: EnemyAIState;
  canAttack: boolean;
  ghostMode: boolean;
  caught: boolean;
  caughtPhase: CaughtPhase;
  caughtVariant: CaughtVariant;
}

export interface ModTelemetryAi {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: EnemyAIState;
  dist: number;
  screenX: number;
  screenY: number;
  onScreen: boolean;
}

export interface ModTelemetrySnapshot {
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    isCrouched: boolean;
    isHidden: boolean;
    fps: number;
  };
  flashlight: {
    enabled: boolean;
    on: boolean;
    battery: number;
  };
  ais: ModTelemetryAi[];
}

export interface WorldEngineOptions {
  mods?: readonly GameMod[];
  config?: ModConfigOverrides;
  map?: MapDefinition;
  mapId?: string;
  sceneLayout?: readonly ScenePropDescriptor[];
  includeArena?: boolean;
  extendScene?: (ctx: ModSceneContext) => void;
  includeRegisteredMods?: boolean;
  aiEnabled?: boolean;
  ghostMode?: boolean;
  onAiChange?: (ai: AiHudState) => void;
  onTelemetry?: (snap: ModTelemetrySnapshot) => void;
}

export interface WorldEngineHandle {
  controller: StealthController;
  enemyAI: EnemyAIController;
  enemyMesh: EnemyMeshHandle;
  extraAIs: readonly EnemyAIController[];
  mapId: string;
  events: ModEventBus;
  services: Map<string, unknown>;
  config: ResolvedWorldConfig;
  getContext: () => ModRuntimeContext;
  emitNoise: (x: number, z: number, options?: EnemyNoiseOptions) => boolean;
  spawnAI: (spec: CustomEnemyBlueprint) => EnemyAIController;
  removeAI: (id: string) => boolean;
  clearExtraAIs: () => void;
  setAiEnabled: (enabled: boolean) => void;
  isAiEnabled: () => boolean;
  toggleAi: () => boolean;
  setGhostMode: (ghost: boolean) => void;
  isGhostMode: () => boolean;
  toggleGhostMode: () => boolean;
  applyLighting: (overrides: ModConfigOverrides['lighting']) => void;
  forceAllAiState: (state: EnemyAIState) => void;
  resetAllAIs: () => void;
  pingNoiseAtPlayer: (loudness?: number, radius?: number) => boolean;
  setCameraFov: (fov: number) => void;
  getCameraState: () => CameraModSnapshot;
  setCameraMod: (patch: CameraModPatch) => void;
  setCameraPosition: (x: number, y: number, z: number) => void;
  lookCameraAt: (x: number, y: number, z: number) => void;
  triggerCameraShake: (intensity: number, durationSec?: number, freq?: number) => void;
  resetCamera: () => void;
  setMovementModifiers: (patch: Partial<MovementModifiers>) => void;
  resetMovementModifiers: () => void;
  shaders: ShaderPipeline;
  setCheats: (patch: Partial<CheatsConfig>) => void;
  getCheats: () => Readonly<CheatsConfig>;
  setFlashlight: (patch: Partial<FlashlightConfig>) => void;
  toggleFlashlight: () => boolean;
  teleportPlayer: (x: number, y: number, z: number, yaw?: number) => void;
  teleportPlayerToNearestAi: () => boolean;
  bringAllAIsToPlayer: () => void;
  setOverlayPreviewActive: (active: boolean) => void;
  dispose: () => void;
}

export function createWorldEngine(
  container: HTMLElement,
  onStateChange: (state: ControllerState) => void,
  options: WorldEngineOptions = {},
): WorldEngineHandle {
  const composed = composeMods(
    options.mods,
    options.config,
    options.includeRegisteredMods !== false,
  );
  const events = createModEventBus();
  const services = new Map<string, unknown>();
  const { config } = composed;
  const resolvedMap =
    options.map ?? composed.map ?? getMap(options.mapId ?? composed.mapId ?? config.mapId);
  const activeMapId = resolvedMap?.id ?? options.mapId ?? composed.mapId ?? config.mapId ?? 'default-arena';
  config.mapId = activeMapId;
  if (resolvedMap && resolvedMap.id !== 'default-arena') {
    if (resolvedMap.playerSpawn) {
      config.spawn = { ...config.spawn, ...resolvedMap.playerSpawn };
    }
    if (resolvedMap.arenaMin !== undefined) config.ai.arenaMin = resolvedMap.arenaMin;
    if (resolvedMap.arenaMax !== undefined) config.ai.arenaMax = resolvedMap.arenaMax;
    if (resolvedMap.waypoints && resolvedMap.waypoints.length > 0) {
      config.ai.waypoints = [...resolvedMap.waypoints];
    }
    if (resolvedMap.lighting) {
      config.lighting = {
        ...config.lighting,
        ...resolvedMap.lighting,
        keyLight: resolvedMap.lighting.keyLight
          ? { ...config.lighting.keyLight, ...resolvedMap.lighting.keyLight }
          : config.lighting.keyLight,
        rimLight: resolvedMap.lighting.rimLight
          ? { ...config.lighting.rimLight, ...resolvedMap.lighting.rimLight }
          : config.lighting.rimLight,
      };
    }
  }
  const prevConstants = { ...CONTROLLER_CONSTANTS };
  applyControllerConstants(config.constants);

  const isSoftwareGl = detectSoftwareGl();
  const rendererCfg = config.renderer;

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && rendererCfg.antialias,
    powerPreference: 'high-performance',
    stencil: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = config.lighting.toneMappingExposure;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, rendererCfg.maxPixelRatio),
  );
  renderer.shadowMap.enabled = !isSoftwareGl && rendererCfg.shadowsEnabled;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.autoClear = false;

  let lastW = container.clientWidth || window.innerWidth;
  let lastH = Math.max(1, container.clientHeight || window.innerHeight);
  renderer.setSize(lastW, lastH);

  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  applySceneFog(scene, config.lighting);

  const lighting = setupSceneLighting(scene, renderer, isSoftwareGl, config.lighting);
  const glowPass = createPickupGlowPass();
  const shaderPipeline = createShaderPipeline(renderer, lastW, lastH);

  const camera = new THREE.PerspectiveCamera(
    CONTROLLER_CONSTANTS.FOV,
    lastW / lastH,
    rendererCfg.cameraNear,
    rendererCfg.cameraFar,
  );
  scene.add(camera);

  // Camera-mounted 3D flashlight (SpotLight + target + soft fill PointLight)
  const runtimeFlashlight: FlashlightConfig = { ...config.flashlight };
  const runtimeCheats: CheatsConfig = { ...config.cheats };
  const camDefaultNear = rendererCfg.cameraNear;
  const camDefaultFar = rendererCfg.cameraFar;
  const camDefaultVmFov = CONTROLLER_CONSTANTS.VIEWMODEL_FOV;
  const camMod = {
    mode: 'first-person' as CameraMode,
    fov: null as number | null,
    viewModelFov: null as number | null,
    near: null as number | null,
    far: null as number | null,
    zoom: null as number | null,
    aspect: null as number | null,
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    roll: 0,
    thirdPersonDistance: 3.6,
    thirdPersonCollision: true,
    freecamSpeed: 6.5,
    hideViewModel: null as boolean | null,
    detachedX: config.spawn.posX,
    detachedY: config.spawn.feetY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT,
    detachedZ: config.spawn.posZ,
    detachedYaw: config.spawn.yaw,
    detachedPitch: 0,
    shakeIntensity: 0,
    shakeDuration: 0,
    shakeTimer: 0,
    shakeFreq: 28,
    shakeClock: 0,
  };
  const camFwdVec = new THREE.Vector3();
  const camRightVec = new THREE.Vector3();
  let freecamFrozePlayer = false;
  let savedLightingConfig: LightingConfig = {
    ...config.lighting,
    keyLight: { ...config.lighting.keyLight, position: [...config.lighting.keyLight.position] as [number, number, number] },
    rimLight: { ...config.lighting.rimLight, position: [...config.lighting.rimLight.position] as [number, number, number] },
  };
  let fullbrightActive = false;
  let flashlightBattery = 100;
  let flashlightFlickerClock = 0;
  let flashlightFlickerFactor = 1;

  const flSpot = new THREE.SpotLight(
    runtimeFlashlight.color,
    runtimeFlashlight.intensity,
    runtimeFlashlight.distance,
    runtimeFlashlight.angle,
    runtimeFlashlight.penumbra,
    1.35,
  );
  flSpot.position.set(0.14, -0.08, -0.1);
  flSpot.castShadow = false;
  const flTarget = new THREE.Object3D();
  flTarget.position.set(0.02, -0.06, -10);
  camera.add(flSpot);
  camera.add(flTarget);
  flSpot.target = flTarget;

  const flFill = new THREE.PointLight(
    runtimeFlashlight.color,
    runtimeFlashlight.intensity * 0.16,
    Math.max(4, runtimeFlashlight.distance * 0.3),
    2,
  );
  flFill.position.set(0, 0, -0.2);
  camera.add(flFill);

  const syncFlashlightVisuals = () => {
    const active = runtimeFlashlight.enabled && runtimeFlashlight.on && flashlightBattery > 0.25;
    flSpot.visible = active;
    flFill.visible = active;
    flSpot.color.setHex(runtimeFlashlight.color);
    flFill.color.setHex(runtimeFlashlight.color);
    flSpot.distance = Math.max(2, runtimeFlashlight.distance);
    flSpot.angle = Math.max(0.1, Math.min(1.4, runtimeFlashlight.angle));
    flSpot.penumbra = Math.max(0, Math.min(1, runtimeFlashlight.penumbra));
    flFill.distance = Math.max(3, runtimeFlashlight.distance * 0.3);
    const lowBatScale = flashlightBattery < 18 ? Math.max(0.25, flashlightBattery / 18) : 1;
    const inten = active ? runtimeFlashlight.intensity * flashlightFlickerFactor * lowBatScale : 0;
    flSpot.intensity = inten;
    flFill.intensity = inten * 0.16;
  };
  syncFlashlightVisuals();

  const applyFullbrightState = (enabled: boolean) => {
    if (enabled === fullbrightActive) return;
    fullbrightActive = enabled;
    if (enabled) {
      lighting.applyLighting({
        ...savedLightingConfig,
        fogMode: 'none',
        fogDensity: 0,
        hemiIntensity: Math.max(2.2, savedLightingConfig.hemiIntensity),
        toneMappingExposure: Math.max(1.5, savedLightingConfig.toneMappingExposure),
      });
    } else {
      lighting.applyLighting(savedLightingConfig);
    }
  };
  if (runtimeCheats.fullbright) {
    applyFullbrightState(true);
  }

  const onFlashlightKey = (e: KeyboardEvent) => {
    if (e.repeat || !runtimeFlashlight.enabled) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (e.code === runtimeFlashlight.keyCode) {
      runtimeFlashlight.on = !runtimeFlashlight.on;
      syncFlashlightVisuals();
    }
  };
  window.addEventListener('keydown', onFlashlightKey);

  // Dedicated viewmodel scene & fixed-FOV camera so held items never clip into walls or warp with world FOV
  const viewModelScene = new THREE.Scene();
  setupViewModelLighting(viewModelScene, lighting.envTex, config.lighting);
  const viewModelCamera = new THREE.PerspectiveCamera(
    CONTROLLER_CONSTANTS.VIEWMODEL_FOV,
    lastW / lastH,
    0.02,
    5,
  );
  viewModelScene.add(viewModelCamera);

  const built = buildMovementTestScene(scene, renderer, {
    map: resolvedMap,
    layout: options.sceneLayout ?? composed.sceneLayout,
    includeArena: options.includeArena ?? composed.includeArena,
    extendScene:
      composed.extendScene || options.extendScene
        ? (ctx) => {
            const enriched: ModSceneContext = { ...ctx, config, events, services };
            composed.extendScene?.(enriched);
            options.extendScene?.(enriched);
          }
        : undefined,
  });
  const controller = new StealthController(
    camera,
    canvas,
    built.colliders,
    built.vaultWalls,
    built.lockers,
    built.cabinets,
    built.beds,
    built.ladders,
    built.doors,
    built.chests,
    built.pickups,
    viewModelCamera,
    {
      config,
      createSystems: composed.hasMods ? composed.applySystemOverrides : undefined,
      hooks: composed.hooks,
      scene,
    },
  );
  const aiCfg = config.ai;
  const enemyMesh =
    composed.createEnemyMesh?.(scene, config) ??
    buildEnemyMesh(scene, {
      fovHalfAngleRad: aiCfg.fovHalfAngleRad,
      sightRange: aiCfg.sightRangeStand,
    });
  enemyMesh.setFovVisible(aiCfg.showFovCone);

  const aiOptions: SimpleEnemyAIOptions = {
    enabled: options.aiEnabled ?? aiCfg.enabled,
    ghostMode: options.ghostMode ?? aiCfg.ghostMode,
    waypoints: aiCfg.waypoints,
    patrolSpeed: aiCfg.patrolSpeed,
    searchSpeed: aiCfg.searchSpeed,
    chaseSpeed: aiCfg.chaseSpeed,
    turnRatePatrol: aiCfg.turnRatePatrol,
    turnRateSearch: aiCfg.turnRateSearch,
    turnRateChase: aiCfg.turnRateChase,
    sightRangeStand: aiCfg.sightRangeStand,
    sightRangeCrouch: aiCfg.sightRangeCrouch,
    senseRangeStand: aiCfg.senseRangeStand,
    senseRangeCrouch: aiCfg.senseRangeCrouch,
    hearingMultiplier: aiCfg.hearingMultiplier,
    fovHalfAngleRad: aiCfg.fovHalfAngleRad,
    maxEyeYawRad: aiCfg.maxEyeYawRad,
    eyeHeight: aiCfg.eyeHeight,
    chaseStopDistance: aiCfg.chaseStopDistance,
    canAttackDistance: aiCfg.canAttackDistance,
    searchDuration: aiCfg.searchDuration,
    searchSweepRadius: aiCfg.searchSweepRadius,
    searchSubSpots: aiCfg.searchSubSpots,
    loseSightGrace: aiCfg.loseSightGrace,
    unreachableGiveUpTime: aiCfg.unreachableGiveUpTime,
    unreachableIgnoreCooldown: aiCfg.unreachableIgnoreCooldown,
    radius: aiCfg.radius,
    height: aiCfg.height,
    stepClearance: aiCfg.stepClearance,
    arenaMin: aiCfg.arenaMin,
    arenaMax: aiCfg.arenaMax,
    navCellSize: aiCfg.navCellSize,
    navAgentMargin: aiCfg.navAgentMargin,
    navRepathChase: aiCfg.navRepathChase,
    navRepathSearch: aiCfg.navRepathSearch,
    navRepathPatrol: aiCfg.navRepathPatrol,
    doorOpenRange: aiCfg.doorOpenRange,
    autoOpenDoors: aiCfg.autoOpenDoors,
    doors: built.doors,
    mesh: enemyMesh,
  };
  const enemyAI = composed.createEnemyAI
    ? composed.createEnemyAI(built.colliders, aiOptions, {
        doors: built.doors,
        mesh: enemyMesh,
        config,
      })
    : new SimpleEnemyAI(built.colliders, aiOptions);

  const extraEntries: Array<{
    ai: EnemyAIController;
    mesh: EnemyMeshHandle;
    lastX: number;
    lastY: number;
    lastZ: number;
    lastGazeYaw: number;
  }> = [];
  const initialBlueprints: CustomEnemyBlueprint[] = [
    ...composed.extraAIs,
    ...(resolvedMap?.aiSpawns ?? []),
  ];
  for (let i = 0; i < initialBlueprints.length; i++) {
    const bp = initialBlueprints[i];
    const exMesh = buildEnemyMeshForBlueprint(
      scene,
      bp,
      aiCfg.sightRangeStand,
      aiCfg.fovHalfAngleRad,
    );
    const exAI = createEnemyAIFromBlueprint(built.colliders, built.doors, exMesh, bp, {
      enabled: options.aiEnabled ?? aiCfg.enabled,
      ghostMode: options.ghostMode ?? aiCfg.ghostMode,
      waypoints: aiCfg.waypoints,
      arenaMin: aiCfg.arenaMin,
      arenaMax: aiCfg.arenaMax,
      navCellSize: aiCfg.navCellSize,
    });
    const exPos = exAI.getPosition();
    extraEntries.push({
      ai: exAI,
      mesh: exMesh,
      lastX: exPos.x,
      lastY: exPos.y,
      lastZ: exPos.z,
      lastGazeYaw: exPos.yaw,
    });
  }

  let prevAiEnabled = enemyAI.isEnabled();
  let prevAiState: EnemyAIState = enemyAI.getState();
  let prevAiCanAttack = false;
  let prevGhostMode = enemyAI.isGhostMode();
  let prevCaught = false;
  let prevCaughtPhase: CaughtPhase = 'none';
  let caughtVariant: CaughtVariant = 'sideswing';
  let isCaught = false;
  let caughtTimer = 0;
  let caughtStartCamX = 0;
  let caughtStartCamY = 1.4;
  let caughtStartCamZ = 0;
  let caughtFloorY = 0.14;
  let caughtAttackerX = 0;
  let caughtAttackerY = 0;
  let caughtAttackerEyeY = 1.48;
  let caughtAttackerZ = 0;
  let caughtAttackerYaw = 0;
  let caughtAttackerMesh: EnemyMeshHandle | null = null;
  let caughtAttackerStartX = 0;
  let caughtAttackerStartZ = 0;
  let caughtAttackerEndX = 0;
  let caughtAttackerEndZ = 0;
  let caughtAttackerStartRotX = 0;
  let caughtAttackerStartRotZ = 0;
  let caughtPull: (NonNullable<ReturnType<typeof controller.beginPullOutFromHiding>> & {
    duration: number;
  }) | null = null;
  let caughtImpactSide = 1;
  const caughtStartQuat = new THREE.Quaternion();
  const caughtLookMat = new THREE.Matrix4();
  const caughtTargetPos = new THREE.Vector3();
  const caughtTargetQuat = new THREE.Quaternion();
  const caughtUp = new THREE.Vector3(0, 1, 0);
  const caughtEulerOffset = new THREE.Euler(0, 0, 0, 'YXZ');
  const caughtOffsetQuat = new THREE.Quaternion();
  const attackLosScratch: ColliderBox[] = [];
  const sawHideMemory = new Map<EnemyAIController, number>();
  const hideWaitTimer = new Map<EnemyAIController, number>();
  const hideWaitTarget = new Map<EnemyAIController, number>();
  const hideStandPose = new Map<
    EnemyAIController,
    {
      x: number;
      z: number;
      yaw: number;
      arrived: boolean;
      witnessed: boolean;
      headYaw: number;
      headRoll: number;
      leanX: number;
      shock: number;
      bobPhase: number;
      bobAmp: number;
      settleBlend: number;
    }
  >();
  const hideFakeCheckCooldown = new Map<EnemyAIController, number>();
  const hideLeavePose = new Map<
    EnemyAIController,
    {
      x: number;
      y: number;
      z: number;
      yaw: number;
      timer: number;
      leanX: number;
      rollZ: number;
      syncRootOnly: boolean;
    }
  >();
  const hidePathNudge = new Map<EnemyAIController, number>();
  let hideDreadFovActive = false;
  let caughtProneTargetX = 0;
  let caughtProneTargetZ = 0;
  let prevHardLanding = false;
  let lastAiSnapshot: EnemyAISnapshot | null = null;
  const lastExtraSnapshots: Array<EnemyAISnapshot | null> = extraEntries.map(() => null);
  const extraAIList: EnemyAIController[] = extraEntries.map((e) => e.ai);
  const extraMeshList: EnemyMeshHandle[] = extraEntries.map((e) => e.mesh);
  const allAIList: EnemyAIController[] = [enemyAI, ...extraAIList];
  const impactBuffer: DropImpactEvent[] = [];
  const frameProjScreenMat = new THREE.Matrix4();
  const frameFrustum = new THREE.Frustum();
  const fovCullSphere = new THREE.Sphere();
  const engineHooks = composed.engineHooks;

  const modContext = controller.getModContext();
  const emitNoiseInternal = (
    x: number,
    z: number,
    noiseOpts?: EnemyNoiseOptions,
    bypassSilent = false,
  ): boolean => {
    if (runtimeCheats.silent && !bypassSilent) return false;
    let heard = enemyAI.alertToNoise(x, z, noiseOpts);
    for (let i = 0; i < extraEntries.length; i++) {
      if (extraEntries[i].ai.alertToNoise(x, z, noiseOpts)) heard = true;
    }
    engineHooks?.onNoise?.(x, z, noiseOpts, heard, modContext);
    if (events.hasListeners('ai:noise')) {
      events.emit('ai:noise', { x, z, options: noiseOpts, heard });
    }
    return heard;
  };
  const emitNoise = (x: number, z: number, noiseOpts?: EnemyNoiseOptions): boolean =>
    emitNoiseInternal(x, z, noiseOpts, false);
  modContext.renderer = renderer;
  modContext.enemyAI = enemyAI;
  modContext.enemyMesh = enemyMesh;
  modContext.extraAIs = extraAIList;
  modContext.extraEnemyMeshes = extraMeshList;
  modContext.allAIs = allAIList;
  modContext.events = events;
  modContext.services = services;
  modContext.emitNoise = emitNoise;
  modContext.getAiSnapshot = () => lastAiSnapshot;
  modContext.getAllAiSnapshots = () => {
    const out: EnemyAISnapshot[] = [];
    if (lastAiSnapshot) out.push(lastAiSnapshot);
    for (let i = 0; i < lastExtraSnapshots.length; i++) {
      const s = lastExtraSnapshots[i];
      if (s) out.push(s);
    }
    return out;
  };

  let lastAiX = enemyAI.getPosition().x;
  let lastAiY = enemyAI.getPosition().y;
  let lastAiZ = enemyAI.getPosition().z;
  let lastAiGazeYaw = enemyAI.getPosition().yaw;
  const buildCurrentSnapshot = (): EnemyAISnapshot => {
    const pos = enemyAI.getPosition();
    return {
      enabled: enemyAI.isEnabled(),
      state: enemyAI.getState(),
      x: pos.x,
      y: pos.y,
      z: pos.z,
      yaw: pos.yaw,
      gazeYaw: lastAiSnapshot?.gazeYaw ?? pos.yaw,
      eyeYawOffset: lastAiSnapshot?.eyeYawOffset ?? 0,
      eyePitch: lastAiSnapshot?.eyePitch ?? 0,
      eyeBlink: lastAiSnapshot?.eyeBlink ?? 0,
      eyeFocus: lastAiSnapshot?.eyeFocus ?? 0,
      canAttack: false,
      ghostMode: enemyAI.isGhostMode(),
      distanceToPlayer: lastAiSnapshot?.distanceToPlayer ?? Infinity,
    };
  };

  const emitAiChange = (
    enabled: boolean,
    state: EnemyAIState,
    canAttack: boolean,
    ghostMode: boolean,
    caught: boolean,
    caughtPhase: CaughtPhase,
    snapshot?: EnemyAISnapshot,
  ) => {
    if (
      enabled === prevAiEnabled &&
      state === prevAiState &&
      canAttack === prevAiCanAttack &&
      ghostMode === prevGhostMode &&
      caught === prevCaught &&
      caughtPhase === prevCaughtPhase
    ) {
      return;
    }
    const oldState = prevAiState;
    const oldCanAttack = prevAiCanAttack;
    prevAiEnabled = enabled;
    prevAiState = state;
    prevAiCanAttack = canAttack;
    prevGhostMode = ghostMode;
    prevCaught = caught;
    prevCaughtPhase = caughtPhase;
    options.onAiChange?.({
      enabled,
      state,
      canAttack,
      ghostMode,
      caught,
      caughtPhase,
      caughtVariant,
    });
    const eventSnap =
      (events.hasListeners('ai:stateChange') && state !== oldState) ||
      (events.hasListeners('ai:attackRange') && canAttack !== oldCanAttack)
        ? snapshot ?? buildCurrentSnapshot()
        : undefined;
    if (eventSnap && state !== oldState && events.hasListeners('ai:stateChange')) {
      events.emit('ai:stateChange', { prev: oldState, next: state, snapshot: eventSnap });
    }
    if (eventSnap && canAttack !== oldCanAttack && events.hasListeners('ai:attackRange')) {
      events.emit('ai:attackRange', { inRange: canAttack, distance: eventSnap.distanceToPlayer });
    }
  };
  options.onAiChange?.({
    enabled: prevAiEnabled,
    state: prevAiState,
    canAttack: prevAiCanAttack,
    ghostMode: prevGhostMode,
    caught: prevCaught,
    caughtPhase: prevCaughtPhase,
    caughtVariant,
  });

  const cleanupMods = composed.initAll(modContext);
  if (events.hasListeners('mod:ready')) {
    events.emit('mod:ready', undefined);
  }

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
    renderer.compile(viewModelScene, viewModelCamera);
  }

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    const aspect = camMod.aspect ?? w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    viewModelCamera.aspect = w / h;
    viewModelCamera.updateProjectionMatrix();
    shaderPipeline.setSize(w, h);
    renderer.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', handleResize);

  let lastTime = performance.now();
  let lastTelemetryTime = 0;
  let runtimeTelemetryForced = false;
  let fpsSmooth = 60;
  const espProjVec = new THREE.Vector3();
  const espCamFwd = new THREE.Vector3();
  const espToAi = new THREE.Vector3();
  let frameId = 0;
  let cancelScheduledDraw: (() => void) | null = null;
  let prevRecoveryCount = controller.getItemRecoveryCount();
  let disposed = false;
  const prevState = createDefaultControllerState();

  const hasStateChanged = (a: ControllerState, b: ControllerState): boolean => {
    for (let i = 0; i < STATE_KEYS.length; i++) {
      const k = STATE_KEYS[i];
      if (a[k] !== b[k]) return true;
    }
    return false;
  };

  const isDisposed = () => disposed;
  const setTimer = (id: number) => {
    frameId = id;
  };

  const tick = () => {
    if (disposed) return;
    const now = performance.now();
    const dt = (now - lastTime) * 0.001;
    lastTime = now;

    if (isCaught) {
      const cdt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;
      caughtTimer += cdt;

      const smooth01 = (v: number) => {
        const c = Math.max(0, Math.min(1, v));
        return c * c * (3 - 2 * c);
      };
      const easeOutCubic = (v: number) => {
        const c = Math.max(0, Math.min(1, v));
        return 1 - Math.pow(1 - c, 3);
      };
      const easeOutBack = (v: number) => {
        const c = Math.max(0, Math.min(1, v));
        const s = 1.45;
        const m = c - 1;
        return 1 + (s + 1) * m * m * m + s * m * m;
      };

      const pullDur = caughtPull ? caughtPull.duration : 0;

      // Phase 0: Pull player out of the hiding spot FIRST (lid/door smoothly flings open,
      // player is lifted over crate rim or pulled out of locker/cabinet onto their feet).
      if (caughtPull && caughtTimer < pullDur) {
        const pt = caughtTimer;
        const pull = caughtPull;
        const doorDur = pull.kind === 'chest' ? 0.28 : 0.26;
        const doorU = Math.min(1, pt / doorDur);
        const doorEase = easeOutBack(doorU);

        if (pull.chest) {
          pull.chest.lidPivot.rotation.x = Math.max(
            -1.98,
            THREE.MathUtils.lerp(pull.startDoorAngle, pull.targetDoorAngle, doorEase),
          );
        } else if (pull.locker) {
          pull.locker.doorPivot.rotation.y = Math.max(
            -1.96,
            THREE.MathUtils.lerp(pull.startDoorAngle, pull.targetDoorAngle, doorEase),
          );
        } else if (pull.cabinet) {
          const leftDeg = Math.min(112, Math.max(0, THREE.MathUtils.lerp(pull.startDoorAngle, pull.targetDoorAngle, doorEase)));
          const rightDeg = Math.min(112, Math.max(0, THREE.MathUtils.lerp(pull.startDoorRightDeg, pull.targetDoorAngle, doorEase)));
          setCabinetDoorAngles(pull.cabinet, leftDeg, rightDeg);
        }

        // Pull player smoothly out AFTER the door/lid cracks open
        const moveStart = pull.kind === 'chest' ? 0.16 : 0.14;
        const moveDur = Math.max(0.24, pullDur - moveStart);
        const moveU = smooth01((pt - moveStart) / moveDur);

        let camX: number;
        let camY: number;
        let camZ: number;
        if (pull.kind === 'chest') {
          // Lift cleanly UP over the 0.68m crate wall first, then pull forward onto feet
          const riseU = smooth01((pt - moveStart) / (moveDur * 0.62));
          const dropU = smooth01((pt - (moveStart + moveDur * 0.56)) / (moveDur * 0.44));
          const horizU = smooth01((pt - (moveStart + moveDur * 0.28)) / (moveDur * 0.72));
          camX = THREE.MathUtils.lerp(pull.startCamX, pull.endX, horizU);
          camZ = THREE.MathUtils.lerp(pull.startCamZ, pull.endZ, horizU);
          const upY = THREE.MathUtils.lerp(pull.startCamY, pull.peakY, riseU);
          camY = THREE.MathUtils.lerp(upY, pull.endY, dropU);
        } else {
          camX = THREE.MathUtils.lerp(pull.startCamX, pull.endX, moveU);
          camZ = THREE.MathUtils.lerp(pull.startCamZ, pull.endZ, moveU);
          const arcLift = Math.sin(moveU * Math.PI) * 0.04;
          camY = THREE.MathUtils.lerp(pull.startCamY, pull.endY, moveU) + arcLift;
        }

        // Attacker eases smoothly backward into clean strike distance while tucking her bat
        const stepU = smooth01(pt / pullDur);
        caughtAttackerX = THREE.MathUtils.lerp(caughtAttackerStartX, caughtAttackerEndX, stepU);
        caughtAttackerZ = THREE.MathUtils.lerp(caughtAttackerStartZ, caughtAttackerEndZ, stepU);
        const pullLean = THREE.MathUtils.lerp(caughtAttackerStartRotX, 0.09 * Math.sin(stepU * Math.PI), smooth01(pt / 0.25));
        const pullRoll = THREE.MathUtils.lerp(caughtAttackerStartRotZ, -0.04 * Math.sin(stepU * Math.PI), smooth01(pt / 0.25));
        caughtAttackerYaw = Math.atan2(camX - caughtAttackerX, camZ - caughtAttackerZ);

        if (caughtAttackerMesh) {
          caughtAttackerMesh.root.rotation.order = 'YXZ';
          caughtAttackerMesh.root.position.set(caughtAttackerX, caughtAttackerY, caughtAttackerZ);
          caughtAttackerMesh.root.rotation.set(pullLean, caughtAttackerYaw, pullRoll);
          caughtAttackerMesh.setPullReach?.(smooth01(pt / (pullDur * 0.85)));
          caughtAttackerMesh.setFovVisible(false);
        }

        camera.position.set(camX, camY, camZ);
        const lookU = smooth01(pt / Math.max(0.24, pullDur * 0.65));
        const rimLookY = pull.kind === 'chest'
          ? THREE.MathUtils.lerp(pull.floorY + 1.05, caughtAttackerEyeY, lookU)
          : caughtAttackerEyeY;
        caughtTargetPos.set(caughtAttackerX, rimLookY, caughtAttackerZ);
        caughtLookMat.lookAt(camera.position, caughtTargetPos, caughtUp);
        caughtTargetQuat.setFromRotationMatrix(caughtLookMat);
        camera.quaternion.copy(caughtStartQuat).slerp(caughtTargetQuat, lookU);

        // Subtle physical tug jolt as lid pops open and shoulders yank you upward
        const tugRoll = Math.sin(moveU * Math.PI) * 0.075 * caughtImpactSide;
        const tugPitch = Math.sin(doorU * Math.PI) * 0.045;
        caughtEulerOffset.set(tugPitch, 0, tugRoll);
        caughtOffsetQuat.setFromEuler(caughtEulerOffset);
        camera.quaternion.multiply(caughtOffsetQuat);

        const targetFov = Math.max(44, CONTROLLER_CONSTANTS.FOV - 6 * stepU);
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-cdt * 10));
        camera.updateProjectionMatrix();

        engineHooks?.onBeforeRender?.(cdt, modContext);
        renderer.clear();
        renderer.render(scene, camera);
        engineHooks?.onAfterRender?.(cdt, modContext);

        if (isSoftwareGl) {
          cancelScheduledDraw = scheduleAfterDraw(renderer, isDisposed, setTimer, tick);
        } else {
          cancelScheduledDraw = null;
          frameId = requestAnimationFrame(tick);
        }
        return;
      }

      // Snap lid/door cleanly to final open angle once pull finishes
      if (caughtPull) {
        if (caughtPull.chest) caughtPull.chest.lidPivot.rotation.x = caughtPull.targetDoorAngle;
        if (caughtPull.locker) caughtPull.locker.doorPivot.rotation.y = caughtPull.targetDoorAngle;
        if (caughtPull.cabinet) {
          setCabinetDoorAngles(caughtPull.cabinet, caughtPull.targetDoorAngle, caughtPull.targetDoorAngle);
        }
      }

      const t = caughtTimer - pullDur;
      const attackOriginX = caughtPull ? caughtAttackerEndX : caughtAttackerStartX;
      const attackOriginZ = caughtPull ? caughtAttackerEndZ : caughtAttackerStartZ;
      const entryRotX = caughtPull ? 0.02 : caughtAttackerStartRotX;
      const entryRotZ = caughtPull ? 0 : caughtAttackerStartRotZ;

      const variant = caughtVariant;
      // Synced 1:1 with enemyMesh.ts C1 weapon swing keyframes
      const fallStartT =
        variant === 'underbed'
          ? 0.56
          : variant === 'overhead'
            ? 0.46
            : variant === 'uppercut'
              ? 0.42
              : variant === 'rush'
                ? 0.88
                : 0.42;
      const downStartT =
        variant === 'underbed'
          ? 1.72
          : variant === 'overhead'
            ? 1.70
            : variant === 'uppercut'
              ? 1.74
              : variant === 'rush'
                ? 2.20
                : 1.66;
      const nextPhase: CaughtPhase = t >= downStartT ? 'down' : t >= fallStartT ? 'fall' : 'hit';
      if (nextPhase !== prevCaughtPhase) {
        emitAiChange(
          prevAiEnabled,
          'chase',
          true,
          false,
          true,
          nextPhase,
          lastAiSnapshot ?? undefined,
        );
      }

      // Attacker direction vector (player -> attacker)
      const adx = attackOriginX - caughtStartCamX;
      const adz = attackOriginZ - caughtStartCamZ;
      const aDist = Math.hypot(adx, adz) || 1;
      const dirX = adx / aDist;
      const dirZ = adz / aDist;

      // 1) Smooth C1-continuous attacker lunge, tilt, and synced weapon swing (or prone under-bed peek)
      if (caughtAttackerMesh) {
        const root = caughtAttackerMesh.root;
        root.rotation.order = 'YXZ';
        if (variant === 'underbed') {
          const dropEase = smooth01(t / 0.40);
          const baseX = THREE.MathUtils.lerp(attackOriginX, caughtProneTargetX, dropEase);
          const baseZ = THREE.MathUtils.lerp(attackOriginZ, caughtProneTargetZ, dropEase);
          const pdx = baseX - caughtStartCamX;
          const pdz = baseZ - caughtStartCamZ;
          const pDist = Math.hypot(pdx, pdz) || 1;
          const pDirX = pdx / pDist;
          const pDirZ = pdz / pDist;
          const lungeU = t >= 0.50 ? smooth01((t - 0.50) / 0.24) : 0;
          const lunge = Math.max(0, pDist - 0.62) * lungeU;
          const breatheYaw = t >= 0.40 && t < 0.56 ? Math.sin((t - 0.40) * 14) * 0.012 : 0;
          caughtAttackerX = baseX - pDirX * lunge;
          caughtAttackerZ = baseZ - pDirZ * lunge;
          root.position.set(caughtAttackerX, caughtAttackerY, caughtAttackerZ);
          root.rotation.set(0, caughtAttackerYaw + breatheYaw, breatheYaw * 0.4);
          caughtAttackerMesh.setPronePeek?.(dropEase);
          caughtAttackerMesh.setFovVisible(false);
        } else {
          let lunge = 0;
          let tiltX = 0;
          let twistZ = 0;
          let liftY = 0;
          const windBlend = smooth01(t / 0.16);
          if (variant === 'overhead') {
            if (t < 0.34) {
              const e = smooth01(t / 0.34);
              tiltX = -0.20 * e;
              liftY = 0.07 * e;
              lunge = -0.05 * e;
            } else if (t < 0.46) {
              const e = smooth01((t - 0.34) / 0.12);
              tiltX = THREE.MathUtils.lerp(-0.20, 0.32, e);
              liftY = THREE.MathUtils.lerp(0.07, -0.04, e);
              lunge = THREE.MathUtils.lerp(-0.05, 0.24, e);
            } else {
              const s = easeOutCubic((t - 0.46) / 0.78);
              tiltX = THREE.MathUtils.lerp(0.32, 0.12, s);
              liftY = THREE.MathUtils.lerp(-0.04, 0, s);
              lunge = THREE.MathUtils.lerp(0.24, 0.15, s);
            }
          } else if (variant === 'uppercut') {
            if (t < 0.30) {
              const e = smooth01(t / 0.30);
              tiltX = 0.18 * e;
              twistZ = caughtImpactSide * 0.14 * e;
              liftY = -0.08 * e;
              lunge = -0.04 * e;
            } else if (t < 0.42) {
              const e = smooth01((t - 0.30) / 0.12);
              tiltX = THREE.MathUtils.lerp(0.18, -0.16, e);
              twistZ = caughtImpactSide * THREE.MathUtils.lerp(0.14, -0.20, e);
              liftY = THREE.MathUtils.lerp(-0.08, 0.06, e);
              lunge = THREE.MathUtils.lerp(-0.04, 0.24, e);
            } else {
              const s = easeOutCubic((t - 0.42) / 0.76);
              tiltX = THREE.MathUtils.lerp(-0.16, 0.08, s);
              twistZ = caughtImpactSide * THREE.MathUtils.lerp(-0.20, 0, s);
              liftY = THREE.MathUtils.lerp(0.06, 0, s);
              lunge = THREE.MathUtils.lerp(0.24, 0.14, s);
            }
          } else if (variant === 'rush') {
            if (t < 0.18) {
              const e = smooth01(t / 0.18);
              tiltX = -0.09 * e;
              lunge = -0.05 * e;
            } else if (t < 0.30) {
              const e = smooth01((t - 0.18) / 0.12);
              tiltX = THREE.MathUtils.lerp(-0.09, 0.22, e);
              lunge = THREE.MathUtils.lerp(-0.05, 0.20, e);
            } else if (t < 0.74) {
              const e = smooth01((t - 0.30) / 0.44);
              tiltX = THREE.MathUtils.lerp(0.22, -0.14, e);
              twistZ = caughtImpactSide * 0.16 * e;
              liftY = 0.04 * e;
              lunge = THREE.MathUtils.lerp(0.20, 0.24, e);
            } else if (t < 0.88) {
              const e = smooth01((t - 0.74) / 0.14);
              tiltX = THREE.MathUtils.lerp(-0.14, 0.30, e);
              twistZ = caughtImpactSide * THREE.MathUtils.lerp(0.16, -0.22, e);
              liftY = THREE.MathUtils.lerp(0.04, -0.03, e);
              lunge = THREE.MathUtils.lerp(0.24, 0.36, e);
            } else {
              const s = easeOutCubic((t - 0.88) / 0.76);
              tiltX = THREE.MathUtils.lerp(0.30, 0.10, s);
              twistZ = caughtImpactSide * THREE.MathUtils.lerp(-0.22, 0, s);
              liftY = THREE.MathUtils.lerp(-0.03, 0, s);
              lunge = THREE.MathUtils.lerp(0.36, 0.24, s);
            }
          } else {
            // Default: smooth forehand sideswing synced to 0.42s impact
            if (t < 0.30) {
              const e = smooth01(t / 0.30);
              tiltX = -0.12 * e;
              twistZ = caughtImpactSide * 0.13 * e;
              liftY = 0.04 * e;
              lunge = -0.04 * e;
            } else if (t < 0.42) {
              const e = smooth01((t - 0.30) / 0.12);
              tiltX = THREE.MathUtils.lerp(-0.12, 0.28, e);
              twistZ = caughtImpactSide * THREE.MathUtils.lerp(0.13, -0.22, e);
              liftY = THREE.MathUtils.lerp(0.04, -0.02, e);
              lunge = THREE.MathUtils.lerp(-0.04, 0.24, e);
            } else {
              const s = easeOutCubic((t - 0.42) / 0.74);
              tiltX = THREE.MathUtils.lerp(0.28, 0.08, s);
              twistZ = caughtImpactSide * THREE.MathUtils.lerp(-0.22, 0, s);
              liftY = THREE.MathUtils.lerp(-0.02, 0, s);
              lunge = THREE.MathUtils.lerp(0.24, 0.13, s);
            }
          }
          const safeLunge = Math.min(lunge, Math.max(0, aDist - 0.88));
          caughtAttackerX = attackOriginX - dirX * safeLunge;
          caughtAttackerZ = attackOriginZ - dirZ * safeLunge;
          root.position.set(caughtAttackerX, caughtAttackerY + liftY, caughtAttackerZ);
          root.rotation.set(
            THREE.MathUtils.lerp(entryRotX, tiltX, windBlend),
            caughtAttackerYaw,
            THREE.MathUtils.lerp(entryRotZ, twistZ, windBlend),
          );
          caughtAttackerMesh.setAttackSwing?.(t, caughtImpactSide, variant);
          caughtAttackerMesh.setFovVisible(false);
        }
      }

      // 2) Variant-specific player camera fall & impact choreography (synced to weapon hit frame)
      let camX = caughtStartCamX;
      let camY = caughtStartCamY;
      let camZ = caughtStartCamZ;
      const startDrop = Math.max(0, caughtStartCamY - caughtFloorY);
      let impactYaw = 0;
      let impactPitch = 0;
      let impactRoll = 0;
      let collapseRoll = 0;
      let floorUpTilt = 0;
      let lookTargetY = caughtAttackerEyeY;
      let shakeAmp = 0;

      if (variant === 'underbed') {
        const dropEase = smooth01(t / 0.40);
        lookTargetY = THREE.MathUtils.lerp(caughtAttackerY + 0.52, caughtAttackerY + 0.30, dropEase);
        if (t < 0.56) {
          const rec = smooth01(t / 0.50) * 0.04;
          camX = caughtStartCamX - dirX * rec;
          camZ = caughtStartCamZ - dirZ * rec;
          camY = caughtStartCamY;
          shakeAmp = t > 0.40 ? 0.004 : 0;
        } else {
          const ft = t - 0.56;
          const settleEase = easeOutCubic(ft / 0.28);
          camY = THREE.MathUtils.lerp(caughtStartCamY, caughtFloorY, settleEase);
          camX = caughtStartCamX - dirX * (0.04 + 0.09 * settleEase);
          camZ = caughtStartCamZ - dirZ * (0.04 + 0.09 * settleEase);
          impactRoll = caughtImpactSide * 0.30 * Math.sin(Math.min(1, ft / 0.28) * Math.PI);
          collapseRoll = caughtImpactSide * 1.04 * easeOutCubic(ft / 0.46);
          floorUpTilt = 0.06 * smooth01(ft / 0.36);
          shakeAmp = ft < 0.36 ? Math.pow(1 - ft / 0.36, 1.8) * 0.085 : 0;
        }
      } else if (variant === 'overhead') {
        if (t < 0.46) {
          camY = caughtStartCamY;
          lookTargetY = caughtAttackerEyeY + 0.08 * smooth01(t / 0.32);
        } else {
          const ft = t - 0.46;
          const dropDur = 0.34;
          if (ft < dropDur) {
            const u = ft / dropDur;
            camY = caughtStartCamY - startDrop * (u * u);
            const dropFwd = 0.14 * smooth01(u);
            camX = caughtStartCamX + dirX * dropFwd * 0.35;
            camZ = caughtStartCamZ + dirZ * dropFwd * 0.35;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 10.5)) * 0.055 * Math.exp(-bt * 6.8);
            camY = caughtFloorY + bounce;
            camX = caughtStartCamX + dirX * 0.05;
            camZ = caughtStartCamZ + dirZ * 0.05;
          }
          lookTargetY = THREE.MathUtils.lerp(caughtAttackerY + 0.38, caughtAttackerY + 1.05, smooth01((ft - 0.22) / 0.36));
        }
        if (t >= 0.46 && t < 0.78) {
          const p = Math.sin(((t - 0.46) / 0.32) * Math.PI);
          impactPitch = -0.44 * p;
          impactRoll = caughtImpactSide * 0.13 * p;
        }
        collapseRoll = t > 0.52 ? caughtImpactSide * 0.24 * easeOutCubic((t - 0.52) / 0.44) : 0;
        floorUpTilt = t > 0.74 ? 0.18 * smooth01((t - 0.74) / 0.42) : 0;
        const h1 = t >= 0.46 && t < 0.76 ? Math.pow(1 - (t - 0.46) / 0.30, 1.8) : 0;
        const h2 = t >= 0.80 && t < 1.06 ? Math.pow(1 - (t - 0.80) / 0.26, 1.8) : 0;
        shakeAmp = h1 * 0.09 + h2 * 0.04;
      } else if (variant === 'uppercut') {
        if (t < 0.42) {
          camY = caughtStartCamY;
          lookTargetY = caughtAttackerEyeY - 0.08 * smooth01(t / 0.30);
        } else {
          const ft = t - 0.42;
          const dropDur = 0.60;
          if (ft < dropDur) {
            const u = ft / dropDur;
            const arc = Math.sin(u * Math.PI) * 0.11;
            const dropFrac = Math.pow(u, 2.2);
            camY = caughtStartCamY + arc - startDrop * dropFrac;
            const back = 0.34 * easeOutCubic(u);
            camX = caughtStartCamX - dirX * back;
            camZ = caughtStartCamZ - dirZ * back;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 8.2)) * 0.075 * Math.exp(-bt * 5.6);
            camY = caughtFloorY + bounce;
            const slide = smooth01(bt / 0.42);
            camX = caughtStartCamX - dirX * (0.34 + slide * 0.08);
            camZ = caughtStartCamZ - dirZ * (0.34 + slide * 0.08);
          }
          lookTargetY = caughtAttackerEyeY + 0.15;
        }
        if (t >= 0.42 && t < 0.82) {
          const p = Math.sin(((t - 0.42) / 0.40) * Math.PI);
          impactPitch = 0.54 * p;
          impactYaw = caughtImpactSide * 0.24 * p;
          impactRoll = -caughtImpactSide * 0.32 * p;
        }
        collapseRoll = t > 0.54 ? -caughtImpactSide * 0.88 * easeOutCubic((t - 0.54) / 0.60) : 0;
        floorUpTilt = t > 0.80 ? 0.40 * smooth01((t - 0.80) / 0.46) : 0;
        const h1 = t >= 0.42 && t < 0.72 ? Math.pow(1 - (t - 0.42) / 0.30, 1.8) : 0;
        const h2 = t >= 1.02 && t < 1.26 ? Math.pow(1 - (t - 1.02) / 0.24, 1.8) : 0;
        shakeAmp = h1 * 0.08 + h2 * 0.045;
      } else if (variant === 'rush') {
        if (t < 0.30) {
          camY = caughtStartCamY;
          lookTargetY = caughtAttackerEyeY;
        } else if (t < 0.88) {
          const kneel = easeOutCubic((t - 0.30) / 0.32);
          camY = caughtStartCamY - startDrop * 0.46 * kneel;
          const back = 0.20 * kneel;
          camX = caughtStartCamX - dirX * back;
          camZ = caughtStartCamZ - dirZ * back;
          lookTargetY = caughtAttackerEyeY;
        } else {
          const ft = t - 0.88;
          const kneelY = caughtStartCamY - startDrop * 0.46;
          const dropDur = 0.40;
          if (ft < dropDur) {
            const u = ft / dropDur;
            camY = kneelY - (kneelY - caughtFloorY) * (u * u);
            const back = 0.20 + 0.18 * easeOutCubic(u);
            camX = caughtStartCamX - dirX * back;
            camZ = caughtStartCamZ - dirZ * back;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 9.0)) * 0.06 * Math.exp(-bt * 6.0);
            camY = caughtFloorY + bounce;
            const slide = smooth01(bt / 0.42);
            camX = caughtStartCamX - dirX * (0.38 + slide * 0.06);
            camZ = caughtStartCamZ - dirZ * (0.38 + slide * 0.06);
          }
          lookTargetY = THREE.MathUtils.lerp(caughtAttackerEyeY - 0.1, caughtAttackerY + 0.92, smooth01((ft - 0.26) / 0.36));
        }
        if (t >= 0.30 && t < 0.56) {
          const p = Math.sin(((t - 0.30) / 0.26) * Math.PI);
          impactPitch = -0.20 * p;
          impactRoll = -caughtImpactSide * 0.16 * p;
        } else if (t >= 0.88 && t < 1.22) {
          const p = Math.sin(((t - 0.88) / 0.34) * Math.PI);
          impactYaw = -caughtImpactSide * 0.38 * p;
          impactPitch = -0.17 * p;
          impactRoll = caughtImpactSide * 0.48 * p;
        }
        collapseRoll =
          t > 0.92
            ? THREE.MathUtils.lerp(
                -caughtImpactSide * 0.10,
                caughtImpactSide * 1.22,
                easeOutCubic((t - 0.92) / 0.54),
              )
            : t > 0.34
              ? -caughtImpactSide * 0.10 * smooth01((t - 0.34) / 0.24)
              : 0;
        floorUpTilt = t > 1.26 ? 0.12 * smooth01((t - 1.26) / 0.44) : 0;
        const h1 = t >= 0.30 && t < 0.54 ? Math.pow(1 - (t - 0.30) / 0.24, 1.8) : 0;
        const h2 = t >= 0.88 && t < 1.18 ? Math.pow(1 - (t - 0.88) / 0.30, 1.8) : 0;
        const h3 = t >= 1.28 && t < 1.52 ? Math.pow(1 - (t - 1.28) / 0.24, 1.8) : 0;
        shakeAmp = h1 * 0.055 + h2 * 0.09 + h3 * 0.035;
      } else {
        // Default: smooth Granny forehand sideswing synced to 0.42s impact
        if (t < 0.42) {
          camY = caughtStartCamY;
        } else {
          const ft = Math.max(0, t - 0.42);
          const dropDur = 0.48;
          if (ft < dropDur) {
            const u = ft / dropDur;
            const dropFrac = u * u * (0.4 + 0.6 * u);
            camY = caughtStartCamY - startDrop * dropFrac;
            const stumble = 0.28 * easeOutCubic(u);
            camX = caughtStartCamX - dirX * stumble;
            camZ = caughtStartCamZ - dirZ * stumble;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 9.0)) * 0.065 * Math.exp(-bt * 6.0);
            camY = caughtFloorY + bounce;
            const slide = smooth01(bt / 0.45);
            camX = caughtStartCamX - dirX * (0.28 + slide * 0.08);
            camZ = caughtStartCamZ - dirZ * (0.28 + slide * 0.08);
          }
        }
        lookTargetY = THREE.MathUtils.lerp(
          caughtAttackerEyeY - 0.08 * smooth01((t - 0.42) / 0.40),
          caughtAttackerY + 0.92,
          smooth01((t - 0.80) / 0.36),
        );
        if (t >= 0.42 && t < 0.74) {
          const p = Math.sin(((t - 0.42) / 0.32) * Math.PI);
          impactYaw = -caughtImpactSide * 0.36 * p;
          impactPitch = -0.17 * p;
          impactRoll = caughtImpactSide * 0.46 * p;
        }
        collapseRoll = t > 0.50 ? caughtImpactSide * 1.18 * easeOutCubic((t - 0.50) / 0.58) : 0;
        floorUpTilt = t > 0.86 ? 0.10 * smooth01((t - 0.86) / 0.45) : 0;
        const h1 = t >= 0.42 && t < 0.72 ? Math.pow(1 - (t - 0.42) / 0.30, 1.8) : 0;
        const h2 = t >= 0.88 && t < 1.12 ? Math.pow(1 - (t - 0.88) / 0.24, 1.8) : 0;
        shakeAmp = h1 * 0.08 + h2 * 0.035;
      }

      camera.position.set(camX, camY, camZ);
      const lookEase = caughtPull ? 1 : easeOutCubic(t / 0.18);
      caughtTargetPos.set(caughtAttackerX, lookTargetY, caughtAttackerZ);
      caughtLookMat.lookAt(camera.position, caughtTargetPos, caughtUp);
      caughtTargetQuat.setFromRotationMatrix(caughtLookMat);
      camera.quaternion.copy(caughtStartQuat).slerp(caughtTargetQuat, lookEase);

      // Weighty damped dual-sine impact jolt (smooth instead of choppy 64 rad/s noise)
      const shakeX = shakeAmp > 0 ? (Math.cos(t * 28) * 0.7 + Math.cos(t * 41) * 0.3) * shakeAmp * 0.65 : 0;
      const shakeZ = shakeAmp > 0 ? (Math.sin(t * 31) * 0.7 + Math.sin(t * 46) * 0.3) * shakeAmp : 0;
      const dizzyBreath = t > fallStartT + 0.55 ? Math.sin(t * 2.0) * 0.015 : 0;

      caughtEulerOffset.set(
        impactPitch + shakeX + floorUpTilt + dizzyBreath * 0.5,
        impactYaw,
        collapseRoll + impactRoll + shakeZ + dizzyBreath,
      );
      caughtOffsetQuat.setFromEuler(caughtEulerOffset);
      camera.quaternion.multiply(caughtOffsetQuat);

      // Dread zoom during windup, smooth wide release on impact
      const targetFov =
        variant === 'underbed'
          ? t < 0.56
            ? Math.max(40, CONTROLLER_CONSTANTS.FOV - 14)
            : t < 0.86
              ? CONTROLLER_CONSTANTS.FOV + 9
              : CONTROLLER_CONSTANTS.FOV + 3
          : t < fallStartT
            ? Math.max(44, CONTROLLER_CONSTANTS.FOV - 9)
            : t < fallStartT + 0.40
              ? CONTROLLER_CONSTANTS.FOV + 12
              : CONTROLLER_CONSTANTS.FOV + 4;
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-cdt * 10.5));
      camera.updateProjectionMatrix();

      engineHooks?.onBeforeRender?.(cdt, modContext);
      renderer.clear();
      renderer.render(scene, camera);
      engineHooks?.onAfterRender?.(cdt, modContext);

      if (isSoftwareGl) {
        cancelScheduledDraw = scheduleAfterDraw(renderer, isDisposed, setTimer, tick);
      } else {
        cancelScheduledDraw = null;
        frameId = requestAnimationFrame(tick);
      }
      return;
    }

    const state = controller.update(dt);
    const clampedDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;

    // Apply opt-in camera modding rig (zero side-effects when at default vanilla state)
    const camModActive =
      camMod.mode !== 'first-person' ||
      camMod.fov !== null ||
      camMod.viewModelFov !== null ||
      camMod.near !== null ||
      camMod.far !== null ||
      camMod.zoom !== null ||
      camMod.aspect !== null ||
      camMod.offsetX !== 0 ||
      camMod.offsetY !== 0 ||
      camMod.offsetZ !== 0 ||
      camMod.roll !== 0 ||
      camMod.shakeTimer > 0;
    if (camModActive) {
      let projDirty = false;
      if (camMod.fov !== null && Math.abs(camera.fov - camMod.fov) > 0.005) {
        camera.fov = camMod.fov;
        projDirty = true;
      }
      if (camMod.near !== null && Math.abs(camera.near - camMod.near) > 1e-4) {
        camera.near = camMod.near;
        projDirty = true;
      }
      if (camMod.far !== null && Math.abs(camera.far - camMod.far) > 1e-3) {
        camera.far = camMod.far;
        projDirty = true;
      }
      if (camMod.zoom !== null && Math.abs(camera.zoom - camMod.zoom) > 1e-4) {
        camera.zoom = camMod.zoom;
        projDirty = true;
      }
      if (camMod.aspect !== null && Math.abs(camera.aspect - camMod.aspect) > 1e-4) {
        camera.aspect = camMod.aspect;
        projDirty = true;
      }
      if (projDirty) camera.updateProjectionMatrix();
      if (camMod.viewModelFov !== null && Math.abs(viewModelCamera.fov - camMod.viewModelFov) > 0.005) {
        viewModelCamera.fov = camMod.viewModelFov;
        viewModelCamera.updateProjectionMatrix();
      }

      if (camMod.mode === 'freecam') {
        const angles = controller.getLookAngles();
        camMod.detachedYaw = angles.yaw;
        camMod.detachedPitch = angles.pitch;
        const held = controller.getHeldKeys();
        const kb = config.keybindings;
        let fIn = 0;
        let rIn = 0;
        let uIn = 0;
        for (const k of kb.moveForward) if (held.has(k)) { fIn += 1; break; }
        for (const k of kb.moveBackward) if (held.has(k)) { fIn -= 1; break; }
        for (const k of kb.moveRight) if (held.has(k)) { rIn += 1; break; }
        for (const k of kb.moveLeft) if (held.has(k)) { rIn -= 1; break; }
        if (held.has('Space') || held.has('KeyE')) uIn += 1;
        if (held.has('ShiftLeft') || held.has('KeyQ') || held.has('KeyC')) uIn -= 1;
        const moveLen = Math.hypot(fIn, rIn, uIn);
        if (moveLen > 1) {
          fIn /= moveLen;
          rIn /= moveLen;
          uIn /= moveLen;
        }
        camera.rotation.set(angles.pitch, angles.yaw, 0, 'YXZ');
        camera.getWorldDirection(camFwdVec);
        camRightVec.set(Math.cos(angles.yaw), 0, -Math.sin(angles.yaw));
        const stepDist = camMod.freecamSpeed * clampedDt;
        camMod.detachedX += (camFwdVec.x * fIn + camRightVec.x * rIn) * stepDist;
        camMod.detachedY += (camFwdVec.y * fIn + uIn) * stepDist;
        camMod.detachedZ += (camFwdVec.z * fIn + camRightVec.z * rIn) * stepDist;
        camera.position.set(camMod.detachedX, camMod.detachedY, camMod.detachedZ);
        camera.rotation.set(angles.pitch, angles.yaw, camMod.roll, 'YXZ');
      } else if (camMod.mode === 'fixed') {
        camera.position.set(camMod.detachedX, camMod.detachedY, camMod.detachedZ);
        camera.rotation.set(camMod.detachedPitch, camMod.detachedYaw, camMod.roll, 'YXZ');
      } else if (camMod.mode === 'third-person') {
        const baseYaw = camera.rotation.y;
        const sinY = Math.sin(baseYaw);
        const cosY = Math.cos(baseYaw);
        const originX = camera.position.x + cosY * camMod.offsetX - sinY * camMod.offsetZ;
        const originY = camera.position.y + camMod.offsetY;
        const originZ = camera.position.z - sinY * camMod.offsetX - cosY * camMod.offsetZ;
        camera.getWorldDirection(camFwdVec);
        const bdx = -camFwdVec.x;
        const bdy = -camFwdVec.y;
        const bdz = -camFwdVec.z;
        let pullDist = camMod.thirdPersonDistance;
        if (camMod.thirdPersonCollision && pullDist > 0.05) {
          const cols = built.colliders;
          for (let i = 0; i < cols.length; i++) {
            const c = cols[i];
            if (c.disabled || c.maxY <= originY - 0.15 || c.minY >= originY + 0.15) continue;
            let tmin = 0;
            let tmax = pullDist;
            if (Math.abs(bdx) < 1e-6) {
              if (originX < c.minX || originX > c.maxX) continue;
            } else {
              const inv = 1 / bdx;
              let t1 = (c.minX - originX) * inv;
              let t2 = (c.maxX - originX) * inv;
              if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
              if (t1 > tmin) tmin = t1;
              if (t2 < tmax) tmax = t2;
              if (tmin > tmax) continue;
            }
            if (Math.abs(bdy) < 1e-6) {
              if (originY < c.minY || originY > c.maxY) continue;
            } else {
              const inv = 1 / bdy;
              let t1 = (c.minY - originY) * inv;
              let t2 = (c.maxY - originY) * inv;
              if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
              if (t1 > tmin) tmin = t1;
              if (t2 < tmax) tmax = t2;
              if (tmin > tmax) continue;
            }
            if (Math.abs(bdz) < 1e-6) {
              if (originZ < c.minZ || originZ > c.maxZ) continue;
            } else {
              const inv = 1 / bdz;
              let t1 = (c.minZ - originZ) * inv;
              let t2 = (c.maxZ - originZ) * inv;
              if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
              if (t1 > tmin) tmin = t1;
              if (t2 < tmax) tmax = t2;
              if (tmin > tmax) continue;
            }
            if (tmin >= 0 && tmin < pullDist) {
              pullDist = Math.max(0.25, tmin - 0.18);
            }
          }
        }
        camera.position.set(originX + bdx * pullDist, originY + bdy * pullDist, originZ + bdz * pullDist);
        if (camMod.roll !== 0) camera.rotation.z += camMod.roll;
      } else {
        if (camMod.offsetX !== 0 || camMod.offsetY !== 0 || camMod.offsetZ !== 0) {
          const sinY = Math.sin(camera.rotation.y);
          const cosY = Math.cos(camera.rotation.y);
          camera.position.x += cosY * camMod.offsetX - sinY * camMod.offsetZ;
          camera.position.y += camMod.offsetY;
          camera.position.z += -sinY * camMod.offsetX - cosY * camMod.offsetZ;
        }
        if (camMod.roll !== 0) camera.rotation.z += camMod.roll;
      }

      if (camMod.shakeTimer > 0) {
        camMod.shakeTimer = Math.max(0, camMod.shakeTimer - clampedDt);
        camMod.shakeClock += clampedDt * camMod.shakeFreq;
        const decay = camMod.shakeDuration > 0 ? camMod.shakeTimer / camMod.shakeDuration : 0;
        const mag = camMod.shakeIntensity * decay * decay;
        camera.position.x += Math.sin(camMod.shakeClock * 1.13) * 0.08 * mag;
        camera.position.y += Math.cos(camMod.shakeClock * 1.71) * 0.08 * mag;
        camera.rotation.x += Math.sin(camMod.shakeClock * 2.07) * 0.035 * mag;
        camera.rotation.y += Math.cos(camMod.shakeClock * 1.49) * 0.035 * mag;
        camera.rotation.z += Math.sin(camMod.shakeClock * 1.91) * 0.045 * mag;
      }
    }

    const playerPose = controller.getPlayerPose();
    if (dt > 0.0005) {
      const instFps = 1 / dt;
      fpsSmooth = fpsSmooth * 0.9 + instFps * 0.1;
    }

    // Update 3D camera-mounted flashlight battery & flicker
    if (runtimeFlashlight.enabled) {
      if (runtimeFlashlight.on && runtimeFlashlight.batteryDrain > 0) {
        flashlightBattery = Math.max(0, flashlightBattery - runtimeFlashlight.batteryDrain * clampedDt);
        if (flashlightBattery <= 0) {
          runtimeFlashlight.on = false;
        }
      } else if (!runtimeFlashlight.on && flashlightBattery < 100) {
        const recharge = runtimeFlashlight.batteryDrain > 0 ? Math.max(2.5, runtimeFlashlight.batteryDrain * 1.6) : 10;
        flashlightBattery = Math.min(100, flashlightBattery + recharge * clampedDt);
      }
      if (runtimeFlashlight.flicker && runtimeFlashlight.on) {
        flashlightFlickerClock += clampedDt;
        const n =
          Math.sin(flashlightFlickerClock * 23.7) *
          Math.sin(flashlightFlickerClock * 41.3);
        if (n > 0.78) {
          flashlightFlickerFactor = 0.25 + (n - 0.78) * 1.2;
        } else if (n < -0.84) {
          flashlightFlickerFactor = 0.08;
        } else {
          flashlightFlickerFactor = 0.92 + Math.sin(flashlightFlickerClock * 9.5) * 0.08;
        }
      } else {
        flashlightFlickerFactor = 1;
      }
      syncFlashlightVisuals();
    }

    const aiTargetPose = runtimeCheats.invisible
      ? { ...playerPose, isHidden: true }
      : playerPose;

    // Standard doors are silent (they only block sight). Dropped items & hard landings draw the AI.
    if (controller.drainItemImpactEvents(impactBuffer) > 0) {
      for (let i = 0; i < impactBuffer.length; i++) {
        const ev = impactBuffer[i];
        engineHooks?.onItemImpact?.(ev, modContext);
        if (events.hasListeners('item:impact')) {
          events.emit('item:impact', ev);
        }
        const noise = computeItemImpactNoise(ev.speed, ev.kind);
        emitNoise(ev.x, ev.z, {
          y: ev.y,
          radius: noise.radius,
          loudness: noise.loudness,
          kind: noise.kind,
        });
      }
      impactBuffer.length = 0;
    }

    // Hard landings attract the AI from across the house (pure AI system trigger, no audio)
    if (state.isHardLanding && !prevHardLanding) {
      if (events.hasListeners('player:hardLanding')) {
        events.emit('player:hardLanding', {
          x: playerPose.posX,
          y: playerPose.feetY,
          z: playerPose.posZ,
        });
      }
      emitNoise(playerPose.posX, playerPose.posZ, {
        y: playerPose.feetY,
        radius: 22.0,
        loudness: 0.95,
        kind: 'footstep',
      });
    }
    prevHardLanding = state.isHardLanding;

    // Compute player camera frustum ONCE per frame for both enemy FOV culling and pickup glow culling
    camera.updateMatrixWorld();
    frameProjScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frameFrustum.setFromProjectionMatrix(frameProjScreenMat);

    // Conservative sphere enclosing the active FOV cone (+1.5m motion/turn padding)
    const liveAiCfg = enemyAI.getConfig();
    const fovRange = liveAiCfg.sightRangeStand;
    const fovOffset = fovRange * Math.cos(liveAiCfg.fovHalfAngleRad);
    const fovRadius = fovRange * Math.sin(liveAiCfg.fovHalfAngleRad) + 1.5;
    fovCullSphere.center.set(
      lastAiX + Math.sin(lastAiGazeYaw) * fovOffset,
      lastAiY + 0.025,
      lastAiZ + Math.cos(lastAiGazeYaw) * fovOffset,
    );
    fovCullSphere.radius = fovRadius;
    enemyAI.setFovCulled(!frameFrustum.intersectsSphere(fovCullSphere));

    const holdPrimaryForHide =
      (playerPose.isHidden &&
        hideStandPose.has(enemyAI) &&
        lastAiSnapshot !== null &&
        enemyAI.isEnabled() &&
        !enemyAI.isGhostMode()) ||
      (runtimeCheats.freezeAIs && lastAiSnapshot !== null);
    const aiSnapshot = holdPrimaryForHide ? lastAiSnapshot! : enemyAI.update(dt, aiTargetPose);
    lastAiSnapshot = aiSnapshot;
    lastAiX = aiSnapshot.x;
    lastAiY = aiSnapshot.y;
    lastAiZ = aiSnapshot.z;
    lastAiGazeYaw = aiSnapshot.gazeYaw;
    engineHooks?.onAiUpdate?.(aiSnapshot, holdPrimaryForHide ? 0 : dt, modContext);
    let anyChasing =
      aiSnapshot.enabled && !aiSnapshot.ghostMode && aiSnapshot.state === 'chase';
    let anyCanAttack = aiSnapshot.canAttack;
    let highestState: EnemyAIState = aiSnapshot.state;

    if (!enemyAI.isIntangible()) {
      controller.resolveExternalCircleCollider(
        aiSnapshot.x,
        aiSnapshot.y,
        aiSnapshot.z,
        enemyAI.getRadius(),
        enemyAI.getHeight(),
      );
    }

    let attackerSnap: EnemyAISnapshot | null =
      aiSnapshot.enabled &&
      !aiSnapshot.ghostMode &&
      aiSnapshot.canAttack &&
      (aiSnapshot.state === 'chase' ||
        aiSnapshot.state === 'search' ||
        Boolean(aiSnapshot.traits?.includes('blind')))
        ? aiSnapshot
        : null;
    let attackerEyeHeight = liveAiCfg.eyeHeight;
    let attackerMeshRef: EnemyMeshHandle | null = attackerSnap ? enemyMesh : null;

    for (let i = 0; i < extraEntries.length; i++) {
      const ex = extraEntries[i];
      const exCfg = ex.ai.getConfig();
      const exRange = exCfg.sightRangeStand;
      if (exRange > 0) {
        const exOffset = exRange * Math.cos(exCfg.fovHalfAngleRad);
        fovCullSphere.center.set(
          ex.lastX + Math.sin(ex.lastGazeYaw) * exOffset,
          ex.lastY + 0.025,
          ex.lastZ + Math.cos(ex.lastGazeYaw) * exOffset,
        );
        fovCullSphere.radius = exRange * Math.sin(exCfg.fovHalfAngleRad) + 1.5;
        ex.ai.setFovCulled(!frameFrustum.intersectsSphere(fovCullSphere));
      } else {
        ex.ai.setFovCulled(true);
      }
      const prevExSnap = lastExtraSnapshots[i];
      const holdExForHide =
        (playerPose.isHidden &&
          hideStandPose.has(ex.ai) &&
          prevExSnap !== null &&
          ex.ai.isEnabled() &&
          !ex.ai.isGhostMode()) ||
        (runtimeCheats.freezeAIs && prevExSnap !== null);
      const exSnap = holdExForHide ? prevExSnap! : ex.ai.update(dt, aiTargetPose);
      lastExtraSnapshots[i] = exSnap;
      ex.lastX = exSnap.x;
      ex.lastY = exSnap.y;
      ex.lastZ = exSnap.z;
      ex.lastGazeYaw = exSnap.gazeYaw;
      engineHooks?.onAiUpdate?.(exSnap, holdExForHide ? 0 : dt, modContext);
      if (exSnap.enabled && !exSnap.ghostMode) {
        if (exSnap.state === 'chase') {
          anyChasing = true;
          highestState = 'chase';
        } else if (exSnap.state === 'search' && highestState !== 'chase') {
          highestState = 'search';
        }
        if (
          exSnap.canAttack &&
          !attackerSnap &&
          (exSnap.state === 'chase' ||
            exSnap.state === 'search' ||
            Boolean(exSnap.traits?.includes('blind')))
        ) {
          attackerSnap = exSnap;
          attackerEyeHeight = exCfg.eyeHeight;
          attackerMeshRef = ex.mesh;
        }
        if (exSnap.canAttack) anyCanAttack = true;
      }
      if (!ex.ai.isIntangible()) {
        controller.resolveExternalCircleCollider(
          exSnap.x,
          exSnap.y,
          exSnap.z,
          ex.ai.getRadius(),
          ex.ai.getHeight(),
        );
      }
    }

    // Witness tracking: record if any enabled, non-ghost AI literally sees the player climbing into a hiding spot
    // (works from patrol, search, OR chase, and survives the final frames when the closing door/bed blocks LOS).
    const isHideAnimating =
      state.isLockerAnimating ||
      state.isCabinetAnimating ||
      state.isBedAnimating ||
      state.isChestAnimating;
    const checkWitnessHide = (
      ai: EnemyAIController,
      snap: EnemyAISnapshot,
      eyeH: number,
      fovCos: number,
      sightRange: number,
    ) => {
      if (!snap.enabled || snap.ghostMode || runtimeCheats.invisible) {
        sawHideMemory.delete(ai);
        hideWaitTimer.delete(ai);
        hideWaitTarget.delete(ai);
        hideStandPose.delete(ai);
        hideFakeCheckCooldown.delete(ai);
        hideLeavePose.delete(ai);
        return;
      }
      if (isHideAnimating) {
        const dx = camera.position.x - snap.x;
        const dz = camera.position.z - snap.z;
        const dist = Math.hypot(dx, dz);
        let canSenseAngle = false;
        if (Math.abs(playerPose.feetY - snap.y) <= 1.8) {
          if (snap.state === 'chase' && dist <= 7.5) {
            canSenseAngle = true;
          } else if (dist <= sightRange) {
            const invD = dist > 1e-4 ? 1 / dist : 0;
            const lookX = Math.sin(snap.gazeYaw);
            const lookZ = Math.cos(snap.gazeYaw);
            const dot = dx * invD * lookX + dz * invD * lookZ;
            canSenseAngle = dot >= fovCos || dist <= 1.4;
          }
        }
        // Require true 3D LOS, checking rim clearance on low chest/crate so walls don't blind AI watching you climb in
        const chestAnimSpot = state.isChestAnimating
          ? controller.getActiveHideSpotInfo(snap.x, snap.z, camera.position.x, camera.position.z, true)
          : null;
        const losDirect = hasLineOfSight3D(
          snap.x,
          snap.y + eyeH,
          snap.z,
          camera.position.x,
          camera.position.y,
          camera.position.z,
          built.colliders,
          attackLosScratch,
        );
        const losChestRim =
          !losDirect &&
          chestAnimSpot &&
          chestAnimSpot.kind === 'chest' &&
          hasLineOfSight3D(
            snap.x,
            snap.y + eyeH,
            snap.z,
            chestAnimSpot.faceX,
            chestAnimSpot.floorY + 1.08,
            chestAnimSpot.faceZ,
            built.colliders,
            attackLosScratch,
          );
        const witnessed = canSenseAngle && (losDirect || Boolean(losChestRim));
        if (witnessed) {
          sawHideMemory.set(ai, 15.0);
          if (snap.state === 'patrol') {
            ai.alertToNoise(playerPose.posX, playerPose.posZ, {
              y: playerPose.feetY,
              radius: 30,
              loudness: 1.0,
              kind: 'custom',
            });
          }
        }
      } else if (playerPose.isHidden) {
        const dtClamped = Math.min(Math.max(dt, 0), 0.05);
        // Keep witness memory alive while standing right beside the spot during the suspense pause
        if (hideStandPose.get(ai)?.witnessed) {
          sawHideMemory.set(ai, Math.max(sawHideMemory.get(ai) ?? 0, 2.5));
        } else {
          const rem = sawHideMemory.get(ai);
          if (rem !== undefined) {
            const next = rem - dtClamped;
            if (next <= 0) sawHideMemory.delete(ai);
            else sawHideMemory.set(ai, next);
          }
        }
        const cd = hideFakeCheckCooldown.get(ai);
        if (cd !== undefined) {
          const nextCd = cd - dtClamped;
          if (nextCd <= 0) hideFakeCheckCooldown.delete(ai);
          else hideFakeCheckCooldown.set(ai, nextCd);
        }
        const pn = hidePathNudge.get(ai);
        if (pn !== undefined) {
          const nextPn = pn - dtClamped;
          if (nextPn <= 0) hidePathNudge.delete(ai);
          else hidePathNudge.set(ai, nextPn);
        }
      } else {
        sawHideMemory.delete(ai);
        hideWaitTimer.delete(ai);
        hideWaitTarget.delete(ai);
        hideStandPose.delete(ai);
        hideFakeCheckCooldown.delete(ai);
        hideLeavePose.delete(ai);
        hidePathNudge.delete(ai);
      }
    };

    checkWitnessHide(
      enemyAI,
      aiSnapshot,
      liveAiCfg.eyeHeight,
      Math.cos(liveAiCfg.fovHalfAngleRad),
      liveAiCfg.sightRangeStand,
    );
    for (let i = 0; i < extraEntries.length; i++) {
      const exSnap = lastExtraSnapshots[i];
      if (!exSnap) continue;
      const exCfg = extraEntries[i].ai.getConfig();
      checkWitnessHide(
        extraEntries[i].ai,
        exSnap,
        exCfg.eyeHeight,
        Math.cos(exCfg.fovHalfAngleRad),
        exCfg.sightRangeStand,
      );
    }

    // Pull-out & fake-out check: AI navigates around hiding spots (no clipping!), walks cleanly
    // onto the front spot facing in, holds a dramatic anxious 2.4–4.6s stare with creeping lean,
    // crooked head-tilts, breathing, and twitching bat, then either grabs you or turns and leaves.
    let activeStandAnxiety = 0;
    let activeStandTime = 0;
    if (playerPose.isHidden && !attackerSnap && !runtimeCheats.godMode && !runtimeCheats.invisible) {
      const HIDE_ENGAGE_RANGE = 1.65;
      const stepDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;

      const evaluatePullSnap = (
        ai: EnemyAIController,
        snap: EnemyAISnapshot,
        mesh: EnemyMeshHandle,
      ): {
        snap: EnemyAISnapshot;
        standX: number;
        standZ: number;
        spot: NonNullable<ReturnType<typeof controller.getActiveHideSpotInfo>>;
      } | null => {
        if (!snap.enabled || snap.ghostMode || Math.abs(playerPose.feetY - snap.y) > 1.25) {
          hideWaitTimer.delete(ai);
          hideWaitTarget.delete(ai);
          hideStandPose.delete(ai);
          hideLeavePose.delete(ai);
          hidePathNudge.delete(ai);
          mesh.root.rotation.x = 0;
          mesh.root.rotation.z = 0;
          return null;
        }

        // Smooth blend-back when leaving after a non-witnessed fake check so she turns and walks off naturally
        const leaving = hideLeavePose.get(ai);
        if (leaving) {
          leaving.timer += stepDt;
          const relax = 1 - Math.exp(-stepDt * 5.2);
          leaving.leanX += (0 - leaving.leanX) * relax;
          leaving.rollZ += (0 - leaving.rollZ) * relax;
          if (leaving.syncRootOnly) {
            if (
              leaving.timer >= 1.0 ||
              (Math.abs(leaving.leanX) < 0.002 && Math.abs(leaving.rollZ) < 0.002)
            ) {
              hideLeavePose.delete(ai);
              mesh.root.rotation.x = 0;
              mesh.root.rotation.z = 0;
            } else {
              mesh.root.rotation.order = 'YXZ';
              mesh.root.rotation.x = leaving.leanX;
              mesh.root.rotation.z = leaving.rollZ;
            }
            return null;
          }
          const dx = snap.x - leaving.x;
          const dz = snap.z - leaving.z;
          const rem = Math.hypot(dx, dz);
          const clearLow = hasLineOfSight3D(
            leaving.x,
            leaving.y + 0.35,
            leaving.z,
            snap.x,
            snap.y + 0.35,
            snap.z,
            built.colliders,
            attackLosScratch,
          );
          const clearMid = hasLineOfSight3D(
            leaving.x,
            leaving.y + 1.0,
            leaving.z,
            snap.x,
            snap.y + 1.0,
            snap.z,
            built.colliders,
            attackLosScratch,
          );
          if (rem <= 0.14 || leaving.timer >= 1.25 || (!clearLow && !clearMid)) {
            hideLeavePose.delete(ai);
            mesh.root.rotation.x = 0;
            mesh.root.rotation.z = 0;
          } else {
            const speed = Math.min(1.42, 0.55 + rem * 1.4);
            const move = Math.min(rem, speed * stepDt);
            leaving.x += (dx / rem) * move;
            leaving.z += (dz / rem) * move;
            leaving.y += (snap.y - leaving.y) * Math.min(1, stepDt * 6);
            const awayYaw = Math.atan2(dx, dz);
            let dyaw = awayYaw - leaving.yaw;
            while (dyaw > Math.PI) dyaw -= Math.PI * 2;
            while (dyaw < -Math.PI) dyaw += Math.PI * 2;
            leaving.yaw += dyaw * (1 - Math.exp(-stepDt * 4.8));
            const bobFade = Math.min(1, leaving.timer / 0.28) * Math.min(1, rem / 0.25);
            const walkBob = Math.abs(Math.sin(leaving.timer * 6.8)) * 0.018 * bobFade;
            mesh.setPose(
              leaving.x,
              leaving.y + walkBob,
              leaving.z,
              leaving.yaw,
              snap.state === 'chase' ? 'chase' : snap.state === 'search' ? 'search' : 'patrol',
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              false,
            );
            mesh.root.rotation.order = 'YXZ';
            mesh.root.rotation.x = leaving.leanX;
            mesh.root.rotation.z = leaving.rollZ;
            const traits = ai.getTraits();
            mesh.setFovVisible(!(traits.blind || traits.hideFov));
          }
          return null;
        }

        const spot = controller.getActiveHideSpotInfo(
          snap.x,
          snap.z,
          camera.position.x,
          camera.position.z,
        );
        if (!spot) {
          hideWaitTimer.delete(ai);
          hideWaitTarget.delete(ai);
          hideStandPose.delete(ai);
          mesh.root.rotation.x = 0;
          mesh.root.rotation.z = 0;
          return null;
        }

        const witnessedNow = (sawHideMemory.get(ai) ?? 0) > 0;
        const existing = hideStandPose.get(ai);
        if (existing && witnessedNow) {
          existing.witnessed = true;
        }

        const canFakeCheck =
          !witnessedNow &&
          (hideFakeCheckCooldown.get(ai) ?? 0) <= 0 &&
          (snap.state === 'search' || snap.state === 'chase');

        if (!existing && !witnessedNow && !canFakeCheck) {
          return null;
        }

        const distToStand = Math.hypot(spot.standX - snap.x, spot.standZ - snap.z);
        const engageRange = witnessedNow ? 2.05 : HIDE_ENGAGE_RANGE;
        if (!existing) {
          // Verify she is genuinely on the FRONT side with clear low & mid LOS so she NEVER clips
          // straight through a locker, cabinet, chest, bed, or wall to reach the standing spot.
          // Measure against faceX/faceZ (not only standX/standZ) so standing slightly closer to
          // a closed locker/cabinet door never rejects her and leaves her frozen outside.
          const frontDot = (snap.x - spot.standX) * spot.outX + (snap.z - spot.standZ) * spot.outZ;
          const frontFromFace = (snap.x - spot.faceX) * spot.outX + (snap.z - spot.faceZ) * spot.outZ;
          const onFrontSide =
            spot.kind === 'bed'
              ? frontDot >= (witnessedNow ? -0.45 : -0.25)
              : frontFromFace >= 0.25 && frontDot >= (witnessedNow ? -0.78 : -0.60);
          const clearLow = hasLineOfSight3D(
            snap.x,
            snap.y + 0.35,
            snap.z,
            spot.standX,
            spot.floorY + 0.35,
            spot.standZ,
            built.colliders,
            attackLosScratch,
          );
          const clearMid = hasLineOfSight3D(
            snap.x,
            snap.y + 1.0,
            snap.z,
            spot.standX,
            spot.floorY + 1.0,
            spot.standZ,
            built.colliders,
            attackLosScratch,
          );
          if (!onFrontSide || !clearLow || !clearMid || distToStand > engageRange) {
            // Guide her real A* pathfinding around corners/furniture toward the front standing spot
            if (distToStand <= 5.5 && (hidePathNudge.get(ai) ?? 0) <= 0) {
              hidePathNudge.set(ai, 1.05);
              ai.alertToNoise(spot.standX, spot.standZ, {
                y: spot.floorY,
                radius: 30,
                loudness: 1.0,
                kind: 'custom',
              });
            }
            return null;
          }
        }

        const pose = existing ?? {
          x: snap.x,
          z: snap.z,
          yaw: snap.yaw,
          arrived: false,
          witnessed: witnessedNow,
          headYaw: 0,
          headRoll: 0,
          leanX: 0,
          shock: 0,
          bobPhase: 0,
          bobAmp: 0,
          settleBlend: 0,
        };
        if (!existing) {
          hideStandPose.set(ai, pose);
        }

        // Smooth ease-out creeping approach onto the front standing spot (no hard stop or bob pop!)
        const toX = spot.standX - pose.x;
        const toZ = spot.standZ - pose.z;
        const rem = Math.hypot(toX, toZ);
        let speedNow = 0;
        if (rem > 0.035) {
          speedNow = Math.min(1.52, Math.max(0.28, rem * 3.0));
          const move = Math.min(rem, speedNow * stepDt);
          pose.x += (toX / rem) * move;
          pose.z += (toZ / rem) * move;
          pose.arrived = rem <= 0.09;
        } else {
          pose.x += (spot.standX - pose.x) * (1 - Math.exp(-stepDt * 12));
          pose.z += (spot.standZ - pose.z) * (1 - Math.exp(-stepDt * 12));
          pose.arrived = true;
        }
        const targetBobAmp = Math.min(1, speedNow / 1.15) * 0.020;
        pose.bobAmp += (targetBobAmp - pose.bobAmp) * (1 - Math.exp(-stepDt * 9));
        pose.bobPhase += stepDt * (4.2 + speedNow * 2.4);
        const walkBob = Math.abs(Math.sin(pose.bobPhase)) * pose.bobAmp;

        const faceYaw = Math.atan2(spot.faceX - pose.x, spot.faceZ - pose.z);
        const walkYaw = rem > 0.22 ? Math.atan2(toX, toZ) : faceYaw;
        const yawBlend = Math.max(0, Math.min(1, (rem - 0.16) / 0.26));
        const sinT = Math.sin(faceYaw) * (1 - yawBlend) + Math.sin(walkYaw) * yawBlend;
        const cosT = Math.cos(faceYaw) * (1 - yawBlend) + Math.cos(walkYaw) * yawBlend;
        const targetYaw = Math.atan2(sinT, cosT);
        let dyaw = targetYaw - pose.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        pose.yaw += dyaw * (1 - Math.exp(-stepDt * (pose.arrived ? 5.2 : 6.5)));

        const waitElapsed = hideWaitTimer.get(ai) ?? 0;
        const targetDelayForPose = hideWaitTarget.get(ai) ?? 3.5;
        const progress = pose.arrived ? Math.min(1, waitElapsed / Math.max(1, targetDelayForPose)) : 0;
        const settleRate = 1 - Math.exp(-stepDt * 5.8);
        pose.settleBlend += ((pose.arrived ? 1 : 0) - pose.settleBlend) * settleRate;

        // Smooth C1-continuous eerie scan choreography (zero sudden snaps or sloppy full-body jitter)
        const smooth01 = (v: number) => {
          const c = Math.max(0, Math.min(1, v));
          return c * c * (3 - 2 * c);
        };
        let desiredHeadYaw = 0;
        let desiredHeadRoll = 0;
        let desiredLeanX = 0;
        let desiredShock = 0;
        if (pose.arrived) {
          const lookLeft = smooth01((waitElapsed - 0.45) / 0.36) * (1 - smooth01((waitElapsed - 1.25) / 0.34));
          const lookRight = smooth01((waitElapsed - 1.65) / 0.36) * (1 - smooth01((waitElapsed - 2.45) / 0.34));
          const lockOn = smooth01((waitElapsed - 2.55) / 0.48);
          desiredHeadYaw = -0.24 * lookLeft + 0.26 * lookRight;
          desiredHeadRoll = 0.048 * lookLeft - 0.052 * lookRight + 0.026 * lockOn;
          desiredLeanX = (spot.kind === 'chest' ? 0.11 : 0.085) * smooth01(waitElapsed / 1.4) + 0.045 * lockOn;
          desiredShock = 0.35 * (1 - lookLeft) * (1 - lookRight) * smooth01(waitElapsed / 0.9) + 0.55 * lockOn;
          if (progress > activeStandAnxiety) {
            activeStandAnxiety = progress;
            activeStandTime = waitElapsed;
          }
        }
        const headLerp = 1 - Math.exp(-stepDt * 5.5);
        pose.headYaw += (desiredHeadYaw - pose.headYaw) * headLerp;
        pose.headRoll += (desiredHeadRoll - pose.headRoll) * headLerp;
        pose.leanX += (desiredLeanX - pose.leanX) * (1 - Math.exp(-stepDt * 3.8));
        pose.shock += (desiredShock - pose.shock) * headLerp;

        const breathY = pose.settleBlend * Math.sin(waitElapsed * 2.2) * 0.011;
        const eyePitch =
          spot.kind === 'bed'
            ? 0.24 + 0.06 * progress
            : spot.kind === 'chest'
              ? 0.18 + 0.06 * progress
              : 0.04 + 0.04 * progress;

        mesh.setPose(
          pose.x,
          spot.floorY + walkBob + breathY,
          pose.z,
          pose.yaw,
          'search',
          pose.headYaw,
          eyePitch,
          0,
          1.0,
          1.0,
          pose.shock,
          0.45 + 0.30 * progress,
          0,
          pose.arrived && progress > 0.58,
        );
        mesh.root.rotation.order = 'YXZ';
        mesh.root.rotation.x = pose.leanX;
        mesh.root.rotation.z = pose.headRoll;
        mesh.setFovVisible(false);
        // Keep the logical AI body parked at the exact standing pose so it never walks away or teleports home
        ai.syncPose?.(pose.x, spot.floorY, pose.z, pose.yaw);

        // Only start the suspense countdown ONCE she has arrived squarely in front of the spot
        if (!pose.arrived) {
          return null;
        }
        let targetDelay = hideWaitTarget.get(ai);
        if (targetDelay === undefined) {
          targetDelay = 2.4 + Math.random() * 2.0;
          hideWaitTarget.set(ai, targetDelay);
          hideWaitTimer.set(ai, 0);
        }
        const nextWait = waitElapsed + stepDt;
        hideWaitTimer.set(ai, nextWait);
        if (nextWait >= targetDelay) {
          if (pose.witnessed) {
            return { snap, standX: pose.x, standZ: pose.z, spot };
          }
          // She didn't see you hide: pause ended, smoothly turn around and leave from this exact spot
          const syncedLeave = Boolean(ai.finishHidingCheck);
          if (syncedLeave) {
            ai.finishHidingCheck!(pose.x, spot.floorY, pose.z, pose.yaw);
          }
          hideLeavePose.set(ai, {
            x: pose.x,
            y: spot.floorY,
            z: pose.z,
            yaw: pose.yaw,
            timer: 0,
            leanX: pose.leanX,
            rollZ: pose.headRoll,
            syncRootOnly: syncedLeave,
          });
          hideStandPose.delete(ai);
          hideWaitTimer.delete(ai);
          hideWaitTarget.delete(ai);
          hideFakeCheckCooldown.set(ai, 12.0);
          const traits = ai.getTraits();
          mesh.setFovVisible(!(traits.blind || traits.hideFov));
        }
        return null;
      };

      let pullResult = evaluatePullSnap(enemyAI, aiSnapshot, enemyMesh);
      let pullerEye = liveAiCfg.eyeHeight;
      let pullerMesh: EnemyMeshHandle | null = pullResult ? enemyMesh : null;
      if (!pullResult) {
        for (let i = 0; i < extraEntries.length; i++) {
          const exSnap = lastExtraSnapshots[i];
          if (exSnap) {
            const res = evaluatePullSnap(extraEntries[i].ai, exSnap, extraEntries[i].mesh);
            if (res) {
              pullResult = res;
              pullerEye = extraEntries[i].ai.getConfig().eyeHeight;
              pullerMesh = extraEntries[i].mesh;
              break;
            }
          }
        }
      }
      if (pullResult) {
        const { snap: puller, standX, standZ, spot } = pullResult;
        const standingPose = hideStandPose.get(
          pullerMesh === enemyMesh
            ? enemyAI
            : extraEntries.find((e) => e.mesh === pullerMesh)?.ai ?? enemyAI,
        );
        caughtAttackerStartRotX = standingPose?.leanX ?? 0;
        caughtAttackerStartRotZ = standingPose?.headRoll ?? 0;
        if (spot.kind === 'bed') {
          // Under-bed Granny jumpscare: keep the player low under the bed while she lays down to peek
          sawHideMemory.clear();
          hideWaitTimer.clear();
          hideWaitTarget.clear();
          hideStandPose.clear();
          caughtPull = null;
          caughtProneTargetX = spot.standX;
          caughtProneTargetZ = spot.standZ;

          isCaught = true;
          caughtTimer = 0;
          caughtStartCamX = camera.position.x;
          caughtStartCamY = spot.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
          caughtStartCamZ = camera.position.z;
          caughtFloorY = spot.floorY + 0.11;
          caughtAttackerStartX = standX;
          caughtAttackerStartZ = standZ;
          caughtAttackerEndX = standX;
          caughtAttackerEndZ = standZ;
          caughtAttackerX = standX;
          caughtAttackerY = spot.floorY;
          caughtAttackerEyeY = spot.floorY + 0.30;
          caughtAttackerZ = standZ;
          caughtAttackerYaw = Math.atan2(
            camera.position.x - caughtProneTargetX,
            camera.position.z - caughtProneTargetZ,
          );
          caughtAttackerMesh = pullerMesh;
          caughtVariant = 'underbed';
          caughtImpactSide = Math.random() < 0.5 ? -1 : 1;
          caughtStartQuat.copy(camera.quaternion);
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
        } else {
          const pullData = controller.beginPullOutFromHiding(standX, standZ);
          if (pullData) {
            sawHideMemory.clear();
            hideWaitTimer.clear();
            hideWaitTarget.clear();
            hideStandPose.clear();
            caughtPull = {
              ...pullData,
              duration: pullData.kind === 'chest' ? 0.62 : 0.54,
            };
            isCaught = true;
            caughtTimer = 0;
            caughtStartCamX = pullData.endX;
            caughtStartCamY = pullData.endY;
            caughtStartCamZ = pullData.endZ;
            caughtFloorY = pullData.floorY + 0.14;
            caughtAttackerStartX = standX;
            caughtAttackerStartZ = standZ;
            caughtAttackerEndX = pullData.attackerTargetX;
            caughtAttackerEndZ = pullData.attackerTargetZ;
            caughtAttackerX = standX;
            caughtAttackerY = puller.y;
            caughtAttackerEyeY = puller.y + pullerEye;
            caughtAttackerZ = standZ;
            caughtAttackerYaw = Math.atan2(
              pullData.endX - pullData.attackerTargetX,
              pullData.endZ - pullData.attackerTargetZ,
            );
            caughtAttackerMesh = pullerMesh;
            caughtVariant = pickCaughtVariant();
            caughtImpactSide = Math.random() < 0.5 ? -1 : 1;
            caughtStartQuat.copy(camera.quaternion);
            if (document.pointerLockElement) {
              document.exitPointerLock();
            }
          }
        }
      }
    }

    if (!isCaught && attackerSnap && !playerPose.isHidden && !runtimeCheats.godMode && !runtimeCheats.invisible) {
      // If player is caught mid-entering/exiting a crate/locker/cabinet/bed, FIRST pull them out!
      const animSpot = isHideAnimating
        ? controller.getActiveHideSpotInfo(
            attackerSnap.x,
            attackerSnap.z,
            camera.position.x,
            camera.position.z,
            true,
          )
        : null;
      const losOk =
        Boolean(animSpot) ||
        hasLineOfSight3D(
          attackerSnap.x,
          attackerSnap.y + attackerEyeHeight * 0.82,
          attackerSnap.z,
          camera.position.x,
          camera.position.y - 0.1,
          camera.position.z,
          built.colliders,
          attackLosScratch,
        );
      if (losOk) {
        caughtAttackerStartRotX = attackerMeshRef?.root.rotation.x ?? 0;
        caughtAttackerStartRotZ = attackerMeshRef?.root.rotation.z ?? 0;
        const pullData = animSpot
          ? controller.beginPullOutFromHiding(attackerSnap.x, attackerSnap.z)
          : null;
        if (pullData && pullData.kind !== 'bed') {
          sawHideMemory.clear();
          hideWaitTimer.clear();
          hideWaitTarget.clear();
          hideStandPose.clear();
          caughtPull = {
            ...pullData,
            duration: pullData.kind === 'chest' ? 0.62 : 0.54,
          };
          isCaught = true;
          caughtTimer = 0;
          caughtStartCamX = pullData.endX;
          caughtStartCamY = pullData.endY;
          caughtStartCamZ = pullData.endZ;
          caughtFloorY = pullData.floorY + 0.14;
          caughtAttackerStartX = attackerSnap.x;
          caughtAttackerStartZ = attackerSnap.z;
          caughtAttackerEndX = pullData.attackerTargetX;
          caughtAttackerEndZ = pullData.attackerTargetZ;
          caughtAttackerX = attackerSnap.x;
          caughtAttackerY = attackerSnap.y;
          caughtAttackerEyeY = attackerSnap.y + attackerEyeHeight;
          caughtAttackerZ = attackerSnap.z;
          caughtAttackerYaw = Math.atan2(
            pullData.endX - pullData.attackerTargetX,
            pullData.endZ - pullData.attackerTargetZ,
          );
          caughtAttackerMesh = attackerMeshRef;
          caughtVariant = pickCaughtVariant();
          caughtImpactSide = Math.random() < 0.5 ? -1 : 1;
          caughtStartQuat.copy(camera.quaternion);
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
        } else if (pullData && pullData.kind === 'bed') {
          sawHideMemory.clear();
          hideWaitTimer.clear();
          hideWaitTarget.clear();
          hideStandPose.clear();
          caughtPull = null;
          caughtProneTargetX = attackerSnap.x;
          caughtProneTargetZ = attackerSnap.z;
          isCaught = true;
          caughtTimer = 0;
          caughtStartCamX = camera.position.x;
          caughtStartCamY = pullData.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
          caughtStartCamZ = camera.position.z;
          caughtFloorY = pullData.floorY + 0.11;
          caughtAttackerStartX = attackerSnap.x;
          caughtAttackerStartZ = attackerSnap.z;
          caughtAttackerEndX = attackerSnap.x;
          caughtAttackerEndZ = attackerSnap.z;
          caughtAttackerX = attackerSnap.x;
          caughtAttackerY = pullData.floorY;
          caughtAttackerEyeY = pullData.floorY + 0.30;
          caughtAttackerZ = attackerSnap.z;
          caughtAttackerYaw = Math.atan2(
            camera.position.x - attackerSnap.x,
            camera.position.z - attackerSnap.z,
          );
          caughtAttackerMesh = attackerMeshRef;
          caughtVariant = 'underbed';
          caughtImpactSide = Math.random() < 0.5 ? -1 : 1;
          caughtStartQuat.copy(camera.quaternion);
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
        } else {
          caughtPull = null;
          isCaught = true;
          caughtTimer = 0;
          caughtStartCamX = camera.position.x;
          caughtStartCamY = camera.position.y;
          caughtStartCamZ = camera.position.z;
          caughtFloorY = playerPose.feetY + 0.14;
          caughtAttackerStartX = attackerSnap.x;
          caughtAttackerStartZ = attackerSnap.z;
          caughtAttackerEndX = attackerSnap.x;
          caughtAttackerEndZ = attackerSnap.z;
          caughtAttackerX = attackerSnap.x;
          caughtAttackerY = attackerSnap.y;
          caughtAttackerEyeY = attackerSnap.y + attackerEyeHeight;
          caughtAttackerZ = attackerSnap.z;
          caughtAttackerYaw = Math.atan2(
            camera.position.x - attackerSnap.x,
            camera.position.z - attackerSnap.z,
          );
          caughtAttackerMesh = attackerMeshRef;
          caughtVariant = pickCaughtVariant();
          caughtImpactSide = Math.random() < 0.5 ? -1 : 1;
          caughtStartQuat.copy(camera.quaternion);
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
        }
      }
    }

    if (!isCaught && playerPose.isHidden && activeStandAnxiety > 0) {
      hideDreadFovActive = true;
      const eased = activeStandAnxiety * activeStandAnxiety * (3 - 2 * activeStandAnxiety);
      const lubDub = Math.pow(Math.max(0, Math.sin(activeStandTime * 6.8)), 8) * 2.0;
      const targetFov = Math.max(
        34,
        CONTROLLER_CONSTANTS.FOV - (3.5 + 11.5 * eased + lubDub),
      );
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-Math.min(Math.max(dt, 0), 0.05) * 6.5));
      camera.updateProjectionMatrix();
    } else if (!isCaught) {
      if (hideDreadFovActive) {
        const targetFov = CONTROLLER_CONSTANTS.FOV;
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-Math.min(Math.max(dt, 0), 0.05) * 4.2));
        if (Math.abs(camera.fov - targetFov) < 0.08) {
          camera.fov = targetFov;
          hideDreadFovActive = false;
        }
        camera.updateProjectionMatrix();
      }
      if (!playerPose.isHidden) {
        enemyMesh.root.rotation.x = 0;
        enemyMesh.root.rotation.z = 0;
        for (let i = 0; i < extraMeshList.length; i++) {
          extraMeshList[i].root.rotation.x = 0;
          extraMeshList[i].root.rotation.z = 0;
        }
      }
    }

    controller.setChased(anyChasing && !isCaught);
    emitAiChange(
      aiSnapshot.enabled,
      highestState,
      anyCanAttack,
      aiSnapshot.ghostMode,
      isCaught,
      isCaught ? 'hit' : 'none',
      aiSnapshot,
    );

    const recoveryCount = controller.getItemRecoveryCount();
    const sceneDynamic =
      state.isLockerAnimating ||
      prevState.isLockerAnimating ||
      state.isCabinetAnimating ||
      prevState.isCabinetAnimating ||
      state.isChestAnimating ||
      prevState.isChestAnimating ||
      state.isDoorAnimating ||
      prevState.isDoorAnimating ||
      state.hasHeldItem !== prevState.hasHeldItem ||
      controller.isItemDropping() ||
      recoveryCount !== prevRecoveryCount;
    if (!isSoftwareGl && rendererCfg.shadowsEnabled && sceneDynamic) {
      renderer.shadowMap.needsUpdate = true;
    }
    prevRecoveryCount = recoveryCount;

    engineHooks?.onBeforeRender?.(dt, modContext);
    shaderPipeline.tickMaterials(clampedDt);
    const useShaderPass = shaderPipeline.beginSceneRender();
    renderer.clear();
    if (rendererCfg.pickupGlowEnabled && built.pickups.length > 0) {
      glowPass.hideProxySprites(built.pickups);
      renderer.render(scene, camera);
      glowPass.restoreProxySprites();
      glowPass.render(renderer, scene, camera, built.pickups, sceneDynamic, frameFrustum);
    } else {
      renderer.render(scene, camera);
    }
    const showViewModel =
      camMod.hideViewModel === null
        ? camMod.mode === 'first-person' && controller.isViewModelVisible()
        : !camMod.hideViewModel && controller.isViewModelVisible();
    if (showViewModel) {
      viewModelCamera.quaternion.copy(camera.quaternion);
      viewModelCamera.updateMatrixWorld();
      renderer.clearDepth();
      renderer.render(viewModelScene, viewModelCamera);
    }
    if (useShaderPass) {
      shaderPipeline.endAndPresent(clampedDt);
    }
    engineHooks?.onAfterRender?.(dt, modContext);

    if (hasStateChanged(state, prevState)) {
      Object.assign(prevState, state);
      composed.hooks?.onStateChange?.(state, modContext);
      if (events.hasListeners('player:stateChange')) {
        events.emit('player:stateChange', state);
      }
      onStateChange({ ...state });
    }

    const needsTelemetry =
      Boolean(options.onTelemetry) &&
      (runtimeTelemetryForced ||
        runtimeCheats.aiEsp ||
        runtimeCheats.showMinimap ||
        runtimeCheats.showCoords ||
        config.overlays.length > 0 ||
        runtimeFlashlight.enabled);
    if (needsTelemetry && now - lastTelemetryTime >= 40) {
      lastTelemetryTime = now;
      camera.getWorldDirection(espCamFwd);
      const ais: ModTelemetryAi[] = [];
      const pushAi = (ai: EnemyAIController, snap: EnemyAISnapshot) => {
        const h = ai.getHeight();
        espProjVec.set(snap.x, snap.y + h * 0.55, snap.z);
        espToAi.subVectors(espProjVec, camera.position);
        const inFront = espToAi.dot(espCamFwd) > 0.1;
        espProjVec.project(camera);
        const sx = (espProjVec.x * 0.5 + 0.5) * lastW;
        const sy = (-espProjVec.y * 0.5 + 0.5) * lastH;
        const onScreen =
          inFront &&
          espProjVec.z >= -1 &&
          espProjVec.z <= 1 &&
          sx >= -60 &&
          sx <= lastW + 60 &&
          sy >= -60 &&
          sy <= lastH + 60;
        ais.push({
          id: ai.getId(),
          name: ai.getLabel() ?? ai.getId(),
          x: snap.x,
          y: snap.y,
          z: snap.z,
          yaw: snap.yaw,
          state: snap.state,
          dist: Math.hypot(snap.x - playerPose.posX, snap.z - playerPose.posZ),
          screenX: sx,
          screenY: sy,
          onScreen,
        });
      };
      pushAi(enemyAI, aiSnapshot);
      for (let i = 0; i < extraEntries.length; i++) {
        const s = lastExtraSnapshots[i];
        if (s) pushAi(extraEntries[i].ai, s);
      }
      options.onTelemetry?.({
        player: {
          x: playerPose.posX,
          y: playerPose.feetY,
          z: playerPose.posZ,
          yaw: playerPose.lookYaw,
          speed: controller.getHorizontalSpeed(),
          isCrouched: playerPose.isCrouched,
          isHidden: playerPose.isHidden,
          fps: Math.round(fpsSmooth),
        },
        flashlight: {
          enabled: runtimeFlashlight.enabled,
          on: runtimeFlashlight.on,
          battery: Math.round(flashlightBattery),
        },
        ais,
      });
    }

    if (isSoftwareGl) {
      cancelScheduledDraw = scheduleAfterDraw(renderer, isDisposed, setTimer, tick);
    } else {
      cancelScheduledDraw = null;
      frameId = requestAnimationFrame(tick);
    }
  };

  frameId = requestAnimationFrame(tick);

  const removeAI = (id: string): boolean => {
    const idx = extraEntries.findIndex((e) => e.ai.getId?.() === id);
    if (idx < 0) return false;
    const [removed] = extraEntries.splice(idx, 1);
    removed.mesh.dispose();
    sawHideMemory.delete(removed.ai);
    hideWaitTimer.delete(removed.ai);
    hideWaitTarget.delete(removed.ai);
    hideStandPose.delete(removed.ai);
    hideFakeCheckCooldown.delete(removed.ai);
    hideLeavePose.delete(removed.ai);
    hidePathNudge.delete(removed.ai);
    if (caughtAttackerMesh === removed.mesh) {
      caughtAttackerMesh = null;
    }
    lastExtraSnapshots.splice(idx, 1);
    extraAIList.splice(idx, 1);
    extraMeshList.splice(idx, 1);
    const allIdx = allAIList.indexOf(removed.ai);
    if (allIdx >= 0) allAIList.splice(allIdx, 1);
    return true;
  };

  const spawnAI = (spec: CustomEnemyBlueprint): EnemyAIController => {
    if (spec.id) {
      removeAI(spec.id);
    }
    const exMesh = buildEnemyMeshForBlueprint(
      scene,
      spec,
      aiCfg.sightRangeStand,
      aiCfg.fovHalfAngleRad,
    );
    const exAI = createEnemyAIFromBlueprint(built.colliders, built.doors, exMesh, spec, {
      enabled: enemyAI.isEnabled(),
      ghostMode: enemyAI.isGhostMode(),
      waypoints: aiCfg.waypoints,
      arenaMin: aiCfg.arenaMin,
      arenaMax: aiCfg.arenaMax,
      navCellSize: aiCfg.navCellSize,
    });
    const exPos = exAI.getPosition();
    extraEntries.push({
      ai: exAI,
      mesh: exMesh,
      lastX: exPos.x,
      lastY: exPos.y,
      lastZ: exPos.z,
      lastGazeYaw: exPos.yaw,
    });
    lastExtraSnapshots.push(null);
    extraAIList.push(exAI);
    extraMeshList.push(exMesh);
    allAIList.push(exAI);
    return exAI;
  };

  const clearExtraAIs = () => {
    while (extraEntries.length > 0) {
      const target = extraEntries[extraEntries.length - 1];
      const id = target.ai.getId?.();
      if (id) {
        removeAI(id);
      } else {
        extraEntries.pop();
        target.mesh.dispose();
        sawHideMemory.delete(target.ai);
        hideWaitTimer.delete(target.ai);
        hideWaitTarget.delete(target.ai);
        hideStandPose.delete(target.ai);
        hideFakeCheckCooldown.delete(target.ai);
        hideLeavePose.delete(target.ai);
        hidePathNudge.delete(target.ai);
        if (caughtAttackerMesh === target.mesh) caughtAttackerMesh = null;
        lastExtraSnapshots.pop();
        extraAIList.pop();
        extraMeshList.pop();
        const allIdx = allAIList.indexOf(target.ai);
        if (allIdx >= 0) allAIList.splice(allIdx, 1);
      }
    }
  };

  return {
    controller,
    enemyAI,
    enemyMesh,
    extraAIs: extraAIList,
    mapId: activeMapId,
    events,
    services,
    config,
    getContext: () => modContext,
    emitNoise,
    spawnAI,
    removeAI,
    clearExtraAIs,
    setAiEnabled: (enabled: boolean) => {
      enemyAI.setEnabled(enabled);
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].ai.setEnabled(enabled);
      if (!enabled) controller.setChased(false);
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        isCaught,
        prevCaughtPhase,
        buildCurrentSnapshot(),
      );
    },
    isAiEnabled: () => enemyAI.isEnabled(),
    toggleAi: () => {
      const next = enemyAI.toggle();
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].ai.setEnabled(next);
      if (!next) controller.setChased(false);
      emitAiChange(
        next,
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        isCaught,
        prevCaughtPhase,
        buildCurrentSnapshot(),
      );
      return next;
    },
    setGhostMode: (ghost: boolean) => {
      enemyAI.setGhostMode(ghost);
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].ai.setGhostMode(ghost);
      if (ghost) controller.setChased(false);
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        isCaught,
        prevCaughtPhase,
        buildCurrentSnapshot(),
      );
    },
    isGhostMode: () => enemyAI.isGhostMode(),
    toggleGhostMode: () => {
      const next = enemyAI.toggleGhostMode();
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].ai.setGhostMode(next);
      if (next) controller.setChased(false);
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        next,
        isCaught,
        prevCaughtPhase,
        buildCurrentSnapshot(),
      );
      return next;
    },
    applyLighting: (overrides: ModConfigOverrides['lighting']) => {
      if (!overrides) return;
      const merged: LightingConfig = {
        ...savedLightingConfig,
        ...overrides,
        keyLight: overrides.keyLight
          ? { ...savedLightingConfig.keyLight, ...overrides.keyLight }
          : savedLightingConfig.keyLight,
        rimLight: overrides.rimLight
          ? { ...savedLightingConfig.rimLight, ...overrides.rimLight }
          : savedLightingConfig.rimLight,
      };
      savedLightingConfig = merged;
      if (fullbrightActive) {
        lighting.applyLighting({
          ...merged,
          fogMode: 'none',
          fogDensity: 0,
          hemiIntensity: Math.max(2.2, merged.hemiIntensity),
          toneMappingExposure: Math.max(1.5, merged.toneMappingExposure),
        });
      } else {
        lighting.applyLighting(merged);
      }
    },
    forceAllAiState: (state: EnemyAIState) => {
      enemyAI.forceState?.(state);
      for (let i = 0; i < extraEntries.length; i++) {
        extraEntries[i].ai.forceState?.(state);
      }
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        isCaught,
        prevCaughtPhase,
        buildCurrentSnapshot(),
      );
    },
    resetAllAIs: () => {
      enemyAI.resetToSpawn?.(true);
      for (let i = 0; i < extraEntries.length; i++) {
        extraEntries[i].ai.resetToSpawn?.(true);
      }
      hideStandPose.clear();
      hideLeavePose.clear();
      hideWaitTimer.clear();
      hideWaitTarget.clear();
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        isCaught,
        prevCaughtPhase,
        buildCurrentSnapshot(),
      );
    },
    pingNoiseAtPlayer: (loudness = 1.0, radius = 24.0) => {
      const p = controller.getPlayerPose();
      return emitNoiseInternal(
        p.posX,
        p.posZ,
        {
          y: p.feetY,
          loudness,
          radius,
          kind: 'custom',
        },
        true,
      );
    },
    setCameraFov: (fov: number) => {
      if (!Number.isFinite(fov)) return;
      const clamped = Math.max(10, Math.min(150, fov));
      CONTROLLER_CONSTANTS.FOV = clamped;
      camMod.fov = clamped;
      camera.fov = clamped;
      camera.updateProjectionMatrix();
    },
    getCameraState: (): CameraModSnapshot => {
      const mv = controller.getMovementModifiers();
      const lk = controller.getLookModifiers();
      return {
        mode: camMod.mode,
        x: camera.position.x,
        y: camera.position.y,
        z: camera.position.z,
        yaw: camMod.mode === 'fixed' ? camMod.detachedYaw : camera.rotation.y,
        pitch: camMod.mode === 'fixed' ? camMod.detachedPitch : camera.rotation.x,
        roll: camMod.roll,
        fov: camera.fov,
        viewModelFov: viewModelCamera.fov,
        near: camera.near,
        far: camera.far,
        zoom: camera.zoom,
        aspect: camera.aspect,
        offsetX: camMod.offsetX,
        offsetY: camMod.offsetY,
        offsetZ: camMod.offsetZ,
        thirdPersonDistance: camMod.thirdPersonDistance,
        thirdPersonCollision: camMod.thirdPersonCollision,
        freecamSpeed: camMod.freecamSpeed,
        shakeActive: camMod.shakeTimer > 0,
        bobScale: mv.bobScale,
        sensitivityScale: lk.sensitivityScale,
        invertX: lk.invertX,
        invertY: lk.invertY,
        lockLook: lk.lockLook,
      };
    },
    setCameraMod: (patch: CameraModPatch) => {
      if (patch.mode !== undefined) {
        const nextMode = patch.mode;
        if (nextMode !== camMod.mode) {
          if (nextMode === 'freecam' || nextMode === 'fixed') {
            camMod.detachedX = camera.position.x;
            camMod.detachedY = camera.position.y;
            camMod.detachedZ = camera.position.z;
            const angles = controller.getLookAngles();
            camMod.detachedYaw = angles.yaw;
            camMod.detachedPitch = angles.pitch;
          }
          if (nextMode === 'freecam') {
            if (!controller.getMovementModifiers().frozen) {
              controller.setMovementFrozen(true);
              freecamFrozePlayer = true;
            }
          } else if (freecamFrozePlayer) {
            controller.setMovementFrozen(false);
            freecamFrozePlayer = false;
          }
          camMod.mode = nextMode;
        }
      }
      if (patch.fov !== undefined) {
        if (patch.fov === null) {
          camMod.fov = null;
        } else {
          camMod.fov = finiteClamp(patch.fov, camera.fov, 10, 150);
          camera.fov = camMod.fov;
          camera.updateProjectionMatrix();
        }
      }
      if (patch.viewModelFov !== undefined) {
        if (patch.viewModelFov === null) {
          camMod.viewModelFov = null;
          viewModelCamera.fov = camDefaultVmFov;
          viewModelCamera.updateProjectionMatrix();
        } else {
          camMod.viewModelFov = finiteClamp(patch.viewModelFov, viewModelCamera.fov, 10, 150);
          viewModelCamera.fov = camMod.viewModelFov;
          viewModelCamera.updateProjectionMatrix();
        }
      }
      if (patch.near !== undefined) {
        camMod.near = patch.near === null ? null : finiteClamp(patch.near, camera.near, 0.01, 20);
        camera.near = camMod.near ?? camDefaultNear;
        camera.updateProjectionMatrix();
      }
      if (patch.far !== undefined) {
        camMod.far = patch.far === null ? null : finiteClamp(patch.far, camera.far, 1, 2000);
        camera.far = camMod.far ?? camDefaultFar;
        camera.updateProjectionMatrix();
      }
      if (patch.zoom !== undefined) {
        camMod.zoom = patch.zoom === null ? null : finiteClamp(patch.zoom, camera.zoom, 0.1, 10);
        camera.zoom = camMod.zoom ?? 1;
        camera.updateProjectionMatrix();
      }
      if (patch.aspect !== undefined) {
        camMod.aspect = patch.aspect === null ? null : finiteClamp(patch.aspect, lastW / lastH, 0.2, 5);
        camera.aspect = camMod.aspect ?? lastW / lastH;
        camera.updateProjectionMatrix();
      }
      if (patch.offsetX !== undefined) camMod.offsetX = finiteClamp(patch.offsetX, camMod.offsetX, -20, 20);
      if (patch.offsetY !== undefined) camMod.offsetY = finiteClamp(patch.offsetY, camMod.offsetY, -20, 20);
      if (patch.offsetZ !== undefined) camMod.offsetZ = finiteClamp(patch.offsetZ, camMod.offsetZ, -20, 20);
      if (patch.roll !== undefined) camMod.roll = finiteClamp(patch.roll, camMod.roll, -Math.PI, Math.PI);
      if (patch.thirdPersonDistance !== undefined) {
        camMod.thirdPersonDistance = finiteClamp(patch.thirdPersonDistance, camMod.thirdPersonDistance, 0.3, 25);
      }
      if (patch.thirdPersonCollision !== undefined) {
        camMod.thirdPersonCollision = Boolean(patch.thirdPersonCollision);
      }
      if (patch.freecamSpeed !== undefined) {
        camMod.freecamSpeed = finiteClamp(patch.freecamSpeed, camMod.freecamSpeed, 0.2, 50);
      }
      if (patch.hideViewModel !== undefined) {
        camMod.hideViewModel = patch.hideViewModel === null ? null : Boolean(patch.hideViewModel);
      }
      if (patch.bobScale !== undefined || patch.fovDynamicScale !== undefined) {
        controller.setMovementModifiers({
          ...(patch.bobScale !== undefined ? { bobScale: patch.bobScale } : {}),
          ...(patch.fovDynamicScale !== undefined ? { fovDynamicScale: patch.fovDynamicScale } : {}),
        });
      }
      if (
        patch.sensitivityScale !== undefined ||
        patch.invertX !== undefined ||
        patch.invertY !== undefined ||
        patch.lockLook !== undefined ||
        patch.maxPitchRad !== undefined ||
        patch.turnRollScale !== undefined
      ) {
        controller.setLookModifiers({
          ...(patch.sensitivityScale !== undefined ? { sensitivityScale: patch.sensitivityScale } : {}),
          ...(patch.invertX !== undefined ? { invertX: patch.invertX } : {}),
          ...(patch.invertY !== undefined ? { invertY: patch.invertY } : {}),
          ...(patch.lockLook !== undefined ? { lockLook: patch.lockLook } : {}),
          ...(patch.maxPitchRad !== undefined ? { maxPitchRad: patch.maxPitchRad } : {}),
          ...(patch.turnRollScale !== undefined ? { turnRollScale: patch.turnRollScale } : {}),
        });
      }
    },
    setCameraPosition: (x: number, y: number, z: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      camMod.detachedX = x;
      camMod.detachedY = y;
      camMod.detachedZ = z;
      if (camMod.mode === 'first-person') {
        camMod.mode = 'fixed';
      }
      camera.position.set(x, y, z);
    },
    lookCameraAt: (x: number, y: number, z: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      const ox = camMod.mode === 'fixed' || camMod.mode === 'freecam' ? camMod.detachedX : camera.position.x;
      const oy = camMod.mode === 'fixed' || camMod.mode === 'freecam' ? camMod.detachedY : camera.position.y;
      const oz = camMod.mode === 'fixed' || camMod.mode === 'freecam' ? camMod.detachedZ : camera.position.z;
      const dx = x - ox;
      const dy = y - oy;
      const dz = z - oz;
      const horiz = Math.hypot(dx, dz);
      if (horiz < 1e-5 && Math.abs(dy) < 1e-5) return;
      const yaw = Math.atan2(-dx, -dz);
      const pitch = Math.atan2(dy, Math.max(1e-5, horiz));
      if (camMod.mode === 'fixed') {
        camMod.detachedYaw = yaw;
        camMod.detachedPitch = pitch;
        camera.rotation.set(pitch, yaw, camMod.roll, 'YXZ');
      } else {
        controller.setLookAngles(yaw, pitch);
      }
    },
    triggerCameraShake: (intensity: number, durationSec = 0.35, freq = 28) => {
      if (!Number.isFinite(intensity) || intensity <= 0) {
        camMod.shakeTimer = 0;
        camMod.shakeIntensity = 0;
        return;
      }
      camMod.shakeIntensity = Math.min(5, intensity);
      camMod.shakeDuration = finiteClamp(durationSec, 0.35, 0.02, 30);
      camMod.shakeTimer = camMod.shakeDuration;
      camMod.shakeFreq = finiteClamp(freq, 28, 1, 120);
    },
    resetCamera: () => {
      if (freecamFrozePlayer) {
        controller.setMovementFrozen(false);
        freecamFrozePlayer = false;
      }
      camMod.mode = 'first-person';
      camMod.fov = null;
      camMod.viewModelFov = null;
      camMod.near = null;
      camMod.far = null;
      camMod.zoom = null;
      camMod.aspect = null;
      camMod.offsetX = 0;
      camMod.offsetY = 0;
      camMod.offsetZ = 0;
      camMod.roll = 0;
      camMod.thirdPersonDistance = 3.6;
      camMod.thirdPersonCollision = true;
      camMod.freecamSpeed = 6.5;
      camMod.hideViewModel = null;
      camMod.shakeIntensity = 0;
      camMod.shakeDuration = 0;
      camMod.shakeTimer = 0;
      camMod.shakeFreq = 28;
      CONTROLLER_CONSTANTS.FOV = prevConstants.FOV;
      camera.fov = prevConstants.FOV;
      camera.near = camDefaultNear;
      camera.far = camDefaultFar;
      camera.zoom = 1;
      camera.aspect = lastW / lastH;
      camera.updateProjectionMatrix();
      viewModelCamera.fov = camDefaultVmFov;
      viewModelCamera.aspect = lastW / lastH;
      viewModelCamera.updateProjectionMatrix();
      controller.resetLookModifiers();
      controller.setMovementModifiers({ bobScale: 1, fovDynamicScale: 1 });
    },
    setMovementModifiers: (patch: Partial<MovementModifiers>) => {
      controller.setMovementModifiers(patch);
    },
    resetMovementModifiers: () => {
      controller.resetMovementModifiers();
      CONTROLLER_CONSTANTS.GRAVITY = prevConstants.GRAVITY;
      CONTROLLER_CONSTANTS.WALK_SPEED = prevConstants.WALK_SPEED;
      CONTROLLER_CONSTANTS.CROUCH_SPEED = prevConstants.CROUCH_SPEED;
    },
    setCheats: (patch: Partial<CheatsConfig>) => {
      Object.assign(runtimeCheats, patch);
      controller.setCheats({
        noclip: runtimeCheats.noclip,
        speedHack: runtimeCheats.speedHack,
        noFallStun: runtimeCheats.noFallStun,
      });
      if (patch.fullbright !== undefined) {
        applyFullbrightState(Boolean(patch.fullbright));
      }
      if (runtimeCheats.invisible || runtimeCheats.godMode) {
        controller.setChased(false);
      }
    },
    getCheats: () => ({ ...runtimeCheats }),
    setFlashlight: (patch: Partial<FlashlightConfig>) => {
      Object.assign(runtimeFlashlight, patch);
      if (patch.enabled === true && flashlightBattery < 1) {
        flashlightBattery = 100;
      }
      syncFlashlightVisuals();
    },
    toggleFlashlight: () => {
      if (!runtimeFlashlight.enabled) {
        runtimeFlashlight.enabled = true;
        runtimeFlashlight.on = true;
      } else {
        runtimeFlashlight.on = !runtimeFlashlight.on;
      }
      if (flashlightBattery < 1) flashlightBattery = 100;
      syncFlashlightVisuals();
      return runtimeFlashlight.enabled && runtimeFlashlight.on;
    },
    teleportPlayer: (x: number, y: number, z: number, yaw?: number) => {
      controller.teleportTo(x, y, z, yaw);
    },
    teleportPlayerToNearestAi: () => {
      const p = controller.getPlayerPose();
      let best: { x: number; y: number; z: number; yaw: number } | null = null;
      let bestDist = Infinity;
      for (let i = 0; i < allAIList.length; i++) {
        const pos = allAIList[i].getPosition();
        const d = Math.hypot(pos.x - p.posX, pos.z - p.posZ);
        if (d < bestDist) {
          bestDist = d;
          best = pos;
        }
      }
      if (!best) return false;
      const offsetX = -Math.sin(best.yaw) * 2.2;
      const offsetZ = -Math.cos(best.yaw) * 2.2;
      controller.teleportTo(best.x + offsetX, best.y, best.z + offsetZ, Math.atan2(offsetX, offsetZ));
      return true;
    },
    bringAllAIsToPlayer: () => {
      const p = controller.getPlayerPose();
      for (let i = 0; i < allAIList.length; i++) {
        const angle = (i / Math.max(1, allAIList.length)) * Math.PI * 2;
        const tx = p.posX + Math.sin(p.lookYaw + angle * 0.4) * (2.6 + i * 0.6);
        const tz = p.posZ + Math.cos(p.lookYaw + angle * 0.4) * (2.6 + i * 0.6);
        const faceYaw = Math.atan2(p.posX - tx, p.posZ - tz);
        allAIList[i].syncPose?.(tx, p.feetY, tz, faceYaw);
      }
      hideStandPose.clear();
      hideLeavePose.clear();
      hideWaitTimer.clear();
      hideWaitTarget.clear();
    },
    setOverlayPreviewActive: (active: boolean) => {
      runtimeTelemetryForced = active;
    },
    shaders: shaderPipeline,
    dispose: () => {
      disposed = true;
      cancelScheduledDraw?.();
      cancelScheduledDraw = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', onFlashlightKey);
      camera.remove(flSpot);
      camera.remove(flTarget);
      camera.remove(flFill);
      flSpot.dispose();
      flFill.dispose();
      cleanupMods();
      events.clear();
      controller.dispose();
      enemyMesh.dispose();
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].mesh.dispose();
      built.dispose();
      shaderPipeline.dispose();
      glowPass.dispose();
      lighting.dispose();
      renderer.dispose();
      applyControllerConstants(prevConstants);
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    },
  };
}
