import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from '../../src/engine/controller/constants';
import { IceScreamController } from '../../src/engine/controller/IceScreamController';
import { PlayerMotionState } from '../../src/engine/controller/state';
import { buildMovementTestScene, BuiltScene } from '../../src/engine/scene/SceneBuilder';
import { ColliderBox, ControllerState } from '../../src/engine/types';

type ListenerMap = Map<string, Set<(event: unknown) => void>>;

class MockEventTarget {
  private readonly listeners: ListenerMap = new Map();

  public addEventListener(type: string, cb: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }

  public removeEventListener(type: string, cb: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(cb);
  }

  public emit(type: string, event: Record<string, unknown> = {}): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const cb of set) {
      cb({
        preventDefault: () => {},
        ...event,
      });
    }
  }
}

function createNoopCanvasContext(): Record<string, unknown> {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    fillText: () => {},
    setLineDash: () => {},
  };
}

export interface MockDomEnv {
  windowTarget: MockEventTarget;
  documentTarget: MockEventTarget & {
    pointerLockElement: unknown;
    exitPointerLock: () => void;
    createElement: (tag: string) => unknown;
  };
  canvasElement: MockEventTarget & {
    requestPointerLock: () => Promise<void>;
  };
  restore: () => void;
}

export function installMockDomEnv(): MockDomEnv {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;

  const windowTarget = new MockEventTarget();
  const canvasElement = Object.assign(new MockEventTarget(), {
    requestPointerLock: () => Promise.resolve(),
  });

  const docBase = new MockEventTarget();
  const documentTarget = Object.assign(docBase, {
    pointerLockElement: null as unknown,
    exitPointerLock: () => {
      documentTarget.pointerLockElement = null;
      documentTarget.emit('pointerlockchange');
    },
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 512,
          height: 512,
          getContext: () => createNoopCanvasContext(),
        };
      }
      return new MockEventTarget();
    },
  });

  (globalThis as Record<string, unknown>).window = windowTarget;
  (globalThis as Record<string, unknown>).document = documentTarget;

  return {
    windowTarget,
    documentTarget,
    canvasElement,
    restore: () => {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
      if (prevDocument === undefined) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        (globalThis as Record<string, unknown>).document = prevDocument;
      }
    },
  };
}

export interface ControllerTestRig {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  viewModelScene: THREE.Scene;
  viewModelCamera: THREE.PerspectiveCamera;
  built: BuiltScene;
  controller: IceScreamController;
  state: PlayerMotionState;
  lastPublicState: ControllerState;
  env: MockDomEnv;
  step: (frames?: number, dt?: number) => ControllerState;
  keyDown: (code: string, repeat?: boolean) => void;
  keyUp: (code: string) => void;
  tapKey: (code: string) => void;
  releaseAllKeys: () => void;
  look: (dx: number, dy: number) => void;
  teleport: (x: number, y: number, z: number, yaw?: number, pitch?: number) => void;
  dispose: () => void;
}

