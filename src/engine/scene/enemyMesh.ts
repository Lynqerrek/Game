import * as THREE from 'three';

export type EnemyVisualMood = 'idle' | 'patrol' | 'search' | 'chase';

export interface EnemyMeshHandle {
  root: THREE.Group;
  setPose: (x: number, y: number, z: number, yaw: number, mood: EnemyVisualMood) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

const COLOR_DISABLED = new THREE.Color(0x525866);
const COLOR_PATROL = new THREE.Color(0xc8c0b4);
const COLOR_SEARCH = new THREE.Color(0xc9965b);
const COLOR_CHASE = new THREE.Color(0xb84646);

// Slightly taller than the player's 1.58m standing height (total = 1.06 + 2 * 0.30 = 1.66m)
const BEAN_RADIUS = 0.30;
const BEAN_LENGTH = 1.06;
const BEAN_CENTER_Y = BEAN_LENGTH * 0.5 + BEAN_RADIUS;

/**
 * Simple static capsule ("bean") enemy placeholder with no shadow and no animations.
 * Pivoted at bottom-center (y = 0) so it sits flush on the floor.
 */
export function buildEnemyMesh(scene: THREE.Scene): EnemyMeshHandle {
  const root = new THREE.Group();
  root.name = 'SimpleEnemyAI';

  const geometry = new THREE.CapsuleGeometry(BEAN_RADIUS, BEAN_LENGTH, 8, 16);
  const material = new THREE.MeshStandardMaterial({
    color: COLOR_PATROL,
    roughness: 0.72,
    metalness: 0.04,
  });

  const bean = new THREE.Mesh(geometry, material);
  bean.position.y = BEAN_CENTER_Y;
  bean.castShadow = false;
  bean.receiveShadow = false;
  root.add(bean);

  scene.add(root);

  const setPose: EnemyMeshHandle['setPose'] = (x, y, z, yaw, mood) => {
    root.position.set(x, y, z);
    root.rotation.y = yaw;

    if (mood === 'chase') {
      material.color.copy(COLOR_CHASE);
    } else if (mood === 'search') {
      material.color.copy(COLOR_SEARCH);
    } else if (mood === 'idle') {
      material.color.copy(COLOR_DISABLED);
    } else {
      material.color.copy(COLOR_PATROL);
    }
  };

  return {
    root,
    setPose,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    dispose: () => {
      scene.remove(root);
      geometry.dispose();
      material.dispose();
    },
  };
}
