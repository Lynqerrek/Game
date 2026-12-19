import * as THREE from 'three';

export type EnemyVisualMood = 'idle' | 'patrol' | 'search' | 'chase';

export interface EnemyFovVisualOptions {
  fovHalfAngleRad?: number;
  sightRange?: number;
}

export interface EnemyMeshHandle {
  root: THREE.Group;
  setPose: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    mood: EnemyVisualMood,
    gaitPhase?: number,
    moveSpeed?: number,
  ) => void;
  setVisible: (visible: boolean) => void;
  setFovVisible: (visible: boolean) => void;
  dispose: () => void;
}

// Muted, grounded horror palette (no harsh red effects)
const COLOR_DISABLED = new THREE.Color(0x525866);
const COLOR_PATROL = new THREE.Color(0xc8c0b4);
const COLOR_SEARCH = new THREE.Color(0xc29b68);
const COLOR_CHASE = new THREE.Color(0x8e725c);

const FOV_COLOR_DISABLED = new THREE.Color(0x64748b);
const FOV_COLOR_PATROL = new THREE.Color(0xe2e8f0);
const FOV_COLOR_SEARCH = new THREE.Color(0xd6b078);
const FOV_COLOR_CHASE = new THREE.Color(0xf8fafc);

// Slightly taller than the player's 1.58m standing height (total = 1.06 + 2 * 0.30 = 1.66m)
const BEAN_RADIUS = 0.30;
const BEAN_LENGTH = 1.06;
const BEAN_CENTER_Y = BEAN_LENGTH * 0.5 + BEAN_RADIUS;

function buildFovSectorGeometry(halfAngleRad: number, radius: number, segments = 36): THREE.BufferGeometry {
  const positions: number[] = [0, 0, 0];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = -halfAngleRad + t * (halfAngleRad * 2);
    positions.push(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
    if (i > 0) {
      indices.push(0, i, i + 1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Simple capsule enemy placeholder with subtle limping gait sway and a
 * floor-projected translucent FOV vision cone matching forward (+Z) sight.
 */
export function buildEnemyMesh(
  scene: THREE.Scene,
  fovOptions: EnemyFovVisualOptions = {},
): EnemyMeshHandle {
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

  // Subtle translucent FOV cone on floor aligned with +Z forward
  const halfAngle = fovOptions.fovHalfAngleRad ?? 1.08;
  const sightRange = fovOptions.sightRange ?? 12.2;
  const fovGeometry = buildFovSectorGeometry(halfAngle, sightRange, 36);
  const fovMaterial = new THREE.MeshBasicMaterial({
    color: FOV_COLOR_PATROL,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const fovCone = new THREE.Mesh(fovGeometry, fovMaterial);
  fovCone.name = 'EnemyFovCone';
  fovCone.position.y = 0.025;
  fovCone.castShadow = false;
  fovCone.receiveShadow = false;
  root.add(fovCone);

  scene.add(root);

  const setPose: EnemyMeshHandle['setPose'] = (
    x,
    y,
    z,
    yaw,
    mood,
    gaitPhase = 0,
    moveSpeed = 0,
  ) => {
    root.position.set(x, y, z);
    root.rotation.y = yaw;

    // Subtle creepy limp/sway while walking (always kept flush at y >= 0)
    const walkWeight = Math.min(1, moveSpeed / 1.4);
    const sway = Math.sin(gaitPhase) * 0.045 * walkWeight;
    const bob = Math.abs(Math.sin(gaitPhase)) * 0.03 * walkWeight;
    const lean = mood === 'chase' ? 0.08 * walkWeight : 0;
    const lift = lean * 0.25 + bob;

    bean.position.set(0, BEAN_CENTER_Y + lift, lean * 0.3);
    bean.rotation.set(lean, 0, sway);

    if (mood === 'chase') {
      material.color.copy(COLOR_CHASE);
      fovMaterial.color.copy(FOV_COLOR_CHASE);
      fovMaterial.opacity = 0.19;
    } else if (mood === 'search') {
      material.color.copy(COLOR_SEARCH);
      fovMaterial.color.copy(FOV_COLOR_SEARCH);
      fovMaterial.opacity = 0.16;
    } else if (mood === 'idle') {
      material.color.copy(COLOR_DISABLED);
      fovMaterial.color.copy(FOV_COLOR_DISABLED);
      fovMaterial.opacity = 0.06;
    } else {
      material.color.copy(COLOR_PATROL);
      fovMaterial.color.copy(FOV_COLOR_PATROL);
      fovMaterial.opacity = 0.13;
    }
  };

  return {
    root,
    setPose,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    setFovVisible: (visible: boolean) => {
      fovCone.visible = visible;
    },
    dispose: () => {
      scene.remove(root);
      geometry.dispose();
      material.dispose();
      fovGeometry.dispose();
      fovMaterial.dispose();
    },
  };
}
