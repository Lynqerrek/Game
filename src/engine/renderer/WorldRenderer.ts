import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from '../controller/constants';
import type { DropImpactEvent } from '../controller/pickupDrop';
import { StealthController } from '../controller/StealthController';
import { createDefaultControllerState } from '../controller/state';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_RENDERER_CONFIG,
} from '../config';
import { EnemyAIState, SimpleEnemyAI } from '../ai/SimpleEnemyAI';
import { DEFAULT_OWL_PERCHES, OwlController } from '../ai/OwlController';
import { computeItemImpactNoise } from '../ai/sound';
import { hasLineOfSight3D } from '../ai/vision';
import type {
  EnemyAIController,
  EnemyAISnapshot,
  EnemyNoiseOptions,
  SimpleEnemyAIOptions,
} from '../ai/types';
import { BearTrapManager } from '../scene/bearTrapMesh';
import { updateCreakSpots } from '../scene/creakSpots';
import { buildEnemyMesh, EnemyMeshHandle } from '../scene/enemyMesh';
import { buildOwlMesh, OwlMeshHandle } from '../scene/owlMesh';
import { createRisingBlackFog, RisingBlackFogHandle } from '../scene/risingBlackFog';
import { buildMovementTestScene } from '../scene/SceneBuilder';
import { createWorldSmokeSystem } from '../scene/worldSmoke';
import { ColliderBox, ControllerState } from '../types';
import {
  type CaughtPhase,
  CaughtSequenceController,
  type CaughtVariant,
} from './caughtSequence';
import { detectSoftwareGl, scheduleAfterDraw } from './glUtils';
import { HideCheckController } from './hideCheckController';
import { createHighModeController, type GameMode } from './highMode';
import { applySceneFog, setupSceneLighting, setupViewModelLighting } from './lighting';
import { PepperSprayFx } from './pepperSprayFx';
import { createPickupGlowPass } from './pickupGlowPass';
import { ShotgunFx } from './shotgunFx';

export type { CaughtPhase, CaughtVariant } from './caughtSequence';
export type { GameMode } from './highMode';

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
  'heldItemKind',
  'heldItemUses',
  'heldItemMaxUses',
  'heldItemLabel',
  'canDoorOpen',
  'canDoorClose',
  'isDoorAnimating',
  'isSquinting',
  'isUsingGamepad',
  'isTrapped',
  'canRemoveTrap',
  'trapEscapeProgress',
  'trapAutoReleaseRemainingSec',
  'trapAutoReleaseProgress',
];

export interface AiHudState {
  enabled: boolean;
  state: EnemyAIState;
  canAttack: boolean;
  ghostMode: boolean;
  caught: boolean;
  caughtPhase: CaughtPhase;
  caughtVariant: CaughtVariant;
  escalationLevel: number;
  escalationTier: string;
  escalationDelta: -1 | 0 | 1;
  escalationQuietProgress: number;
  escalationQuietRemainingSec: number;
  escalationCooling: boolean;
  isStunned?: boolean;
  isBlinded?: boolean;
  stunRemainingSec?: number;
  blindRemainingSec?: number;
  isCursedRaged?: boolean;
  owlShotTrack?: boolean;
  aimingAtEnemy?: boolean;
}

export interface WorldEngineOptions {
  aiEnabled?: boolean;
  ghostMode?: boolean;
  gameMode?: GameMode;
  onAiChange?: (ai: AiHudState) => void;
  onGameModeChange?: (mode: GameMode) => void;
  onHighToast?: (text: string, priority?: 'ambient' | 'event') => void;
}

export interface WorldEngineHandle {
  controller: StealthController;
  enemyAI: EnemyAIController;
  enemyMesh: EnemyMeshHandle;
  owl: OwlController;
  owlMesh: OwlMeshHandle;
  risingFog: RisingBlackFogHandle;
  emitNoise: (x: number, z: number, options?: EnemyNoiseOptions) => boolean;
  setAiEnabled: (enabled: boolean) => void;
  isAiEnabled: () => boolean;
  toggleAi: () => boolean;
  setGhostMode: (ghost: boolean) => void;
  isGhostMode: () => boolean;
  toggleGhostMode: () => boolean;
  setGameMode: (mode: GameMode) => void;
  getGameMode: () => GameMode;
  toggleGameMode: () => GameMode;
  dispose: () => void;
}

