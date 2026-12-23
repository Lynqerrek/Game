import * as THREE from 'three';
import type { LightingConfig } from '../config';

export interface RisingBlackFogHandle {
  group: THREE.Group;
  start: () => void;
  reset: () => void;
  isActive: () => boolean;
  getProgress: () => number;
  getFogHeight: () => number;
  update: (dt: number) => void;
  dispose: () => void;
}

const FOG_RISE_DURATION_SEC = 10.0;
const FOG_TARGET_DENSITY = 0.185;

/**
 * Slowly thickens and darkens the scene's real exponential fog (THREE.FogExp2)
 * after the owl is shot, with no flat/blocky rising planes.
 */
export function createRisingBlackFog(
  scene: THREE.Scene,
  baseLighting: LightingConfig,
): RisingBlackFogHandle {
  const baseFogColor = new THREE.Color(baseLighting.fogColor);
  const baseBgColor = new THREE.Color(baseLighting.backgroundColor);
  const targetColor = new THREE.Color(0x040508);
  const curColor = new THREE.Color();
  const baseDensity = baseLighting.fogDensity;

  const group = new THREE.Group();
  group.name = 'RisingBlackFog';
  group.visible = false;
  scene.add(group);

  let active = false;
  let elapsed = 0;
  let progress = 0;

  const start = (): void => {
    if (active) return;
    active = true;
  };

  const reset = (): void => {
    active = false;
    elapsed = 0;
    progress = 0;
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = baseDensity;
      scene.fog.color.copy(baseFogColor);
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(baseBgColor);
    }
  };

  const update = (rawDt: number): void => {
    if (!active) return;
    const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
    if (dt <= 0) return;

    elapsed += dt;
    const linear = Math.min(1, elapsed / FOG_RISE_DURATION_SEC);
    progress = linear * linear * (3 - 2 * linear); // smoothstep

    const targetDensity = baseDensity + (FOG_TARGET_DENSITY - baseDensity) * progress;
    curColor.copy(baseFogColor).lerp(targetColor, Math.min(1, progress * 1.25));
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = targetDensity;
      scene.fog.color.copy(curColor);
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(baseBgColor).lerp(targetColor, Math.min(1, progress * 1.25));
    }
  };

  const dispose = (): void => {
    group.removeFromParent();
  };

  return {
    group,
    start,
    reset,
    isActive: () => active,
    getProgress: () => progress,
    getFogHeight: () => 0,
    update,
    dispose,
  };
}