export function createFullSceneRig(): ControllerTestRig {
  const env = installMockDomEnv();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONTROLLER_CONSTANTS.FOV, 16 / 9, 0.08, 120);
  scene.add(camera);
  const viewModelScene = new THREE.Scene();
  const viewModelCamera = new THREE.PerspectiveCamera(
    CONTROLLER_CONSTANTS.VIEWMODEL_FOV,
    16 / 9,
    0.02,
    5,
  );
  viewModelScene.add(viewModelCamera);
  const mockRenderer = {
    capabilities: {
      getMaxAnisotropy: () => 4,
    },
  } as unknown as THREE.WebGLRenderer;

  const built = buildMovementTestScene(scene, mockRenderer);
  const controller = new IceScreamController(
    camera,
    env.canvasElement as unknown as HTMLElement,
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

  // Enable pointer lock so mouse look deltas work cleanly in simulation
  env.documentTarget.pointerLockElement = env.canvasElement;
  env.documentTarget.emit('pointerlockchange');

  const internalState = (controller as unknown as { state: PlayerMotionState }).state;
  let lastPublicState = controller.update(1 / 60);

  const step = (frames = 1, dt = 1 / 60): ControllerState => {
    for (let i = 0; i < frames; i++) {
      lastPublicState = controller.update(dt);
      scene.updateMatrixWorld(false);
      viewModelCamera.quaternion.copy(camera.quaternion);
      viewModelScene.updateMatrixWorld(false);
    }
    return lastPublicState;
  };

  const keyDown = (code: string, repeat = false) => {
    env.windowTarget.emit('keydown', { code, repeat });
  };

  const keyUp = (code: string) => {
    env.windowTarget.emit('keyup', { code });
  };

  const tapKey = (code: string) => {
    keyDown(code, false);
    keyUp(code);
  };

  const releaseAllKeys = () => {
    env.windowTarget.emit('blur');
  };

  const look = (dx: number, dy: number) => {
    env.documentTarget.emit('mousemove', { movementX: dx, movementY: dy });
  };

  const teleport = (x: number, y: number, z: number, yaw = 0, pitch = 0) => {
    internalState.posX = x;
    internalState.feetY = y;
    internalState.posZ = z;
    internalState.fallPeakY = y;
    internalState.velX = 0;
    internalState.velY = 0;
    internalState.velZ = 0;
    internalState.isGrounded = true;
    internalState.yaw = yaw;
    internalState.pitch = pitch;
    camera.position.set(x, y + internalState.currentEyeHeight, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
  };

  const dispose = () => {
    controller.dispose();
    built.dispose();
    env.restore();
  };

  return {
    scene,
    camera,
    viewModelScene,
    viewModelCamera,
    built,
    controller,
    state: internalState,
    lastPublicState,
    env,
    step,
    keyDown,
    keyUp,
    tapKey,
    releaseAllKeys,
    look,
    teleport,
    dispose,
  };
}

export function assertAllFinite(rig: ControllerTestRig, label = ''): void {
  const { camera, state } = rig;
  const nums: Array<[string, number]> = [
    ['posX', state.posX],
    ['feetY', state.feetY],
    ['posZ', state.posZ],
    ['velX', state.velX],
    ['velY', state.velY],
    ['velZ', state.velZ],
    ['yaw', state.yaw],
    ['pitch', state.pitch],
    ['currentHeight', state.currentHeight],
    ['currentEyeHeight', state.currentEyeHeight],
    ['currentFov', state.currentFov],
    ['cam.x', camera.position.x],
    ['cam.y', camera.position.y],
    ['cam.z', camera.position.z],
    ['cam.fov', camera.fov],
    ['cam.rot.x', camera.rotation.x],
    ['cam.rot.y', camera.rotation.y],
    ['cam.rot.z', camera.rotation.z],
  ];
  for (const [name, val] of nums) {
    assert.ok(Number.isFinite(val), `${label} non-finite ${name}: ${val}`);
  }
}

export function maxHorizontalPenetration(
  x: number,
  feetY: number,
  z: number,
  height: number,
  colliders: ColliderBox[],
): { depth: number; collider: ColliderBox | null } {
  const r = CONTROLLER_CONSTANTS.RADIUS;
  const minY = feetY + CONTROLLER_CONSTANTS.STEP_OFFSET;
  const maxY = feetY + height;
  let worst = 0;
  let worstBox: ColliderBox | null = null;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.disabled || b.collisionMask === 'item' || b.maxY <= minY || b.minY >= maxY) continue;

    const closestX = Math.max(b.minX, Math.min(x, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dist = Math.hypot(x - closestX, z - closestZ);
    const depth = r - dist;
    if (depth > worst) {
      worst = depth;
      worstBox = b;
    }
  }
  return { depth: worst, collider: worstBox };
}
