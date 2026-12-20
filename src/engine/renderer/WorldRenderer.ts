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
import type {
  EnemyAIController,
  EnemyAISnapshot,
  EnemyNoiseOptions,
  SimpleEnemyAIOptions,
} from '../ai/types';
import { buildEnemyMesh, EnemyMeshHandle } from '../scene/enemyMesh';
import { ScenePropDescriptor } from '../scene/propRegistry';
import { buildMovementTestScene } from '../scene/SceneBuilder';
import { ControllerState } from '../types';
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

export interface AiHudState {
  enabled: boolean;
  state: EnemyAIState;
  canAttack: boolean;
  ghostMode: boolean;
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
    snapshot?: EnemyAISnapshot,
  ) => {
    if (
      enabled === prevAiEnabled &&
      state === prevAiState &&
      canAttack === prevAiCanAttack &&
      ghostMode === prevGhostMode
    ) {
      return;
    }
    const oldState = prevAiState;
    const oldCanAttack = prevAiCanAttack;
    prevAiEnabled = enabled;
    prevAiState = state;
    prevAiCanAttack = canAttack;
    prevGhostMode = ghostMode;
    options.onAiChange?.({
      enabled,
      state,
      canAttack,
      ghostMode,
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

    controller.setChased(anyChasing);
    emitAiChange(
      aiSnapshot.enabled,
      highestState,
      anyCanAttack,
      aiSnapshot.ghostMode,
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
        buildCurrentSnapshot(),
      );
    },
    isAiEnabled: () => enemyAI.isEnabled(),
    toggleAi: () => {
      const next = enemyAI.toggle();
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].ai.setEnabled(next);
      if (!next) controller.setChased(false);
      emitAiChange(next, enemyAI.getState(), false, enemyAI.isGhostMode(), buildCurrentSnapshot());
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
        buildCurrentSnapshot(),
      );
    },
    isGhostMode: () => enemyAI.isGhostMode(),
    toggleGhostMode: () => {
      const next = enemyAI.toggleGhostMode();
      for (let i = 0; i < extraEntries.length; i++) extraEntries[i].ai.setGhostMode(next);
      if (next) controller.setChased(false);
      emitAiChange(enemyAI.isEnabled(), enemyAI.getState(), false, next, buildCurrentSnapshot());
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
