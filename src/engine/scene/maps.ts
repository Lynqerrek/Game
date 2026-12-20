import * as THREE from 'three';
import type { EnemyWaypoint } from '../ai/types';
import type { LightingConfig, PlayerSpawnConfig } from '../modding/config';
import type { CustomEnemyBlueprint } from '../modding/aiFactory';
import type { ColliderBox } from '../types';
import type { ResourceTracker, SharedSceneMaterials } from './meshHelpers';
import type { ScenePropDescriptor } from './propRegistry';
import { makeGridTexture } from './textures';

export interface MapBlock {
  cx: number;
  cy?: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  color?: number;
  roughness?: number;
  metalness?: number;
  material?: 'wall' | 'floor' | 'step' | 'wood';
  castShadow?: boolean;
  receiveShadow?: boolean;
  collisionMask?: ColliderBox['collisionMask'];
  invisible?: boolean;
}

export interface MapLight {
  type?: 'point' | 'spot';
  x: number;
  y: number;
  z: number;
  color?: number;
  intensity?: number;
  distance?: number;
  decay?: number;
}

export interface MapDefinition {
  id: string;
  name: string;
  description?: string;
  author?: string;
  /** Include the default 30x30 test arena geometry (walls, stairs, balcony, vault wall). */
  includeArena?: boolean;
  /** Include the default interactive props (locker, cabinets, bed, chest, ladder, door, table). */
  includeDefaultProps?: boolean;
  /** Floor plane size when `includeArena` is false (default 40). */
  floorSize?: number;
  /** Floor color tint when `includeArena` is false (default 0x262c36). */
  floorColor?: number;
  /** Optional ceiling height when `includeArena` is false. */
  ceilingHeight?: number;
  /** Optional ceiling color (default 0x161920). */
  ceilingColor?: number;
  /** Optional AI/player arena clamp bounds. */
  arenaMin?: number;
  arenaMax?: number;
  playerSpawn?: Partial<PlayerSpawnConfig>;
  aiSpawns?: readonly CustomEnemyBlueprint[];
  waypoints?: readonly EnemyWaypoint[];
  lighting?: Partial<LightingConfig>;
  blocks?: readonly MapBlock[];
  props?: readonly ScenePropDescriptor[];
  lights?: readonly MapLight[];
}

