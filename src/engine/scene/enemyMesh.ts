import * as THREE from 'three';

export type EnemyVisualMood = 'idle' | 'patrol' | 'search' | 'chase';

export interface EnemyFovVisualOptions {
  fovHalfAngleRad?: number;
  sightRange?: number;
  bodyColor?: number;
  searchBodyColor?: number;
  chaseBodyColor?: number;
  eyeColor?: number;
  fovColor?: number;
  scale?: number;
  opacity?: number;
}

export interface EnemyMeshHandle {
  root: THREE.Group;
  setPose: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    mood: EnemyVisualMood,
    eyeYawOffset?: number,
    eyePitch?: number,
    eyeBlink?: number,
    eyeFocus?: number,
    eyeAwareness?: number,
    eyeSpotShock?: number,
    eyeConvergence?: number,
    eyeTired?: number,
    eyeCanAttack?: boolean,
  ) => void;
  setAttackSwing?: (
    elapsedSec: number,
    side?: number,
    variant?: 'sideswing' | 'overhead' | 'uppercut' | 'rush',
  ) => void;
  setPullReach?: (progress: number) => void;
  setPronePeek?: (progress: number) => void;
  setFovRays: (dists: ArrayLike<number>) => void;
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
const FOV_COLOR_PATROL = new THREE.Color(0xdbe4f0);
const FOV_COLOR_SEARCH = new THREE.Color(0xd9b378);
const FOV_COLOR_CHASE = new THREE.Color(0xf8fafc);

const IRIS_WHITE = new THREE.Color(0xffffff);
const IRIS_AMBER = new THREE.Color(0xf0b24e);
const IRIS_RED = new THREE.Color(0xe61919);
const IRIS_CORE_RED = new THREE.Color(0xff2a2a);
const IRIS_GLINT_RED = new THREE.Color(0xff9a9a);

// Slightly taller than the player's 1.58m standing height (total = 1.06 + 2 * 0.30 = 1.66m)
const BEAN_RADIUS = 0.30;
const BEAN_LENGTH = 1.06;
const BEAN_CENTER_Y = BEAN_LENGTH * 0.5 + BEAN_RADIUS;

const FOV_VERT = /* glsl */ `
attribute float aHit;
varying vec2 vPolar;
varying float vHit;
void main() {
  vPolar = uv;
  vHit = aHit;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Smooth radial gradient cone with feathered side edges and delicate leading-arc + side-ray trim
const FOV_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uFillAlpha;
uniform float uEdgeAlpha;
varying vec2 vPolar; // x = normalized angle [-1..1], y = normalized radius [0..1]
varying float vHit;  // 0 = open range, 1 = clipped by wall/door

void main() {
  float ang = abs(vPolar.x);
  float r = vPolar.y;

  float invR = max(0.0, 1.0 - r);
  float sqrtInvR = sqrt(invR);
  float distFade = invR * sqrtInvR;
  float originFade = smoothstep(0.02, 0.075, r);
  float sideFeather = 1.0 - smoothstep(0.90, 1.0, ang);
  float fill = distFade * originFade * sideFeather * uFillAlpha;

  float edgeFade = 1.0 - smoothstep(0.94, 1.0, ang);
  float sideLine = 0.0;
  if (ang > 0.958) {
    sideLine = smoothstep(0.96, 0.992, ang) * (1.0 - smoothstep(0.992, 1.0, ang));
    sideLine *= originFade * sqrtInvR;
  }

  // Draw the outer leading arc cleanly in open air, suppress it where clipped flush against a wall
  float arcLine = 0.0;
  float crouchBand = 0.0;
  if (vHit < 0.75) {
    float openMask = 1.0 - smoothstep(0.25, 0.75, vHit);
    if (r > 0.97) {
      arcLine = smoothstep(0.972, 0.990, r) * (1.0 - smoothstep(0.990, 1.0, r));
      arcLine *= edgeFade * 0.65 * openMask;
    }
    // Faint mid-range crouch-sight reference arc (~6.8m / 12.2m = 0.557)
    float cb = (r - 0.557) * 90.90909;
    if (cb > -3.0 && cb < 3.0) {
      crouchBand = exp(-cb * cb) * (1.0 - smoothstep(0.92, 1.0, ang)) * 0.28 * openMask;
    }
  }

  // Soft wall-contact edge fade when clipped against solid walls/closed doors
  float wallEdge = r > 0.928 && vHit > 0.0 ? smoothstep(0.93, 1.0, r) * vHit * 0.35 : 0.0;
  float alpha = fill + (sideLine + arcLine + crouchBand) * uEdgeAlpha - wallEdge * fill;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.45));
}
`;

function buildFovSectorGeometry(halfAngleRad: number, radius: number, segments = 128): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const hits: number[] = [];
  const indices: number[] = [];

  const rings = 8;
  for (let ri = 0; ri <= rings; ri++) {
    const tR = ri / rings;
    const rad = tR * radius;
    for (let si = 0; si <= segments; si++) {
      const tA = si / segments;
      const normA = tA * 2 - 1;
      const angle = normA * halfAngleRad;
      positions.push(Math.sin(angle) * rad, 0, Math.cos(angle) * rad);
      uvs.push(normA, tR);
      hits.push(0);
    }
  }

  // Emit a single symmetric 128-triangle fan from ring 0 to outer ring 8 (8x fewer triangles than 8 rings)
  // while preserving all 9x129 vertex/attribute slots. Left half anchors on vertex `a` (exact left edge UV),
  // right half anchors on vertex `b` (exact right edge UV).
  const stride = segments + 1;
  const outerOff = rings * stride;
  const mid = segments >> 1;
  for (let si = 0; si < segments; si++) {
    const c = outerOff + si;
    const d = c + 1;
    const originIdx = si < mid ? si : si + 1;
    indices.push(originIdx, c, d);
  }

  const geom = new THREE.BufferGeometry();
  const posAttr = new THREE.Float32BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const hitAttr = new THREE.Float32BufferAttribute(hits, 1);
  hitAttr.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', posAttr);
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('aHit', hitAttr);
  geom.setIndex(indices);
  geom.computeVertexNormals();
  // Lock bounding sphere to full unclipped sector so Three.js frustum culling stays conservative without recomputes
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Simple capsule enemy figure keeping the original sleek dark-socket eye silhouette,
 * enriched with flush curved socket rims, layered anatomical eyeballs (aged sclera,
 * dark limbal ring, dual-tone iris, dynamic pupil dilation, dual specular catchlights),
 * and curved blinking eyelid shells locked 1:1 to the floor-projected FOV vision cone.
 */
