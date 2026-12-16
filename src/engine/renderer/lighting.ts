import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface SceneLightingHandle {
  envTex: THREE.Texture;
  dispose: () => void;
}

function addDirectionalRig(
  targetScene: THREE.Scene,
  withShadows: boolean,
): THREE.DirectionalLight {
  const hemi = new THREE.HemisphereLight(0xa3b8d9, 0x262930, 0.9);
  hemi.matrixAutoUpdate = false;
  hemi.updateMatrix();
  targetScene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe8cc, 1.35);
  keyLight.position.set(12, 22, 10);
  if (withShadows) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 55;
    keyLight.shadow.camera.left = -20;
    keyLight.shadow.camera.right = 20;
    keyLight.shadow.camera.top = 20;
    keyLight.shadow.camera.bottom = -20;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  keyLight.matrixAutoUpdate = false;
  keyLight.updateMatrix();
  targetScene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7aa2d9, 0.5);
  rimLight.position.set(-14, 10, -14);
  rimLight.matrixAutoUpdate = false;
  rimLight.updateMatrix();
  targetScene.add(rimLight);

  return keyLight;
}

export function setupSceneLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): SceneLightingHandle {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  // Dynamic import avoid: RoomEnvironment is lightweight and disposed immediately
  const envTex = createRoomEnvTexture(pmremGenerator);
  scene.environment = envTex;
  pmremGenerator.dispose();

  addDirectionalRig(scene, !isSoftwareGl);

  return {
    envTex,
    dispose: () => {
      envTex.dispose();
    },
  };
}

export function setupViewModelLighting(
  viewModelScene: THREE.Scene,
  envTex: THREE.Texture,
): void {
  viewModelScene.environment = envTex;
  addDirectionalRig(viewModelScene, false);
}

function createRoomEnvTexture(pmremGenerator: THREE.PMREMGenerator): THREE.Texture {
  const roomEnv = new RoomEnvironment();
  const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
  roomEnv.dispose();
  return envTex;
}
