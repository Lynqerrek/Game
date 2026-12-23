import * as THREE from 'three';

export interface PixelShadesHandle {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Original retro 8-bit parody pixel sunglasses sized for the enemy capsule's forehead.
 * Distinct from classic deal-with-it shades: flat stepped octagonal lenses, slim gold-lime
 * brow trim, stepped ear-hook arms, and a custom asymmetric mint-cream pixel sheen.
 * All parts share 2 draw-call-friendly materials and static matrices for zero runtime cost.
 */
export function createPixelShadesModel(): PixelShadesHandle {
  const group = new THREE.Group();
  group.name = 'EnemyForeheadShades';

  // Grid unit in meters (~14.5mm per voxel so the full visor spans ~0.39m across the forehead)
  const P = 0.0145;
  const frameDepth = P * 0.85;
  const glintDepth = P * 0.35;
  const trimDepth = P * 0.92;

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x111514,
    roughness: 0.96,
    metalness: 0.0,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xe6ffe0,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xc2f078,
    roughness: 0.92,
    metalness: 0.0,
  });

  const sharedBox = new THREE.BoxGeometry(1, 1, 1);

  const addBlock = (
    parent: THREE.Object3D,
    mat: THREE.Material,
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
  ) => {
    const m = new THREE.Mesh(sharedBox, mat);
    m.position.set(cx, cy, cz);
    m.scale.set(sx, sy, sz);
    m.castShadow = false;
    m.receiveShadow = false;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.userData.noGlowOcclude = true;
    parent.add(m);
  };

  // Top flat visor brow bar (slightly wider & chunkier than classic shades)
  addBlock(group, frameMat, 0, P * 2.5, 0, P * 25, P * 1.15, frameDepth);
  // Subtle lime-gold top racing accent bar across brow (parody distinction)
  addBlock(group, trimMat, 0, P * 3.12, P * 0.04, P * 23, P * 0.36, trimDepth * 0.88);
  // Stepped chunky nose bridge notch
  addBlock(group, frameMat, 0, P * 1.55, 0, P * 3.2, P * 0.95, frameDepth);
  addBlock(group, trimMat, 0, P * 1.98, P * 0.22, P * 1.4, P * 0.45, glintDepth);

  // Build left & right stepped octagonal lenses (distinct 3-tier bevel profile)
  const sides: readonly (-1 | 1)[] = [-1, 1];
  for (const s of sides) {
    const lensCenterX = s * P * 6.9;

    // Row 1 (widest, under brow)
    addBlock(group, frameMat, lensCenterX, P * 1.4, 0, P * 9.8, P * 1.2, frameDepth);
    // Row 2 (mid octagonal bevel)
    addBlock(group, frameMat, lensCenterX + s * P * 0.35, P * 0.25, 0, P * 8.4, P * 1.2, frameDepth);
    // Row 3 (lower clipped edge)
    addBlock(group, frameMat, lensCenterX + s * P * 0.4, -P * 0.85, 0, P * 6.2, P * 1.1, frameDepth);
    // Row 4 (tiny bottom lip tab — gives a unique chunky visor silhouette)
    addBlock(group, frameMat, lensCenterX + s * P * 0.4, -P * 1.75, 0, P * 3.6, P * 0.85, frameDepth);

    // Original asymmetric retro scan-glint blocks (not the standard X-checker pattern)
    const gz = frameDepth * 0.5 + glintDepth * 0.25;
    addBlock(group, glintMat, lensCenterX - P * 2.1, P * 1.4, gz, P * 1.35, P * 0.85, glintDepth);
    addBlock(group, glintMat, lensCenterX - P * 0.85, P * 0.45, gz, P * 1.35, P * 0.85, glintDepth);
    addBlock(group, glintMat, lensCenterX + P * 0.4, -P * 0.5, gz, P * 1.1, P * 0.78, glintDepth);
    // Extra horizontal highlight bar dot on upper corner
    addBlock(group, glintMat, lensCenterX - P * 2.6, P * 0.45, gz, P * 0.85, P * 0.78, glintDepth);
    addBlock(group, glintMat, lensCenterX + P * 2.1, P * 1.4, gz, P * 0.75, P * 0.55, glintDepth);

    // Side hinge & stepped temple arm curving back along the capsule forehead
    const armX = s * P * 12.1;
    // Outer hinge cap
    addBlock(group, frameMat, armX, P * 2.25, -P * 1.6, P * 1.1, P * 1.4, P * 3.2);
    // Mid arm hugging the dome curve
    addBlock(group, frameMat, armX - s * P * 0.35, P * 2.15, -P * 6.5, P * 1.0, P * 1.05, P * 7.4);
    // Stepped ear drop rear hook
    addBlock(group, frameMat, armX - s * P * 1.1, P * 1.6, -P * 11.4, P * 0.95, P * 1.0, P * 3.6);
    addBlock(group, frameMat, armX - s * P * 1.8, P * 0.7, -P * 13.4, P * 0.9, P * 1.6, P * 1.8);
    // Subtle lime-gold pixel pin on the temple hinge
    addBlock(group, trimMat, armX + s * P * 0.48, P * 2.35, -P * 1.2, P * 0.25, P * 0.55, P * 1.2);
  }

  return {
    group,
    dispose: () => {
      sharedBox.dispose();
      frameMat.dispose();
      glintMat.dispose();
      trimMat.dispose();
    },
  };
}
