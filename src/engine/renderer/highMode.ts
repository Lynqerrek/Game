import * as THREE from 'three';
import { DEFAULT_LIGHTING_CONFIG, type LightingConfig } from '../config';
import { CONTROLLER_CONSTANTS } from '../controller/constants';
import type { WorldSmokeSystem } from '../scene/worldSmoke';
import { createJointViewModel } from './jointViewModel';

export type GameMode = 'normal' | 'too_high';

const HIGH_FOV_BOOST = 14; // Steady dreamy wide FOV (65° -> ~79°)
const HIGH_PUFF_FOV_BONUS = 5; // Extra silky widen while puffing (~84°)
const HIGH_VIEWMODEL_FOV_BOOST = 4;
const HIGH_PARTICLE_COUNT = 160;

const HIGH_LIGHTING_CONFIG: Readonly<LightingConfig> = Object.freeze({
  ...DEFAULT_LIGHTING_CONFIG,
  backgroundColor: 0x242e25,
  fogMode: 'exp2',
  fogColor: 0x29342a,
  fogDensity: 0.072,
  toneMappingExposure: 1.15,
  hemiSkyColor: 0xd8e4bd,
  hemiGroundColor: 0x3b3426,
  hemiIntensity: 1.02,
  keyLight: Object.freeze({
    color: 0xffe4ad,
    intensity: 1.36,
    position: DEFAULT_LIGHTING_CONFIG.keyLight.position,
  }),
  rimLight: Object.freeze({
    color: 0x99cfa1,
    intensity: 0.6,
    position: DEFAULT_LIGHTING_CONFIG.rimLight.position,
  }),
});

const HIGH_THOUGHTS: readonly string[] = [
  "don't even trip dawg",
  'lol',
  'ez',
];

function pickRandom<T>(list: readonly T[], prev?: T): T {
  if (list.length <= 1) return list[0];
  let idx = Math.floor(Math.random() * list.length);
  if (prev !== undefined && list[idx] === prev) {
    idx = (idx + 1) % list.length;
  }
  return list[idx];
}

function createSoftHazeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(240, 248, 214, 0.92)');
    grad.addColorStop(0.35, 'rgba(186, 224, 174, 0.42)');
    grad.addColorStop(1, 'rgba(130, 180, 130, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export interface HighModeHandle {
  getMode: () => GameMode;
  setMode: (mode: GameMode) => void;
  toggleMode: () => GameMode;
  getBlend: () => number;
  hasVisibleViewModel: () => boolean;
  update: (
    dt: number,
    camera: THREE.PerspectiveCamera,
    isConcealed: boolean,
    isPaused: boolean,
    risingFogActive: boolean,
    holdingRmb: boolean,
  ) => void;
  applyCameraEffect: (
    camera: THREE.PerspectiveCamera,
    viewModelCamera: THREE.PerspectiveCamera,
    hideDreadFovActive: boolean,
  ) => { applied: boolean; appliedFov: boolean };
  restoreCamera: (
    camera: THREE.PerspectiveCamera,
    viewModelCamera: THREE.PerspectiveCamera,
    appliedFov: boolean,
  ) => void;
  dispose: () => void;
}

