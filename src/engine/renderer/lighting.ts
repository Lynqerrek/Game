import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DEFAULT_LIGHTING_CONFIG, LightingConfig } from '../modding/config';

export interface SceneLightingHandle {
  envTex: THREE.Texture;
  applyLighting: (config: LightingConfig) => void;
  dispose: () => void;
}

export function applySceneFog(scene: THREE.Scene, config: LightingConfig): void {
  scene.background = new THREE.Color(config.backgroundColor);
  if (config.fogMode === 'none') {
    scene.fog = null;
  } else if (config.fogMode === 'linear') {
    const near = Math.max(0, Number.isFinite(config.fogNear) ? config.fogNear : 4);
    const far = Math.max(near + 0.5, Number.isFinite(config.fogFar) ? config.fogFar : 28);
    scene.fog = new THREE.Fog(config.fogColor, near, far);
  } else {
    const density = Math.max(0, Number.isFinite(config.fogDensity) ? config.fogDensity : 0.025);
    scene.fog = new THREE.FogExp2(config.fogColor, density);
  }
}

interface RigRefs {
  hemi: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
}

function addDirectionalRig(
  targetScene: THREE.Scene,
  withShadows: boolean,
  config: LightingConfig,
): RigRefs {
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

  return { hemi, keyLight, rimLight };
}

function syncRig(rig: RigRefs, config: LightingConfig): void {
  rig.hemi.color.setHex(config.hemiSkyColor);
  rig.hemi.groundColor.setHex(config.hemiGroundColor);
  rig.hemi.intensity = config.hemiIntensity;
  rig.keyLight.color.setHex(config.keyLight.color);
  rig.keyLight.intensity = config.keyLight.intensity;
  rig.keyLight.position.set(
    config.keyLight.position[0],
    config.keyLight.position[1],
    config.keyLight.position[2],
  );
  rig.keyLight.updateMatrix();
  rig.rimLight.color.setHex(config.rimLight.color);
  rig.rimLight.intensity = config.rimLight.intensity;
  rig.rimLight.position.set(
    config.rimLight.position[0],
    config.rimLight.position[1],
    config.rimLight.position[2],
  );
  rig.rimLight.updateMatrix();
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

  const rig = addDirectionalRig(scene, !isSoftwareGl, config);

  return {
    envTex,
    applyLighting: (nextConfig: LightingConfig) => {
      applySceneFog(scene, nextConfig);
      renderer.toneMappingExposure = nextConfig.toneMappingExposure;
      syncRig(rig, nextConfig);
      renderer.shadowMap.needsUpdate = true;
    },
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