export const BUILTIN_MAPS: readonly MapDefinition[] = Object.freeze([
  {
    id: 'default-arena',
    name: 'Test Arena',
    description: 'Classic 30×30 movement & stealth test arena with stairs, balcony, vault wall, and hiding spots.',
    includeArena: true,
    includeDefaultProps: true,
    arenaMin: -14.1,
    arenaMax: 14.1,
    playerSpawn: { posX: 0, feetY: 0, posZ: 8, yaw: 0, pitch: 0 },
  },
  {
    id: 'asylum-hallway',
    name: 'Asylum Hallway',
    description: 'Long claustrophobic ward corridor with side cells, lockers, beds, and flickering pools of light.',
    includeArena: false,
    includeDefaultProps: false,
    floorSize: 34,
    floorColor: 0x22262e,
    ceilingHeight: 3.4,
    ceilingColor: 0x14161b,
    arenaMin: -12.4,
    arenaMax: 12.4,
    playerSpawn: { posX: 0, feetY: 0, posZ: 10.5, yaw: 0, pitch: 0 },
    waypoints: [
      { x: 0, z: -9.5, pause: 1.5 },
      { x: 0, z: -2.0, pause: 1.2 },
      { x: 0, z: 5.5, pause: 1.4 },
      { x: -7.5, z: -6.5, pause: 2.0 },
      { x: 7.5, z: -6.5, pause: 2.0 },
      { x: -7.5, z: 2.5, pause: 1.8 },
      { x: 7.5, z: 2.5, pause: 1.8 },
    ],
    lighting: {
      backgroundColor: 0x0c0e13,
      fogMode: 'exp2',
      fogColor: 0x0c0e13,
      fogDensity: 0.055,
      hemiIntensity: 0.45,
      toneMappingExposure: 0.95,
    },
    blocks: [
      // Perimeter walls (26m x 26m)
      { cx: 0, cz: -13, sx: 26.5, sy: 3.4, sz: 0.5, material: 'wall' },
      { cx: 0, cz: 13, sx: 26.5, sy: 3.4, sz: 0.5, material: 'wall' },
      { cx: -13, cz: 0, sx: 0.5, sy: 3.4, sz: 26, material: 'wall' },
      { cx: 13, cz: 0, sx: 0.5, sy: 3.4, sz: 26, material: 'wall' },
      // Central corridor walls with doorway gaps at z = -6.5 and z = 2.5
      { cx: -3.2, cz: -10.5, sx: 0.4, sy: 3.4, sz: 5.0, material: 'wall' },
      { cx: -3.2, cz: -2.0, sx: 0.4, sy: 3.4, sz: 6.4, material: 'wall' },
      { cx: -3.2, cz: 8.5, sx: 0.4, sy: 3.4, sz: 9.0, material: 'wall' },
      { cx: 3.2, cz: -10.5, sx: 0.4, sy: 3.4, sz: 5.0, material: 'wall' },
      { cx: 3.2, cz: -2.0, sx: 0.4, sy: 3.4, sz: 6.4, material: 'wall' },
      { cx: 3.2, cz: 8.5, sx: 0.4, sy: 3.4, sz: 9.0, material: 'wall' },
      // Wing divider walls
      { cx: -8.1, cz: -2.0, sx: 9.6, sy: 3.4, sz: 0.4, material: 'wall' },
      { cx: 8.1, cz: -2.0, sx: 9.6, sy: 3.4, sz: 0.4, material: 'wall' },
      // Pillar cover in main hall
      { cx: -1.1, cz: 0.5, sx: 0.7, sy: 3.4, sz: 0.7, color: 0x3b424d },
      { cx: 1.1, cz: -5.0, sx: 0.7, sy: 3.4, sz: 0.7, color: 0x3b424d },
    ],
    props: [
      { type: 'locker', cx: -11.4, cz: -9.5, rotY: Math.PI * 0.5 },
      { type: 'locker', cx: 11.4, cz: 5.5, rotY: -Math.PI * 0.5 },
      { type: 'bed', cx: -9.2, cz: -10.6, rotY: 0 },
      { type: 'bed', cx: 9.2, cz: -10.6, rotY: 0 },
      { type: 'cabinet', cx: -10.5, cz: 10.6, rotY: Math.PI, variant: 'double' },
      { type: 'chest', cx: 8.5, cz: 9.5, rotY: Math.PI },
      { type: 'tableWithItem', cx: -6.5, cz: 6.8, rotY: 0 },
      { type: 'door', cx: 0, cz: -2.0, rotY: 0 },
    ],
    lights: [
      { type: 'point', x: 0, y: 2.9, z: -8.5, color: 0xdbeafe, intensity: 12, distance: 12, decay: 1.6 },
      { type: 'point', x: 0, y: 2.9, z: 2.5, color: 0xfde68a, intensity: 10, distance: 12, decay: 1.6 },
      { type: 'point', x: -8.0, y: 2.8, z: -7.0, color: 0x93c5fd, intensity: 8, distance: 11, decay: 1.6 },
      { type: 'point', x: 8.0, y: 2.8, z: 6.0, color: 0xfca5a5, intensity: 7, distance: 11, decay: 1.6 },
    ],
  },
]);

const customMaps = new Map<string, MapDefinition>();

export function registerMap(map: MapDefinition): () => void {
  customMaps.set(map.id, map);
  return () => {
    customMaps.delete(map.id);
  };
}

export function unregisterMap(id: string): void {
  customMaps.delete(id);
}

export function clearCustomMaps(): void {
  customMaps.clear();
}

export function getMap(id: string): MapDefinition | undefined {
  return customMaps.get(id) ?? BUILTIN_MAPS.find((m) => m.id === id);
}

export function listMaps(): MapDefinition[] {
  const byId = new Map<string, MapDefinition>();
  for (let i = 0; i < BUILTIN_MAPS.length; i++) {
    byId.set(BUILTIN_MAPS[i].id, BUILTIN_MAPS[i]);
  }
  for (const [id, m] of customMaps) {
    byId.set(id, m);
  }
  return Array.from(byId.values());
}

