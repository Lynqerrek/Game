import type * as THREE from 'three';
import type {
  CabinetVariant,
  ClimbLadder,
  ColliderBox,
  HidingBed,
  HidingCabinet,
  HidingChest,
  HidingLocker,
  PickupItem,
  SceneDoor,
  VaultWall,
} from '../types';
import { buildHidingBed } from './bedMesh';
import { buildHidingCabinet } from './cabinetMesh';
import { buildHidingChest } from './chestMesh';
import { buildDoorWithWalls } from './doorMesh';
import { buildClimbLadder } from './ladderMesh';
import { buildHidingLocker } from './lockerMesh';
import type { ResourceTracker, SharedSceneMaterials } from './meshHelpers';
import { buildMetricHeightWall } from './metricWallMesh';
import { buildShotgunShellPickup, SHOTGUN_SHELL_RADIUS } from './shotgunMesh';
import { buildTableWithTestItem } from './tableMesh';

export interface ScenePropBuildEnv {
  scene: THREE.Scene;
  maxAnisotropy: number;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  lockers: HidingLocker[];
  cabinets: HidingCabinet[];
  beds: HidingBed[];
  chests: HidingChest[];
  ladders: ClimbLadder[];
  doors: SceneDoor[];
  pickups: PickupItem[];
}

export type BuiltInScenePropDescriptor =
  | { type: 'locker'; cx: number; cz: number; rotY: number }
  | { type: 'cabinet'; cx: number; cz: number; rotY: number; variant: CabinetVariant }
  | { type: 'bed'; cx: number; cz: number; rotY: number }
  | { type: 'chest'; cx: number; cz: number; rotY: number }
  | { type: 'ladder'; edgeX: number; edgeZ: number; topY: number; rotY: number }
  | { type: 'door'; cx: number; cz: number; rotY: number }
  | { type: 'metricWall'; cx: number; cz: number; rotY: number }
  | { type: 'tableWithItem'; cx: number; cz: number; rotY: number }
  | { type: 'shotgunAmmo'; id: string; cx: number; cz: number; rotY: number; floorY?: number };

export interface CustomScenePropDescriptor {
  type: string;
  [key: string]: unknown;
}

export type ScenePropDescriptor = BuiltInScenePropDescriptor | CustomScenePropDescriptor;

export type ScenePropBuilder<T extends ScenePropDescriptor = ScenePropDescriptor> = (
  env: ScenePropBuildEnv,
  desc: T,
) => void;

const propRegistry = new Map<string, ScenePropBuilder>();

export function registerSceneProp<T extends ScenePropDescriptor>(
  type: T['type'],
  builder: ScenePropBuilder<T>,
): () => void {
  propRegistry.set(type, builder as ScenePropBuilder);
  return () => unregisterSceneProp(type);
}

export function unregisterSceneProp(type: string): void {
  propRegistry.delete(type);
}

export function getRegisteredScenePropTypes(): string[] {
  return Array.from(propRegistry.keys());
}

export function spawnSceneProp(descriptor: ScenePropDescriptor, env: ScenePropBuildEnv): boolean {
  const builder = propRegistry.get(descriptor.type);
  if (!builder) return false;
  builder(env, descriptor);
  return true;
}

// Register default built-in interactive props
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'locker' }>>(
  'locker',
  (env, d) => buildHidingLocker({ ...env, cx: d.cx, cz: d.cz, rotY: d.rotY }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'cabinet' }>>(
  'cabinet',
  (env, d) =>
    buildHidingCabinet({
      ...env,
      doors: env.doors,
      cx: d.cx,
      cz: d.cz,
      rotY: d.rotY,
      variant: d.variant,
    }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'bed' }>>(
  'bed',
  (env, d) => buildHidingBed({ ...env, cx: d.cx, cz: d.cz, rotY: d.rotY }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'chest' }>>(
  'chest',
  (env, d) => buildHidingChest({ ...env, cx: d.cx, cz: d.cz, rotY: d.rotY }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'ladder' }>>(
  'ladder',
  (env, d) =>
    buildClimbLadder({
      ...env,
      edgeX: d.edgeX,
      edgeZ: d.edgeZ,
      topY: d.topY,
      rotY: d.rotY,
    }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'door' }>>(
  'door',
  (env, d) => buildDoorWithWalls({ ...env, cx: d.cx, cz: d.cz, rotY: d.rotY }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'metricWall' }>>(
  'metricWall',
  (env, d) => buildMetricHeightWall({ ...env, cx: d.cx, cz: d.cz, rotY: d.rotY }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'tableWithItem' }>>(
  'tableWithItem',
  (env, d) => buildTableWithTestItem({ ...env, cx: d.cx, cz: d.cz, rotY: d.rotY }),
);
registerSceneProp<Extract<BuiltInScenePropDescriptor, { type: 'shotgunAmmo' }>>(
  'shotgunAmmo',
  (env, d) => {
    const baseY = d.floorY ?? 0;
    const item = buildShotgunShellPickup({
      id: d.id,
      track: env.track,
      materials: env.materials,
      parent: env.scene,
      localX: d.cx,
      localY: baseY + SHOTGUN_SHELL_RADIUS,
      localZ: d.cz,
      rotY: d.rotY,
      worldX: d.cx,
      worldY: baseY + SHOTGUN_SHELL_RADIUS,
      worldZ: d.cz,
      worldYaw: d.rotY,
      phaseOffset: Math.abs(d.cx * 0.7 + d.cz * 0.3),
    });
    env.pickups.push(item);
  },
);

/** Declarative default layout matching the original movement test arena 1:1. */
export const DEFAULT_SCENE_LAYOUT: readonly BuiltInScenePropDescriptor[] = Object.freeze([
  { type: 'locker', cx: -3.2, cz: 2.2, rotY: 0 },
  { type: 'door', cx: 0, cz: -4.0, rotY: 0 },
  { type: 'cabinet', cx: -6.2, cz: 2.2, rotY: 0, variant: 'single' },
  { type: 'cabinet', cx: -8.2, cz: 2.2, rotY: 0, variant: 'double' },
  { type: 'bed', cx: 3.4, cz: 2.3, rotY: 0 },
  { type: 'chest', cx: 2.6, cz: 5.2, rotY: 0 },
  { type: 'ladder', edgeX: 10.3, edgeZ: -1.6, topY: 3.36, rotY: -Math.PI * 0.5 },
  { type: 'metricWall', cx: 0, cz: 11.4, rotY: 0 },
  { type: 'tableWithItem', cx: -2.6, cz: 5.2, rotY: 0 },
  { type: 'shotgunAmmo', id: 'shotgun-ammo-1', cx: 1.2, cz: 5.4, rotY: -0.7 },
  { type: 'shotgunAmmo', id: 'shotgun-ammo-2', cx: -1.6, cz: 2.1, rotY: 0.9 },
  { type: 'shotgunAmmo', id: 'shotgun-ammo-3', cx: 0.9, cz: -2.5, rotY: 1.8 },
]);
