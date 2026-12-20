import * as THREE from 'three';
import type { ControllerConstants } from '../controller/constants';
import {
  registerSceneProp,
  type ScenePropBuildEnv,
  type ScenePropBuilder,
  type ScenePropDescriptor,
} from '../scene/propRegistry';
import type { ColliderBox } from '../types';
import type { AiModConfig } from './config';
import type { GameMod } from './registry';

/** Type-safe identity helper giving mod authors full IDE autocomplete. */
export function defineMod(mod: GameMod): GameMod {
  return mod;
}

/** Register a custom typed scene prop with an automatic unregister cleanup function. */
export function defineProp<T extends ScenePropDescriptor>(
  type: T['type'],
  builder: ScenePropBuilder<T>,
): () => void {
  return registerSceneProp(type, builder);
}

export interface SimpleBoxPropDescriptor {
  type: string;
  cx: number;
  cy?: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  color?: number;
  roughness?: number;
  metalness?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  collisionMask?: ColliderBox['collisionMask'];
  [key: string]: unknown;
}

/**
 * Helper to register a solid visual+collider box prop in one call.
 * Uses the scene's ResourceTracker so GPU memory disposes cleanly on teardown.
 */
export function registerSimpleBoxProp(type: string): () => void {
  return registerSceneProp<SimpleBoxPropDescriptor>(type, (env: ScenePropBuildEnv, d) => {
    const cy = d.cy ?? d.sy * 0.5;
    const geom = env.track(new THREE.BoxGeometry(d.sx, d.sy, d.sz));
    const mat =
      d.color !== undefined || d.roughness !== undefined || d.metalness !== undefined
        ? env.track(
            new THREE.MeshStandardMaterial({
              color: d.color ?? 0x64748b,
              roughness: d.roughness ?? 0.78,
              metalness: d.metalness ?? 0,
            }),
          )
        : env.materials.wall;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(d.cx, cy, d.cz);
    mesh.castShadow = d.castShadow ?? true;
    mesh.receiveShadow = d.receiveShadow ?? true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    env.scene.add(mesh);
    env.track({
      dispose: () => {
        env.scene.remove(mesh);
      },
    });
    env.colliders.push({
      minX: d.cx - d.sx * 0.5,
      maxX: d.cx + d.sx * 0.5,
      minY: cy - d.sy * 0.5,
      maxY: cy + d.sy * 0.5,
      minZ: d.cz - d.sz * 0.5,
      maxZ: d.cz + d.sz * 0.5,
      ...(d.collisionMask ? { collisionMask: d.collisionMask } : {}),
    });
  });
}

/** Quick helper to build a pure movement/physics constant override mod. */
export function createConstantsMod(
  id: string,
  constants: Partial<ControllerConstants>,
  priority = 0,
): GameMod {
  return {
    id,
    priority,
    config: { constants },
  };
}

/** Quick helper to build an AI tuning override mod without touching scene or controller code. */
export function createAiTunerMod(
  id: string,
  ai: Partial<AiModConfig>,
  priority = 0,
): GameMod {
  return {
    id,
    priority,
    config: { ai },
  };
}
