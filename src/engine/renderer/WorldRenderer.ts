import * as THREE from 'three';
import { IceScreamController } from '../controller/IceScreamController';
import { buildMovementTestScene } from '../scene/SceneBuilder';
import { ControllerState } from '../types';
import { detectSoftwareGl, scheduleAfterDraw } from './glUtils';
import { setupSceneLighting } from './lighting';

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
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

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

  const built = buildMovementTestScene(scene, renderer);
  const controller = new IceScreamController(
    camera,
    canvas,
    built.colliders,
    built.vaultWalls,
    built.lockers,
  );

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', handleResize);

  let lastTime = performance.now();
  let frameId = 0;
  let disposed = false;
  let prevLocked = false;
  let prevCrouched = false;
  let prevBlocked = false;
  let prevCanVault = false;
  let prevVaulting = false;
  let prevCanHide = false;
  let prevHiding = false;
  let prevLockerAnim = false;

  const tick = () => {
    if (disposed) return;
    const now = performance.now();
    const dt = (now - lastTime) * 0.001;
    lastTime = now;

    const state = controller.update(dt);
    if (!isSoftwareGl && (state.isLockerAnimating || prevLockerAnim)) {
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.render(scene, camera);

    if (
      state.isPointerLocked !== prevLocked ||
      state.isCrouched !== prevCrouched ||
      state.isCrouchBlocked !== prevBlocked ||
      state.canVault !== prevCanVault ||
      state.isVaulting !== prevVaulting ||
      state.canHide !== prevCanHide ||
      state.isHiding !== prevHiding ||
      state.isLockerAnimating !== prevLockerAnim
    ) {
      prevLocked = state.isPointerLocked;
      prevCrouched = state.isCrouched;
      prevBlocked = state.isCrouchBlocked;
      prevCanVault = state.canVault;
      prevVaulting = state.isVaulting;
      prevCanHide = state.canHide;
      prevHiding = state.isHiding;
      prevLockerAnim = state.isLockerAnimating;
      onStateChange({ ...state });
    }

    if (isSoftwareGl) {
      scheduleAfterDraw(
        renderer,
        () => disposed,
        (id) => {
          frameId = id;
        },
        tick,
      );
    } else {
      frameId = requestAnimationFrame(tick);
    }
  };

  frameId = requestAnimationFrame(tick);

  return {
    dispose: () => {
      disposed = true;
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
