import * as THREE from 'three';
import type { ColliderBox } from '../types';
import { makeCreakBoardTexture } from './textures';

export interface CreakSpotSpec {
  id: string;
  x: number;
  z: number;
  y: number;
  width: number;
  depth: number;
  rotationY?: number;
}

export interface CreakSpot extends CreakSpotSpec {
  mesh: THREE.Mesh;
  cooldown: number;
  halfW: number;
  halfD: number;
  cosR: number;
  sinR: number;
  /** Subtle visual flex timer when recently stepped on. */
  flexTimer: number;
  baseY: number;
}

/**
 * Marked creaking floorboards placed in clear, navigable lanes so players can
 * intentionally route around them or crouch slowly across them.
 */
export const DEFAULT_CREAK_SPOTS: readonly CreakSpotSpec[] = [
  { id: 'creak_west_lane', x: -1.75, z: 4.3, y: 0, width: 1.5, depth: 0.9 },
  { id: 'creak_east_lane', x: 1.5, z: 4.2, y: 0, width: 1.4, depth: 0.9 },
  { id: 'creak_door_south', x: 0.0, z: -2.4, y: 0, width: 1.5, depth: 0.9 },
  { id: 'creak_door_north', x: 0.0, z: -5.6, y: 0, width: 1.5, depth: 0.9 },
  { id: 'creak_mid_east', x: 4.2, z: -1.4, y: 0, width: 1.6, depth: 0.9 },
  { id: 'creak_mid_west', x: -4.2, z: -0.2, y: 0, width: 1.6, depth: 0.9 },
  { id: 'creak_stairs_approach', x: 6.2, z: 3.0, y: 0, width: 1.4, depth: 0.9 },
  { id: 'creak_balcony', x: 12.0, z: -0.4, y: 3.36, width: 1.6, depth: 0.9 },
];

const CREAK_COOLDOWN_SEC = 1.4;
const CREAK_MIN_SPEED = 0.35;
const CREAK_VERTICAL_TOLERANCE = 0.35;
const CREAK_BOARD_THICKNESS = 0.016;
const CREAK_FLEX_DURATION = 0.24;

export function buildCreakSpots(
  scene: THREE.Scene,
  maxAnisotropy: number,
  track: <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(item: T) => T,
  specs: readonly CreakSpotSpec[] = DEFAULT_CREAK_SPOTS,
  colliders?: ColliderBox[],
): CreakSpot[] {
  const tex = track(makeCreakBoardTexture(maxAnisotropy));
  const mat = track(
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.88,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const spots: CreakSpot[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const geo = track(new THREE.BoxGeometry(spec.width, CREAK_BOARD_THICKNESS, spec.depth));
    const mesh = new THREE.Mesh(geo, mat);
    const baseY = spec.y + CREAK_BOARD_THICKNESS * 0.5 + 0.002;
    const topY = baseY + CREAK_BOARD_THICKNESS * 0.5;
    const rotY = spec.rotationY ?? 0;
    const halfW = spec.width * 0.5;
    const halfD = spec.depth * 0.5;
    mesh.position.set(spec.x, baseY, spec.z);
    mesh.rotation.y = rotY;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.name = `creak_spot_${spec.id}`;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    scene.add(mesh);

    if (colliders) {
      const absCos = Math.abs(Math.cos(rotY));
      const absSin = Math.abs(Math.sin(rotY));
      const aabbHalfX = halfW * absCos + halfD * absSin;
      const aabbHalfZ = halfW * absSin + halfD * absCos;
      colliders.push({
        minX: spec.x - aabbHalfX,
        maxX: spec.x + aabbHalfX,
        minY: spec.y,
        maxY: topY,
        minZ: spec.z - aabbHalfZ,
        maxZ: spec.z + aabbHalfZ,
        collisionMask: 'item',
      });
    }

    spots.push({
      ...spec,
      mesh,
      cooldown: 0,
      halfW,
      halfD,
      cosR: Math.cos(-rotY),
      sinR: Math.sin(-rotY),
      flexTimer: 0,
      baseY,
    });
  }
  return spots;
}

/**
 * Checks player movement across marked creaking floorboards.
 * Walking/standing quickly over a loose plank emits a creak; crouching slowly stays silent.
 */
export function updateCreakSpots(
  spots: CreakSpot[],
  dt: number,
  playerX: number,
  playerY: number,
  playerZ: number,
  isCrouched: boolean,
  playerSpeed: number
): CreakSpot | null {
  let triggered: CreakSpot | null = null;

  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    if (s.cooldown > 0) {
      s.cooldown = Math.max(0, s.cooldown - dt);
    }
    if (s.flexTimer > 0) {
      s.flexTimer = Math.max(0, s.flexTimer - dt);
      const t = s.flexTimer / CREAK_FLEX_DURATION;
      s.mesh.position.y = s.baseY - Math.sin(t * Math.PI) * 0.006;
      s.mesh.updateMatrix();
    }

    if (triggered || s.cooldown > 0) continue;
    if (isCrouched || playerSpeed <= CREAK_MIN_SPEED) continue;
    if (Math.abs(playerY - s.y) > CREAK_VERTICAL_TOLERANCE) continue;

    const dx = playerX - s.x;
    const dz = playerZ - s.z;
    const lx = dx * s.cosR - dz * s.sinR;
    const lz = dx * s.sinR + dz * s.cosR;
    if (Math.abs(lx) <= s.halfW && Math.abs(lz) <= s.halfD) {
      s.cooldown = CREAK_COOLDOWN_SEC;
      s.flexTimer = CREAK_FLEX_DURATION;
      triggered = s;
    }
  }

  return triggered;
}
