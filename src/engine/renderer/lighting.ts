import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DEFAULT_LIGHTING_CONFIG, LightingConfig } from '../modding/config';

export interface SceneLightingHandle {
  envTex: THREE.Texture;
  dispose: () => void;
}

function addDirectionalRig(
  targetScene: THREE.Scene,
  withShadows: boolean,
  config: LightingConfig,
): THREE.DirectionalLight {
  const hemi = new THREE.HemisphereLight(
    config.hemiSkyColor,
    config.hemiGroundColor,
    config.hemiIntensity,
  );
  hemi.matrixAutoUpdate = false;
  hemi.updateMatrix();
  targetScene.add(hemi);

  const keyLight = new THREE.DirectionalLight(config.keyLight.color, config.keyLight.intensity);
  keyLight.position.set(
    config.keyLight.position[0],
    config.keyLight.position[1],
    config.keyLight.position[2],
  );
  if (withShadows) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(config.shadowMapSize, config.shadowMapSize);
    keyLight.shadow.camera.near = config.shadowNear;
    keyLight.shadow.camera.far = config.shadowFar;
    keyLight.shadow.camera.left = -config.shadowExtent;
    keyLight.shadow.camera.right = config.shadowExtent;
    keyLight.shadow.camera.top = config.shadowExtent;
    keyLight.shadow.camera.bottom = -config.shadowExtent;
    keyLight.shadow.bias = config.shadowBias;
    keyLight.shadow.normalBias = config.shadowNormalBias;
  }
  keyLight.matrixAutoUpdate = false;
  keyLight.updateMatrix();
  targetScene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(config.rimLight.color, config.rimLight.intensity);
  rimLight.position.set(
    config.rimLight.position[0],
    config.rimLight.position[1],
    config.rimLight.position[2],
  );
  rimLight.matrixAutoUpdate = false;
  rimLight.updateMatrix();
  targetScene.add(rimLight);

  return keyLight;
}

export function setupSceneLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  config: LightingConfig = DEFAULT_LIGHTING_CONFIG,
): SceneLightingHandle {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  // Dynamic import avoid: RoomEnvironment is lightweight and disposed immediately
  const envTex = createRoomEnvTexture(pmremGenerator);
  scene.environment = envTex;
  pmremGenerator.dispose();

  addDirectionalRig(scene, !isSoftwareGl, config);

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
  config: LightingConfig = DEFAULT_LIGHTING_CONFIG,
): void {
  viewModelScene.environment = envTex;
  addDirectionalRig(viewModelScene, false, config);
}

function createRoomEnvTexture(pmremGenerator: THREE.PMREMGenerator): THREE.Texture {
  const roomEnv = new RoomEnvironment();
  const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
  roomEnv.dispose();
  return envTex;
}
