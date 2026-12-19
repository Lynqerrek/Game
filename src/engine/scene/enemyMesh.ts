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
  ) => void;
  setVisible: (visible: boolean) => void;
  setFovVisible: (visible: boolean) => void;
  dispose: () => void;
}

// Muted, grounded neutral palette (no harsh red effects)
const COLOR_DISABLED = new THREE.Color(0x525866);
const COLOR_PATROL = new THREE.Color(0xc2b9ac);
const COLOR_SEARCH = new THREE.Color(0xba9666);
const COLOR_CHASE = new THREE.Color(0x806652);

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
 * Simple capsule enemy figure with pale eyes on the +Z face so gaze direction
 * stays clear, plus a floor-projected translucent FOV vision cone.
 * (No extra body/limp animations.)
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
    roughness: 0.78,
    metalness: 0.03,
  });

  const bean = new THREE.Mesh(geometry, material);
  bean.position.y = BEAN_CENTER_Y;
  bean.castShadow = false;
  bean.receiveShadow = false;
  root.add(bean);

  // Subtle recessed eyes on the +Z face so look direction is always clear
  const socketGeom = new THREE.SphereGeometry(0.042, 8, 8);
  const socketMat = new THREE.MeshBasicMaterial({ color: 0x161412 });
  const pupilGeom = new THREE.SphereGeometry(0.015, 6, 6);
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0xede6d6 });

  const eyeOffsets = [-0.095, 0.095];
  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(0, 1.44, 0.255);
  for (let i = 0; i < eyeOffsets.length; i++) {
    const socket = new THREE.Mesh(socketGeom, socketMat);
    socket.position.set(eyeOffsets[i], 0, 0);
    socket.scale.set(1, 0.85, 0.65);
    socket.castShadow = false;
    socket.receiveShadow = false;
    eyesGroup.add(socket);

    const pupil = new THREE.Mesh(pupilGeom, pupilMat);
    pupil.position.set(eyeOffsets[i], 0, 0.025);
    pupil.castShadow = false;
    pupil.receiveShadow = false;
    eyesGroup.add(pupil);
  }
  root.add(eyesGroup);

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

  const setPose: EnemyMeshHandle['setPose'] = (x, y, z, yaw, mood) => {
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    eyesGroup.visible = mood !== 'idle';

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
      socketGeom.dispose();
      socketMat.dispose();
      pupilGeom.dispose();
      pupilMat.dispose();
      fovGeometry.dispose();
      fovMaterial.dispose();
    },
  };
}