export function buildMapGeometry(
  env: {
    scene: THREE.Scene;
    maxAnisotropy: number;
    track: ResourceTracker;
    materials: SharedSceneMaterials;
    colliders: ColliderBox[];
  },
  map: MapDefinition,
): void {
  const { scene, maxAnisotropy, track, materials, colliders } = env;

  if (map.includeArena === false) {
    const floorSize = Math.max(8, map.floorSize ?? 40);
    const floorTex = track(makeGridTexture(maxAnisotropy));
    const matFloor = track(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        color: map.floorColor ?? 0xffffff,
        roughness: 0.88,
      }),
    );
    const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(floorSize, floorSize)), matFloor);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.matrixAutoUpdate = false;
    floor.updateMatrix();
    scene.add(floor);
    track({ dispose: () => scene.remove(floor) });

    if (map.ceilingHeight !== undefined && Number.isFinite(map.ceilingHeight) && map.ceilingHeight > 1.2) {
      const matCeil = track(
        new THREE.MeshStandardMaterial({
          color: map.ceilingColor ?? 0x161920,
          roughness: 0.95,
          side: THREE.DoubleSide,
        }),
      );
      const ceil = new THREE.Mesh(track(new THREE.PlaneGeometry(floorSize, floorSize)), matCeil);
      ceil.rotation.x = Math.PI / 2;
      ceil.position.y = map.ceilingHeight;
      ceil.matrixAutoUpdate = false;
      ceil.updateMatrix();
      scene.add(ceil);
      track({ dispose: () => scene.remove(ceil) });
    }
  }

  if (map.blocks && map.blocks.length > 0) {
    const matStep = track(new THREE.MeshStandardMaterial({ color: 0x525e73, roughness: 0.72 }));
    const matWood = track(new THREE.MeshStandardMaterial({ color: 0x6b4e38, roughness: 0.8 }));
    const matFloorBlock = track(new THREE.MeshStandardMaterial({ color: 0x323946, roughness: 0.86 }));

    for (let i = 0; i < map.blocks.length; i++) {
      const b = map.blocks[i];
      const cy = b.cy ?? b.sy * 0.5;
      if (!b.invisible) {
        const geom = track(new THREE.BoxGeometry(b.sx, b.sy, b.sz));
        let mat: THREE.Material;
        if (b.color !== undefined || b.roughness !== undefined || b.metalness !== undefined) {
          mat = track(
            new THREE.MeshStandardMaterial({
              color: b.color ?? 0x4b5563,
              roughness: b.roughness ?? 0.8,
              metalness: b.metalness ?? 0,
            }),
          );
        } else if (b.material === 'step') {
          mat = matStep;
        } else if (b.material === 'wood') {
          mat = matWood;
        } else if (b.material === 'floor') {
          mat = matFloorBlock;
        } else {
          mat = materials.wall;
        }
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(b.cx, cy, b.cz);
        mesh.castShadow = b.castShadow ?? true;
        mesh.receiveShadow = b.receiveShadow ?? true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        scene.add(mesh);
        track({ dispose: () => scene.remove(mesh) });
      }
      colliders.push({
        minX: b.cx - b.sx * 0.5,
        maxX: b.cx + b.sx * 0.5,
        minY: cy - b.sy * 0.5,
        maxY: cy + b.sy * 0.5,
        minZ: b.cz - b.sz * 0.5,
        maxZ: b.cz + b.sz * 0.5,
        ...(b.collisionMask ? { collisionMask: b.collisionMask } : {}),
      });
    }
  }

  if (map.lights && map.lights.length > 0) {
    for (let i = 0; i < map.lights.length; i++) {
      const l = map.lights[i];
      const light =
        l.type === 'spot'
          ? new THREE.SpotLight(l.color ?? 0xfff3d1, l.intensity ?? 10, l.distance ?? 14, 0.7, 0.4, l.decay ?? 1.6)
          : new THREE.PointLight(l.color ?? 0xffe8cc, l.intensity ?? 8, l.distance ?? 12, l.decay ?? 1.6);
      light.position.set(l.x, l.y, l.z);
      light.castShadow = false;
      scene.add(light);
      track({
        dispose: () => {
          scene.remove(light);
          light.dispose();
        },
      });
    }
  }
}