export function createHighModeController(
  container: HTMLElement,
  scene: THREE.Scene,
  _viewModelScene: THREE.Scene,
  viewModelCamera: THREE.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  smokeSystem: WorldSmokeSystem,
  applyLighting: (config: LightingConfig) => void,
  onToast: (text: string) => void,
  initialMode: GameMode = 'normal',
): HighModeHandle {
  let mode: GameMode = initialMode;
  let blend = initialMode === 'too_high' ? 1 : 0;
  let puffLevel = 0; // Extra dreamy boost while smoking the joint (0..1)
  let exhaleFlash = 0; // Soft brief dreamy bloom pulse when releasing smoke
  let clock = 0;
  let thoughtTimer = 28 + Math.random() * 24;
  let lastThought = '';
  let lastAppliedFilter = '';
  let lastAppliedHazeOpacity = -1;
  let lastAppliedLidOpacity = -1;
  let lastAppliedMistOpacity = -1;
  let lastAppliedExhaleOpacity = -1;
  let prevLightingAppliedMode: GameMode = 'normal';
  let lastRisingFogActive = false;

  const joint = createJointViewModel(smokeSystem, viewModelCamera);

  // Atmospheric overlays (GPU-only opacity/transform)
  const hazeOverlay = document.createElement('div');
  hazeOverlay.className = 'pointer-events-none absolute inset-0';
  hazeOverlay.style.opacity = '0';
  hazeOverlay.style.background =
    'radial-gradient(ellipse at center, rgba(168, 226, 152, 0.04) 42%, rgba(74, 128, 76, 0.18) 80%, rgba(28, 52, 30, 0.42) 100%)';
  hazeOverlay.style.willChange = 'opacity';
  container.appendChild(hazeOverlay);

  const mistOverlay = document.createElement('div');
  mistOverlay.className = 'pointer-events-none absolute inset-0 high-mist-drift';
  mistOverlay.style.opacity = '0';
  mistOverlay.style.willChange = 'opacity, transform';
  container.appendChild(mistOverlay);

  // Soft white-sage smoke veil that blooms softly while holding/releasing RMB
  const exhaleOverlay = document.createElement('div');
  exhaleOverlay.className = 'pointer-events-none absolute inset-0';
  exhaleOverlay.style.opacity = '0';
  exhaleOverlay.style.background =
    'radial-gradient(ellipse at center, rgba(224, 236, 220, 0.26) 0%, rgba(206, 222, 204, 0.14) 52%, rgba(190, 210, 190, 0) 86%)';
  exhaleOverlay.style.willChange = 'opacity';
  container.appendChild(exhaleOverlay);

  // Cozy heavy eyelids overlay (subtle resting, deepens softly while holding RMB)
  const lidOverlay = document.createElement('div');
  lidOverlay.className = 'pointer-events-none absolute inset-0 flex flex-col justify-between';
  lidOverlay.style.opacity = '0';
  lidOverlay.style.willChange = 'opacity';
  const topLid = document.createElement('div');
  topLid.style.height = '22vh';
  topLid.style.background =
    'linear-gradient(to bottom, rgba(10, 16, 10, 0.9) 0%, rgba(16, 28, 16, 0.42) 55%, rgba(16, 28, 16, 0) 100%)';
  const botLid = document.createElement('div');
  botLid.style.height = '18vh';
  botLid.style.background =
    'linear-gradient(to top, rgba(10, 16, 10, 0.86) 0%, rgba(16, 28, 16, 0.36) 55%, rgba(16, 28, 16, 0) 100%)';
  lidOverlay.appendChild(topLid);
  lidOverlay.appendChild(botLid);
  container.appendChild(lidOverlay);

  // Floating 3D warm haze motes animated purely in vertex shader (0 CPU loop / 0 GPU upload per frame)
  const particleTex = createSoftHazeTexture();
  const particleBaseOffsets = new Float32Array(HIGH_PARTICLE_COUNT * 3);
  const particlePhases = new Float32Array(HIGH_PARTICLE_COUNT);
  for (let i = 0; i < HIGH_PARTICLE_COUNT; i++) {
    particleBaseOffsets[i * 3] = (Math.random() - 0.5) * 18;
    particleBaseOffsets[i * 3 + 1] = 0.25 + Math.random() * 3.1;
    particleBaseOffsets[i * 3 + 2] = (Math.random() - 0.5) * 18;
    particlePhases[i] = Math.random() * Math.PI * 2;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particleBaseOffsets, 3));
  particleGeo.setAttribute('aPhase', new THREE.BufferAttribute(particlePhases, 1));
  const particleMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: particleTex },
      uColor: { value: new THREE.Color(0xdcf0bc) },
      uTime: { value: 0 },
      uCamXZ: { value: new THREE.Vector2(0, 0) },
      uOpacity: { value: 0 },
      uPointScale: { value: Math.max(1, canvas.height) * 0.5 * 0.13 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uCamXZ;
      uniform float uPointScale;
      attribute float aPhase;
      void main() {
        vec3 pos = position;
        pos.x += uCamXZ.x + sin(uTime * 0.28 + aPhase) * 0.55;
        pos.y += sin(uTime * 0.36 + aPhase * 0.7) * 0.22;
        pos.z += uCamXZ.y + cos(uTime * 0.24 + aPhase * 1.3) * 0.55;
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = clamp(uPointScale / max(0.1, -mvPosition.z), 1.0, 96.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float a = tex.a * uOpacity;
        if (a <= 0.004) discard;
        gl_FragColor = vec4(uColor * tex.rgb, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  particles.frustumCulled = false;
  particles.visible = false;
  particles.userData.noGlowOcclude = true;
  particles.userData.noShadow = true;
  scene.add(particles);

  const savedPos = new THREE.Vector3();
  const savedQuat = new THREE.Quaternion();
  const highEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const highQuat = new THREE.Quaternion();
  let savedFov = CONTROLLER_CONSTANTS.FOV;
  let savedVmFov = CONTROLLER_CONSTANTS.VIEWMODEL_FOV;
  const baseFogColor = new THREE.Color(DEFAULT_LIGHTING_CONFIG.fogColor);
  const highFogColor = new THREE.Color(HIGH_LIGHTING_CONFIG.fogColor);
  const baseBgColor = new THREE.Color(DEFAULT_LIGHTING_CONFIG.backgroundColor);
  const highBgColor = new THREE.Color(HIGH_LIGHTING_CONFIG.backgroundColor);

  if (initialMode === 'too_high') {
    applyLighting(HIGH_LIGHTING_CONFIG);
    prevLightingAppliedMode = 'too_high';
  }

  const setMode = (nextMode: GameMode): void => {
    if (mode === nextMode) return;
    mode = nextMode;
    joint.reset();
    puffLevel = 0;
    exhaleFlash = 0;
    clock = 0;
    smokeSystem.clear();
    if (nextMode === 'too_high') {
      thoughtTimer = 28 + Math.random() * 24;
    } else {
      blend = 0;
      particles.visible = false;
      particleMat.uniforms.uOpacity.value = 0;
      lastAppliedFilter = '';
      canvas.style.filter = '';
      lastAppliedHazeOpacity = 0;
      hazeOverlay.style.opacity = '0';
      lastAppliedMistOpacity = 0;
      mistOverlay.style.opacity = '0';
      lastAppliedExhaleOpacity = 0;
      exhaleOverlay.style.opacity = '0';
      lastAppliedLidOpacity = 0;
      lidOverlay.style.opacity = '0';
      if (!lastRisingFogActive) {
        applyLighting(DEFAULT_LIGHTING_CONFIG);
      }
      prevLightingAppliedMode = 'normal';
    }
  };

  return {
    getMode: () => mode,
    setMode,
    toggleMode: () => {
      const next: GameMode = mode === 'normal' ? 'too_high' : 'normal';
      setMode(next);
      return next;
    },
    getBlend: () => blend,
    hasVisibleViewModel: () => joint.hasVisibleContent(),
    update: (
      rawDt,
      camera,
      isConcealed,
      isPaused,
      risingFogActive,
      holdingRmb,
    ) => {
      const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
      lastRisingFogActive = risingFogActive;
      const targetBlend = mode === 'too_high' ? 1 : 0;
      blend += (targetBlend - blend) * (1 - Math.exp(-dt * (targetBlend > blend ? 1.8 : 3.2)));
      if (Math.abs(blend - targetBlend) < 0.002) blend = targetBlend;

      if (blend > 0.001) {
        clock += dt;
      }

      // Always display MLG joint in Too High mode; holding RMB lowers it & releases a finite burst of 3D smoke
      const jointRes = joint.update(
        dt,
        mode === 'too_high',
        holdingRmb,
        !isConcealed && !isPaused,
        camera,
      );
      puffLevel = jointRes.puffLevel;
      if (jointRes.exhaled) {
        exhaleFlash = Math.min(1, exhaleFlash + 0.65);
      } else {
        exhaleFlash = Math.max(0, exhaleFlash - dt * 0.45);
      }

      // Sync warm hazy lighting cleanly without disturbing owl's rising black fog
      if (risingFogActive) {
        prevLightingAppliedMode = mode;
      } else if (mode !== prevLightingAppliedMode && (blend === 1 || blend === 0)) {
        applyLighting(mode === 'too_high' ? HIGH_LIGHTING_CONFIG : DEFAULT_LIGHTING_CONFIG);
        prevLightingAppliedMode = mode;
      } else if (blend > 0 && blend < 1 && scene.fog instanceof THREE.FogExp2) {
        scene.fog.density = THREE.MathUtils.lerp(
          DEFAULT_LIGHTING_CONFIG.fogDensity,
          HIGH_LIGHTING_CONFIG.fogDensity,
          blend,
        );
        scene.fog.color.copy(baseFogColor).lerp(highFogColor, blend);
        if (scene.background instanceof THREE.Color) {
          scene.background.copy(baseBgColor).lerp(highBgColor, blend);
        }
      }

      // Floating dreamy warm motes around the camera (GPU-animated via uniforms only)
      const showParticles = blend > 0.01;
      if (particles.visible !== showParticles) {
        particles.visible = showParticles;
      }
      if (showParticles) {
        particleMat.uniforms.uOpacity.value = Math.min(0.62, blend * (0.34 + puffLevel * 0.22));
        particleMat.uniforms.uTime.value = clock;
        particleMat.uniforms.uCamXZ.value.set(camera.position.x, camera.position.z);
        particleMat.uniforms.uPointScale.value = Math.max(1, canvas.height) * 0.5 * 0.13;
      }

      // Warm mellow CSS color grading (no per-frame full-DPI Gaussian blur stall)
      if (blend > 0.002) {
        const hueWave = Math.sin(clock * 0.24) * (4 + puffLevel * 5);
        const sat = (Math.round((1 + 0.32 * blend + 0.24 * puffLevel * blend) * 100) / 100).toFixed(2);
        const con = (Math.round((1 - 0.05 * blend - 0.04 * puffLevel * blend) * 100) / 100).toFixed(2);
        const bri = (Math.round((1 + 0.06 * blend + 0.06 * puffLevel * blend + 0.04 * exhaleFlash) * 100) / 100).toFixed(2);
        const hue = (Math.round((-5 * blend + hueWave * blend) * 2) / 2).toFixed(1);
        const filterStr = `saturate(${sat}) contrast(${con}) brightness(${bri}) hue-rotate(${hue}deg)`;
        if (filterStr !== lastAppliedFilter) {
          lastAppliedFilter = filterStr;
          canvas.style.filter = filterStr;
        }
      } else if (lastAppliedFilter !== '') {
        lastAppliedFilter = '';
        canvas.style.filter = '';
      }

      const hazeAlpha = blend * (0.58 + 0.24 * puffLevel + 0.1 * Math.sin(clock * 0.45));
      if (Math.abs(hazeAlpha - lastAppliedHazeOpacity) >= 0.005) {
        lastAppliedHazeOpacity = hazeAlpha;
        hazeOverlay.style.opacity = hazeAlpha.toFixed(3);
      }
      const mistAlpha = blend * (0.28 + 0.26 * puffLevel);
      if (Math.abs(mistAlpha - lastAppliedMistOpacity) >= 0.005) {
        lastAppliedMistOpacity = mistAlpha;
        mistOverlay.style.opacity = mistAlpha.toFixed(3);
      }
      // Soft GPU veil carries dreamy exhale bloom without forcing full-screen CSS canvas blur
      const exhaleAlpha = Math.min(1, blend * (0.06 * (1 + puffLevel * 0.65) + exhaleFlash * 0.86));
      if (Math.abs(exhaleAlpha - lastAppliedExhaleOpacity) >= 0.005) {
        lastAppliedExhaleOpacity = exhaleAlpha;
        exhaleOverlay.style.opacity = exhaleAlpha.toFixed(3);
      }
      // Relaxed slightly-heavy eyelids that dip gently while holding RMB
      const lidAlpha = blend * (0.18 + 0.16 * puffLevel + 0.34 * jointRes.inhaleCharge);
      if (Math.abs(lidAlpha - lastAppliedLidOpacity) >= 0.005) {
        lastAppliedLidOpacity = lidAlpha;
        lidOverlay.style.opacity = lidAlpha.toFixed(3);
      }

      // Rare mellow thought prompts ("don't even trip dawg" / "lol")
      if (mode === 'too_high' && !isPaused) {
        thoughtTimer -= dt;
        if (thoughtTimer <= 0) {
          thoughtTimer = 48 + Math.random() * 38;
          lastThought = pickRandom(HIGH_THOUGHTS, lastThought);
          onToast(lastThought);
        }
      }
    },
    applyCameraEffect: (camera, viewModelCamera, hideDreadFovActive) => {
      if (blend <= 0.002) {
        return { applied: false, appliedFov: false };
      }

      savedPos.copy(camera.position);
      savedQuat.copy(camera.quaternion);
      savedFov = camera.fov;
      savedVmFov = viewModelCamera.fov;

      // Gentle dreamy camera rotation + wider breathing FOV (restored cleanly after render)
      const rollAmp = (0.045 + 0.028 * puffLevel) * blend;
      const rollAngle =
        Math.sin(clock * 0.42) * rollAmp + Math.sin(clock * 0.19 + 1.1) * (rollAmp * 0.5);
      const yawDrift = Math.sin(clock * 0.27 + 0.4) * (0.009 + 0.006 * puffLevel) * blend;
      highEuler.set(0, yawDrift, rollAngle, 'YXZ');
      highQuat.setFromEuler(highEuler);
      camera.quaternion.multiply(highQuat);

      let appliedFov = false;
      if (!hideDreadFovActive) {
        const breathFov = Math.sin(clock * 0.38) * (1.1 + puffLevel * 1.1);
        const totalBoost = (HIGH_FOV_BOOST + HIGH_PUFF_FOV_BONUS * puffLevel + breathFov) * blend;
        camera.fov = THREE.MathUtils.clamp(savedFov + totalBoost, 28, 102);
        camera.updateProjectionMatrix();

        viewModelCamera.fov = savedVmFov + HIGH_VIEWMODEL_FOV_BOOST * blend;
        viewModelCamera.updateProjectionMatrix();
        appliedFov = true;
      }

      camera.updateMatrixWorld();
      return { applied: true, appliedFov };
    },
    restoreCamera: (camera, viewModelCamera, appliedFov) => {
      camera.position.copy(savedPos);
      camera.quaternion.copy(savedQuat);
      if (appliedFov) {
        camera.fov = savedFov;
        camera.updateProjectionMatrix();
        viewModelCamera.fov = savedVmFov;
        viewModelCamera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    },
    dispose: () => {
      joint.dispose();
      canvas.style.filter = '';
      if (hazeOverlay.parentElement === container) container.removeChild(hazeOverlay);
      if (mistOverlay.parentElement === container) container.removeChild(mistOverlay);
      if (exhaleOverlay.parentElement === container) container.removeChild(exhaleOverlay);
      if (lidOverlay.parentElement === container) container.removeChild(lidOverlay);
      particles.removeFromParent();
      particleGeo.dispose();
      particleMat.dispose();
      particleTex.dispose();
      if (prevLightingAppliedMode === 'too_high') {
        applyLighting(DEFAULT_LIGHTING_CONFIG);
      }
    },
  };
}
