import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface SceneLightingHandle {
  dispose: () => void;
}

export function setupSceneLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): SceneLightingHandle {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
  scene.environment = envTex;
  roomEnv.dispose();
  pmremGenerator.dispose();

  const hemi = new THREE.HemisphereLight(0xa3b8d9, 0x262930, 0.9);
  hemi.matrixAutoUpdate = false;
  hemi.updateMatrix();
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe8cc, 1.35);
  keyLight.position.set(12, 22, 10);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 55;
  keyLight.shadow.camera.left = -20;
  keyLight.shadow.camera.right = 20;
  keyLight.shadow.camera.top = 20;
  keyLight.shadow.camera.bottom = -20;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  keyLight.matrixAutoUpdate = false;
  keyLight.updateMatrix();
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7aa2d9, 0.5);
  rimLight.position.set(-14, 10, -14);
  rimLight.matrixAutoUpdate = false;
  rimLight.updateMatrix();
  scene.add(rimLight);

  return {
    dispose: () => {
      envTex.dispose();
    },
  };
}