export function buildEnemyMesh(
  scene: THREE.Scene,
  fovOptions: EnemyFovVisualOptions = {},
): EnemyMeshHandle {
  const root = new THREE.Group();
  root.name = 'SimpleEnemyAI';
  if (fovOptions.scale !== undefined && Number.isFinite(fovOptions.scale) && fovOptions.scale > 0.1) {
    root.scale.setScalar(fovOptions.scale);
  }

  const instPatrolColor =
    fovOptions.bodyColor !== undefined ? new THREE.Color(fovOptions.bodyColor) : COLOR_PATROL;
  const instSearchColor =
    fovOptions.searchBodyColor !== undefined
      ? new THREE.Color(fovOptions.searchBodyColor)
      : COLOR_SEARCH;
  const instChaseColor =
    fovOptions.chaseBodyColor !== undefined
      ? new THREE.Color(fovOptions.chaseBodyColor)
      : COLOR_CHASE;
  const instIrisNormal =
    fovOptions.eyeColor !== undefined ? new THREE.Color(fovOptions.eyeColor) : IRIS_WHITE;
  const instFovPatrol =
    fovOptions.fovColor !== undefined ? new THREE.Color(fovOptions.fovColor) : FOV_COLOR_PATROL;
  const isTranslucent =
    fovOptions.opacity !== undefined && fovOptions.opacity >= 0 && fovOptions.opacity < 1;

  const geometry = new THREE.CapsuleGeometry(BEAN_RADIUS, BEAN_LENGTH, 8, 16);
  const material = new THREE.MeshStandardMaterial({
    color: instPatrolColor,
    roughness: 0.78,
    metalness: 0.03,
    transparent: isTranslucent,
    opacity: isTranslucent ? fovOptions.opacity! : 1,
  });

  const bean = new THREE.Mesh(geometry, material);
  bean.position.y = BEAN_CENTER_Y;
  bean.castShadow = false;
  bean.receiveShadow = false;
  bean.matrixAutoUpdate = false;
  bean.updateMatrix();
  root.add(bean);

  // Granny-style weathered wooden baseball bat held on her right side (+Z forward, -X right)
  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'EnemyWeaponPivot';
  weaponPivot.rotation.order = 'YXZ';
  weaponPivot.position.set(-0.34, 0.96, 0.14);
  root.add(weaponPivot);

  const batProfile = [
    new THREE.Vector2(0.002, -0.06),
    new THREE.Vector2(0.028, -0.055),
    new THREE.Vector2(0.030, -0.035),
    new THREE.Vector2(0.017, -0.015),
    new THREE.Vector2(0.018, 0.22),
    new THREE.Vector2(0.023, 0.36),
    new THREE.Vector2(0.034, 0.56),
    new THREE.Vector2(0.044, 0.72),
    new THREE.Vector2(0.046, 0.86),
    new THREE.Vector2(0.040, 0.92),
    new THREE.Vector2(0.022, 0.95),
    new THREE.Vector2(0.002, 0.96),
  ];
  const batGeom = new THREE.LatheGeometry(batProfile, 14);
  const batMat = new THREE.MeshStandardMaterial({
    color: 0x6e4f34,
    roughness: 0.74,
    metalness: 0.04,
  });
  const batMesh = new THREE.Mesh(batGeom, batMat);
  batMesh.name = 'EnemyWeaponBat';
  batMesh.castShadow = false;
  batMesh.receiveShadow = false;
  weaponPivot.add(batMesh);

  // Dark cloth grip tape wrapped around the handle
  const gripGeom = new THREE.CylinderGeometry(0.021, 0.020, 0.24, 12);
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.92,
    metalness: 0.02,
  });
  const gripMesh = new THREE.Mesh(gripGeom, gripMat);
  gripMesh.position.y = 0.105;
  gripMesh.castShadow = false;
  gripMesh.receiveShadow = false;
  weaponPivot.add(gripMesh);

  // Aged crimson stain bands near the hitting barrel for unmistakable horror readability
  const stainGeom = new THREE.CylinderGeometry(0.0465, 0.0445, 0.17, 14);
  const stainMat = new THREE.MeshStandardMaterial({
    color: 0x5c1816,
    roughness: 0.58,
    metalness: 0.06,
  });
  const stainMesh = new THREE.Mesh(stainGeom, stainMat);
  stainMesh.position.y = 0.79;
  stainMesh.castShadow = false;
  stainMesh.receiveShadow = false;
  weaponPivot.add(stainMesh);

  let isSwinging = false;
  let lastSwingVariant: string | null = null;
  let swingStartPos = { x: -0.34, y: 0.96, z: 0.14 };
  let swingStartRot = { x: 0.22, y: -0.06, z: -0.26 };

  // Inverted human-eye proportions: pure black sclera with a small, crisp colored circle
  // in the center (white normally, red when hunting) and no haze bleeding onto the black.
  const socketOuterGeom = new THREE.SphereGeometry(0.056, 14, 10);
  const socketOuterMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const socketRimGeom = new THREE.SphereGeometry(0.059, 14, 10);
  const socketRimMat = new THREE.MeshBasicMaterial({ color: 0x020203 });

  // Small crisp center circle (~30% of eye width, matching real iris-to-sclera ratio)
  const pupilHaloGeom = new THREE.SphereGeometry(0.0185, 10, 8);
  const pupilHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.12,
  });
  const pupilOrbGeom = new THREE.SphereGeometry(0.017, 12, 8);
  const pupilOrbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilCoreGeom = new THREE.SphereGeometry(0.010, 10, 6);
  const pupilCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilGlintGeom = new THREE.SphereGeometry(0.0030, 6, 4);
  const pupilGlintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const scleraGlintGeom = new THREE.SphereGeometry(0.0044, 6, 4);
  const scleraGlintMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.28,
  });

  const eyesGroup = new THREE.Group();
  eyesGroup.name = 'EnemyEyes';
  eyesGroup.position.set(0, 1.44, 0.242);

  // Curved front-facing eyelid shells matched to the body skin tone so the ENTIRE eye closes
  // (black sclera + iris + glint) instead of squashing only the pupil dot.
  const eyelidMat = new THREE.MeshStandardMaterial({
    color: instPatrolColor,
    roughness: 0.78,
    metalness: 0.03,
    side: THREE.DoubleSide,
    transparent: isTranslucent,
    opacity: isTranslucent ? fovOptions.opacity! : 1,
  });
  const lidSeamMat = new THREE.MeshBasicMaterial({ color: 0x050507 });
  const upperLidGeom = new THREE.SphereGeometry(
    0.060,
    12,
    6,
    0.04,
    Math.PI - 0.08,
    0,
    Math.PI * 0.5,
  );
  const lowerLidGeom = new THREE.SphereGeometry(
    0.060,
    12,
    6,
    0.04,
    Math.PI - 0.08,
    Math.PI * 0.5,
    Math.PI * 0.5,
  );
  const lidSeamGeom = new THREE.TorusGeometry(0.0603, 0.0015, 4, 12, Math.PI * 0.88);

  const eyeballPivots: THREE.Group[] = [];
  const pupilScales: THREE.Group[] = [];
  const upperLids: THREE.Group[] = [];
  const lowerLids: THREE.Group[] = [];
  const eyeOffsets = [-0.098, 0.098];
  const MOUNT_YAW = 0.20;
  for (let i = 0; i < eyeOffsets.length; i++) {
    const ex = eyeOffsets[i];
    const side = i === 0 ? -1 : 1;

    const eyeMount = new THREE.Group();
    eyeMount.position.set(ex, 0, -0.008);
    eyeMount.rotation.y = side * MOUNT_YAW;

    // Pure black outer eyeball (sclera) seated flush against the capsule face
    const socketRim = new THREE.Mesh(socketRimGeom, socketRimMat);
    socketRim.position.set(0, 0, 0.002);
    socketRim.scale.set(1.08, 0.88, 0.62);
    socketRim.castShadow = false;
    socketRim.receiveShadow = false;
    socketRim.matrixAutoUpdate = false;
    socketRim.updateMatrix();
    socketRim.userData.noGlowOcclude = true;
    eyeMount.add(socketRim);

    const socketVoid = new THREE.Mesh(socketOuterGeom, socketOuterMat);
    socketVoid.position.set(0, 0, 0.006);
    socketVoid.scale.set(1.06, 0.84, 0.68);
    socketVoid.castShadow = false;
    socketVoid.receiveShadow = false;
    socketVoid.matrixAutoUpdate = false;
    socketVoid.updateMatrix();
    socketVoid.userData.noGlowOcclude = true;
    // Wet glossy specular catchlight on the black sclera itself (independent of pupil gaze)
    const scleraGlint = new THREE.Mesh(scleraGlintGeom, scleraGlintMat);
    scleraGlint.position.set(0.022, 0.024, 0.049);
    scleraGlint.scale.set(1.2, 0.85, 0.25);
    scleraGlint.castShadow = false;
    scleraGlint.receiveShadow = false;
    scleraGlint.matrixAutoUpdate = false;
    scleraGlint.updateMatrix();
    scleraGlint.userData.noGlowOcclude = true;
    socketVoid.add(scleraGlint);
    eyeMount.add(socketVoid);

    // Independently rotating gaze pivot tracking the curved front surface of the black eye
    const pivot = new THREE.Group();
    pivot.name = `EnemyEyeball_${i}`;
    pivot.position.set(0, 0, 0.006);

    const pupilScaleGroup = new THREE.Group();
    pupilScaleGroup.position.set(0, 0, 0.0405);

    // Razor-tight anti-aliased edge around the center circle (does not wash the black sclera)
    const halo = new THREE.Mesh(pupilHaloGeom, pupilHaloMat);
    halo.scale.set(1.0, 1.0, 0.16);
    halo.castShadow = false;
    halo.receiveShadow = false;
    halo.matrixAutoUpdate = false;
    halo.updateMatrix();
    halo.userData.noGlowOcclude = true;
    pupilScaleGroup.add(halo);

    // Crisp solid center circle (white normally, red when hunting)
    const orb = new THREE.Mesh(pupilOrbGeom, pupilOrbMat);
    orb.position.set(0, 0, 0.0010);
    orb.scale.set(1.0, 1.0, 0.18);
    orb.castShadow = false;
    orb.receiveShadow = false;
    orb.matrixAutoUpdate = false;
    orb.updateMatrix();
    orb.userData.noGlowOcclude = true;
    pupilScaleGroup.add(orb);

    // Matching crisp inner disc
    const core = new THREE.Mesh(pupilCoreGeom, pupilCoreMat);
    core.position.set(0, 0, 0.0020);
    core.scale.set(1.0, 1.0, 0.16);
    core.castShadow = false;
    core.receiveShadow = false;
    core.matrixAutoUpdate = false;
    core.updateMatrix();
    core.userData.noGlowOcclude = true;
    pupilScaleGroup.add(core);

    // Tiny subtle wet catchlight
    const glint = new THREE.Mesh(pupilGlintGeom, pupilGlintMat);
    glint.position.set(0.0042, 0.0048, 0.0026);
    glint.scale.set(1.0, 1.0, 0.45);
    glint.castShadow = false;
    glint.receiveShadow = false;
    glint.matrixAutoUpdate = false;
    glint.updateMatrix();
    glint.userData.noGlowOcclude = true;
    pupilScaleGroup.add(glint);

    pivot.add(pupilScaleGroup);
    eyeMount.add(pivot);
    eyeballPivots.push(pivot);
    pupilScales.push(pupilScaleGroup);

    // Tight-wrapping eyelid frame (~1.5mm larger than socketRim so lids hug the eye snugly)
    const eyelidFrame = new THREE.Group();
    eyelidFrame.name = `EnemyEyelids_${i}`;
    eyelidFrame.position.set(0, 0, 0.0055);
    eyelidFrame.scale.set(1.09, 0.89, 0.74);
    eyelidFrame.matrixAutoUpdate = false;
    eyelidFrame.updateMatrix();

    const upperLidPivot = new THREE.Group();
    upperLidPivot.name = `EnemyUpperLid_${i}`;
    const upperLid = new THREE.Mesh(upperLidGeom, eyelidMat);
    upperLid.castShadow = false;
    upperLid.receiveShadow = false;
    upperLid.matrixAutoUpdate = false;
    upperLid.updateMatrix();
    upperLid.userData.noGlowOcclude = true;
    upperLidPivot.add(upperLid);

    // Crisp dark eyelid crease along the upper lid rim so shut eyes read cleanly from afar
    const lidSeam = new THREE.Mesh(lidSeamGeom, lidSeamMat);
    lidSeam.rotation.x = Math.PI * 0.5;
    lidSeam.rotation.z = Math.PI * 0.06;
    lidSeam.castShadow = false;
    lidSeam.receiveShadow = false;
    lidSeam.matrixAutoUpdate = false;
    lidSeam.updateMatrix();
    lidSeam.userData.noGlowOcclude = true;
    upperLidPivot.add(lidSeam);

    const lowerLidPivot = new THREE.Group();
    lowerLidPivot.name = `EnemyLowerLid_${i}`;
    const lowerLid = new THREE.Mesh(lowerLidGeom, eyelidMat);
    lowerLid.castShadow = false;
    lowerLid.receiveShadow = false;
    lowerLid.matrixAutoUpdate = false;
    lowerLid.updateMatrix();
    lowerLid.userData.noGlowOcclude = true;
    lowerLidPivot.add(lowerLid);

    eyelidFrame.add(upperLidPivot);
    eyelidFrame.add(lowerLidPivot);
    eyeMount.add(eyelidFrame);
    eyeMount.matrixAutoUpdate = false;
    eyeMount.updateMatrix();
    upperLids.push(upperLidPivot);
    lowerLids.push(lowerLidPivot);

    eyesGroup.add(eyeMount);
  }
  eyesGroup.matrixAutoUpdate = false;
  eyesGroup.updateMatrix();
  root.add(eyesGroup);

  // Smooth gradient FOV cone aligned with +Z forward (rotates with eyeYawOffset!)
  const halfAngle = fovOptions.fovHalfAngleRad ?? 1.08;
  const sightRange = fovOptions.sightRange ?? 12.2;
  const FOV_SEGMENTS = 128;
  const FOV_RINGS = 8;
  const fovGeometry = buildFovSectorGeometry(halfAngle, sightRange, FOV_SEGMENTS);
  const fovPosAttr = fovGeometry.getAttribute('position') as THREE.BufferAttribute;
  const fovPosArr = fovPosAttr.array as Float32Array;
  const fovHitAttr = fovGeometry.getAttribute('aHit') as THREE.BufferAttribute;
  const fovHitArr = fovHitAttr.array as Float32Array;
  const fovSin = new Float32Array(FOV_SEGMENTS + 1);
  const fovCos = new Float32Array(FOV_SEGMENTS + 1);
  for (let si = 0; si <= FOV_SEGMENTS; si++) {
    const normA = (si / FOV_SEGMENTS) * 2 - 1;
    const ang = normA * halfAngle;
    fovSin[si] = Math.sin(ang);
    fovCos[si] = Math.cos(ang);
  }
  const fovMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: FOV_COLOR_PATROL.clone() },
      uFillAlpha: { value: 0.14 },
      uEdgeAlpha: { value: 0.26 },
    },
    vertexShader: FOV_VERT,
    fragmentShader: FOV_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const fovCone = new THREE.Mesh(fovGeometry, fovMaterial);
  fovCone.name = 'EnemyFovCone';
  fovCone.position.y = 0.025;
  fovCone.castShadow = false;
  fovCone.receiveShadow = false;
  fovCone.renderOrder = 1;
  fovCone.userData.noGlowOcclude = true;
  root.add(fovCone);

  scene.add(root);

  let lastMood: EnemyVisualMood | null = null;
  let currentFillAlpha = 0.14;
  let currentEdgeAlpha = 0.26;
  let tremorPhase = 0;
  let lastScaleZ = 1;
  const targetFovColor = FOV_COLOR_PATROL.clone();
  const blendedIris = IRIS_WHITE.clone();
  const blendedCore = IRIS_WHITE.clone();
  const blendedGlint = IRIS_WHITE.clone();
  const targetIris = IRIS_WHITE.clone();
  const targetCore = IRIS_WHITE.clone();
  const targetGlint = IRIS_WHITE.clone();

  let explicitFovVisible = true;
  const lastRayDists = new Float32Array(FOV_SEGMENTS + 1).fill(-1);
  let lastInvScaleZ = -1;
  const outerRingOffset = FOV_RINGS * (FOV_SEGMENTS + 1);
  const outerPosFloatOffset = outerRingOffset * 3;
  const ringStride = FOV_SEGMENTS + 1;
  const ringPosFloatCount = ringStride * 3;

  const setFovRays: EnemyMeshHandle['setFovRays'] = (dists) => {
    const invScaleZ = lastScaleZ > 0.1 ? 1 / lastScaleZ : 1;
    const scaleChanged = Math.abs(invScaleZ - lastInvScaleZ) > 1e-5;
    const hitThreshold = sightRange * 0.985;
    let posDirty = false;
    let hitDirty = false;
    for (let si = 0; si <= FOV_SEGMENTS; si++) {
      const raw = si < dists.length ? dists[si] : sightRange;
      const clamped = Math.max(0.05, Math.min(sightRange, Number.isFinite(raw) ? raw : sightRange));
      const prev = lastRayDists[si];
      const rayChanged = Math.abs(clamped - prev) > 1e-4;
      const isHit = clamped < hitThreshold ? 1.0 : 0.0;
      if (!rayChanged && !(scaleChanged && isHit > 0.5)) continue;
      lastRayDists[si] = clamped;
      const prevHit = fovHitArr[si];
      const hitChanged = prevHit !== isHit;
      const zScale = isHit > 0.5 ? invScaleZ : 1.0;
      const outerIdx = outerRingOffset + si;
      if (hitChanged) {
        fovHitArr[si] = isHit;
        fovHitArr[outerIdx] = isHit;
        hitDirty = true;
      }
      // Index buffer draws only ring 0 (static origin) -> ring 8 (outer rim): 9x smaller upload
      const pIdx = outerIdx * 3;
      fovPosArr[pIdx] = fovSin[si] * clamped;
      // Compensate vertical pitch scale.z so wall-clipped contacts stay glued to exact world walls
      fovPosArr[pIdx + 2] = fovCos[si] * clamped * zScale;
      posDirty = true;
    }
    lastInvScaleZ = invScaleZ;
    if (posDirty) {
      fovPosAttr.clearUpdateRanges();
      fovPosAttr.addUpdateRange(outerPosFloatOffset, ringPosFloatCount);
      fovPosAttr.needsUpdate = true;
    }
    if (hitDirty) {
      fovHitAttr.clearUpdateRanges();
      fovHitAttr.addUpdateRange(0, ringStride);
      fovHitAttr.addUpdateRange(outerRingOffset, ringStride);
      fovHitAttr.needsUpdate = true;
    }
  };

  const setPose: EnemyMeshHandle['setPose'] = (
    x,
    y,
    z,
    yaw,
    mood,
    eyeYawOffset = 0,
    eyePitch = 0,
    eyeBlink = 0,
    eyeFocus = 0,
    eyeAwareness = 0,
    eyeSpotShock = 0,
    eyeConvergence = 0,
    eyeTired = 0,
    eyeCanAttack = false,
  ) => {
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    tremorPhase += 0.37;

    const safeYaw = Number.isFinite(eyeYawOffset) ? eyeYawOffset : 0;
    const safePitch = Number.isFinite(eyePitch) ? eyePitch : 0;
    const safeBlink = Number.isFinite(eyeBlink) ? eyeBlink : 0;
    const safeFocus = Number.isFinite(eyeFocus) ? eyeFocus : 0;
    const safeAwareness = Number.isFinite(eyeAwareness) ? eyeAwareness : 0;
    const safeShock = Number.isFinite(eyeSpotShock) ? eyeSpotShock : 0;
    const safeConv = Number.isFinite(eyeConvergence) ? eyeConvergence : 0;
    const safeTired = Number.isFinite(eyeTired) ? eyeTired : 0;

    // Rotate monster pupils AND the visible FOV cone identically to match actual gaze direction
    eyesGroup.visible = mood !== 'idle';
    fovCone.rotation.y = safeYaw;
    const clampedEyeYaw = THREE.MathUtils.clamp(safeYaw, -0.58, 0.58);
    const clampedEyePitch = THREE.MathUtils.clamp(safePitch, -0.40, 0.42);
    const blinkT = THREE.MathUtils.clamp(safeBlink, 0, 1);
    const focusT = THREE.MathUtils.clamp(safeFocus, 0, 1);
    const awarenessT = THREE.MathUtils.clamp(safeAwareness, 0, 1);
    const shockT = THREE.MathUtils.clamp(safeShock, 0, 1);
    const convT = THREE.MathUtils.clamp(safeConv, 0, 1);
    const tiredT = THREE.MathUtils.clamp(safeTired, 0, 1);

    // Keep the center circle naturally ROUND; contract down to a tense pinpoint near attack range
    const attackTighten = eyeCanAttack ? 0.16 : 0;
    const sizeBase =
      mood === 'chase'
        ? Math.max(0.68, 1.04 - focusT * 0.18 - attackTighten + shockT * 0.10)
        : mood === 'search'
          ? 1.02 - focusT * 0.08
          : 0.96 + awarenessT * 0.10;

    // Asymmetric brow/eyelid posture: uneven squint when suspicious, wide shock on spot, heavy droop when tired
    const squintT =
      mood === 'chase'
        ? THREE.MathUtils.clamp(focusT * 0.28, 0, 0.28)
        : THREE.MathUtils.clamp(focusT * 0.20 + awarenessT * 0.34, 0, 0.44);
    const hidePupilUnderShutLid = blinkT >= 0.82;

    // Subtle nervous pupil micro-tremor during search/suspicion or close attack tension
    const tremorAmp =
      eyeCanAttack
        ? 0.0011
        : mood === 'search' || (mood === 'patrol' && awarenessT > 0.2)
          ? 0.00075
          : 0;
    const tx = tremorAmp > 0 ? Math.sin(tremorPhase * 2.7) * tremorAmp : 0;
    const ty = tremorAmp > 0 ? Math.cos(tremorPhase * 3.1) * tremorAmp : 0;

    // Smooth vertical & blink readability on the floor FOV cone (zero sudden alpha/scale pops)
    const downT = THREE.MathUtils.smoothstep(clampedEyePitch, 0.08, 0.22);
    const upT = THREE.MathUtils.smoothstep(-clampedEyePitch, 0.08, 0.22);
    const blinkFade = 1 - blinkT * 0.62;
    const pitchAlphaMult = 1 + downT * 0.18 - upT * 0.32;
    const awarenessBoost = mood === 'chase' ? 0 : awarenessT * 0.09;
    lastScaleZ = 1 - downT * 0.12 + upT * 0.06;
    fovCone.scale.set(1, 1, lastScaleZ);

    for (let i = 0; i < eyeballPivots.length; i++) {
      const side = i === 0 ? -1 : 1;
      // Subtle two-eye convergence inward toward the nose bridge when staring closely
      const vergence = -side * convT * 0.09;
      eyeballPivots[i].rotation.y = clampedEyeYaw - side * MOUNT_YAW + vergence;
      eyeballPivots[i].rotation.x = clampedEyePitch;
      eyeballPivots[i].visible = !hidePupilUnderShutLid;
      pupilScales[i].position.set(tx, ty, 0.0405);
      pupilScales[i].scale.set(sizeBase, sizeBase, 1);

      const asymTilt = mood !== 'chase' && awarenessT > 0.08 ? side * awarenessT * 0.13 : 0;
      const upperOpen = THREE.MathUtils.clamp(
        -1.16 + squintT * 0.42 + clampedEyePitch * 0.36 + tiredT * 0.28 + asymTilt - shockT * 0.22,
        -1.32,
        -0.52,
      );
      const lowerOpen = THREE.MathUtils.clamp(
        1.14 - squintT * 0.34 + clampedEyePitch * 0.14 - tiredT * 0.10 + shockT * 0.14,
        0.54,
        1.30,
      );
      upperLids[i].rotation.x = THREE.MathUtils.lerp(upperOpen, 0.18, blinkT);
      lowerLids[i].rotation.x = THREE.MathUtils.lerp(lowerOpen, -0.12, blinkT);
      // Slight asymmetric brow roll on the eyelid frame while suspicious
      upperLids[i].rotation.z = mood !== 'chase' ? side * awarenessT * 0.10 : 0;
    }

    const moodChanged = mood !== lastMood;
    const isInitial = lastMood === null;
    if (moodChanged) {
      lastMood = mood;
      if (mood === 'chase') {
        material.color.copy(instChaseColor);
        eyelidMat.color.copy(instChaseColor);
        targetFovColor.copy(FOV_COLOR_CHASE);
      } else if (mood === 'search') {
        material.color.copy(instSearchColor);
        eyelidMat.color.copy(instSearchColor);
        targetFovColor.copy(FOV_COLOR_SEARCH);
      } else if (mood === 'idle') {
        material.color.copy(COLOR_DISABLED);
        eyelidMat.color.copy(COLOR_DISABLED);
        targetFovColor.copy(FOV_COLOR_DISABLED);
      } else {
        material.color.copy(instPatrolColor);
        eyelidMat.color.copy(instPatrolColor);
        targetFovColor.copy(instFovPatrol);
      }
      if (isInitial) {
        fovMaterial.uniforms.uColor.value.copy(targetFovColor);
      }
    }

    // Smooth white -> warm amber (suspicious) -> deep red (chase) iris cross-fade
    const attackPulse = eyeCanAttack ? 0.5 + 0.5 * Math.sin(tremorPhase * 2.2) : 0;
    if (mood === 'chase') {
      targetIris.copy(IRIS_RED);
      targetCore.copy(IRIS_CORE_RED);
      targetGlint.copy(IRIS_GLINT_RED);
      if (attackPulse > 0) {
        targetCore.lerp(instIrisNormal, attackPulse * 0.25);
      }
      pupilHaloMat.opacity = Math.min(0.22, 0.18 + attackPulse * 0.04);
      targetFovColor.copy(FOV_COLOR_CHASE);
    } else if (awarenessT > 0.05) {
      const amberMix = Math.min(1, awarenessT * 1.15);
      targetIris.copy(instIrisNormal).lerp(IRIS_AMBER, amberMix);
      targetCore.copy(instIrisNormal).lerp(IRIS_AMBER, amberMix * 0.85);
      targetGlint.copy(instIrisNormal);
      pupilHaloMat.opacity = 0.12 + amberMix * 0.06;
      targetFovColor.copy(instFovPatrol).lerp(FOV_COLOR_SEARCH, amberMix);
    } else {
      targetIris.copy(instIrisNormal);
      targetCore.copy(instIrisNormal);
      targetGlint.copy(instIrisNormal);
      pupilHaloMat.opacity = mood === 'search' ? 0.14 : mood === 'idle' ? 0.08 : 0.12;
      targetFovColor.copy(
        mood === 'search' ? FOV_COLOR_SEARCH : mood === 'idle' ? FOV_COLOR_DISABLED : instFovPatrol,
      );
    }

    // Snap cleanly on explicit instant mood switches with zero suspicion; cross-fade during live gameplay
    const instantColorSnap = moodChanged && awarenessT === 0 && shockT === 0;
    const colorLerp = instantColorSnap ? 1 : 0.16;
    blendedIris.lerp(targetIris, colorLerp);
    blendedCore.lerp(targetCore, colorLerp);
    blendedGlint.lerp(targetGlint, colorLerp);
    pupilOrbMat.color.copy(blendedIris);
    pupilHaloMat.color.copy(blendedIris);
    pupilCoreMat.color.copy(blendedCore);
    pupilGlintMat.color.copy(blendedGlint);

    let desiredFill = (0.14 + awarenessBoost * 0.7) * pitchAlphaMult;
    let desiredEdge = (0.26 + awarenessBoost) * pitchAlphaMult;
    if (mood === 'chase') {
      desiredFill = (0.20 + focusT * 0.05 + attackPulse * 0.03) * pitchAlphaMult;
      desiredEdge = (0.34 + focusT * 0.05 + attackPulse * 0.04) * pitchAlphaMult;
    } else if (mood === 'search') {
      desiredFill = (0.17 + awarenessBoost * 0.5) * pitchAlphaMult;
      desiredEdge = (0.30 + awarenessBoost * 0.7) * pitchAlphaMult;
    } else if (mood === 'idle') {
      desiredFill = 0.05;
      desiredEdge = 0.11;
    }

    // Smooth blend eliminates sudden FOV brightness/color snaps on mood transitions,
    // while blinkFade applies directly since eyeBlink itself is already smoothly animated.
    currentFillAlpha += (desiredFill - currentFillAlpha) * 0.22;
    currentEdgeAlpha += (desiredEdge - currentEdgeAlpha) * 0.22;
    const effectiveBlink = mood === 'idle' ? 1.0 : blinkFade;
    const fillOut = currentFillAlpha * effectiveBlink;
    const edgeOut = currentEdgeAlpha * effectiveBlink;
    fovMaterial.uniforms.uColor.value.lerp(targetFovColor, 0.18);
    fovMaterial.uniforms.uFillAlpha.value = fillOut;
    fovMaterial.uniforms.uEdgeAlpha.value = edgeOut;
    fovCone.visible = explicitFovVisible && (fillOut > 0.002 || edgeOut > 0.002);

    // Subtle weapon carry posture synced to mood when not mid-attack swing
    if (!isSwinging) {
      const sway = Math.sin(tremorPhase * 0.16) * 0.045;
      const twitch = mood === 'chase' && eyeCanAttack ? Math.sin(tremorPhase * 1.9) * 0.06 : 0;
      if (mood === 'chase') {
        weaponPivot.position.set(-0.33, 1.04, 0.12);
        weaponPivot.rotation.set(-0.62 + sway * 0.5 + twitch, -0.26, -0.44 + sway * 0.4);
      } else if (mood === 'search') {
        weaponPivot.position.set(-0.34, 0.99, 0.14);
        weaponPivot.rotation.set(-0.18 + sway * 0.4, -0.14, -0.34 + sway * 0.35);
      } else if (mood === 'idle') {
        weaponPivot.position.set(-0.35, 0.88, 0.10);
        weaponPivot.rotation.set(0.32, 0.0, -0.18);
      } else {
        weaponPivot.position.set(-0.34, 0.94, 0.12);
        weaponPivot.rotation.set(0.22 + sway * 0.6, -0.06, -0.26 + sway * 0.3);
      }
    }
  };

  // Smooth C1 weapon keyframe interpolation helper (no velocity kinks or pops)
  interface WeaponKf {
    t: number;
    px: number;
    py: number;
    pz: number;
    rx: number;
    ry: number;
    rz: number;
  }

  const evalWeaponTrack = (kfs: readonly WeaponKf[], t: number): void => {
    const n = kfs.length;
    if (n === 0) return;
    if (t <= kfs[0].t) {
      const k = kfs[0];
      weaponPivot.position.set(k.px, k.py, k.pz);
      weaponPivot.rotation.set(k.rx, k.ry, k.rz);
      return;
    }
    if (t >= kfs[n - 1].t) {
      const k = kfs[n - 1];
      weaponPivot.position.set(k.px, k.py, k.pz);
      weaponPivot.rotation.set(k.rx, k.ry, k.rz);
      return;
    }
    let idx = 0;
    while (idx < n - 2 && t > kfs[idx + 1].t) idx++;
    const k0 = kfs[Math.max(0, idx - 1)];
    const k1 = kfs[idx];
    const k2 = kfs[idx + 1];
    const k3 = kfs[Math.min(n - 1, idx + 2)];
    const dt = Math.max(1e-4, k2.t - k1.t);
    const u = THREE.MathUtils.clamp((t - k1.t) / dt, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    const catmull = (a: number, b: number, c: number, d: number, tPrev: number, tNext: number) => {
      const m1 = 0.5 * ((c - b) / dt + (b - a) / Math.max(dt * 0.6, tPrev));
      const m2 = 0.5 * ((d - c) / Math.max(dt * 0.6, tNext) + (c - b) / dt);
      return h00 * b + h10 * (m1 * dt) + h01 * c + h11 * (m2 * dt);
    };
    const tPrev = k1.t - k0.t;
    const tNext = k3.t - k2.t;
    weaponPivot.position.set(
      catmull(k0.px, k1.px, k2.px, k3.px, tPrev, tNext),
      catmull(k0.py, k1.py, k2.py, k3.py, tPrev, tNext),
      catmull(k0.pz, k1.pz, k2.pz, k3.pz, tPrev, tNext),
    );
    weaponPivot.rotation.set(
      catmull(k0.rx, k1.rx, k2.rx, k3.rx, tPrev, tNext),
      catmull(k0.ry, k1.ry, k2.ry, k3.ry, tPrev, tNext),
      catmull(k0.rz, k1.rz, k2.rz, k3.rz, tPrev, tNext),
    );
  };

  let cachedTrackKey = '';
  let cachedTrack: WeaponKf[] = [];

  const setPullReach: NonNullable<EnemyMeshHandle['setPullReach']> = (progress) => {
    const p = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    if (p <= 0.001) {
      if (!lastSwingVariant && isSwinging) {
        isSwinging = false;
      }
      return;
    }
    if (!isSwinging || lastSwingVariant !== 'pull') {
      swingStartPos.x = weaponPivot.position.x;
      swingStartPos.y = weaponPivot.position.y;
      swingStartPos.z = weaponPivot.position.z;
      swingStartRot.x = weaponPivot.rotation.x;
      swingStartRot.y = weaponPivot.rotation.y;
      swingStartRot.z = weaponPivot.rotation.z;
      isSwinging = true;
      lastSwingVariant = 'pull';
    }
    const e = p * p * (3 - 2 * p);
    const tug = Math.sin(e * Math.PI) * 0.06;
    weaponPivot.position.set(
      THREE.MathUtils.lerp(swingStartPos.x, -0.39, e),
      THREE.MathUtils.lerp(swingStartPos.y, 0.86, e) + tug * 0.5,
      THREE.MathUtils.lerp(swingStartPos.z, -0.02, e) - tug,
    );
    weaponPivot.rotation.set(
      THREE.MathUtils.lerp(swingStartRot.x, 0.52, e) + tug * 0.8,
      THREE.MathUtils.lerp(swingStartRot.y, -0.18, e),
      THREE.MathUtils.lerp(swingStartRot.z, -0.36, e),
    );
  };

  const setAttackSwing: NonNullable<EnemyMeshHandle['setAttackSwing']> = (
    elapsedSec,
    side = 1,
    variant = 'sideswing',
  ) => {
    if (elapsedSec < 0) {
      isSwinging = false;
      lastSwingVariant = null;
      cachedTrackKey = '';
      return;
    }
    const s = side >= 0 ? 1 : -1;
    const t = elapsedSec;

    // Capture the exact live weapon pose at the start of each swing so it never pops across her body
    const key = `${variant}_${s}`;
    if (!isSwinging || lastSwingVariant !== key || t < 0.025) {
      if (!isSwinging || lastSwingVariant !== key) {
        swingStartPos.x = weaponPivot.position.x;
        swingStartPos.y = weaponPivot.position.y;
        swingStartPos.z = weaponPivot.position.z;
        swingStartRot.x = weaponPivot.rotation.x;
        swingStartRot.y = weaponPivot.rotation.y;
        swingStartRot.z = weaponPivot.rotation.z;
      }
      isSwinging = true;
      lastSwingVariant = key;
      cachedTrackKey = '';
    }

    if (cachedTrackKey !== key) {
      cachedTrackKey = key;
      const sx = swingStartPos.x;
      const sy = swingStartPos.y;
      const sz = swingStartPos.z;
      const srx = swingStartRot.x;
      const sry = swingStartRot.y;
      const srz = swingStartRot.z;

      if (variant === 'overhead') {
        cachedTrack = [
          { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
          { t: 0.16, px: -0.22 * s, py: 1.42, pz: 0.16, rx: -1.18, ry: -0.14 * s, rz: -0.22 * s },
          { t: 0.34, px: 0, py: 1.72, pz: 0.10, rx: -1.94, ry: 0, rz: 0 },
          { t: 0.46, px: 0, py: 0.90, pz: 0.72, rx: 1.28, ry: 0, rz: 0 },
          { t: 0.62, px: -0.06 * s, py: 0.80, pz: 0.68, rx: 1.46, ry: -0.04 * s, rz: -0.08 * s },
          { t: 1.05, px: -0.26 * s, py: 0.88, pz: 0.34, rx: 0.72, ry: -0.10 * s, rz: -0.18 * s },
          { t: 1.48, px: -0.33, py: 0.96, pz: 0.14, rx: 0.28, ry: -0.08, rz: -0.26 },
        ];
      } else if (variant === 'uppercut') {
        cachedTrack = [
          { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
          { t: 0.14, px: -0.36 * s, py: 0.72, pz: 0.16, rx: 0.92, ry: -0.20 * s, rz: -0.52 * s },
          { t: 0.30, px: -0.40 * s, py: 0.50, pz: 0.18, rx: 1.66, ry: -0.32 * s, rz: -0.82 * s },
          { t: 0.42, px: 0.20 * s, py: 1.52, pz: 0.64, rx: -0.96, ry: 0.58 * s, rz: 0.58 * s },
          { t: 0.60, px: 0.30 * s, py: 1.62, pz: 0.52, rx: -1.16, ry: 0.68 * s, rz: 0.68 * s },
          { t: 1.05, px: -0.08 * s, py: 1.18, pz: 0.28, rx: -0.12, ry: 0.14 * s, rz: 0.06 * s },
          { t: 1.48, px: -0.33, py: 0.96, pz: 0.14, rx: 0.28, ry: -0.08, rz: -0.26 },
        ];
      } else if (variant === 'rush') {
        cachedTrack = [
          { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
          { t: 0.18, px: -0.30 * s, py: 0.98, pz: -0.12, rx: 1.18, ry: -0.14 * s, rz: -0.16 * s },
          { t: 0.30, px: -0.06 * s, py: 1.06, pz: 0.60, rx: 1.44, ry: 0.06 * s, rz: -0.12 * s },
          { t: 0.46, px: -0.24 * s, py: 1.16, pz: 0.38, rx: 0.32, ry: -0.36 * s, rz: -0.52 * s },
          { t: 0.74, px: -0.46 * s, py: 1.38, pz: 0.06, rx: -1.36, ry: -0.94 * s, rz: -1.16 * s },
          { t: 0.88, px: 0.36 * s, py: 1.08, pz: 0.62, rx: 1.12, ry: 0.84 * s, rz: 1.04 * s },
          { t: 1.08, px: 0.42 * s, py: 1.02, pz: 0.56, rx: 1.24, ry: 0.92 * s, rz: 1.10 * s },
          { t: 1.50, px: -0.08 * s, py: 0.96, pz: 0.28, rx: 0.56, ry: 0.22 * s, rz: 0.20 * s },
          { t: 1.88, px: -0.33, py: 0.96, pz: 0.14, rx: 0.28, ry: -0.08, rz: -0.26 },
        ];
      } else {
        // Default: crisp wide forehand sideswing
        cachedTrack = [
          { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
          { t: 0.15, px: -0.42 * s, py: 1.24, pz: 0.10, rx: -1.04, ry: -0.62 * s, rz: -0.84 * s },
          { t: 0.30, px: -0.48 * s, py: 1.38, pz: 0.04, rx: -1.42, ry: -0.96 * s, rz: -1.18 * s },
          { t: 0.42, px: 0.36 * s, py: 1.10, pz: 0.62, rx: 1.08, ry: 0.82 * s, rz: 1.00 * s },
          { t: 0.58, px: 0.42 * s, py: 1.04, pz: 0.56, rx: 1.22, ry: 0.92 * s, rz: 1.08 * s },
          { t: 1.02, px: -0.06 * s, py: 0.98, pz: 0.30, rx: 0.58, ry: 0.22 * s, rz: 0.18 * s },
          { t: 1.44, px: -0.33, py: 0.96, pz: 0.14, rx: 0.28, ry: -0.08, rz: -0.26 },
        ];
      }
    }

    evalWeaponTrack(cachedTrack, t);
  };

  let proneActive = false;
  const setPronePeek: NonNullable<EnemyMeshHandle['setPronePeek']> = (progress) => {
    const p = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    if (p <= 0.001) {
      if (proneActive) {
        proneActive = false;
        isSwinging = false;
        lastSwingVariant = null;
        bean.position.set(0, BEAN_CENTER_Y, 0);
        bean.rotation.set(0, 0, 0);
        bean.updateMatrix();
        eyesGroup.position.set(0, 1.44, 0.242);
      }
      return;
    }
    proneActive = true;
    isSwinging = true;
    lastSwingVariant = 'prone';
    const e = p * p * (3 - 2 * p);
    // Pivot around her head/top-cap so her feet sweep backward (-Z) while her head drops straight down
    // to floor level (0.30m) staring horizontally (+Z) under the bed at the player.
    const headHalfLen = BEAN_LENGTH * 0.5;
    const angle = e * Math.PI * 0.5;
    const headY = THREE.MathUtils.lerp(BEAN_CENTER_Y + headHalfLen, BEAN_RADIUS, e);
    const headZ = THREE.MathUtils.lerp(0, 0.18, e);
    bean.position.set(0, headY - headHalfLen * Math.cos(angle), headZ - headHalfLen * Math.sin(angle));
    bean.rotation.set(angle, 0, 0);
    bean.updateMatrix();
    eyesGroup.position.set(0, headY + 0.08 * (1 - e), headZ + 0.242);
    // Drag her bat flat on the floor beside her right shoulder
    weaponPivot.position.set(
      THREE.MathUtils.lerp(-0.34, -0.36, e),
      THREE.MathUtils.lerp(0.96, 0.14, e),
      THREE.MathUtils.lerp(0.14, 0.20, e),
    );
    weaponPivot.rotation.set(
      THREE.MathUtils.lerp(-0.18, 1.48, e),
      THREE.MathUtils.lerp(-0.14, -0.22, e),
      THREE.MathUtils.lerp(-0.32, -0.08, e),
    );
  };

  return {
    root,
    setPose,
    setAttackSwing,
    setPullReach,
    setPronePeek,
    setFovRays,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    setFovVisible: (visible: boolean) => {
      explicitFovVisible = visible;
      fovCone.visible = visible;
    },
    dispose: () => {
      scene.remove(root);
      geometry.dispose();
      material.dispose();
      socketOuterGeom.dispose();
      socketOuterMat.dispose();
      socketRimGeom.dispose();
      socketRimMat.dispose();
      pupilHaloGeom.dispose();
      pupilHaloMat.dispose();
      pupilOrbGeom.dispose();
      pupilOrbMat.dispose();
      pupilCoreGeom.dispose();
      pupilCoreMat.dispose();
      pupilGlintGeom.dispose();
      pupilGlintMat.dispose();
      scleraGlintGeom.dispose();
      scleraGlintMat.dispose();
      upperLidGeom.dispose();
      lowerLidGeom.dispose();
      lidSeamGeom.dispose();
      eyelidMat.dispose();
      lidSeamMat.dispose();
      fovGeometry.dispose();
      fovMaterial.dispose();
      batGeom.dispose();
      batMat.dispose();
      gripGeom.dispose();
      gripMat.dispose();
      stainGeom.dispose();
      stainMat.dispose();
    },
  };
}
