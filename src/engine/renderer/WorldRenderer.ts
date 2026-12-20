import * as THREE from 'three';
import {
  applyControllerConstants,
  CONTROLLER_CONSTANTS,
} from '../controller/constants';
import type { DropImpactEvent } from '../controller/pickupDrop';
import { StealthController } from '../controller/StealthController';
import { createDefaultControllerState } from '../controller/state';
import { ModConfigOverrides, ResolvedWorldConfig } from '../modding/config';
import { createModEventBus, ModEventBus } from '../modding/events';
import {
  buildEnemyMeshForBlueprint,
  createEnemyAIFromBlueprint,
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
import { ScenePropDescriptor } from '../scene/propRegistry';
import { buildMovementTestScene } from '../scene/SceneBuilder';
import { ColliderBox, ControllerState } from '../types';
import { detectSoftwareGl, scheduleAfterDraw } from './glUtils';
import { setupSceneLighting, setupViewModelLighting } from './lighting';
import { createPickupGlowPass } from './pickupGlowPass';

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

export interface WorldEngineOptions {
  mods?: readonly GameMod[];
  config?: ModConfigOverrides;
  sceneLayout?: readonly ScenePropDescriptor[];
  includeArena?: boolean;
  extendScene?: (ctx: ModSceneContext) => void;
  includeRegisteredMods?: boolean;
  aiEnabled?: boolean;
  ghostMode?: boolean;
  onAiChange?: (ai: AiHudState) => void;
}

export interface WorldEngineHandle {
  controller: StealthController;
  enemyAI: EnemyAIController;
  enemyMesh: EnemyMeshHandle;
  extraAIs: readonly EnemyAIController[];
  events: ModEventBus;
  services: Map<string, unknown>;
  config: ResolvedWorldConfig;
  getContext: () => ModRuntimeContext;
  emitNoise: (x: number, z: number, options?: EnemyNoiseOptions) => boolean;
  setAiEnabled: (enabled: boolean) => void;
  isAiEnabled: () => boolean;
  toggleAi: () => boolean;
  setGhostMode: (ghost: boolean) => void;
  isGhostMode: () => boolean;
  toggleGhostMode: () => boolean;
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
  scene.background = new THREE.Color(config.lighting.backgroundColor);
  scene.fog = new THREE.FogExp2(config.lighting.fogColor, config.lighting.fogDensity);

  const lighting = setupSceneLighting(scene, renderer, isSoftwareGl, config.lighting);
  const glowPass = createPickupGlowPass();

  const camera = new THREE.PerspectiveCamera(
    CONTROLLER_CONSTANTS.FOV,
    lastW / lastH,
    rendererCfg.cameraNear,
    rendererCfg.cameraFar,
  );
  scene.add(camera);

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
  for (let i = 0; i < composed.extraAIs.length; i++) {
    const bp = composed.extraAIs[i];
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
  let caughtPullStartY = 1.4;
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
    { x: number; z: number; yaw: number; arrived: boolean; witnessed: boolean }
  >();
  const hideFakeCheckCooldown = new Map<EnemyAIController, number>();
  const hideLeavePose = new Map<
    EnemyAIController,
    { x: number; z: number; yaw: number; timer: number }
  >();
  const hidePathNudge = new Map<EnemyAIController, number>();
  let hideDreadFovActive = false;
  let caughtProneTargetX = 0;
  let caughtProneTargetZ = 0;
  let prevHardLanding = false;
  let lastAiSnapshot: EnemyAISnapshot | null = null;
  const lastExtraSnapshots: Array<EnemyAISnapshot | null> = extraEntries.map(() => null);
  const extraAIList: readonly EnemyAIController[] = extraEntries.map((e) => e.ai);
  const extraMeshList: readonly EnemyMeshHandle[] = extraEntries.map((e) => e.mesh);
  const allAIList: readonly EnemyAIController[] = [enemyAI, ...extraAIList];
  const impactBuffer: DropImpactEvent[] = [];
  const frameProjScreenMat = new THREE.Matrix4();
  const frameFrustum = new THREE.Frustum();
  const fovCullSphere = new THREE.Sphere();
  const engineHooks = composed.engineHooks;

  const modContext = controller.getModContext();
  const emitNoise = (x: number, z: number, noiseOpts?: EnemyNoiseOptions): boolean => {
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
    const aspect = w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    viewModelCamera.aspect = aspect;
    viewModelCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', handleResize);

  let lastTime = performance.now();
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
      const t = caughtTimer;

      const variant = caughtVariant;
      const fallStartT =
        variant === 'underbed'
          ? 0.52
          : variant === 'overhead'
            ? 0.45
            : variant === 'uppercut'
              ? 0.42
              : variant === 'rush'
                ? 0.87
                : 0.41;
      const downStartT =
        variant === 'underbed'
          ? 1.68
          : variant === 'overhead'
            ? 1.66
            : variant === 'uppercut'
              ? 1.72
              : variant === 'rush'
                ? 2.18
                : 1.64;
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
      const adx = caughtAttackerStartX - caughtStartCamX;
      const adz = caughtAttackerStartZ - caughtStartCamZ;
      const aDist = Math.hypot(adx, adz) || 1;
      const dirX = adx / aDist;
      const dirZ = adz / aDist;

      // 1) Variant-specific attacker lunge, tilt, and weapon swing (or prone belly-peek under bed)
      if (caughtAttackerMesh) {
        const root = caughtAttackerMesh.root;
        root.rotation.order = 'YXZ';
        if (variant === 'underbed') {
          const dropU = Math.min(1, t / 0.34);
          const dropEase = dropU * dropU * (3 - 2 * dropU);
          const baseX = THREE.MathUtils.lerp(caughtAttackerStartX, caughtProneTargetX, dropEase);
          const baseZ = THREE.MathUtils.lerp(caughtAttackerStartZ, caughtProneTargetZ, dropEase);
          const pdx = baseX - caughtStartCamX;
          const pdz = baseZ - caughtStartCamZ;
          const pDist = Math.hypot(pdx, pdz) || 1;
          const pDirX = pdx / pDist;
          const pDirZ = pdz / pDist;
          let lunge = 0;
          if (t >= 0.52) {
            const lt = Math.min(1, (t - 0.52) / 0.22);
            const lEase = Math.sin(lt * Math.PI * 0.5);
            lunge = Math.max(0, pDist - 0.62) * lEase;
          }
          const twitch = t >= 0.34 && t < 0.52 ? Math.sin(t * 42) * 0.015 : 0;
          caughtAttackerX = baseX - pDirX * lunge;
          caughtAttackerZ = baseZ - pDirZ * lunge;
          root.position.set(caughtAttackerX, caughtAttackerY, caughtAttackerZ);
          root.rotation.set(0, caughtAttackerYaw + twitch, twitch * 0.5);
          caughtAttackerMesh.setPronePeek?.(dropEase);
          caughtAttackerMesh.setFovVisible(false);
        } else {
          let lunge = 0;
          let tiltX = 0;
          let twistZ = 0;
          let liftY = 0;
          if (variant === 'overhead') {
            if (t < 0.30) {
              const u = t / 0.30;
              const ease = u * u;
              tiltX = -0.22 * ease;
              liftY = 0.08 * ease;
              lunge = -0.06 * ease;
            } else if (t < 0.44) {
              const u = (t - 0.30) / 0.14;
              const punch = Math.sin(u * Math.PI * 0.5);
              tiltX = -0.22 + 0.58 * punch;
              liftY = 0.08 - 0.12 * punch;
              lunge = -0.06 + 0.30 * punch;
            } else {
              const u = Math.min(1, (t - 0.44) / 0.72);
              const settle = 1 - Math.pow(1 - u, 3);
              tiltX = 0.36 * (1 - settle) + 0.14 * settle;
              liftY = -0.04 * (1 - settle);
              lunge = 0.24 * (1 - settle * 0.35);
            }
          } else if (variant === 'uppercut') {
            if (t < 0.24) {
              const u = t / 0.24;
              const ease = u * u;
              tiltX = 0.20 * ease;
              twistZ = caughtImpactSide * 0.16 * ease;
              liftY = -0.09 * ease;
              lunge = -0.04 * ease;
            } else if (t < 0.40) {
              const u = (t - 0.24) / 0.16;
              const punch = Math.sin(u * Math.PI * 0.5);
              tiltX = 0.20 - 0.38 * punch;
              twistZ = caughtImpactSide * (0.16 - 0.38 * punch);
              liftY = -0.09 + 0.16 * punch;
              lunge = -0.04 + 0.28 * punch;
            } else {
              const u = Math.min(1, (t - 0.40) / 0.70);
              const settle = 1 - Math.pow(1 - u, 3);
              tiltX = -0.18 * (1 - settle) + 0.08 * settle;
              twistZ = caughtImpactSide * -0.22 * (1 - settle);
              liftY = 0.07 * (1 - settle);
              lunge = 0.24 * (1 - settle * 0.42);
            }
          } else if (variant === 'rush') {
            if (t < 0.16) {
              const e = (t / 0.16) ** 2;
              tiltX = -0.10 * e;
              lunge = -0.05 * e;
            } else if (t < 0.30) {
              const p = Math.sin(((t - 0.16) / 0.14) * Math.PI * 0.5);
              tiltX = -0.10 + 0.34 * p;
              lunge = -0.05 + 0.26 * p;
            } else if (t < 0.74) {
              const u = (t - 0.30) / 0.44;
              tiltX = 0.24 - 0.38 * u;
              twistZ = caughtImpactSide * 0.18 * u;
              liftY = 0.05 * u;
              lunge = 0.21 + 0.08 * u;
            } else if (t < 0.89) {
              const p = Math.sin(((t - 0.74) / 0.15) * Math.PI * 0.5);
              tiltX = -0.14 + 0.46 * p;
              twistZ = caughtImpactSide * (0.18 - 0.42 * p);
              liftY = 0.05 - 0.08 * p;
              lunge = 0.29 + 0.10 * p;
            } else {
              const s = 1 - Math.pow(1 - Math.min(1, (t - 0.89) / 0.70), 3);
              tiltX = 0.32 * (1 - s) + 0.10 * s;
              twistZ = caughtImpactSide * -0.24 * (1 - s);
              liftY = -0.03 * (1 - s);
              lunge = 0.39 * (1 - s * 0.35);
            }
          } else {
            if (t < 0.22) {
              const u = t / 0.22;
              const ease = u * u;
              tiltX = -0.14 * ease;
              twistZ = caughtImpactSide * 0.14 * ease;
              liftY = 0.04 * ease;
              lunge = -0.05 * ease;
            } else if (t < 0.38) {
              const u = (t - 0.22) / 0.16;
              const punch = Math.sin(u * Math.PI * 0.5);
              tiltX = -0.14 + 0.44 * punch;
              twistZ = caughtImpactSide * (0.14 - 0.38 * punch);
              liftY = 0.04 - 0.06 * punch;
              lunge = -0.05 + 0.28 * punch;
            } else {
              const u = Math.min(1, (t - 0.38) / 0.65);
              const settle = 1 - Math.pow(1 - u, 3);
              tiltX = 0.30 * (1 - settle) + 0.08 * settle;
              twistZ = caughtImpactSide * -0.24 * (1 - settle);
              liftY = -0.02 * (1 - settle);
              lunge = 0.23 * (1 - settle * 0.45);
            }
          }
          const safeLunge = Math.min(lunge, Math.max(0, aDist - 0.88));
          caughtAttackerX = caughtAttackerStartX - dirX * safeLunge;
          caughtAttackerZ = caughtAttackerStartZ - dirZ * safeLunge;
          root.position.set(caughtAttackerX, caughtAttackerY + liftY, caughtAttackerZ);
          root.rotation.set(tiltX, caughtAttackerYaw, twistZ);
          caughtAttackerMesh.setAttackSwing?.(t, caughtImpactSide, variant);
          caughtAttackerMesh.setFovVisible(false);
        }
      }

      // 2) Variant-specific player camera fall & impact choreography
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
        // Stay low under the bed watching her drop flat onto her belly, stare, then lunge into your face
        const dropU = Math.min(1, t / 0.34);
        const dropEase = dropU * dropU * (3 - 2 * dropU);
        lookTargetY = THREE.MathUtils.lerp(caughtAttackerY + 0.52, caughtAttackerY + 0.30, dropEase);
        if (t < 0.52) {
          // Slight dread recoil backward under the bed as she stares dead into your eyes
          const rec = Math.min(1, t / 0.48) * 0.04;
          camX = caughtStartCamX - dirX * rec;
          camZ = caughtStartCamZ - dirZ * rec;
          camY = caughtStartCamY;
          shakeAmp = t > 0.34 ? 0.008 : 0;
        } else {
          const ft = t - 0.52;
          const dropFrac = Math.min(1, ft / 0.24);
          const settleEase = 1 - Math.pow(1 - dropFrac, 3);
          camY = THREE.MathUtils.lerp(caughtStartCamY, caughtFloorY, settleEase);
          camX = caughtStartCamX - dirX * (0.04 + 0.09 * settleEase);
          camZ = caughtStartCamZ - dirZ * (0.04 + 0.09 * settleEase);
          impactRoll = caughtImpactSide * 0.32 * Math.sin(Math.min(1, ft / 0.26) * Math.PI);
          collapseRoll = caughtImpactSide * 1.04 * (1 - Math.pow(1 - Math.min(1, ft / 0.42), 3));
          floorUpTilt = 0.06 * Math.min(1, ft / 0.32);
          shakeAmp = ft < 0.34 ? (1 - ft / 0.34) * 0.11 : 0;
        }
      } else if (variant === 'overhead') {
        // Skull-crack: steady clear view of overhead windup, brutal downward slam at 0.45s
        if (t < 0.44) {
          camY = caughtStartCamY;
          lookTargetY = caughtAttackerEyeY + 0.08 * Math.min(1, t / 0.28);
        } else {
          const ft = t - 0.44;
          const dropDur = 0.34;
          if (ft < dropDur) {
            const u = ft / dropDur;
            camY = caughtStartCamY - startDrop * (u * u);
            const dropFwd = 0.14 * u;
            camX = caughtStartCamX + dirX * dropFwd * 0.35;
            camZ = caughtStartCamZ + dirZ * dropFwd * 0.35;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 11.5)) * 0.065 * Math.exp(-bt * 6.5);
            camY = caughtFloorY + bounce;
            camX = caughtStartCamX + dirX * 0.05;
            camZ = caughtStartCamZ + dirZ * 0.05;
          }
          lookTargetY = t < 0.78 ? caughtAttackerY + 0.35 : caughtAttackerY + 1.05;
        }
        if (t >= 0.44 && t < 0.74) {
          const p = Math.sin(((t - 0.44) / 0.30) * Math.PI);
          impactPitch = -0.46 * p;
          impactRoll = caughtImpactSide * 0.14 * p;
        }
        collapseRoll =
          t > 0.50
            ? caughtImpactSide * 0.24 * (1 - Math.pow(1 - Math.min(1, (t - 0.50) / 0.42), 3))
            : 0;
        floorUpTilt = t > 0.72 ? 0.18 * Math.min(1, (t - 0.72) / 0.40) : 0;
        const h1 = t >= 0.44 && t < 0.72 ? 1 - (t - 0.44) / 0.28 : 0;
        const h2 = t >= 0.78 && t < 1.04 ? 1 - (t - 0.78) / 0.26 : 0;
        shakeAmp = h1 * 0.12 + h2 * 0.055;
      } else if (variant === 'uppercut') {
        // Chin sweep: steady clear view of low coil, violent upward launch at 0.42s
        if (t < 0.41) {
          camY = caughtStartCamY;
          lookTargetY = caughtAttackerEyeY - 0.08 * Math.min(1, t / 0.28);
        } else {
          const ft = t - 0.41;
          const dropDur = 0.60;
          if (ft < dropDur) {
            const u = ft / dropDur;
            const arc = Math.sin(u * Math.PI) * 0.12;
            const dropFrac = Math.pow(u, 2.3);
            camY = caughtStartCamY + arc - startDrop * dropFrac;
            const back = 0.34 * (1 - Math.pow(1 - u, 2));
            camX = caughtStartCamX - dirX * back;
            camZ = caughtStartCamZ - dirZ * back;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 8.5)) * 0.09 * Math.exp(-bt * 5.2);
            camY = caughtFloorY + bounce;
            camX = caughtStartCamX - dirX * (0.34 + Math.min(1, bt / 0.4) * 0.08);
            camZ = caughtStartCamZ - dirZ * (0.34 + Math.min(1, bt / 0.4) * 0.08);
          }
          lookTargetY = caughtAttackerEyeY + 0.15;
        }
        if (t >= 0.41 && t < 0.79) {
          const p = Math.sin(((t - 0.41) / 0.38) * Math.PI);
          impactPitch = 0.58 * p;
          impactYaw = caughtImpactSide * 0.26 * p;
          impactRoll = -caughtImpactSide * 0.34 * p;
        }
        collapseRoll =
          t > 0.52
            ? -caughtImpactSide * 0.88 * (1 - Math.pow(1 - Math.min(1, (t - 0.52) / 0.60), 3))
            : 0;
        floorUpTilt = t > 0.78 ? 0.42 * Math.min(1, (t - 0.78) / 0.44) : 0;
        const h1 = t >= 0.41 && t < 0.69 ? 1 - (t - 0.41) / 0.28 : 0;
        const h2 = t >= 0.99 && t < 1.23 ? 1 - (t - 0.99) / 0.24 : 0;
        shakeAmp = h1 * 0.10 + h2 * 0.06;
      } else if (variant === 'rush') {
        // Double-hit beatdown: jab at 0.28s drops you to knees, clear wide windup, finishing whack at 0.87s
        if (t < 0.28) {
          camY = caughtStartCamY;
          lookTargetY = caughtAttackerEyeY;
        } else if (t < 0.86) {
          const u = Math.min(1, (t - 0.28) / 0.30);
          const kneel = 1 - Math.pow(1 - u, 3);
          camY = caughtStartCamY - startDrop * 0.48 * kneel;
          const back = 0.20 * kneel;
          camX = caughtStartCamX - dirX * back;
          camZ = caughtStartCamZ - dirZ * back;
          lookTargetY = caughtAttackerEyeY;
        } else {
          const ft = t - 0.86;
          const kneelY = caughtStartCamY - startDrop * 0.48;
          const dropDur = 0.40;
          if (ft < dropDur) {
            const u = ft / dropDur;
            camY = kneelY - (kneelY - caughtFloorY) * (u * u);
            const back = 0.20 + 0.18 * (1 - Math.pow(1 - u, 2));
            camX = caughtStartCamX - dirX * back;
            camZ = caughtStartCamZ - dirZ * back;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 9.5)) * 0.07 * Math.exp(-bt * 5.8);
            camY = caughtFloorY + bounce;
            camX = caughtStartCamX - dirX * (0.38 + Math.min(1, bt / 0.4) * 0.06);
            camZ = caughtStartCamZ - dirZ * (0.38 + Math.min(1, bt / 0.4) * 0.06);
          }
          lookTargetY = t < 1.24 ? caughtAttackerEyeY - 0.1 : caughtAttackerY + 0.92;
        }
        if (t >= 0.28 && t < 0.52) {
          const p = Math.sin(((t - 0.28) / 0.24) * Math.PI);
          impactPitch = -0.22 * p;
          impactRoll = -caughtImpactSide * 0.18 * p;
        } else if (t >= 0.86 && t < 1.18) {
          const p = Math.sin(((t - 0.86) / 0.32) * Math.PI);
          impactYaw = -caughtImpactSide * 0.40 * p;
          impactPitch = -0.18 * p;
          impactRoll = caughtImpactSide * 0.52 * p;
        }
        collapseRoll =
          t > 0.90
            ? caughtImpactSide * 1.24 * (1 - Math.pow(1 - Math.min(1, (t - 0.90) / 0.52), 3))
            : t > 0.34
              ? -caughtImpactSide * 0.12 * Math.min(1, (t - 0.34) / 0.2)
              : 0;
        floorUpTilt = t > 1.24 ? 0.12 * Math.min(1, (t - 1.24) / 0.42) : 0;
        const h1 = t >= 0.28 && t < 0.52 ? 1 - (t - 0.28) / 0.24 : 0;
        const h2 = t >= 0.86 && t < 1.16 ? 1 - (t - 0.86) / 0.30 : 0;
        const h3 = t >= 1.26 && t < 1.50 ? 1 - (t - 1.26) / 0.24 : 0;
        shakeAmp = h1 * 0.07 + h2 * 0.115 + h3 * 0.045;
      } else {
        // Default: iconic Granny forehand sideswing — steady windup watch, crisp crack at 0.41s
        if (t < 0.40) {
          camY = caughtStartCamY;
        } else {
          const ft = Math.max(0, t - 0.40);
          const dropDur = 0.48;
          if (ft < dropDur) {
            const u = ft / dropDur;
            const dropFrac = u * u * (0.35 + 0.65 * u);
            camY = caughtStartCamY - startDrop * dropFrac;
            const stumble = 0.28 * (1 - Math.pow(1 - u, 2));
            camX = caughtStartCamX - dirX * stumble;
            camZ = caughtStartCamZ - dirZ * stumble;
          } else {
            const bt = ft - dropDur;
            const bounce = Math.abs(Math.sin(bt * 9.5)) * 0.075 * Math.exp(-bt * 5.8);
            camY = caughtFloorY + bounce;
            const slide = Math.min(1, bt / 0.45);
            camX = caughtStartCamX - dirX * (0.28 + slide * 0.08);
            camZ = caughtStartCamZ - dirZ * (0.28 + slide * 0.08);
          }
        }
        lookTargetY =
          t < 0.88
            ? caughtAttackerEyeY - 0.08 * Math.min(1, Math.max(0, (t - 0.40) / 0.4))
            : caughtAttackerY + 0.92;
        if (t >= 0.40 && t < 0.72) {
          const u = (t - 0.40) / 0.32;
          const hitPeak = Math.sin(u * Math.PI);
          impactYaw = -caughtImpactSide * 0.38 * hitPeak;
          impactPitch = -0.18 * hitPeak;
          impactRoll = caughtImpactSide * 0.50 * hitPeak;
        }
        collapseRoll =
          t > 0.48
            ? caughtImpactSide * 1.18 * (1 - Math.pow(1 - Math.min(1, (t - 0.48) / 0.56), 3))
            : 0;
        floorUpTilt = t > 0.84 ? 0.10 * Math.min(1, (t - 0.84) / 0.45) : 0;
        const h1 = t >= 0.40 && t < 0.68 ? 1 - (t - 0.40) / 0.28 : 0;
        const h2 = t >= 0.86 && t < 1.10 ? 1 - (t - 0.86) / 0.24 : 0;
        shakeAmp = h1 * 0.10 + h2 * 0.045;
      }

      // Lift player smoothly off the floor during windup if they were dragged out of a locker/cabinet/chest
      if (variant !== 'underbed' && caughtPullStartY < caughtStartCamY - 0.15 && t < 0.24) {
        const yank = Math.min(1, t / 0.20);
        const yEase = 1 - Math.pow(1 - yank, 3);
        camY = THREE.MathUtils.lerp(caughtPullStartY, caughtStartCamY, yEase);
      }
      camera.position.set(camX, camY, camZ);
      const eyeLookBlend = Math.min(1, t / 0.14);
      const lookEase = 1 - Math.pow(1 - eyeLookBlend, 3);
      caughtTargetPos.set(caughtAttackerX, lookTargetY, caughtAttackerZ);
      caughtLookMat.lookAt(camera.position, caughtTargetPos, caughtUp);
      caughtTargetQuat.setFromRotationMatrix(caughtLookMat);
      camera.quaternion.copy(caughtStartQuat).slerp(caughtTargetQuat, lookEase);

      const shakeX = shakeAmp > 0 ? Math.cos(t * 58) * shakeAmp * 0.7 : 0;
      const shakeZ = shakeAmp > 0 ? Math.sin(t * 64) * shakeAmp : 0;
      const dizzyBreath = t > fallStartT + 0.55 ? Math.sin(t * 2.1) * 0.018 : 0;

      caughtEulerOffset.set(
        impactPitch + shakeX + floorUpTilt + dizzyBreath * 0.6,
        impactYaw,
        collapseRoll + impactRoll + shakeZ + dizzyBreath,
      );
      caughtOffsetQuat.setFromEuler(caughtEulerOffset);
      camera.quaternion.multiply(caughtOffsetQuat);

      // Build dread zoom during windup, then snap wide releasing the tension right on impact!
      const targetFov =
        variant === 'underbed'
          ? t < 0.52
            ? Math.max(40, CONTROLLER_CONSTANTS.FOV - 15)
            : t < 0.80
              ? CONTROLLER_CONSTANTS.FOV + 10
              : CONTROLLER_CONSTANTS.FOV + 3
          : t < fallStartT
            ? Math.max(44, CONTROLLER_CONSTANTS.FOV - 10)
            : t < fallStartT + 0.38
              ? CONTROLLER_CONSTANTS.FOV + 14
              : CONTROLLER_CONSTANTS.FOV + 4;
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-cdt * 13));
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
    const playerPose = controller.getPlayerPose();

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

    const aiSnapshot = enemyAI.update(dt, playerPose);
    lastAiSnapshot = aiSnapshot;
    lastAiX = aiSnapshot.x;
    lastAiY = aiSnapshot.y;
    lastAiZ = aiSnapshot.z;
    lastAiGazeYaw = aiSnapshot.gazeYaw;
    engineHooks?.onAiUpdate?.(aiSnapshot, dt, modContext);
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
      aiSnapshot.state === 'chase' &&
      aiSnapshot.canAttack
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
      const exSnap = ex.ai.update(dt, playerPose);
      lastExtraSnapshots[i] = exSnap;
      ex.lastX = exSnap.x;
      ex.lastY = exSnap.y;
      ex.lastZ = exSnap.z;
      ex.lastGazeYaw = exSnap.gazeYaw;
      engineHooks?.onAiUpdate?.(exSnap, dt, modContext);
      if (exSnap.enabled && !exSnap.ghostMode) {
        if (exSnap.state === 'chase') {
          anyChasing = true;
          highestState = 'chase';
          if (exSnap.canAttack && !attackerSnap) {
            attackerSnap = exSnap;
            attackerEyeHeight = exCfg.eyeHeight;
            attackerMeshRef = ex.mesh;
          }
        } else if (exSnap.state === 'search' && highestState !== 'chase') {
          highestState = 'search';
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
      if (!snap.enabled || snap.ghostMode) {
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
        // ALWAYS require true 3D line-of-sight so hiding behind a wall out of sight never triggers pull-out
        const witnessed =
          canSenseAngle &&
          hasLineOfSight3D(
            snap.x,
            snap.y + eyeH,
            snap.z,
            camera.position.x,
            camera.position.y,
            camera.position.z,
            built.colliders,
            attackLosScratch,
          );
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
    if (playerPose.isHidden && !attackerSnap) {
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
          const dx = snap.x - leaving.x;
          const dz = snap.z - leaving.z;
          const rem = Math.hypot(dx, dz);
          const clearLow = hasLineOfSight3D(
            leaving.x,
            snap.y + 0.35,
            leaving.z,
            snap.x,
            snap.y + 0.35,
            snap.z,
            built.colliders,
            attackLosScratch,
          );
          const clearMid = hasLineOfSight3D(
            leaving.x,
            snap.y + 1.0,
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
            const move = Math.min(rem, 1.45 * stepDt);
            leaving.x += (dx / rem) * move;
            leaving.z += (dz / rem) * move;
            const awayYaw = Math.atan2(dx, dz);
            let dyaw = awayYaw - leaving.yaw;
            while (dyaw > Math.PI) dyaw -= Math.PI * 2;
            while (dyaw < -Math.PI) dyaw += Math.PI * 2;
            leaving.yaw += Math.abs(dyaw) <= 3.6 * stepDt ? dyaw : Math.sign(dyaw) * 3.6 * stepDt;
            const walkBob = Math.abs(Math.sin(leaving.timer * 7.2)) * 0.022;
            mesh.setPose(
              leaving.x,
              snap.y + walkBob,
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
            mesh.root.rotation.x = 0;
            mesh.root.rotation.z = 0;
            mesh.setFovVisible(true);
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
        if (!existing) {
          // Verify she is genuinely on the FRONT side with clear low & mid LOS so she NEVER clips
          // straight through a locker, cabinet, chest, bed, or wall to reach the standing spot.
          const frontDot = (snap.x - spot.standX) * spot.outX + (snap.z - spot.standZ) * spot.outZ;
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
          if (frontDot < -0.18 || !clearLow || !clearMid || distToStand > HIDE_ENGAGE_RANGE) {
            // Guide her real A* pathfinding around corners/furniture toward the front standing spot
            if (distToStand <= 4.5 && (hidePathNudge.get(ai) ?? 0) <= 0) {
              hidePathNudge.set(ai, 1.35);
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
        };
        if (!existing) {
          hideStandPose.set(ai, pose);
        }

        // Deliberate creeping walk directly onto the front standing spot (facing walk direction, then turning in)
        const toX = spot.standX - pose.x;
        const toZ = spot.standZ - pose.z;
        const rem = Math.hypot(toX, toZ);
        let walkBob = 0;
        if (rem > 0.06) {
          const move = Math.min(rem, 1.55 * stepDt);
          pose.x += (toX / rem) * move;
          pose.z += (toZ / rem) * move;
          pose.arrived = false;
          walkBob = Math.abs(Math.sin(performance.now() * 0.0082)) * 0.024;
        } else {
          pose.x = spot.standX;
          pose.z = spot.standZ;
          pose.arrived = true;
        }

        const targetYaw =
          !pose.arrived && rem > 0.24
            ? Math.atan2(toX, toZ)
            : Math.atan2(spot.faceX - pose.x, spot.faceZ - pose.z);
        let dyaw = targetYaw - pose.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        const maxTurn = (pose.arrived ? 3.2 : 5.2) * stepDt;
        pose.yaw += Math.abs(dyaw) <= maxTurn ? dyaw : Math.sign(dyaw) * maxTurn;

        const waitElapsed = hideWaitTimer.get(ai) ?? 0;
        const targetDelayForPose = hideWaitTarget.get(ai) ?? 3.5;
        const progress = pose.arrived ? Math.min(1, waitElapsed / Math.max(1, targetDelayForPose)) : 0;

        // Upright anxious Granny-style stare: stays cleanly outside the hiding spot with subtle twitching
        let headSnapYaw = 0;
        let headCockRoll = 0;
        let shockPulse = 0;
        if (pose.arrived) {
          if (waitElapsed > 0.65 && waitElapsed < 1.35) {
            const u = Math.min(1, (waitElapsed - 0.65) / 0.14);
            headSnapYaw = -0.28 * u;
            headCockRoll = 0.042 * u;
          } else if (waitElapsed >= 1.35 && waitElapsed < 1.95) {
            // Sudden freeze dead straight at you
            headSnapYaw = 0;
            headCockRoll = -0.025;
            shockPulse = 0.48;
          } else if (waitElapsed >= 1.95 && waitElapsed < 2.75) {
            const u = Math.min(1, (waitElapsed - 1.95) / 0.12);
            headSnapYaw = 0.30 * u;
            headCockRoll = -0.045 * u;
          } else if (waitElapsed >= 2.75) {
            // Tight nervous twitch stare right before deciding to strike or leave
            headSnapYaw = Math.sin(waitElapsed * 28) * 0.032;
            headCockRoll = 0.032;
            shockPulse = 0.78;
          }
          if (progress > activeStandAnxiety) {
            activeStandAnxiety = progress;
            activeStandTime = waitElapsed;
          }
        }

        const breathY = pose.arrived ? Math.sin(waitElapsed * 2.7) * 0.014 : 0;
        const tremor = pose.arrived ? Math.sin(waitElapsed * 33) * (0.003 + 0.005 * progress) : 0;

        mesh.setPose(
          pose.x + tremor,
          spot.floorY + walkBob + breathY,
          pose.z + tremor * 0.6,
          pose.yaw,
          'search',
          headSnapYaw,
          spot.kind === 'bed' ? 0.24 + 0.06 * progress : 0.04 + 0.04 * progress,
          0,
          1.0,
          1.0,
          shockPulse,
          0.45 + 0.30 * progress,
          0,
          pose.arrived && progress > 0.40,
        );
        mesh.root.rotation.order = 'YXZ';
        mesh.root.rotation.x = 0;
        mesh.root.rotation.z = headCockRoll + tremor * 0.6;
        mesh.setFovVisible(false);

        // Only start the suspense countdown ONCE she has arrived squarely in front of the spot
        if (!pose.arrived) {
          return null;
        }
        let targetDelay = hideWaitTarget.get(ai);
        if (targetDelay === undefined) {
          targetDelay = 2.4 + Math.random() * 2.2;
          hideWaitTarget.set(ai, targetDelay);
          hideWaitTimer.set(ai, 0);
        }
        const nextWait = waitElapsed + stepDt;
        hideWaitTimer.set(ai, nextWait);
        if (nextWait >= targetDelay) {
          if (pose.witnessed) {
            mesh.root.rotation.x = 0;
            mesh.root.rotation.z = 0;
            return { snap, standX: pose.x, standZ: pose.z, spot };
          }
          // She didn't see you hide: pause ended, turn around and just leave!
          mesh.root.rotation.x = 0;
          mesh.root.rotation.z = 0;
          hideLeavePose.set(ai, { x: pose.x, z: pose.z, yaw: pose.yaw, timer: 0 });
          hideStandPose.delete(ai);
          hideWaitTimer.delete(ai);
          hideWaitTarget.delete(ai);
          hideFakeCheckCooldown.set(ai, 12.0);
          mesh.setFovVisible(true);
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
        if (spot.kind === 'bed') {
          // Under-bed Granny jumpscare: keep the player low under the bed while she lays down to peek!
          sawHideMemory.clear();
          hideWaitTimer.clear();
          hideWaitTarget.clear();
          hideStandPose.clear();
          caughtProneTargetX = spot.standX;
          caughtProneTargetZ = spot.standZ;

          isCaught = true;
          caughtTimer = 0;
          caughtStartCamX = camera.position.x;
          caughtPullStartY = camera.position.y;
          caughtStartCamY = spot.floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
          caughtStartCamZ = camera.position.z;
          caughtFloorY = spot.floorY + 0.11;
          caughtAttackerStartX = standX;
          caughtAttackerStartZ = standZ;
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
        } else if (controller.forcePullOutOfHiding(standX, standZ)) {
          sawHideMemory.clear();
          hideWaitTimer.clear();
          hideWaitTarget.clear();
          hideStandPose.clear();
          const pulledPose = controller.getPlayerPose();
          const doorCamX = pulledPose.posX - spot.outX * 0.42;
          const doorCamZ = pulledPose.posZ - spot.outZ * 0.42;
          const attackerBackX = pulledPose.posX + spot.outX * 0.44;
          const attackerBackZ = pulledPose.posZ + spot.outZ * 0.44;
          isCaught = true;
          caughtTimer = 0;
          caughtStartCamX = doorCamX;
          caughtPullStartY = camera.position.y;
          caughtStartCamY = Math.max(
            camera.position.y,
            pulledPose.feetY + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT,
          );
          caughtStartCamZ = doorCamZ;
          caughtFloorY = pulledPose.feetY + 0.14;
          caughtAttackerStartX = attackerBackX;
          caughtAttackerStartZ = attackerBackZ;
          caughtAttackerX = attackerBackX;
          caughtAttackerY = puller.y;
          caughtAttackerEyeY = puller.y + pullerEye;
          caughtAttackerZ = attackerBackZ;
          caughtAttackerYaw = Math.atan2(doorCamX - attackerBackX, doorCamZ - attackerBackZ);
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

    if (
      !isCaught &&
      attackerSnap &&
      !playerPose.isHidden &&
      hasLineOfSight3D(
        attackerSnap.x,
        attackerSnap.y + attackerEyeHeight * 0.82,
        attackerSnap.z,
        camera.position.x,
        camera.position.y - 0.1,
        camera.position.z,
        built.colliders,
        attackLosScratch,
      )
    ) {
      isCaught = true;
      caughtTimer = 0;
      caughtStartCamX = camera.position.x;
      caughtStartCamY = camera.position.y;
      caughtPullStartY = camera.position.y;
      caughtStartCamZ = camera.position.z;
      caughtFloorY = playerPose.feetY + 0.14;
      caughtAttackerStartX = attackerSnap.x;
      caughtAttackerStartZ = attackerSnap.z;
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
    renderer.clear();
    if (rendererCfg.pickupGlowEnabled && built.pickups.length > 0) {
      glowPass.hideProxySprites(built.pickups);
      renderer.render(scene, camera);
      glowPass.restoreProxySprites();
      glowPass.render(renderer, scene, camera, built.pickups, sceneDynamic, frameFrustum);
    } else {
      renderer.render(scene, camera);
    }
    if (controller.isViewModelVisible()) {
      viewModelCamera.quaternion.copy(camera.quaternion);
      viewModelCamera.updateMatrixWorld();
      renderer.clearDepth();
      renderer.render(viewModelScene, viewModelCamera);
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

    if (isSoftwareGl) {
      cancelScheduledDraw = scheduleAfterDraw(renderer, isDisposed, setTimer, tick);
    } else {
      cancelScheduledDraw = null;
      frameId = requestAnimationFrame(tick);
    }
  };

  frameId = requestAnimationFrame(tick);

  return {
    controller,
    enemyAI,
    enemyMesh,
    extraAIs: extraAIList,
    events,
    services,
    config,
    getContext: () => modContext,
    emitNoise,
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
    dispose: () => {
      disposed = true;
      cancelScheduledDraw?.();
      cancelScheduledDraw = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      cleanupMods();
      events.clear();
      controller.dispose();
      enemyMesh.dispose();
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].mesh.dispose();
      built.dispose();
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
