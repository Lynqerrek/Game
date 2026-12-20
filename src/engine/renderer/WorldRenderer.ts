import * as THREE from 'three';
import {
  applyControllerConstants,
  CONTROLLER_CONSTANTS,
} from '../controller/constants';
import type { DropImpactEvent } from '../controller/pickupDrop';
import { StealthController } from '../controller/StealthController';
import { createDefaultControllerState } from '../controller/state';
import { ModConfigOverrides, ResolvedWorldConfig } from '../modding/config';
import { composeMods, GameMod, ModRuntimeContext, ModSceneContext } from '../modding/registry';
import { EnemyAIState, SimpleEnemyAI } from '../ai/SimpleEnemyAI';
import { computeItemImpactNoise } from '../ai/sound';
import { buildEnemyMesh } from '../scene/enemyMesh';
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
  config: ResolvedWorldConfig;
  getContext: () => ModRuntimeContext;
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
  const { config } = composed;
  const prevConstants = { ...CONTROLLER_CONSTANTS };
  applyControllerConstants(config.constants);

  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    stencil: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = config.lighting.toneMappingExposure;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = !isSoftwareGl;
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
    0.08,
    120,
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
    layout: options.sceneLayout,
    includeArena: options.includeArena,
    extendScene:
      composed.extendScene || options.extendScene
        ? (ctx) => {
            composed.extendScene?.(ctx);
            options.extendScene?.(ctx);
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
  const enemyMesh = buildEnemyMesh(scene, {
    fovHalfAngleRad: 1.08,
    sightRange: 12.2,
  });
  const enemyAI = new SimpleEnemyAI(built.colliders, {
    enabled: options.aiEnabled ?? true,
    ghostMode: options.ghostMode ?? false,
    doors: built.doors,
    mesh: enemyMesh,
  });
  let prevAiEnabled = enemyAI.isEnabled();
  let prevAiState: EnemyAIState = enemyAI.getState();
  let prevAiCanAttack = false;
  let prevGhostMode = enemyAI.isGhostMode();
  let prevHardLanding = false;
  const impactBuffer: DropImpactEvent[] = [];
  const frameProjScreenMat = new THREE.Matrix4();
  const frameFrustum = new THREE.Frustum();
  const fovCullSphere = new THREE.Sphere();
  const FOV_HALF_ANGLE = 1.08;
  const FOV_SIGHT_RANGE = 12.2;
  const FOV_SPHERE_OFFSET = FOV_SIGHT_RANGE * Math.cos(FOV_HALF_ANGLE);
  const FOV_SPHERE_RADIUS = FOV_SIGHT_RANGE * Math.sin(FOV_HALF_ANGLE) + 1.5;
  let lastAiX = enemyAI.getPosition().x;
  let lastAiY = enemyAI.getPosition().y;
  let lastAiZ = enemyAI.getPosition().z;
  let lastAiGazeYaw = enemyAI.getPosition().yaw;
  const emitAiChange = (
    enabled: boolean,
    state: EnemyAIState,
    canAttack: boolean,
    ghostMode: boolean,
  ) => {
    if (
      enabled === prevAiEnabled &&
      state === prevAiState &&
      canAttack === prevAiCanAttack &&
      ghostMode === prevGhostMode
    ) {
      return;
    }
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
  };
  options.onAiChange?.({
    enabled: prevAiEnabled,
    state: prevAiState,
    canAttack: prevAiCanAttack,
    ghostMode: prevGhostMode,
  });

  const modContext = controller.getModContext();
  const cleanupMods = composed.initAll(modContext);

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
        const noise = computeItemImpactNoise(ev.speed, ev.kind);
        enemyAI.alertToNoise(ev.x, ev.z, {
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
      enemyAI.alertToNoise(playerPose.posX, playerPose.posZ, {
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

    // Conservative sphere enclosing the entire 12.2m FOV cone (+1.5m motion/turn padding)
    fovCullSphere.center.set(
      lastAiX + Math.sin(lastAiGazeYaw) * FOV_SPHERE_OFFSET,
      lastAiY + 0.025,
      lastAiZ + Math.cos(lastAiGazeYaw) * FOV_SPHERE_OFFSET,
    );
    fovCullSphere.radius = FOV_SPHERE_RADIUS;
    enemyAI.setFovCulled(!frameFrustum.intersectsSphere(fovCullSphere));

    const aiSnapshot = enemyAI.update(dt, playerPose);
    lastAiX = aiSnapshot.x;
    lastAiY = aiSnapshot.y;
    lastAiZ = aiSnapshot.z;
    lastAiGazeYaw = aiSnapshot.gazeYaw;
    controller.setChased(
      aiSnapshot.enabled && !aiSnapshot.ghostMode && aiSnapshot.state === 'chase',
    );
    controller.resolveExternalCircleCollider(
      aiSnapshot.x,
      aiSnapshot.y,
      aiSnapshot.z,
      enemyAI.getRadius(),
      enemyAI.getHeight(),
    );
    emitAiChange(
      aiSnapshot.enabled,
      aiSnapshot.state,
      aiSnapshot.canAttack,
      aiSnapshot.ghostMode,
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
    if (!isSoftwareGl && sceneDynamic) {
      renderer.shadowMap.needsUpdate = true;
    }
    prevRecoveryCount = recoveryCount;

    renderer.clear();
    if (built.pickups.length > 0) {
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

    if (hasStateChanged(state, prevState)) {
      Object.assign(prevState, state);
      composed.hooks?.onStateChange?.(state, modContext);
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
    config,
    getContext: () => modContext,
    setAiEnabled: (enabled: boolean) => {
      enemyAI.setEnabled(enabled);
      if (!enabled) controller.setChased(false);
      emitAiChange(enemyAI.isEnabled(), enemyAI.getState(), false, enemyAI.isGhostMode());
    },
    isAiEnabled: () => enemyAI.isEnabled(),
    toggleAi: () => {
      const next = enemyAI.toggle();
      if (!next) controller.setChased(false);
      emitAiChange(next, enemyAI.getState(), false, enemyAI.isGhostMode());
      return next;
    },
    setGhostMode: (ghost: boolean) => {
      enemyAI.setGhostMode(ghost);
      if (ghost) controller.setChased(false);
      emitAiChange(enemyAI.isEnabled(), enemyAI.getState(), false, enemyAI.isGhostMode());
    },
    isGhostMode: () => enemyAI.isGhostMode(),
    toggleGhostMode: () => {
      const next = enemyAI.toggleGhostMode();
      if (next) controller.setChased(false);
      emitAiChange(enemyAI.isEnabled(), enemyAI.getState(), false, next);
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
      controller.dispose();
      enemyMesh.dispose();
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
