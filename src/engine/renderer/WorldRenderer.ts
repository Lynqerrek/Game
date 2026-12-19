import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from '../controller/constants';
import { IceScreamController } from '../controller/IceScreamController';
import { createDefaultControllerState } from '../controller/state';
import { buildMovementTestScene } from '../scene/SceneBuilder';
import { ControllerState } from '../types';
import { detectSoftwareGl, scheduleAfterDraw } from './glUtils';
import { setupSceneLighting, setupViewModelLighting } from './lighting';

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

export interface WorldEngineHandle {
  dispose: () => void;
}

export function createWorldEngine(
  container: HTMLElement,
  onStateChange: (state: ControllerState) => void,
): WorldEngineHandle {
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    stencil: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  scene.background = new THREE.Color(0x181d26);
  scene.fog = new THREE.FogExp2(0x181d26, 0.025);

  const lighting = setupSceneLighting(scene, renderer, isSoftwareGl);

  const camera = new THREE.PerspectiveCamera(
    IceScreamController.FOV,
    lastW / lastH,
    0.08,
    120,
  );
  scene.add(camera);

  // Dedicated viewmodel scene & fixed-FOV camera so held items never clip into walls or warp with world FOV
  const viewModelScene = new THREE.Scene();
  setupViewModelLighting(viewModelScene, lighting.envTex);
  const viewModelCamera = new THREE.PerspectiveCamera(
    CONTROLLER_CONSTANTS.VIEWMODEL_FOV,
    lastW / lastH,
    0.02,
    5,
  );
  viewModelScene.add(viewModelCamera);

  const built = buildMovementTestScene(scene, renderer);
  const controller = new IceScreamController(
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
    const recoveryCount = controller.getItemRecoveryCount();
    if (
      !isSoftwareGl &&
      (state.isLockerAnimating ||
        prevState.isLockerAnimating ||
        state.isCabinetAnimating ||
        prevState.isCabinetAnimating ||
        state.isChestAnimating ||
        prevState.isChestAnimating ||
        state.isDoorAnimating ||
        prevState.isDoorAnimating ||
        state.hasHeldItem !== prevState.hasHeldItem ||
        controller.isItemDropping() ||
        recoveryCount !== prevRecoveryCount)
    ) {
      renderer.shadowMap.needsUpdate = true;
    }
    prevRecoveryCount = recoveryCount;

    renderer.clear();
    renderer.render(scene, camera);
    if (controller.isViewModelVisible()) {
      viewModelCamera.quaternion.copy(camera.quaternion);
      viewModelCamera.updateMatrixWorld(true);
      renderer.clearDepth();
      renderer.render(viewModelScene, viewModelCamera);
    }

    if (hasStateChanged(state, prevState)) {
      Object.assign(prevState, state);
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
    dispose: () => {
      disposed = true;
      cancelScheduledDraw?.();
      cancelScheduledDraw = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      controller.dispose();
      built.dispose();
      lighting.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    },
  };
}