export function createWorldEngine(
  container: HTMLElement,
  onStateChange: (state: ControllerState) => void,
  options: WorldEngineOptions = {},
): WorldEngineHandle {
  const isSoftwareGl = detectSoftwareGl();
  const rendererCfg = DEFAULT_RENDERER_CONFIG;
  const lightingCfg = DEFAULT_LIGHTING_CONFIG;

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && rendererCfg.antialias,
    powerPreference: 'high-performance',
    stencil: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = lightingCfg.toneMappingExposure;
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
  applySceneFog(scene, lightingCfg);

  const lighting = setupSceneLighting(scene, renderer, isSoftwareGl, lightingCfg);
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
  setupViewModelLighting(viewModelScene, lighting.envTex, lightingCfg);
  const viewModelCamera = new THREE.PerspectiveCamera(
    CONTROLLER_CONSTANTS.VIEWMODEL_FOV,
    lastW / lastH,
    0.02,
    5,
  );
  viewModelScene.add(viewModelCamera);

  const built = buildMovementTestScene(scene, renderer);
  const trapManager = new BearTrapManager(scene);
  const sprayFx = new PepperSprayFx(scene);
  const shotgunFx = new ShotgunFx(scene);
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
  );
  const aiCfg = DEFAULT_AI_CONFIG;
  const enemyMesh = buildEnemyMesh(scene, {
    fovHalfAngleRad: aiCfg.fovHalfAngleRad,
    sightRange: aiCfg.sightRangeStand,
  });
  enemyMesh.setFovVisible(aiCfg.showFovCone);
  const owlMesh = buildOwlMesh(scene);
  const owl = new OwlController(DEFAULT_OWL_PERCHES, built.colliders);
  const risingFog = createRisingBlackFog(scene, lightingCfg);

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
  const enemyAI = new SimpleEnemyAI(built.colliders, aiOptions);

  const caughtSeq = new CaughtSequenceController();
  const hideCheck = new HideCheckController();
  const worldSmoke = createWorldSmokeSystem(scene);
  const enemyEyeWorldScratch = new THREE.Vector3();
  enemyMesh.setSmokeSystem?.(worldSmoke);
  const highMode = createHighModeController(
    container,
    scene,
    viewModelScene,
    viewModelCamera,
    canvas,
    worldSmoke,
    (cfg) => lighting.applyLighting(cfg),
    (text) => showHighPrompt(text, 'ambient'),
    options.gameMode ?? 'normal',
  );

  let prevAiEnabled = enemyAI.isEnabled();
  let prevAiState: EnemyAIState = enemyAI.getState();
  let prevAiCanAttack = false;
  let prevGhostMode = enemyAI.isGhostMode();
  let prevCaught = false;
  let prevCaughtPhase: CaughtPhase = 'none';
  let prevEscalationLevel = 0;
  let prevEscalationTier = 'calm';
  let prevEscalationDelta: -1 | 0 | 1 = 0;
  let prevEscalationQuietProgress = 1;
  let prevEscalationQuietRemainingSec = 0;
  let prevEscalationCooling = false;
  let prevIsStunned = false;
  let prevIsBlinded = false;
  let prevStunCeil = 0;
  let prevBlindCeil = 0;
  let prevIsCursedRaged = false;
  let owlShotTrack = false;
  let prevOwlShotTrack = false;
  let prevAimingAtEnemy = false;
  let sprayCooldownTimer = 0;
  let sprayStreamTimer = 0;
  let sprayNoiseTimer = 0;
  let shotgunCooldownTimer = 0;
  let shotgunCameraKick = 0;
  let stunAnimClock = 0;
  let rawLastEscLevel = 0;
  let escTrendHoldTimer = 0;
  let hideDreadFovActive = false;
  let hideDreadFov = CONTROLLER_CONSTANTS.FOV;
  let hideDreadLookActive = false;
  const hideDreadQuat = new THREE.Quaternion();
  const hideDreadTargetQuat = new THREE.Quaternion();
  const hideDreadLookMat = new THREE.Matrix4();
  const hideDreadLookTarget = new THREE.Vector3();
  const hideDreadUp = new THREE.Vector3(0, 1, 0);
  let prevHardLanding = false;
  let lastAiSnapshot: EnemyAISnapshot | null = null;

  const attackLosScratch: ColliderBox[] = [];
  const impactBuffer: DropImpactEvent[] = [];
  const frameProjScreenMat = new THREE.Matrix4();
  const frameFrustum = new THREE.Frustum();
  const fovCullSphere = new THREE.Sphere();
  const enemyBodyCullSphere = new THREE.Sphere();
  const lastFrustumViewMat = new Float32Array(16);
  const lastFrustumProjMat = new Float32Array(16);
  let frustumValid = false;

  const emitNoise = (x: number, z: number, noiseOpts?: EnemyNoiseOptions): boolean => {
    owl.notifyNoise(
      x,
      noiseOpts?.y ?? 0.5,
      z,
      noiseOpts?.loudness ?? 0.7,
      noiseOpts?.radius,
    );
    return enemyAI.alertToNoise(x, z, noiseOpts);
  };

  let prevAiX = NaN;
  let prevAiY = NaN;
  let prevAiZ = NaN;
  let prevAiGazeYaw = NaN;
  let lastAiX = enemyAI.getPosition().x;
  let lastAiY = enemyAI.getPosition().y;
  let lastAiZ = enemyAI.getPosition().z;
  let lastAiGazeYaw = enemyAI.getPosition().yaw;
  const playerPoseScratch = controller.getPlayerPose();
  let prevPlayerX = playerPoseScratch.posX;
  let prevPlayerZ = playerPoseScratch.posZ;
  const heldTrapKeys = new Set<string>();
  let isTrapMouseHeld = false;
  let aiShakeClock = 0;
  let aiShakeIntensity = 0;
  let bloodFloatClock = 0;
  let bloodFloatIntensity = 0;
  let bloodFloatHoldTimer = 0;
  let bloodFloatFadeRate = 0.36;
  let chaseDarkIntensity = 0;
  let lastAppliedDarkOpacity = -1;
  const chaseDarkOverlay = document.createElement('div');
  chaseDarkOverlay.className = 'pointer-events-none absolute inset-0';
  chaseDarkOverlay.style.opacity = '0';
  chaseDarkOverlay.style.background =
    'radial-gradient(circle at center, rgba(2, 3, 6, 0.42) 0%, rgba(1, 2, 5, 0.78) 58%, rgba(0, 0, 0, 0.98) 100%)';
  chaseDarkOverlay.style.willChange = 'opacity';
  container.appendChild(chaseDarkOverlay);
  const cursedOverlay = document.createElement('div');
  cursedOverlay.className = 'pointer-events-none absolute inset-0';
  cursedOverlay.style.opacity = '0';
  cursedOverlay.style.background =
    'radial-gradient(circle at center, rgba(120, 12, 18, 0) 44%, rgba(110, 10, 16, 0.34) 82%, rgba(72, 4, 10, 0.62) 100%)';
  cursedOverlay.style.willChange = 'opacity';
  container.appendChild(cursedOverlay);
  let cursedOverlayAlpha = 0;
  let lastAppliedCursedOpacity = -1;
  let cursedPulseClock = 0;
  const sprayForwardVec = new THREE.Vector3();
  const sprayLosScratch: ColliderBox[] = [];

  const PEPPER_SPRAY_RANGE = 1.66;
  const PEPPER_SPRAY_COS_HALF_ANGLE = Math.cos(0.36); // ~20.6° focused cone
  const PEPPER_SPRAY_STUN_SEC = 4.0;
  const PEPPER_SPRAY_BLIND_SEC = 25.0;
  const PEPPER_SPRAY_STREAM_INTERVAL = 0.085;
  const PEPPER_SPRAY_NOISE_INTERVAL = 0.65;

  const trySprayCheck = (isHoldTick: boolean): boolean => {
    if (disposed || caughtSeq.active) return false;
    const held = controller.getHeldItem();
    if (!held || held.kind !== 'pepper_spray') return false;
    const usesLeft = held.usesRemaining ?? 0;
    if (usesLeft <= 0) return false;

    if (!isHoldTick) {
      sprayStreamTimer = PEPPER_SPRAY_STREAM_INTERVAL;
      sprayFx.trigger(camera);
    } else if (sprayStreamTimer <= 0) {
      sprayStreamTimer = PEPPER_SPRAY_STREAM_INTERVAL;
      sprayFx.emitStream(camera);
    }

    const pose = controller.getPlayerPoseInto(playerPoseScratch);
    const enemyPos = enemyAI.getPosition();
    let hitEnemy = false;

    // Each use ONLY counts when it actually hits and stuns Granny.
    // Cannot re-apply pepper spray until the previous stun AND blind fully wear off.
    if (
      enemyAI.isEnabled() &&
      !enemyAI.isGhostMode() &&
      !enemyAI.isStunned?.() &&
      !enemyAI.isBlinded?.() &&
      sprayCooldownTimer <= 0
    ) {
      camera.getWorldDirection(sprayForwardVec).normalize();
      const targetX = enemyPos.x;
      const targetZ = enemyPos.z;
      const chestY = enemyPos.y + Math.min(1.05, enemyAI.getHeight() * 0.65);
      const headY = enemyPos.y + Math.min(1.44, enemyAI.getHeight() * 0.87);
      const vertGap = Math.abs(enemyPos.y - pose.feetY);
      const dx = targetX - camera.position.x;
      const dz = targetZ - camera.position.z;
      const horizDist = Math.hypot(dx, dz);

      if (horizDist <= PEPPER_SPRAY_RANGE && vertGap <= 1.5) {
        const dyChest = chestY - camera.position.y;
        const distChest = Math.hypot(horizDist, dyChest);
        const dotChest =
          distChest > 1e-4
            ? (dx * sprayForwardVec.x + dyChest * sprayForwardVec.y + dz * sprayForwardVec.z) / distChest
            : 1;
        const dyHead = headY - camera.position.y;
        const distHead = Math.hypot(horizDist, dyHead);
        const dotHead =
          distHead > 1e-4
            ? (dx * sprayForwardVec.x + dyHead * sprayForwardVec.y + dz * sprayForwardVec.z) / distHead
            : 1;

        const chestValid =
          distChest <= PEPPER_SPRAY_RANGE &&
          (dotChest >= PEPPER_SPRAY_COS_HALF_ANGLE || distChest <= 0.9);
        const headValid =
          distHead <= PEPPER_SPRAY_RANGE &&
          (dotHead >= PEPPER_SPRAY_COS_HALF_ANGLE || distHead <= 0.9);

        let bestTargetY: number | null = null;
        if (chestValid && headValid) {
          bestTargetY = dotHead >= dotChest ? headY : chestY;
        } else if (headValid) {
          bestTargetY = headY;
        } else if (chestValid) {
          bestTargetY = chestY;
        }

        if (bestTargetY !== null) {
          const clearLos = hasLineOfSight3D(
            camera.position.x,
            camera.position.y,
            camera.position.z,
            targetX,
            bestTargetY,
            targetZ,
            built.colliders,
            sprayLosScratch,
          );
          if (clearLos) {
            held.usesRemaining = usesLeft - 1;
            sprayCooldownTimer = 0.25;
            enemyAI.applyPepperSpray?.(PEPPER_SPRAY_STUN_SEC, PEPPER_SPRAY_BLIND_SEC);
            hideCheck.clearActiveCheck();
            if (isHoldTick) {
              sprayFx.trigger(camera);
            }
            hitEnemy = true;
          }
        }
      }
    }

    if (!hitEnemy && (!isHoldTick || sprayNoiseTimer <= 0)) {
      sprayNoiseTimer = PEPPER_SPRAY_NOISE_INTERVAL;
      emitNoise(pose.posX, pose.posZ, {
        y: pose.feetY,
        radius: 9.0,
        loudness: 0.45,
        kind: 'custom',
      });
    }
    return hitEnemy;
  };
  const SHOTGUN_RANGE = 11.0;
  const SHOTGUN_HIT_RADIUS = 0.28;
  const SHOTGUN_STUN_SEC = 30.0;
  const SHOTGUN_EYE_BLIND_SEC = 5.0;
  const SHOTGUN_EYE_BLIND_RADIUS = 0.16;
  const SHOTGUN_COOLDOWN_SEC = 0.65;

  const testShotgunEnemyHit = (
    camX: number,
    camY: number,
    camZ: number,
    dx: number,
    dy: number,
    dz: number,
  ): { dist: number; x: number; y: number; z: number } | null => {
    if (!enemyAI.isEnabled() || enemyAI.isGhostMode()) return null;
    const enemyPos = enemyAI.getPosition();
    const ox = camX - enemyPos.x;
    const oy = camY;
    const oz = camZ - enemyPos.z;
    const minY = enemyPos.y + 0.05;
    const maxY = enemyPos.y + enemyAI.getHeight();
    const rSq = SHOTGUN_HIT_RADIUS * SHOTGUN_HIT_RADIUS;

    const a = dx * dx + dz * dz;
    let tEnter = 0;
    let tExit = SHOTGUN_RANGE;
    let hitsCylinder = false;

    if (a < 1e-6) {
      hitsCylinder = ox * ox + oz * oz <= rSq;
    } else {
      const b = 2 * (ox * dx + oz * dz);
      const c = ox * ox + oz * oz - rSq;
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sqrtDisc = Math.sqrt(disc);
        const t0 = (-b - sqrtDisc) / (2 * a);
        const t1 = (-b + sqrtDisc) / (2 * a);
        // Only hit targets in front of the reticle (if overlapping radius, require aiming toward center)
        if (t0 >= 0 || b < 0) {
          tEnter = Math.max(0, t0);
          tExit = Math.min(SHOTGUN_RANGE, t1);
          hitsCylinder = tEnter <= tExit;
        }
      }
    }

    if (hitsCylinder) {
      if (Math.abs(dy) < 1e-6) {
        if (oy < minY || oy > maxY) hitsCylinder = false;
      } else {
        const ty0 = (minY - oy) / dy;
        const ty1 = (maxY - oy) / dy;
        tEnter = Math.max(tEnter, Math.min(ty0, ty1));
        tExit = Math.min(tExit, Math.max(ty0, ty1));
        hitsCylinder = tEnter <= tExit;
      }
    }

    if (!hitsCylinder) return null;
    const hitX = camX + dx * tEnter;
    const hitY = camY + dy * tEnter;
    const hitZ = camZ + dz * tEnter;
    const clearLos = hasLineOfSight3D(
      camX,
      camY,
      camZ,
      hitX,
      hitY,
      hitZ,
      built.colliders,
      sprayLosScratch,
    );
    return clearLos ? { dist: tEnter, x: hitX, y: hitY, z: hitZ } : null;
  };

  const testShotgunOwlHit = (
    camX: number,
    camY: number,
    camZ: number,
    dx: number,
    dy: number,
    dz: number,
  ): { dist: number; x: number; y: number; z: number } | null => {
    const hit = owl.testRayHit(camX, camY, camZ, dx, dy, dz, SHOTGUN_RANGE);
    if (!hit) return null;
    const clearLos = hasLineOfSight3D(
      camX,
      camY,
      camZ,
      hit.x,
      hit.y,
      hit.z,
      built.colliders,
      sprayLosScratch,
    );
    return clearLos ? hit : null;
  };

  const canPepperSprayHitAim = (feetY: number): boolean => {
    if (!enemyAI.isEnabled() || enemyAI.isGhostMode()) return false;
    camera.getWorldDirection(sprayForwardVec).normalize();
    const enemyPos = enemyAI.getPosition();
    const targetX = enemyPos.x;
    const targetZ = enemyPos.z;
    const chestY = enemyPos.y + Math.min(1.05, enemyAI.getHeight() * 0.65);
    const headY = enemyPos.y + Math.min(1.44, enemyAI.getHeight() * 0.87);
    const vertGap = Math.abs(enemyPos.y - feetY);
    const dx = targetX - camera.position.x;
    const dz = targetZ - camera.position.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist > PEPPER_SPRAY_RANGE || vertGap > 1.5) return false;

    const dyChest = chestY - camera.position.y;
    const distChest = Math.hypot(horizDist, dyChest);
    const dotChest =
      distChest > 1e-4
        ? (dx * sprayForwardVec.x + dyChest * sprayForwardVec.y + dz * sprayForwardVec.z) / distChest
        : 1;
    const dyHead = headY - camera.position.y;
    const distHead = Math.hypot(horizDist, dyHead);
    const dotHead =
      distHead > 1e-4
        ? (dx * sprayForwardVec.x + dyHead * sprayForwardVec.y + dz * sprayForwardVec.z) / distHead
        : 1;

    const chestValid = distChest <= PEPPER_SPRAY_RANGE && dotChest >= PEPPER_SPRAY_COS_HALF_ANGLE;
    const headValid = distHead <= PEPPER_SPRAY_RANGE && dotHead >= PEPPER_SPRAY_COS_HALF_ANGLE;
    let bestTargetY: number | null = null;
    if (chestValid && headValid) bestTargetY = dotHead >= dotChest ? headY : chestY;
    else if (headValid) bestTargetY = headY;
    else if (chestValid) bestTargetY = chestY;
    if (bestTargetY === null) return false;

    return hasLineOfSight3D(
      camera.position.x,
      camera.position.y,
      camera.position.z,
      targetX,
      bestTargetY,
      targetZ,
      built.colliders,
      sprayLosScratch,
    );
  };

  const tryFireShotgun = (): boolean => {
    if (disposed || caughtSeq.active || shotgunCooldownTimer > 0) return false;
    const held = controller.getHeldItem();
    if (!held || held.kind !== 'shotgun') return false;
    const usesLeft = held.usesRemaining ?? 0;
    if (usesLeft <= 0) return false;

    held.usesRemaining = usesLeft - 1;
    shotgunCooldownTimer = SHOTGUN_COOLDOWN_SEC;
    shotgunCameraKick = 1.0;
    controller.triggerShotgunKick();

    const pose = controller.getPlayerPoseInto(playerPoseScratch);
    camera.getWorldDirection(sprayForwardVec).normalize();
    const dx = sprayForwardVec.x;
    const dy = sprayForwardVec.y;
    const dz = sprayForwardVec.z;
    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;

    let hitEnemy = false;
    let hitOwl = false;
    let maxItemDist = SHOTGUN_RANGE;

    const enemyHit = testShotgunEnemyHit(camX, camY, camZ, dx, dy, dz);
    const owlHit = testShotgunOwlHit(camX, camY, camZ, dx, dy, dz);

    if (owlHit && (!enemyHit || owlHit.dist <= enemyHit.dist)) {
      if (owl.vanishIntoBlackFog()) {
        owlMesh.triggerBlackFogBurst(owlHit.x, owlHit.y, owlHit.z);
        shotgunFx.triggerImpact(owlHit.x, owlHit.y, owlHit.z);
        owlShotTrack = true;
        enemyAI.setOmniTrack?.(true);
        risingFog.start();
        hideCheck.clearActiveCheck();
        hitOwl = true;
        maxItemDist = owlHit.dist;
      }
    } else if (enemyHit) {
      shotgunFx.triggerImpact(enemyHit.x, enemyHit.y, enemyHit.z);
      const enemyPos = enemyAI.getPosition();
      const enemyYaw = enemyMesh.root.rotation.y;
      const eFwdX = Math.sin(enemyYaw);
      const eFwdZ = Math.cos(enemyYaw);
      const eRightX = Math.cos(enemyYaw);
      const eRightZ = -Math.sin(enemyYaw);
      // Matches eyesGroup (0, 1.44, 0.242) + eyeMount (±0.098, 0, -0.008) in enemyMesh.ts
      const eyeY = enemyPos.y + 1.44;
      const eyeFwd = 0.234;
      const eyeSide = 0.098;
      const leftEyeX = enemyPos.x + eFwdX * eyeFwd - eRightX * eyeSide;
      const leftEyeZ = enemyPos.z + eFwdZ * eyeFwd - eRightZ * eyeSide;
      const rightEyeX = enemyPos.x + eFwdX * eyeFwd + eRightX * eyeSide;
      const rightEyeZ = enemyPos.z + eFwdZ * eyeFwd + eRightZ * eyeSide;
      const eyeRSq = SHOTGUN_EYE_BLIND_RADIUS * SHOTGUN_EYE_BLIND_RADIUS;
      const hitNearLeftEye =
        (enemyHit.x - leftEyeX) * (enemyHit.x - leftEyeX) +
          (enemyHit.y - eyeY) * (enemyHit.y - eyeY) +
          (enemyHit.z - leftEyeZ) * (enemyHit.z - leftEyeZ) <=
        eyeRSq;
      const hitNearRightEye =
        (enemyHit.x - rightEyeX) * (enemyHit.x - rightEyeX) +
          (enemyHit.y - eyeY) * (enemyHit.y - eyeY) +
          (enemyHit.z - rightEyeZ) * (enemyHit.z - rightEyeZ) <=
        eyeRSq;
      const blindSec = hitNearLeftEye || hitNearRightEye ? SHOTGUN_EYE_BLIND_SEC : 0;

      enemyAI.applyPepperSpray?.(SHOTGUN_STUN_SEC, blindSec);
      hideCheck.clearActiveCheck();
      hitEnemy = true;
      maxItemDist = enemyHit.dist;
    }

    // Check world pickup items along the shot ray and flick the closest unobstructed one
    if (built.pickups.length > 0) {
      const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 0;
      const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 0;
      const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 0;
      let hitItem: (typeof built.pickups)[number] | null = null;
      let hitItemDist = maxItemDist;
      let hitItemX = 0;
      let hitItemY = 0;
      let hitItemZ = 0;

      for (let i = 0; i < built.pickups.length; i++) {
        const item = built.pickups[i];
        if (item.isHeld || item.consumed) continue;

        const r = item.radius ?? 0.14;
        const halfXZ = Math.max(item.halfWidth ?? r, item.halfDepth ?? r, r) + 0.06;
        const halfY = Math.max(item.halfHeight ?? r * 0.5, r * 0.5) + 0.06;

        let tMin = 0;
        let tMax = hitItemDist;

        if (invX === 0) {
          if (camX < item.centerX - halfXZ || camX > item.centerX + halfXZ) continue;
        } else {
          let tx0 = (item.centerX - halfXZ - camX) * invX;
          let tx1 = (item.centerX + halfXZ - camX) * invX;
          if (tx0 > tx1) {
            const tmp = tx0;
            tx0 = tx1;
            tx1 = tmp;
          }
          tMin = Math.max(tMin, tx0);
          tMax = Math.min(tMax, tx1);
          if (tMin > tMax) continue;
        }

        if (invY === 0) {
          if (camY < item.centerY - halfY || camY > item.centerY + halfY) continue;
        } else {
          let ty0 = (item.centerY - halfY - camY) * invY;
          let ty1 = (item.centerY + halfY - camY) * invY;
          if (ty0 > ty1) {
            const tmp = ty0;
            ty0 = ty1;
            ty1 = tmp;
          }
          tMin = Math.max(tMin, ty0);
          tMax = Math.min(tMax, ty1);
          if (tMin > tMax) continue;
        }

        if (invZ === 0) {
          if (camZ < item.centerZ - halfXZ || camZ > item.centerZ + halfXZ) continue;
        } else {
          let tz0 = (item.centerZ - halfXZ - camZ) * invZ;
          let tz1 = (item.centerZ + halfXZ - camZ) * invZ;
          if (tz0 > tz1) {
            const tmp = tz0;
            tz0 = tz1;
            tz1 = tmp;
          }
          tMin = Math.max(tMin, tz0);
          tMax = Math.min(tMax, tz1);
          if (tMin > tMax) continue;
        }

        const ix = camX + dx * tMin;
        const iy = camY + dy * tMin;
        const iz = camZ + dz * tMin;
        if (!hasLineOfSight3D(camX, camY, camZ, ix, iy, iz, built.colliders, sprayLosScratch)) {
          continue;
        }

        hitItemDist = tMin;
        hitItem = item;
        hitItemX = ix;
        hitItemY = iy;
        hitItemZ = iz;
      }

      if (hitItem) {
        const falloff = 1 - Math.min(1, hitItemDist / SHOTGUN_RANGE);
        const flickSpeed = 4.8 + falloff * 4.7;
        controller.applyItemImpulse(hitItem, dx, dy, dz, flickSpeed);
        if (!hitEnemy && !hitOwl) {
          shotgunFx.triggerImpact(hitItemX, hitItemY, hitItemZ);
        }
      }
    }

    shotgunFx.trigger(camera);

    // Loud gunshot draws Granny from across the arena
    emitNoise(pose.posX, pose.posZ, {
      y: pose.feetY,
      radius: 36.0,
      loudness: 1.0,
      kind: 'custom',
    });
    return hitEnemy || hitOwl;
  };

  const tryUseHeldItem = (): boolean => {
    const held = controller.getHeldItem();
    if (!held) return false;
    if (held.kind === 'shotgun') return tryFireShotgun();
    if (held.kind === 'pepper_spray') return trySprayCheck(false);
    return false;
  };
  controller.setOnUseItem(tryUseHeldItem);
  const savedCamPos = new THREE.Vector3();
  const savedCamQuat = new THREE.Quaternion();
  let savedCamFov = CONTROLLER_CONSTANTS.FOV;
  const shakeOffsetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const shakeOffsetQuat = new THREE.Quaternion();
  const shakeRightVec = new THREE.Vector3();
  const shakeUpVec = new THREE.Vector3();
  const shakeProjScreenMat = new THREE.Matrix4();
  const shakeFrustum = new THREE.Frustum();
  const pendingTrappedDrops: Array<{
    item: (typeof built.pickups)[number];
    x: number;
    y: number;
    z: number;
  }> = [];

  const onTrapEscapeKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Space') {
      heldTrapKeys.add(e.code);
    }
  };
  const onTrapEscapeKeyUp = (e: KeyboardEvent) => {
    heldTrapKeys.delete(e.code);
  };
  const onTrapEscapeMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button')) return;
    isTrapMouseHeld = true;
  };
  const onTrapEscapeMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      isTrapMouseHeld = false;
    }
  };
  const onTrapEscapeBlur = () => {
    heldTrapKeys.clear();
    isTrapMouseHeld = false;
  };
  const onTrapEscapeVisibility = () => {
    if (document.visibilityState === 'hidden') {
      onTrapEscapeBlur();
    }
  };
  window.addEventListener('keydown', onTrapEscapeKeyDown);
  window.addEventListener('keyup', onTrapEscapeKeyUp);
  window.addEventListener('mousedown', onTrapEscapeMouseDown);
  window.addEventListener('mouseup', onTrapEscapeMouseUp);
  window.addEventListener('pointercancel', onTrapEscapeBlur);
  window.addEventListener('blur', onTrapEscapeBlur);
  document.addEventListener('visibilitychange', onTrapEscapeVisibility);

  const emitAiChange = (
    enabled: boolean,
    state: EnemyAIState,
    canAttack: boolean,
    ghostMode: boolean,
    caught: boolean,
    caughtPhase: CaughtPhase,
    escalationLevel = prevEscalationLevel,
    escalationTier = prevEscalationTier,
    escalationDelta: -1 | 0 | 1 = prevEscalationDelta,
    escalationQuietProgress = prevEscalationQuietProgress,
    escalationQuietRemainingSec = prevEscalationQuietRemainingSec,
    escalationCooling = prevEscalationCooling,
    isStunned = prevIsStunned,
    isBlinded = prevIsBlinded,
    stunRemainingSec = 0,
    blindRemainingSec = 0,
    isCursedRaged = prevIsCursedRaged,
    aimingAtEnemy = prevAimingAtEnemy,
    nextOwlShotTrack = owlShotTrack,
  ) => {
    const levelChanged = Math.abs(escalationLevel - prevEscalationLevel) >= 0.008;
    const stunCeil = isStunned ? Math.ceil(stunRemainingSec) : 0;
    const blindCeil = isBlinded ? Math.ceil(blindRemainingSec) : 0;
    if (
      enabled === prevAiEnabled &&
      state === prevAiState &&
      canAttack === prevAiCanAttack &&
      ghostMode === prevGhostMode &&
      caught === prevCaught &&
      caughtPhase === prevCaughtPhase &&
      !levelChanged &&
      escalationTier === prevEscalationTier &&
      escalationDelta === prevEscalationDelta &&
      escalationCooling === prevEscalationCooling &&
      isStunned === prevIsStunned &&
      isBlinded === prevIsBlinded &&
      stunCeil === prevStunCeil &&
      blindCeil === prevBlindCeil &&
      isCursedRaged === prevIsCursedRaged &&
      nextOwlShotTrack === prevOwlShotTrack &&
      aimingAtEnemy === prevAimingAtEnemy
    ) {
      return;
    }
    prevAiEnabled = enabled;
    prevAiState = state;
    prevAiCanAttack = canAttack;
    prevGhostMode = ghostMode;
    prevCaught = caught;
    prevCaughtPhase = caughtPhase;
    prevEscalationLevel = escalationLevel;
    prevEscalationTier = escalationTier;
    prevEscalationDelta = escalationDelta;
    prevEscalationQuietProgress = escalationQuietProgress;
    prevEscalationQuietRemainingSec = escalationQuietRemainingSec;
    prevEscalationCooling = escalationCooling;
    prevIsStunned = isStunned;
    prevIsBlinded = isBlinded;
    prevStunCeil = stunCeil;
    prevBlindCeil = blindCeil;
    prevIsCursedRaged = isCursedRaged;
    prevOwlShotTrack = nextOwlShotTrack;
    prevAimingAtEnemy = aimingAtEnemy;
    options.onAiChange?.({
      enabled,
      state,
      canAttack,
      ghostMode,
      caught,
      caughtPhase,
      caughtVariant: caughtSeq.variant,
      escalationLevel,
      escalationTier,
      escalationDelta,
      escalationQuietProgress,
      escalationQuietRemainingSec,
      escalationCooling,
      isStunned,
      isBlinded,
      stunRemainingSec,
      blindRemainingSec,
      isCursedRaged,
      owlShotTrack: nextOwlShotTrack,
      aimingAtEnemy,
    });
  };
  options.onAiChange?.({
    enabled: prevAiEnabled,
    state: prevAiState,
    canAttack: prevAiCanAttack,
    ghostMode: prevGhostMode,
    caught: prevCaught,
    caughtPhase: prevCaughtPhase,
    caughtVariant: caughtSeq.variant,
    escalationLevel: prevEscalationLevel,
    escalationTier: prevEscalationTier,
    escalationDelta: prevEscalationDelta,
    escalationQuietProgress: prevEscalationQuietProgress,
    escalationQuietRemainingSec: prevEscalationQuietRemainingSec,
    escalationCooling: prevEscalationCooling,
    isStunned: prevIsStunned,
    isBlinded: prevIsBlinded,
    stunRemainingSec: 0,
    blindRemainingSec: 0,
    isCursedRaged: prevIsCursedRaged,
    owlShotTrack: prevOwlShotTrack,
    aimingAtEnemy: prevAimingAtEnemy,
  });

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
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewModelCamera.aspect = w / h;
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
  let wasSceneDynamic = false;
  let shadowThrottleTimer = 0;
  let disposed = false;
  const prevState = createDefaultControllerState();
  // Quantized cache for per-frame shotgun / pepper-spray reticle LOS check
  let aimCacheValid = false;
  let aimCacheKind: string = '';
  let aimCacheResult = false;
  let aimCacheCamX = 0;
  let aimCacheCamY = 0;
  let aimCacheCamZ = 0;
  let aimCacheDirX = 0;
  let aimCacheDirY = 0;
  let aimCacheDirZ = 0;
  let aimCacheEx = 0;
  let aimCacheEy = 0;
  let aimCacheEz = 0;
  let aimCacheOx = 0;
  let aimCacheOy = 0;
  let aimCacheOz = 0;
  let aimCacheFlags = 0;

  // Cursed item swaps visuals (Teddy <-> parody CRUNCHOS chips bag) in Too High to Die mode
  const cursedPickup = built.pickups.find((p) => p.kind === 'cursed') ?? null;
  const applyHighModeVisuals = (enabled: boolean) => {
    enemyMesh.setJointVisible?.(enabled);
    owlMesh.setJointMode?.(enabled);
    if (cursedPickup) {
      cursedPickup.label = enabled ? 'Cursed Crunchos' : 'Cursed Teddy';
      const setter = cursedPickup.mesh.userData?.setHighVariant as ((on: boolean) => void) | undefined;
      setter?.(enabled);
    }
    if (!enabled) {
      aiSmokeBreakActive = false;
      aiSmokeBreakTimer = 0;
      aiSmokeExhaled = false;
      enemyMesh.setSmokePose?.(0, 0, false);
    } else {
      aiSmokeCooldown = Math.max(aiSmokeCooldown, 10 + Math.random() * 6);
    }
  };

  // AI smoke-break state (occasionally stops patrolling in Too High mode to puff the giant blunt & calm down)
  const AI_SMOKE_BREAK_DURATION = 4.8;
  const createShufflePicker = (items: readonly string[]): (() => string) => {
    let bag: string[] = [];
    let last = '';
    return () => {
      if (bag.length === 0) {
        bag = items.slice();
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = bag[i];
          bag[i] = bag[j];
          bag[j] = tmp;
        }
        if (bag.length > 1 && bag[bag.length - 1] === last) {
          const tmp = bag[0];
          bag[0] = bag[bag.length - 1];
          bag[bag.length - 1] = tmp;
        }
      }
      const next = bag.pop()!;
      last = next;
      return next;
    };
  };
  const pickAiSmokePrompt = createShufflePicker([
    'why you stopping for a smoke dawg',
    'why you stopping for a smoke bro',
    'why you stopping for a smoke homie',
  ]);
  const pickCursedBase = createShufflePicker([
    'ayo chill',
    'its just crunchos',
    "don't be greedy",
    'lemme have some',
  ]);
  const pickCursedSlang = createShufflePicker(['dawg', 'bro', 'homie']);
  const pickCursedHighPrompt = () => `${pickCursedBase()} ${pickCursedSlang()}`;
  const pickHideBase = createShufflePicker([
    'they definitely didnt see us',
    'just act natural',
    'nobody check the closet',
  ]);
  const pickHideSlang = createShufflePicker(['bro', 'homie', 'dawg']);
  const pickHideHighPrompt = () => {
    const base = pickHideBase();
    return base === 'nobody check the closet' ? base : `${base} ${pickHideSlang()}`;
  };
  const pickGeekedPrompt = createShufflePicker([
    'you be tripping bro',
    'you be tripping homie',
    'you be tripping dawg',
  ]);
  const pickHideSpottedPrompt = createShufflePicker([
    'aint no way you saw me bro',
    'aint no way you saw me homie',
    'aint no way you saw me dawg',
    'aint no way you saw me',
  ]);
  const pickHideWalkAwayPrompt = createShufflePicker([
    'yeah walk away',
    'as i thought',
    'you couldnt pull me out even if you tried',
  ]);
  const HIGH_TOAST_VISIBLE_SEC = 3.4;
  let activeToastTimer = 0;
  let activeToastPriority: 0 | 1 | 2 = 0;
  let timeSinceLastToast = 99;
  const showHighPrompt = (text: string, priority: 'ambient' | 'event'): boolean => {
    const prioNum = priority === 'event' ? 2 : 1;
    if (prioNum === 1 && (activeToastTimer > 0 || timeSinceLastToast < 4.5)) {
      return false;
    }
    if (prioNum === 2 && activeToastPriority === 2 && activeToastTimer > 2.1) {
      return false;
    }
    activeToastTimer = HIGH_TOAST_VISIBLE_SEC;
    activeToastPriority = prioNum;
    timeSinceLastToast = 0;
    options.onHighToast?.(text, priority);
    return true;
  };
  let aiSmokeCooldown = 14 + Math.random() * 10;
  let aiSmokeBreakActive = false;
  let aiSmokeBreakTimer = 0;
  let aiSmokeExhaled = false;
  let prevHoldingCursed = false;
  let prevWasHidden = false;
  let prevAiAtHideSpot = false;
  let hideWalkAwayPending = false;
  let prevEscTierHigh = 'calm';
  let hideToastCooldown = 0;
  let hideSpotSawToastCooldown = 0;
  let hideSpotWalkAwayCooldown = 0;
  let hideSpotSettleTimer = 0;
  let hideThoughtTimer = 14 + Math.random() * 8;
  applyHighModeVisuals(highMode.getMode() === 'too_high');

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

  const scheduleNextFrame = () => {
    if (isSoftwareGl) {
      cancelScheduledDraw = scheduleAfterDraw(renderer, isDisposed, setTimer, tick);
    } else {
      cancelScheduledDraw = null;
      frameId = requestAnimationFrame(tick);
    }
  };

  const tick = () => {
    if (disposed) return;
    const now = performance.now();
    const dt = (now - lastTime) * 0.001;
    lastTime = now;

    if (caughtSeq.active) {
      if (
        prevState.isTrapped ||
        prevState.canRemoveTrap ||
        (prevState.trapEscapeProgress ?? 0) > 0 ||
        (prevState.trapAutoReleaseRemainingSec ?? 0) > 0 ||
        (prevState.trapAutoReleaseProgress ?? 0) > 0
      ) {
        prevState.isTrapped = false;
        prevState.canRemoveTrap = false;
        prevState.trapEscapeProgress = 0;
        prevState.trapAutoReleaseRemainingSec = 0;
        prevState.trapAutoReleaseProgress = 0;
        heldTrapKeys.clear();
        isTrapMouseHeld = false;
        controller.setTrapped(false);
        onStateChange({ ...prevState });
      }
      const nextPhase = caughtSeq.step(dt, camera);
      if (nextPhase !== null && nextPhase !== prevCaughtPhase) {
        emitAiChange(prevAiEnabled, 'chase', true, false, true, nextPhase);
      }
      highMode.update(
        dt,
        camera,
        true,
        true,
        risingFog.isActive(),
        false,
      );
      enemyMesh.setJointVisible?.(highMode.getMode() === 'too_high');
      enemyMesh.updateJoint?.(dt);
      worldSmoke.update(dt);
      renderer.clear();
      renderer.render(scene, camera);
      scheduleNextFrame();
      return;
    }

    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    if (sprayCooldownTimer > 0) {
      sprayCooldownTimer = Math.max(0, sprayCooldownTimer - clampedDt);
    }
    if (sprayStreamTimer > 0) {
      sprayStreamTimer = Math.max(0, sprayStreamTimer - clampedDt);
    }
    if (sprayNoiseTimer > 0) {
      sprayNoiseTimer = Math.max(0, sprayNoiseTimer - clampedDt);
    }
    if (shotgunCooldownTimer > 0) {
      shotgunCooldownTimer = Math.max(0, shotgunCooldownTimer - clampedDt);
    }
    if (shotgunCameraKick > 0) {
      shotgunCameraKick = Math.max(0, shotgunCameraKick - clampedDt * 2.4);
    }
    sprayFx.update(dt);
    shotgunFx.update(dt);

    const state = controller.update(dt);
    if (controller.isUseItemHeld()) {
      trySprayCheck(true);
      const heldNow = controller.getHeldItem();
      state.heldItemUses = heldNow?.usesRemaining ?? 0;
    }
    const playerPose = controller.getPlayerPoseInto(playerPoseScratch);
    const owlState = owl.update(clampedDt, {
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
    });
    owlMesh.update(owlState, clampedDt);
    risingFog.update(clampedDt);
    const holdingCursedItem = state.heldItemKind === 'cursed';
    if (holdingCursedItem && !prevHoldingCursed && highMode.getMode() === 'too_high' && !caughtSeq.active) {
      showHighPrompt(pickCursedHighPrompt(), 'event');
    }
    prevHoldingCursed = holdingCursedItem;
    enemyAI.setCursedRage?.(holdingCursedItem);
    enemyAI.setOmniTrack?.(owlShotTrack);

    // Standard doors are silent (they only block sight). Dropped items & hard landings draw the AI.
    let itemTrapPinnedThisFrame = false;
    if (controller.drainItemImpactEvents(impactBuffer) > 0) {
      for (let i = 0; i < impactBuffer.length; i++) {
        const ev = impactBuffer[i];
        const noise = computeItemImpactNoise(ev.speed, ev.kind);
        emitNoise(ev.x, ev.z, {
          y: ev.y,
          radius: noise.radius,
          loudness: noise.loudness,
          kind: noise.kind,
        });
        if (ev.kind === 'surface') {
          const itemTrapSnap = trapManager.triggerByItem(ev.x, ev.y - 0.08, ev.z, 0.16);
          if (itemTrapSnap) {
            if (ev.item) {
              controller.immobilizeItemInTrap(
                ev.item,
                itemTrapSnap.x,
                itemTrapSnap.y,
                itemTrapSnap.z,
              );
              itemTrapPinnedThisFrame = true;
            }
            emitNoise(itemTrapSnap.x, itemTrapSnap.z, {
              y: itemTrapSnap.y,
              radius: 34.0,
              loudness: 1.0,
              kind: 'custom',
            });
          }
        }
      }
      impactBuffer.length = 0;
    }

    // Moving/dropped items contacting armed bear traps snap them closed and stay immobilized (yet pickable).
    if (controller.isItemDropping()) {
      pendingTrappedDrops.length = 0;
      controller.forEachActiveDrop((drop) => {
        const bottomY = drop.y - drop.halfH;
        const itemTrapSnap = trapManager.triggerByItem(drop.x, bottomY, drop.z, drop.radius);
        if (itemTrapSnap) {
          pendingTrappedDrops.push({
            item: drop.item,
            x: itemTrapSnap.x,
            y: itemTrapSnap.y,
            z: itemTrapSnap.z,
          });
        }
      });
      if (pendingTrappedDrops.length > 0) {
        for (let i = 0; i < pendingTrappedDrops.length; i++) {
          const td = pendingTrappedDrops[i];
          controller.immobilizeItemInTrap(td.item, td.x, td.y, td.z);
          itemTrapPinnedThisFrame = true;
          emitNoise(td.x, td.z, {
            y: td.y,
            radius: 34.0,
            loudness: 1.0,
            kind: 'custom',
          });
        }
        pendingTrappedDrops.length = 0;
      }
    }

    // Hard landings attract the AI from across the house (pure AI system trigger, no audio)
    if (state.isHardLanding && !prevHardLanding) {
      emitNoise(playerPose.posX, playerPose.posZ, {
        y: playerPose.feetY,
        radius: 22.0,
        loudness: 0.95,
        kind: 'footstep',
      });
    }
    prevHardLanding = state.isHardLanding;

    // Marked creaking floorboards emit a footstep alert when walked over quickly while standing
    const safeDtForSpeed = Math.max(0.001, Math.min(dt, 0.05));
    const pdx = playerPose.posX - prevPlayerX;
    const pdz = playerPose.posZ - prevPlayerZ;
    const playerHorizSpeed = Math.sqrt(pdx * pdx + pdz * pdz) / safeDtForSpeed;
    prevPlayerX = playerPose.posX;
    prevPlayerZ = playerPose.posZ;
    if (!playerPose.isHidden && built.creakSpots.length > 0) {
      const creaked = updateCreakSpots(
        built.creakSpots,
        Math.min(Math.max(dt, 0), 0.05),
        playerPose.posX,
        playerPose.feetY,
        playerPose.posZ,
        playerPose.isCrouched,
        playerHorizSpeed,
      );
      if (creaked) {
        emitNoise(creaked.x, creaked.z, {
          y: creaked.y,
          radius: 20.0,
          loudness: 0.82,
          kind: 'footstep',
        });
      }
    }

    // Hold Click / E / F / Space / gamepad button while looking at the trap OR while crouching.
    const canReachTrap =
      trapManager.isPlayerTrapped() &&
      (state.isCrouched || trapManager.isLookingAtActiveTrap(camera));
    const canRemoveTrapNow = canReachTrap;
    let isHoldingRemove = false;
    if (canRemoveTrapNow) {
      let padPressedNow = false;
      if (typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        for (let i = 0; i < pads.length; i++) {
          const p = pads[i];
          if (!p || !p.connected) continue;
          if (p.buttons[0]?.pressed || p.buttons[2]?.pressed) {
            padPressedNow = true;
            break;
          }
        }
      }
      isHoldingRemove = heldTrapKeys.size > 0 || isTrapMouseHeld || padPressedNow;
    }

    // Update placed bear traps & emit sound when trapped (freeing yourself is silent).
    const trapRes = trapManager.update(
      dt,
      playerPose.posX,
      playerPose.feetY,
      playerPose.posZ,
      playerPose.isHidden,
      state.isVaulting || state.isClimbing,
      isHoldingRemove,
    );
    if (trapRes.snapped) {
      controller.setTrapped(true);
      controller.triggerTrapSnap();
      enemyAI.recordTrapSnap();
      emitNoise(trapRes.snapped.x, trapRes.snapped.z, {
        y: trapRes.snapped.y,
        radius: 34.0,
        loudness: 1.0,
        kind: 'custom',
        skipEscalation: true,
      });
      state.isTrapped = true;
      state.canRemoveTrap = state.isCrouched || trapManager.isLookingAtActiveTrap(camera);
      state.trapEscapeProgress = 0;
      state.trapAutoReleaseRemainingSec = 0;
      state.trapAutoReleaseProgress = 0;
    } else if (trapRes.freed) {
      controller.setTrapped(false);
      controller.triggerTrapLimp();
      state.isTrapped = false;
      state.canRemoveTrap = false;
      state.trapEscapeProgress = 0;
      state.trapAutoReleaseRemainingSec = 0;
      state.trapAutoReleaseProgress = 0;
    } else if (trapManager.isPlayerTrapped()) {
      state.isTrapped = true;
      state.canRemoveTrap = canReachTrap;
      state.trapEscapeProgress = trapManager.getEscapeProgress();
      state.trapAutoReleaseRemainingSec = 0;
      state.trapAutoReleaseProgress = 0;
    } else {
      state.canRemoveTrap = false;
      state.trapEscapeProgress = 0;
      state.trapAutoReleaseRemainingSec = 0;
      state.trapAutoReleaseProgress = 0;
    }

    // Compute player camera frustum ONCE per frame (and reuse when camera is stationary)
    camera.updateMatrixWorld();
    const viewElems = camera.matrixWorldInverse.elements;
    const projElems = camera.projectionMatrix.elements;
    let camDirty = !frustumValid;
    if (!camDirty) {
      for (let i = 0; i < 16; i++) {
        if (
          Math.abs(viewElems[i] - lastFrustumViewMat[i]) > 1e-6 ||
          Math.abs(projElems[i] - lastFrustumProjMat[i]) > 1e-6
        ) {
          camDirty = true;
          break;
        }
      }
    }
    if (camDirty) {
      frameProjScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frameFrustum.setFromProjectionMatrix(frameProjScreenMat);
      lastFrustumViewMat.set(viewElems);
      lastFrustumProjMat.set(projElems);
      frustumValid = true;
    }

    // Only recompute FOV & body frustum spheres when camera or AI pose actually moved
    const liveAiCfg = enemyAI.getConfig();
    if (
      camDirty ||
      lastAiX !== prevAiX ||
      lastAiY !== prevAiY ||
      lastAiZ !== prevAiZ ||
      lastAiGazeYaw !== prevAiGazeYaw
    ) {
      prevAiX = lastAiX;
      prevAiY = lastAiY;
      prevAiZ = lastAiZ;
      prevAiGazeYaw = lastAiGazeYaw;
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

      enemyBodyCullSphere.center.set(lastAiX, lastAiY + 0.85, lastAiZ);
      enemyBodyCullSphere.radius = 1.6;
      enemyMesh.setCulled?.(!frameFrustum.intersectsSphere(enemyBodyCullSphere));
    }

    const holdPrimaryForHide =
      playerPose.isHidden &&
      hideCheck.isHoldingAi(enemyAI) &&
      lastAiSnapshot !== null &&
      enemyAI.isEnabled() &&
      !enemyAI.isGhostMode();
    let eyesInPlayerSmoke = false;
    if (highMode.getMode() === 'too_high' && enemyMesh.getEyeWorldPosition) {
      enemyMesh.getEyeWorldPosition(enemyEyeWorldScratch);
      eyesInPlayerSmoke = worldSmoke.isPointInSmoke(
        enemyEyeWorldScratch.x,
        enemyEyeWorldScratch.y,
        enemyEyeWorldScratch.z,
        'player',
        0.08,
      );
    }
    enemyAI.setSmokeBlinded(eyesInPlayerSmoke);
    const isHighModeEarly = highMode.getMode() === 'too_high';
    if (activeToastTimer > 0) {
      activeToastTimer = Math.max(0, activeToastTimer - clampedDt);
      if (activeToastTimer === 0) activeToastPriority = 0;
    } else {
      timeSinceLastToast = Math.min(99, timeSinceLastToast + clampedDt);
    }
    hideToastCooldown = Math.max(0, hideToastCooldown - clampedDt);
    hideSpotSawToastCooldown = Math.max(0, hideSpotSawToastCooldown - clampedDt);
    hideSpotWalkAwayCooldown = Math.max(0, hideSpotWalkAwayCooldown - clampedDt);
    const aiArrivedAtHideSpot =
      playerPose.isHidden &&
      lastAiSnapshot !== null &&
      lastAiSnapshot.enabled &&
      !lastAiSnapshot.ghostMode &&
      hideCheck.isArrivedAtSpot(enemyAI);
    if (isHighModeEarly && !caughtSeq.active) {
      if (aiArrivedAtHideSpot) {
        hideSpotSettleTimer += clampedDt;
        if (hideSpotSettleTimer >= 0.45 && !prevAiAtHideSpot) {
          prevAiAtHideSpot = true;
          hideWalkAwayPending = true;
          hideThoughtTimer = 16 + Math.random() * 8;
          if (hideSpotSawToastCooldown <= 0 && showHighPrompt(pickHideSpottedPrompt(), 'event')) {
            hideSpotSawToastCooldown = 12;
          }
        }
      } else {
        if (
          hideWalkAwayPending &&
          playerPose.isHidden &&
          lastAiSnapshot &&
          lastAiSnapshot.enabled &&
          !lastAiSnapshot.ghostMode &&
          !hideCheck.isHoldingAi(enemyAI)
        ) {
          hideWalkAwayPending = false;
          hideThoughtTimer = 16 + Math.random() * 8;
          if (hideSpotWalkAwayCooldown <= 0 && showHighPrompt(pickHideWalkAwayPrompt(), 'event')) {
            hideSpotWalkAwayCooldown = 12;
          }
        } else if (!playerPose.isHidden) {
          hideWalkAwayPending = false;
        }
        hideSpotSettleTimer = 0;
        prevAiAtHideSpot = false;
      }
      if (playerPose.isHidden && !prevWasHidden) {
        hideThoughtTimer = 16 + Math.random() * 8;
        if (!aiArrivedAtHideSpot && hideToastCooldown <= 0 && showHighPrompt(pickHideHighPrompt(), 'event')) {
          hideToastCooldown = 10;
        }
      } else if (playerPose.isHidden && !aiArrivedAtHideSpot) {
        hideThoughtTimer -= clampedDt;
        if (hideThoughtTimer <= 0) {
          if (showHighPrompt(pickHideHighPrompt(), 'ambient')) {
            hideThoughtTimer = 22 + Math.random() * 10;
          } else {
            hideThoughtTimer = 5.0;
          }
        }
      }
    } else {
      hideSpotSettleTimer = 0;
      prevAiAtHideSpot = false;
      hideWalkAwayPending = false;
    }
    prevWasHidden = playerPose.isHidden;

    if (aiSmokeBreakActive) {
      const prevSnap = lastAiSnapshot;
      const interrupted =
        !isHighModeEarly ||
        caughtSeq.active ||
        !enemyAI.isEnabled() ||
        enemyAI.isGhostMode() ||
        !prevSnap ||
        (prevSnap.state !== 'patrol' && prevSnap.state !== 'search' && prevSnap.state !== 'chase') ||
        prevSnap.isStunned ||
        prevSnap.isBlinded ||
        prevSnap.isCursedRaged ||
        prevSnap.canAttack;
      if (interrupted) {
        aiSmokeBreakActive = false;
        aiSmokeBreakTimer = 0;
        aiSmokeExhaled = false;
        aiSmokeCooldown = 14 + Math.random() * 8;
        enemyMesh.setSmokePose?.(0, 0, false);
      } else {
        aiSmokeBreakTimer += clampedDt;
        const t = aiSmokeBreakTimer;
        let raiseBlend = 0;
        let inhaleAmt = 0;
        let triggerExhale = false;
        if (t < 1.0) {
          raiseBlend = t / 1.0;
        } else if (t < 2.45) {
          raiseBlend = 1;
          inhaleAmt = Math.sin(((t - 1.0) / 1.45) * Math.PI);
        } else if (t < 3.45) {
          raiseBlend = 1 - (t - 2.45) / 1.0;
          if (!aiSmokeExhaled) {
            aiSmokeExhaled = true;
            triggerExhale = true;
          }
        } else if (t >= AI_SMOKE_BREAK_DURATION) {
          aiSmokeBreakActive = false;
          aiSmokeBreakTimer = 0;
          aiSmokeExhaled = false;
          const escAfter = prevSnap.escalationLevel ?? 0;
          aiSmokeCooldown =
            escAfter >= 0.5
              ? 14 + Math.random() * 9
              : escAfter >= 0.25
                ? 18 + Math.random() * 10
                : 24 + Math.random() * 14;
        }
        enemyMesh.setSmokePose?.(raiseBlend, inhaleAmt, triggerExhale);
        lastAiSnapshot = enemyAI.coolEscalation(clampedDt, 0.06);
      }
    } else if (
      isHighModeEarly &&
      !caughtSeq.active &&
      lastAiSnapshot &&
      lastAiSnapshot.enabled &&
      !lastAiSnapshot.ghostMode &&
      (lastAiSnapshot.state === 'patrol' ||
        lastAiSnapshot.state === 'search' ||
        lastAiSnapshot.state === 'chase') &&
      !lastAiSnapshot.isStunned &&
      !lastAiSnapshot.isBlinded &&
      !lastAiSnapshot.isCursedRaged &&
      !lastAiSnapshot.canAttack
    ) {
      const escNow = lastAiSnapshot.escalationLevel ?? 0;
      const isChasingNow = lastAiSnapshot.state === 'chase';
      const cooldownRate = isChasingNow || escNow >= 0.5 ? 1.25 : escNow >= 0.25 ? 1.1 : 1.0;
      aiSmokeCooldown -= clampedDt * cooldownRate;
      if (aiSmokeCooldown <= 0) {
        aiSmokeBreakActive = true;
        aiSmokeBreakTimer = 0;
        aiSmokeExhaled = false;
        showHighPrompt(pickAiSmokePrompt(), 'event');
      }
    }

    const aiSnapshot =
      holdPrimaryForHide || aiSmokeBreakActive
        ? lastAiSnapshot!
        : enemyAI.update(dt, playerPose);
    lastAiSnapshot = aiSnapshot;
    lastAiX = aiSnapshot.x;
    lastAiY = aiSnapshot.y;
    lastAiZ = aiSnapshot.z;
    lastAiGazeYaw = aiSnapshot.gazeYaw;
    const pendingTrap = enemyAI.drainPendingTrapPlacement?.();
    if (pendingTrap) {
      trapManager.placeTrap(pendingTrap.x, pendingTrap.y, pendingTrap.z);
    }
    const anyChasing =
      aiSnapshot.enabled && !aiSnapshot.ghostMode && aiSnapshot.state === 'chase';
    const anyCanAttack = aiSnapshot.canAttack;
    const highestState: EnemyAIState = aiSnapshot.state;

    if (!enemyAI.isIntangible()) {
      controller.resolveExternalCircleCollider(
        aiSnapshot.x,
        aiSnapshot.y,
        aiSnapshot.z,
        enemyAI.getRadius(),
        enemyAI.getHeight(),
      );
    }

    const attackerSnap: EnemyAISnapshot | null =
      aiSnapshot.enabled &&
      !aiSnapshot.ghostMode &&
      !aiSnapshot.isStunned &&
      aiSnapshot.canAttack &&
      (aiSnapshot.state === 'chase' ||
        aiSnapshot.state === 'search' ||
        Boolean(aiSnapshot.traits?.includes('blind')))
        ? aiSnapshot
        : null;
    const attackerEyeHeight = liveAiCfg.eyeHeight;
    const attackerMeshRef: EnemyMeshHandle | null = attackerSnap ? enemyMesh : null;

    const isHideAnimating =
      state.isLockerAnimating ||
      state.isCabinetAnimating ||
      state.isBedAnimating ||
      state.isChestAnimating;

    hideCheck.checkWitnessHide(
      enemyAI,
      aiSnapshot,
      liveAiCfg.eyeHeight,
      Math.cos(liveAiCfg.fovHalfAngleRad),
      liveAiCfg.sightRangeStand,
      isHideAnimating,
      state,
      playerPose,
      controller,
      camera,
      built.colliders,
      attackLosScratch,
      dt,
    );

    hideCheck.activeStandAnxiety = 0;
    hideCheck.activeStandTime = 0;
    if (
      playerPose.isHidden &&
      (!attackerSnap ||
        ((aiSnapshot.isCursedRaged || aiSnapshot.isOmniTracking) &&
          !aiSnapshot.isBlinded &&
          !aiSnapshot.isStunned))
    ) {
      const pullResult = hideCheck.evaluatePullSnap(
        enemyAI,
        aiSnapshot,
        enemyMesh,
        playerPose,
        controller,
        camera,
        built.colliders,
        attackLosScratch,
        dt,
      );
      if (pullResult) {
        const { snap: puller, standX, standZ, spot, startRotX, startRotZ } = pullResult;
        if (spot.kind === 'bed') {
          hideCheck.clearActiveCheck();
          caughtSeq.beginUnderbed(
            spot.standX,
            spot.standZ,
            standX,
            standZ,
            spot.floorY,
            enemyMesh,
            camera,
            startRotX,
            startRotZ,
          );
        } else {
          const pullData = controller.beginPullOutFromHiding(standX, standZ);
          if (pullData) {
            hideCheck.clearActiveCheck();
            caughtSeq.beginPullOut(
              pullData,
              standX,
              puller.y,
              standZ,
              liveAiCfg.eyeHeight,
              enemyMesh,
              camera,
              startRotX,
              startRotZ,
            );
          }
        }
      }
    }

    if (!caughtSeq.active && attackerSnap && !playerPose.isHidden) {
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
        const startRotX = attackerMeshRef?.root.rotation.x ?? 0;
        const startRotZ = attackerMeshRef?.root.rotation.z ?? 0;
        const pullData = animSpot
          ? controller.beginPullOutFromHiding(attackerSnap.x, attackerSnap.z)
          : null;
        if (pullData && pullData.kind !== 'bed') {
          hideCheck.clearActiveCheck();
          caughtSeq.beginPullOut(
            pullData,
            attackerSnap.x,
            attackerSnap.y,
            attackerSnap.z,
            attackerEyeHeight,
            attackerMeshRef,
            camera,
            startRotX,
            startRotZ,
          );
        } else if (pullData && pullData.kind === 'bed') {
          hideCheck.clearActiveCheck();
          caughtSeq.beginUnderbed(
            attackerSnap.x,
            attackerSnap.z,
            attackerSnap.x,
            attackerSnap.z,
            pullData.floorY,
            attackerMeshRef,
            camera,
            startRotX,
            startRotZ,
          );
        } else {
          caughtSeq.beginStanding(
            attackerSnap.x,
            attackerSnap.y,
            attackerSnap.z,
            attackerEyeHeight,
            playerPose.feetY,
            attackerMeshRef,
            camera,
            startRotX,
            startRotZ,
          );
        }
      }
    }

    const isHighMode = highMode.getMode() === 'too_high';
    const dreadDt = Math.min(Math.max(dt, 0), 0.05);
    if (!caughtSeq.active && !isHighMode && playerPose.isHidden && hideCheck.activeStandAnxiety > 0) {
      if (!hideDreadFovActive) {
        hideDreadFov = camera.fov;
        hideDreadFovActive = true;
      }
      if (!hideDreadLookActive) {
        hideDreadQuat.copy(camera.quaternion);
        hideDreadLookActive = true;
      }
      const eased =
        hideCheck.activeStandAnxiety *
        hideCheck.activeStandAnxiety *
        (3 - 2 * hideCheck.activeStandAnxiety);
      const lubDub = Math.pow(Math.max(0, Math.sin(hideCheck.activeStandTime * 6.8)), 8) * 1.8;
      // Track FOV in hideDreadFov so controller.update() resetting camera.fov cannot wipe progress
      const targetFov = Math.max(
        26,
        CONTROLLER_CONSTANTS.FOV - (8 + 25 * eased + lubDub),
      );
      hideDreadFov += (targetFov - hideDreadFov) * (1 - Math.exp(-dreadDt * 3.8));
      camera.fov = hideDreadFov;
      camera.updateProjectionMatrix();

      // Smoothly turn the camera toward the standing AI's eyes using persistent hideDreadQuat
      hideDreadLookTarget.set(
        hideCheck.activeStandLookX,
        hideCheck.activeStandLookY,
        hideCheck.activeStandLookZ,
      );
      if (hideDreadLookTarget.distanceToSquared(camera.position) > 1e-4) {
        hideDreadLookMat.lookAt(camera.position, hideDreadLookTarget, hideDreadUp);
        hideDreadTargetQuat.setFromRotationMatrix(hideDreadLookMat);
        hideDreadQuat.slerp(hideDreadTargetQuat, 1 - Math.exp(-dreadDt * 3.2));
      }
      camera.quaternion.copy(hideDreadQuat);
    } else if (!caughtSeq.active) {
      if (hideDreadFovActive) {
        const targetFov = CONTROLLER_CONSTANTS.FOV;
        hideDreadFov += (targetFov - hideDreadFov) * (1 - Math.exp(-dreadDt * 2.2));
        if (Math.abs(hideDreadFov - targetFov) < 0.08) {
          hideDreadFov = targetFov;
          hideDreadFovActive = false;
        }
        camera.fov = hideDreadFov;
        camera.updateProjectionMatrix();
      }
      if (hideDreadLookActive) {
        if (!playerPose.isHidden) {
          hideDreadLookActive = false;
        } else {
          hideDreadQuat.slerp(camera.quaternion, 1 - Math.exp(-dreadDt * 2.4));
          if (hideDreadQuat.angleTo(camera.quaternion) < 0.004) {
            hideDreadLookActive = false;
          } else {
            camera.quaternion.copy(hideDreadQuat);
          }
        }
      }
      if (aiSnapshot.isStunned) {
        stunAnimClock += dreadDt;
        enemyMesh.setStunned?.(true, stunAnimClock);
      } else if (stunAnimClock !== 0) {
        stunAnimClock = 0;
        enemyMesh.setStunned?.(false, 0);
      }
    } else {
      if (stunAnimClock !== 0) {
        stunAnimClock = 0;
        enemyMesh.setStunned?.(false, 0);
      }
      if (hideDreadFovActive) {
        hideDreadFovActive = false;
        hideDreadFov = CONTROLLER_CONSTANTS.FOV;
      }
      hideDreadLookActive = false;
    }

    const rawEscLevel = aiSnapshot.escalationLevel ?? 0;
    const liveEscLevel = Number.isFinite(rawEscLevel) ? Math.min(1, Math.max(0, rawEscLevel)) : 0;
    const liveEscTier = aiSnapshot.escalationTier ?? 'calm';
    if (
      isHighModeEarly &&
      !caughtSeq.active &&
      liveEscTier === 'paranoid' &&
      prevEscTierHigh !== 'paranoid'
    ) {
      showHighPrompt(pickGeekedPrompt(), 'event');
      aiSmokeCooldown = Math.min(aiSmokeCooldown, 8.0 + Math.random() * 4.0);
    }
    prevEscTierHigh = liveEscTier;
    const rawQuietProg = aiSnapshot.escalationQuietProgress ?? 1;
    const liveEscQuietProgress = Number.isFinite(rawQuietProg)
      ? Math.min(1, Math.max(0, rawQuietProg))
      : 1;
    const rawQuietRem = aiSnapshot.escalationQuietRemainingSec ?? 0;
    const liveEscQuietRemainingSec = Number.isFinite(rawQuietRem) ? Math.max(0, rawQuietRem) : 0;
    const liveEscCooling = Boolean(aiSnapshot.escalationCooling);
    const escDiff = liveEscLevel - rawLastEscLevel;
    rawLastEscLevel = liveEscLevel;
    let nextEscDelta: -1 | 0 | 1 = prevEscalationDelta;
    if (escDiff > 0.00004) {
      nextEscDelta = 1;
      escTrendHoldTimer = 0.45;
    } else if (liveEscCooling || escDiff < -0.00002) {
      nextEscDelta = -1;
      escTrendHoldTimer = 0.25;
    } else {
      escTrendHoldTimer = Math.max(0, escTrendHoldTimer - Math.min(Math.max(dt, 0), 0.1));
      if (escTrendHoldTimer <= 0) {
        nextEscDelta = 0;
      }
    }

    if (caughtSeq.active) {
      state.isTrapped = false;
      state.canRemoveTrap = false;
      state.trapEscapeProgress = 0;
      state.trapAutoReleaseRemainingSec = 0;
      state.trapAutoReleaseProgress = 0;
      heldTrapKeys.clear();
      isTrapMouseHeld = false;
      controller.setTrapped(false);
    }

    controller.setChased(anyChasing && !caughtSeq.active);

    let liveAimingAtEnemy = false;
    if (!caughtSeq.active && !playerPose.isHidden) {
      const heldForAim = controller.getHeldItem();
      if (heldForAim && (heldForAim.usesRemaining ?? 0) > 0) {
        const heldKind = heldForAim.kind;
        if (heldKind === 'shotgun' || (heldKind === 'pepper_spray' && aiSnapshot.enabled && !aiSnapshot.ghostMode)) {
          camera.getWorldDirection(sprayForwardVec).normalize();
          const qCamX = Math.round(camera.position.x * 200);
          const qCamY = Math.round(camera.position.y * 200);
          const qCamZ = Math.round(camera.position.z * 200);
          const qDirX = Math.round(sprayForwardVec.x * 500);
          const qDirY = Math.round(sprayForwardVec.y * 500);
          const qDirZ = Math.round(sprayForwardVec.z * 500);
          const qEx = Math.round(aiSnapshot.x * 200);
          const qEy = Math.round(aiSnapshot.y * 200);
          const qEz = Math.round(aiSnapshot.z * 200);
          const qOx = Math.round(owlState.x * 200);
          const qOy = Math.round(owlState.y * 200);
          const qOz = Math.round(owlState.z * 200);
          const owlVanishedNow = owl.isVanished();
          const aimFlags =
            (aiSnapshot.enabled ? 1 : 0) |
            (aiSnapshot.ghostMode ? 2 : 0) |
            (owlVanishedNow ? 4 : 0);
          const doorsMoving = state.isDoorAnimating || prevState.isDoorAnimating;

          if (
            !doorsMoving &&
            aimCacheValid &&
            aimCacheKind === heldKind &&
            aimCacheFlags === aimFlags &&
            aimCacheCamX === qCamX &&
            aimCacheCamY === qCamY &&
            aimCacheCamZ === qCamZ &&
            aimCacheDirX === qDirX &&
            aimCacheDirY === qDirY &&
            aimCacheDirZ === qDirZ &&
            aimCacheEx === qEx &&
            aimCacheEy === qEy &&
            aimCacheEz === qEz &&
            aimCacheOx === qOx &&
            aimCacheOy === qOy &&
            aimCacheOz === qOz
          ) {
            liveAimingAtEnemy = aimCacheResult;
          } else {
            if (heldKind === 'shotgun') {
              const aimOwl =
                !owlVanishedNow &&
                testShotgunOwlHit(
                  camera.position.x,
                  camera.position.y,
                  camera.position.z,
                  sprayForwardVec.x,
                  sprayForwardVec.y,
                  sprayForwardVec.z,
                ) !== null;
              const aimEnemy =
                aiSnapshot.enabled &&
                !aiSnapshot.ghostMode &&
                testShotgunEnemyHit(
                  camera.position.x,
                  camera.position.y,
                  camera.position.z,
                  sprayForwardVec.x,
                  sprayForwardVec.y,
                  sprayForwardVec.z,
                ) !== null;
              liveAimingAtEnemy = aimOwl || aimEnemy;
            } else {
              liveAimingAtEnemy = canPepperSprayHitAim(playerPose.feetY);
            }
            aimCacheValid = !doorsMoving;
            aimCacheKind = heldKind;
            aimCacheFlags = aimFlags;
            aimCacheResult = liveAimingAtEnemy;
            aimCacheCamX = qCamX;
            aimCacheCamY = qCamY;
            aimCacheCamZ = qCamZ;
            aimCacheDirX = qDirX;
            aimCacheDirY = qDirY;
            aimCacheDirZ = qDirZ;
            aimCacheEx = qEx;
            aimCacheEy = qEy;
            aimCacheEz = qEz;
            aimCacheOx = qOx;
            aimCacheOy = qOy;
            aimCacheOz = qOz;
          }
        }
      }
    } else {
      aimCacheValid = false;
    }

    emitAiChange(
      aiSnapshot.enabled,
      highestState,
      anyCanAttack,
      aiSnapshot.ghostMode,
      caughtSeq.active,
      caughtSeq.active ? 'hit' : 'none',
      liveEscLevel,
      liveEscTier,
      nextEscDelta,
      liveEscQuietProgress,
      liveEscQuietRemainingSec,
      liveEscCooling,
      Boolean(aiSnapshot.isStunned),
      Boolean(aiSnapshot.isBlinded),
      aiSnapshot.stunRemainingSec ?? 0,
      aiSnapshot.blindRemainingSec ?? 0,
      Boolean(aiSnapshot.isCursedRaged),
      liveAimingAtEnemy,
    );

    const recoveryCount = controller.getItemRecoveryCount();
    const heldItemChanged = state.hasHeldItem !== prevState.hasHeldItem;
    const sceneDynamic =
      state.isLockerAnimating ||
      prevState.isLockerAnimating ||
      state.isCabinetAnimating ||
      prevState.isCabinetAnimating ||
      state.isChestAnimating ||
      prevState.isChestAnimating ||
      state.isDoorAnimating ||
      prevState.isDoorAnimating ||
      controller.isItemDropping() ||
      (owlState.phase !== 'perched' && owlState.phase !== 'vanished') ||
      recoveryCount !== prevRecoveryCount;
    if (!isSoftwareGl && rendererCfg.shadowsEnabled) {
      if (heldItemChanged || itemTrapPinnedThisFrame) {
        renderer.shadowMap.needsUpdate = true;
        shadowThrottleTimer = 0;
      } else if (sceneDynamic) {
        const mustUpdateShadow =
          !wasSceneDynamic ||
          recoveryCount !== prevRecoveryCount ||
          shadowThrottleTimer >= 0.05;
        if (mustUpdateShadow) {
          renderer.shadowMap.needsUpdate = true;
          shadowThrottleTimer = 0;
        } else {
          shadowThrottleTimer += Math.max(0, Math.min(dt, 0.05));
        }
      } else if (wasSceneDynamic) {
        // Immediate crisp shadow update once dynamic motion settles
        renderer.shadowMap.needsUpdate = true;
        shadowThrottleTimer = 0;
      }
    }
    wasSceneDynamic = sceneDynamic;
    prevRecoveryCount = recoveryCount;

    // Proximity-based camera shake and darkness vignette active STRICTLY during active chase.
    const shakeDt = Math.min(Math.max(dt, 0), 0.05);
    let targetShake = 0;
    let targetDark = 0;
    if (aiSnapshot.enabled && !aiSnapshot.ghostMode && !caughtSeq.active && !isHighMode && anyChasing) {
      const dx = aiSnapshot.x - playerPose.posX;
      const dy = aiSnapshot.y + 0.9 - camera.position.y;
      const dz = aiSnapshot.z - playerPose.posZ;
      const aiDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const maxChaseFxDist = 4.2;
      const minChaseFxDist = 0.9;
      if (aiDist < maxChaseFxDist) {
        const norm = Math.min(
          1,
          Math.max(0, 1 - (aiDist - minChaseFxDist) / (maxChaseFxDist - minChaseFxDist)),
        );
        targetShake = norm * norm * 1.35 * (playerPose.isHidden ? 0.65 : 1.0);
        if (targetShake > 1.35) targetShake = 1.35;
        targetDark = Math.pow(norm, 1.35) * (playerPose.isHidden ? 0.72 : 1.0);
        if (targetDark > 0.96) targetDark = 0.96;
      }
    }
    const shakeRate = targetShake > aiShakeIntensity ? 7.5 : 5.5;
    aiShakeIntensity += (targetShake - aiShakeIntensity) * (1 - Math.exp(-shakeDt * shakeRate));
    if (aiShakeIntensity < 0.002 && targetShake === 0) aiShakeIntensity = 0;

    const darkRate = targetDark > chaseDarkIntensity ? 6.2 : 3.2;
    chaseDarkIntensity += (targetDark - chaseDarkIntensity) * (1 - Math.exp(-shakeDt * darkRate));
    if (chaseDarkIntensity < 0.003 && targetDark === 0) chaseDarkIntensity = 0;
    if (Math.abs(chaseDarkIntensity - lastAppliedDarkOpacity) >= 0.004) {
      lastAppliedDarkOpacity = chaseDarkIntensity;
      chaseDarkOverlay.style.opacity = chaseDarkIntensity.toFixed(3);
    }

    const cursedTarget =
      holdingCursedItem && !caughtSeq.active && !isHighMode
        ? 0.58 + 0.22 * (0.5 + 0.5 * Math.sin(cursedPulseClock * 4.2))
        : 0;
    if (holdingCursedItem) cursedPulseClock += shakeDt;
    cursedOverlayAlpha += (cursedTarget - cursedOverlayAlpha) * (1 - Math.exp(-shakeDt * (holdingCursedItem ? 5.0 : 4.0)));
    if (cursedOverlayAlpha < 0.004 && cursedTarget === 0) cursedOverlayAlpha = 0;
    if (Math.abs(cursedOverlayAlpha - lastAppliedCursedOpacity) >= 0.004) {
      lastAppliedCursedOpacity = cursedOverlayAlpha;
      cursedOverlay.style.opacity = cursedOverlayAlpha.toFixed(3);
    }

    // Locker-style floaty camera drift + heartbeat FOV pulse while hiding or while the blood overlay is visible/fading
    if (!caughtSeq.active) {
      if (state.isTrapped) {
        bloodFloatHoldTimer = Math.max(bloodFloatHoldTimer, 3.5);
        bloodFloatFadeRate = 0.36;
      } else if (state.isHardLanding) {
        bloodFloatHoldTimer = Math.max(bloodFloatHoldTimer, 2.0);
        bloodFloatFadeRate = Math.min(bloodFloatHoldTimer > 2.05 ? bloodFloatFadeRate : 0.55, 0.55);
      } else if (bloodFloatHoldTimer > 0) {
        bloodFloatHoldTimer = Math.max(0, bloodFloatHoldTimer - shakeDt);
      }
    } else {
      bloodFloatHoldTimer = 0;
    }
    const targetBloodFloat =
      caughtSeq.active || isHighMode
        ? 0
        : state.isTrapped
          ? 1.0
          : state.isHardLanding
            ? 0.92
            : bloodFloatHoldTimer > 0
              ? 0.8
              : playerPose.isHidden
                ? Math.max(anyChasing ? 0.72 : 0.58, hideCheck.activeStandAnxiety)
                : 0;
    const bloodFloatRate =
      targetBloodFloat > bloodFloatIntensity ? 3.8 : playerPose.isHidden ? 2.0 : bloodFloatFadeRate;
    bloodFloatIntensity +=
      (targetBloodFloat - bloodFloatIntensity) * (1 - Math.exp(-shakeDt * bloodFloatRate));
    if (bloodFloatIntensity < 0.003 && targetBloodFloat === 0) bloodFloatIntensity = 0;

    const kickAmt = shotgunCameraKick * shotgunCameraKick;
    const applyShake = aiShakeIntensity > 0.002 || kickAmt > 0.002 || bloodFloatIntensity > 0.003;
    let activeGlowFrustum = frameFrustum;
    let activeGlowProjScreenMat = frameProjScreenMat;
    let appliedFloatFov = false;
    if (applyShake) {
      aiShakeClock += shakeDt;
      if (bloodFloatIntensity > 0.003) bloodFloatClock += shakeDt;
      savedCamPos.copy(camera.position);
      savedCamQuat.copy(camera.quaternion);
      savedCamFov = camera.fov;
      const s = aiShakeIntensity;
      const t = aiShakeClock;
      const bf = bloodFloatIntensity;
      const bt = bloodFloatClock;
      const posAmp = 0.011 * s + 0.024 * kickAmt;
      const rotAmp = 0.004 * s;
      const floatX = (Math.sin(bt * 1.15) * 0.018 + Math.sin(bt * 2.15 + 1.2) * 0.007) * bf;
      const floatY = (Math.sin(bt * 0.95 + 0.6) * 0.022 + Math.cos(bt * 1.85) * 0.008) * bf;
      const floatPitch = (Math.cos(bt * 0.88 - 0.35) * 0.016 + Math.sin(bt * 1.92) * 0.0055) * bf;
      const floatYaw = (Math.sin(bt * 0.72 + 0.9) * 0.015 + Math.cos(bt * 1.64) * 0.0045) * bf;
      const floatRoll = (Math.sin(bt * 0.82) * 0.03 + Math.sin(bt * 1.76 + 0.5) * 0.009) * bf;
      const jx = (Math.sin(t * 23.7) * 0.6 + Math.sin(t * 41.3 + 1.1) * 0.4) * posAmp + floatX;
      const jy = (Math.sin(t * 29.1 + 2.3) * 0.65 + Math.cos(t * 53.9) * 0.35) * posAmp + floatY;
      shakeRightVec.set(1, 0, 0).applyQuaternion(camera.quaternion);
      shakeUpVec.set(0, 1, 0).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(shakeRightVec, jx).addScaledVector(shakeUpVec, jy);
      shakeOffsetEuler.set(
        Math.sin(t * 26.3 + 0.7) * rotAmp * 0.85 + 0.21 * kickAmt + floatPitch,
        Math.sin(t * 19.9 + 1.8) * rotAmp * 0.65 + (Math.sin(t * 47.0) * 0.014 * kickAmt) + floatYaw,
        Math.sin(t * 33.1 + 0.4) * rotAmp + (Math.cos(t * 37.0) * 0.018 * kickAmt) + floatRoll,
      );
      shakeOffsetQuat.setFromEuler(shakeOffsetEuler);
      camera.quaternion.multiply(shakeOffsetQuat);
      if (bf > 0.003 && !hideDreadFovActive && !isHighMode) {
        const lubDub = Math.pow(Math.max(0, Math.sin(bt * 5.6)), 8) * 1.6;
        const slowBreath = (0.5 + 0.5 * Math.sin(bt * 1.15 - 0.5)) * 2.2;
        const fovShift = (slowBreath + lubDub) * bf;
        if (fovShift > 0.01) {
          camera.fov = Math.max(26, savedCamFov - fovShift);
          camera.updateProjectionMatrix();
          appliedFloatFov = true;
        }
      }
      camera.updateMatrixWorld();
      shakeProjScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      shakeFrustum.setFromProjectionMatrix(shakeProjScreenMat);
      activeGlowFrustum = shakeFrustum;
      activeGlowProjScreenMat = shakeProjScreenMat;
    }

    highMode.update(
      shakeDt,
      camera,
      playerPose.isHidden || isHideAnimating,
      caughtSeq.active,
      risingFog.isActive(),
      state.isSquinting,
    );
    enemyMesh.setJointVisible?.(isHighMode);
    enemyMesh.updateJoint?.(shakeDt);
    worldSmoke.update(shakeDt);

    const highCamRes = highMode.applyCameraEffect(
      camera,
      viewModelCamera,
      hideDreadFovActive,
    );
    if (highCamRes.applied) {
      shakeProjScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      shakeFrustum.setFromProjectionMatrix(shakeProjScreenMat);
      activeGlowFrustum = shakeFrustum;
      activeGlowProjScreenMat = shakeProjScreenMat;
    }

    enemyMesh.setViewPosition?.(camera.position.x, camera.position.z);

    renderer.clear();
    if (rendererCfg.pickupGlowEnabled && built.pickups.length > 0) {
      glowPass.hideProxySprites(built.pickups);
      renderer.render(scene, camera);
      glowPass.restoreProxySprites();
      glowPass.render(
        renderer,
        scene,
        camera,
        built.pickups,
        sceneDynamic || heldItemChanged || itemTrapPinnedThisFrame || trapManager.isAnyAnimating(),
        activeGlowFrustum,
        activeGlowProjScreenMat,
        lastW,
        lastH,
      );
    } else {
      renderer.render(scene, camera);
    }
    if (controller.isViewModelVisible() || highMode.hasVisibleViewModel()) {
      viewModelCamera.quaternion.copy(camera.quaternion);
      viewModelCamera.updateMatrixWorld();
      renderer.clearDepth();
      renderer.render(viewModelScene, viewModelCamera);
    }
    if (highCamRes.applied) {
      highMode.restoreCamera(camera, viewModelCamera, highCamRes.appliedFov);
    }
    if (applyShake) {
      camera.position.copy(savedCamPos);
      camera.quaternion.copy(savedCamQuat);
      if (appliedFloatFov) {
        camera.fov = savedCamFov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    }

    if (hasStateChanged(state, prevState)) {
      Object.assign(prevState, state);
      onStateChange({ ...state });
    }

    scheduleNextFrame();
  };

  frameId = requestAnimationFrame(tick);

  return {
    controller,
    enemyAI,
    enemyMesh,
    owl,
    owlMesh,
    risingFog,
    emitNoise,
    setAiEnabled: (enabled: boolean) => {
      enemyAI.setEnabled(enabled);
      if (!enabled) controller.setChased(false);
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        caughtSeq.active,
        prevCaughtPhase,
      );
    },
    isAiEnabled: () => enemyAI.isEnabled(),
    toggleAi: () => {
      const next = enemyAI.toggle();
      if (!next) controller.setChased(false);
      emitAiChange(
        next,
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        caughtSeq.active,
        prevCaughtPhase,
      );
      return next;
    },
    setGhostMode: (ghost: boolean) => {
      enemyAI.setGhostMode(ghost);
      if (ghost) controller.setChased(false);
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        enemyAI.isGhostMode(),
        caughtSeq.active,
        prevCaughtPhase,
      );
    },
    isGhostMode: () => enemyAI.isGhostMode(),
    toggleGhostMode: () => {
      const next = enemyAI.toggleGhostMode();
      if (next) controller.setChased(false);
      emitAiChange(
        enemyAI.isEnabled(),
        enemyAI.getState(),
        false,
        next,
        caughtSeq.active,
        prevCaughtPhase,
      );
      return next;
    },
    setGameMode: (mode: GameMode) => {
      highMode.setMode(mode);
      const next = highMode.getMode();
      applyHighModeVisuals(next === 'too_high');
      activeToastTimer = HIGH_TOAST_VISIBLE_SEC;
      activeToastPriority = 2;
      timeSinceLastToast = 0;
      options.onGameModeChange?.(next);
    },
    getGameMode: () => highMode.getMode(),
    toggleGameMode: () => {
      const next = highMode.toggleMode();
      applyHighModeVisuals(next === 'too_high');
      activeToastTimer = HIGH_TOAST_VISIBLE_SEC;
      activeToastPriority = 2;
      timeSinceLastToast = 0;
      options.onGameModeChange?.(next);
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
      window.removeEventListener('keydown', onTrapEscapeKeyDown);
      window.removeEventListener('keyup', onTrapEscapeKeyUp);
      window.removeEventListener('mousedown', onTrapEscapeMouseDown);
      window.removeEventListener('mouseup', onTrapEscapeMouseUp);
      window.removeEventListener('pointercancel', onTrapEscapeBlur);
      window.removeEventListener('blur', onTrapEscapeBlur);
      document.removeEventListener('visibilitychange', onTrapEscapeVisibility);
      heldTrapKeys.clear();
      isTrapMouseHeld = false;
      highMode.dispose();
      worldSmoke.dispose();
      trapManager.dispose();
      sprayFx.dispose();
      shotgunFx.dispose();
      controller.setOnUseItem(null);
      controller.dispose();
      enemyMesh.dispose();
      owlMesh.dispose();
      risingFog.dispose();
      built.dispose();
      glowPass.dispose();
      lighting.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      if (chaseDarkOverlay.parentElement === container) {
        container.removeChild(chaseDarkOverlay);
      }
      if (cursedOverlay.parentElement === container) {
        container.removeChild(cursedOverlay);
      }
    },
  };
}
