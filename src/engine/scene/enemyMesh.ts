import * as THREE from 'three';
import { createEnemyFovCone } from './enemyFovCone';
import { createEnemyWeapon } from './enemyWeapon';
import { createMlgJointModel } from './mlgJointModel';
import { createPixelShadesModel } from './pixelShadesModel';
import type { WorldSmokeSystem } from './worldSmoke';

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
    escalationLevel?: number,
  ) => void;
  setAttackSwing?: (
    elapsedSec: number,
    side?: number,
    variant?: 'sideswing' | 'overhead' | 'uppercut' | 'rush',
  ) => void;
  setPullReach?: (progress: number) => void;
  setPronePeek?: (progress: number) => void;
  setStunned?: (stunned: boolean, clockSec?: number) => void;
  setFovRays: (dists: ArrayLike<number>) => void;
  setVisible: (visible: boolean) => void;
  setFovVisible: (visible: boolean) => void;
  setCulled?: (culled: boolean) => void;
  setViewPosition?: (camX: number, camZ: number) => void;
  setJointVisible?: (visible: boolean) => void;
  setSmokeSystem?: (smoke: WorldSmokeSystem | null) => void;
  setSmokePose?: (raiseBlend: number, inhaleAmount: number, triggerExhale?: boolean) => void;
  getEyeWorldPosition?: (out: THREE.Vector3) => void;
  updateJoint?: (dt: number) => void;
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
const BODY_AGITATED_TINT = new THREE.Color(0x9a644b);
const BODY_DERANGED_TINT = new THREE.Color(0x6e312e);
const FOV_COLOR_AGITATED = new THREE.Color(0xe89a56);
const FOV_COLOR_DERANGED = new THREE.Color(0xe05248);

// High-mode ("Too High to Die") human-inverted eye palette: bloodshot red sclera + black pupil
const HIGH_SCLERA_BASE = new THREE.Color(0xffffff);
const HIGH_SCLERA_CHASE = new THREE.Color(0xffb5b5);
const HIGH_SCLERA_FALLBACK = new THREE.Color(0xd9383a);
const HIGH_RIM_COLOR = new THREE.Color(0x470b10);
const HIGH_LID_SEAM_COLOR = new THREE.Color(0x21080a);
const HIGH_IRIS_BLACK = new THREE.Color(0x0b0506);
const HIGH_CORE_BLACK = new THREE.Color(0x000000);
const HIGH_HALO_CRIMSON = new THREE.Color(0x42070b);
const HIGH_GLINT_WET = new THREE.Color(0xffe0e0);
const NORMAL_RIM_COLOR = new THREE.Color(0x020203);
const NORMAL_LID_SEAM_COLOR = new THREE.Color(0x050507);
const NORMAL_SCLERA_GLINT = new THREE.Color(0xdbeafe);

/**
 * Generates a procedural bloodshot human sclera texture (inflamed red-pink base,
 * deeper crimson corners, and branching veins creeping toward the center pupil).
 */
function createBloodshotScleraTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (
    !ctx ||
    typeof ctx.createRadialGradient !== 'function' ||
    typeof ctx.fillRect !== 'function' ||
    typeof ctx.beginPath !== 'function'
  ) {
    return null;
  }

  // Notice SphereGeometry UVs wrap horizontally around Y; the visible front (+Z) of the sphere
  // sits around u = 0.25 (or u = 0.75 depending on orientation). We paint symmetrical front/back
  // gradients and radiating veins centered on BOTH u = 0.25 and u = 0.75 so it looks right at
  // any sphere seam alignment.
  ctx.fillStyle = '#cf2428';
  ctx.fillRect(0, 0, size, size);

  const centersX = [size * 0.25, size * 0.75];
  const cy = size * 0.5;

  // Inflamed radial gradient: brighter watery pinkish-red near the center, deep crimson near corners
  for (const cx of centersX) {
    const grad = ctx.createRadialGradient(cx, cy, size * 0.03, cx, cy, size * 0.26);
    grad.addColorStop(0.0, '#ff6e6e');
    grad.addColorStop(0.32, '#f04042');
    grad.addColorStop(0.68, '#c6181c');
    grad.addColorStop(1.0, '#78080c');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - size * 0.26, 0, size * 0.52, size);
  }

  // Deterministic pseudo-random helper for branching bloodshot veins
  let seed = 42071;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const drawVein = (
    x: number,
    y: number,
    angle: number,
    length: number,
    width: number,
    depth: number,
    alpha: number,
  ) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    let px = x;
    let py = y;
    let a = angle;
    const steps = 6;
    const segLen = length / steps;
    for (let s = 0; s < steps; s++) {
      a += (rand() - 0.5) * 0.55;
      const nx = px + Math.cos(a) * segLen;
      const ny = py + Math.sin(a) * segLen;
      ctx.lineTo(nx, ny);
      if (depth > 0 && (s === 2 || s === 4) && rand() > 0.3) {
        drawVein(
          nx,
          ny,
          a + (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.45),
          length * (0.42 + rand() * 0.22),
          Math.max(0.7, width * 0.6),
          depth - 1,
          alpha * 0.85,
        );
      }
      px = nx;
      py = ny;
    }
    ctx.strokeStyle = `rgba(98, 4, 9, ${alpha.toFixed(2)})`;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  // Creep veins inward from left/right corners and top/bottom edges toward each eye center
  for (const cx of centersX) {
    for (let i = 0; i < 20; i++) {
      const sideBias = i % 4;
      let startAngle: number;
      if (sideBias === 0) startAngle = (rand() - 0.5) * 0.85; // left corner -> right
      else if (sideBias === 1) startAngle = Math.PI + (rand() - 0.5) * 0.85; // right corner -> left
      else startAngle = rand() * Math.PI * 2;
      const rStart = size * (0.19 + rand() * 0.06);
      const sx = cx + Math.cos(startAngle) * rStart;
      const sy = cy + Math.sin(startAngle) * rStart * 0.82;
      const inwardAngle = Math.atan2(cy - sy, cx - sx) + (rand() - 0.5) * 0.3;
      drawVein(
        sx,
        sy,
        inwardAngle,
        size * (0.09 + rand() * 0.08),
        1.2 + rand() * 1.6,
        1,
        0.52 + rand() * 0.32,
      );
    }

    // Subtle soft glossy pink highlight smudge around bottom rim (watery baked eyes)
    if (typeof ctx.ellipse === 'function') {
      ctx.fillStyle = 'rgba(255, 195, 195, 0.18)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + size * 0.12, size * 0.09, size * 0.03, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Slightly taller than the player's 1.58m standing height (total = 1.06 + 2 * 0.30 = 1.66m)
const BEAN_RADIUS = 0.30;
const BEAN_LENGTH = 1.06;
const BEAN_CENTER_Y = BEAN_LENGTH * 0.5 + BEAN_RADIUS;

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
  const weapon = createEnemyWeapon();
  root.add(weapon.pivot);

  // Iconic MLG joint hanging out of the AI's mouth (enabled only in Too High to Die mode)
  const mouthJointPivot = new THREE.Group();
  mouthJointPivot.name = 'EnemyMouthJoint';
  mouthJointPivot.position.set(0.035, 1.24 - BEAN_CENTER_Y, 0.292);
  mouthJointPivot.rotation.order = 'YXZ';
  mouthJointPivot.rotation.set(-0.18, Math.PI + 0.34, -0.06);
  mouthJointPivot.visible = false;
  const aiJoint = createMlgJointModel({ length: 0.44, withLight: false });
  aiJoint.group.position.z = -0.2;
  mouthJointPivot.add(aiJoint.group);

  // Original parody pixel sunglasses resting pushed up on the AI's forehead (High Mode only)
  const foreheadShades = createPixelShadesModel();
  // Upper capsule hemisphere center is y=0.53 (local to bean), radius=0.30.
  // Eyes sit around world y=1.44 (top ~1.49). Rest the shades cleanly above the brow line,
  // pitched back to hug the curved forehead dome without covering the bloodshot eyes.
  foreheadShades.group.position.set(0, 0.53 + 0.215, 0.218);
  foreheadShades.group.rotation.set(-0.76, 0, 0);
  foreheadShades.group.visible = false;
  foreheadShades.group.matrixAutoUpdate = false;
  foreheadShades.group.updateMatrix();

  let aiJointRequested = false;
  let aiJointClock = 0;
  let smokeSystem: WorldSmokeSystem | null = null;
  let tipCurlTimer = 0;
  let exhaleCooldown = 1.6 + Math.random() * 1.4;
  let exhaleBurstRemaining = 0;
  let exhaleBurstTimer = 0;
  let smokeRaise = 0;
  let smokeInhale = 0;
  let smokeBigExhaleActive = false;
  const aiTipScratch = new THREE.Vector3();
  const aiBigTipScratch = new THREE.Vector3();
  const aiVelScratch = new THREE.Vector3();
  const aiMouthWorldScratch = new THREE.Vector3();
  const aiForwardScratch = new THREE.Vector3();

  // Inverted human-eye proportions: pure black sclera with a small, crisp colored circle
  // in the center (white normally, red when hunting) and no haze bleeding onto the black.
  // In Too High to Die mode, flips to bloodshot red sclera with a pitch-black center pupil.
  const bloodshotScleraTex = createBloodshotScleraTexture();
  let highEyesActive = false;
  const socketOuterGeom = new THREE.SphereGeometry(0.056, 10, 7);
  const socketOuterMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const socketRimGeom = new THREE.SphereGeometry(0.059, 10, 7);
  const socketRimMat = new THREE.MeshBasicMaterial({ color: 0x020203 });

  // Small crisp center circle (~30% of eye width, matching real iris-to-sclera ratio)
  const pupilHaloGeom = new THREE.SphereGeometry(0.0185, 8, 6);
  const pupilHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.12,
  });
  const pupilOrbGeom = new THREE.SphereGeometry(0.017, 10, 6);
  const pupilOrbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilCoreGeom = new THREE.SphereGeometry(0.010, 8, 5);
  const pupilCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilGlintGeom = new THREE.SphereGeometry(0.0030, 4, 3);
  const pupilGlintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const scleraGlintGeom = new THREE.SphereGeometry(0.0044, 5, 3);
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
    10,
    5,
    0.04,
    Math.PI - 0.08,
    0,
    Math.PI * 0.5,
  );
  const lowerLidGeom = new THREE.SphereGeometry(
    0.060,
    10,
    5,
    0.04,
    Math.PI - 0.08,
    Math.PI * 0.5,
    Math.PI * 0.5,
  );
  const lidSeamGeom = new THREE.TorusGeometry(0.0603, 0.0015, 4, 10, Math.PI * 0.88);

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
    pivot.matrixAutoUpdate = false;
    pivot.updateMatrix();

    const pupilScaleGroup = new THREE.Group();
    pupilScaleGroup.position.set(0, 0, 0.0405);
    pupilScaleGroup.matrixAutoUpdate = false;
    pupilScaleGroup.updateMatrix();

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
    upperLidPivot.matrixAutoUpdate = false;
    upperLidPivot.updateMatrix();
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
    lowerLidPivot.matrixAutoUpdate = false;
    lowerLidPivot.updateMatrix();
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
  const sightRange = fovOptions.sightRange ?? 19.5;
  const fov = createEnemyFovCone(halfAngle, sightRange, FOV_COLOR_PATROL);
  const fovCone = fov.mesh;
  const fovMaterial = fov.material;
  fovCone.matrixAutoUpdate = false;
  fovCone.updateMatrix();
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
  const savedNormalIris = instIrisNormal.clone();
  const savedNormalCore = instIrisNormal.clone();
  const savedNormalGlint = instIrisNormal.clone();
  let savedNormalHaloOpacity = 0.12;
  const blendedBody = instPatrolColor.clone();
  const targetBody = instPatrolColor.clone();
  let lastEscalationVisual = 0;
  let bodyPoseActive = false;
  let stunnedActive = false;

  let explicitFovVisible = true;
  let isCulled = false;
  let detailDirty = true;
  let eyesAllowed = true;
  let eyesBackfaced = false;
  let lastRootX = NaN;
  let lastRootY = NaN;
  let lastRootZ = NaN;
  let lastRootYaw = NaN;

  const setFovRays: EnemyMeshHandle['setFovRays'] = (dists) => {
    fov.setRays(dists, lastScaleZ);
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
    escalationLevel = 0,
  ) => {
    if (x !== lastRootX || y !== lastRootY || z !== lastRootZ || yaw !== lastRootYaw) {
      root.position.set(x, y, z);
      root.rotation.y = yaw;
      lastRootX = x;
      lastRootY = y;
      lastRootZ = z;
      lastRootYaw = yaw;
    }
    const safeEsc = Number.isFinite(escalationLevel)
      ? THREE.MathUtils.clamp(escalationLevel, 0, 1)
      : 0;
    const isActiveMood = mood !== 'idle';
    const agitatedT = isActiveMood ? THREE.MathUtils.smoothstep(safeEsc, 0.48, 0.78) : 0;
    const derangedT = isActiveMood ? THREE.MathUtils.smoothstep(safeEsc, 0.74, 0.96) : 0;
    tremorPhase += 0.37 + agitatedT * 0.14 + derangedT * 0.28;

    const safeYaw = Number.isFinite(eyeYawOffset) ? eyeYawOffset : 0;
    const safePitch = Number.isFinite(eyePitch) ? eyePitch : 0;
    const safeBlink = Number.isFinite(eyeBlink) ? eyeBlink : 0;
    const safeFocus = Number.isFinite(eyeFocus) ? eyeFocus : 0;
    const safeAwareness = Number.isFinite(eyeAwareness) ? eyeAwareness : 0;
    const safeShock = Number.isFinite(eyeSpotShock) ? eyeSpotShock : 0;
    const safeConv = Number.isFinite(eyeConvergence) ? eyeConvergence : 0;
    const safeTired = Number.isFinite(eyeTired) ? eyeTired : 0;

    // Rotate monster pupils AND the visible FOV cone identically to match actual gaze direction
    eyesAllowed = true;
    const showEyes = eyesAllowed && !eyesBackfaced;
    if (eyesGroup.visible !== showEyes) eyesGroup.visible = showEyes;
    let fovDirty = false;
    if (fovCone.rotation.y !== safeYaw) {
      fovCone.rotation.y = safeYaw;
      fovDirty = true;
    }
    const clampedEyeYaw = THREE.MathUtils.clamp(safeYaw, -0.58, 0.58);
    const clampedEyePitch = THREE.MathUtils.clamp(safePitch, -0.40, 0.42);
    const blinkT = THREE.MathUtils.clamp(safeBlink, 0, 1);
    const focusT = THREE.MathUtils.clamp(safeFocus, 0, 1);
    const awarenessT = THREE.MathUtils.clamp(safeAwareness, 0, 1);
    const shockT = THREE.MathUtils.clamp(safeShock, 0, 1);
    const convT = THREE.MathUtils.clamp(safeConv, 0, 1);
    const tiredT = THREE.MathUtils.clamp(safeTired, 0, 1);

    // Smooth vertical & blink readability on the floor FOV cone (zero sudden alpha/scale pops)
    const downT = THREE.MathUtils.smoothstep(clampedEyePitch, 0.06, 0.28);
    const upT = THREE.MathUtils.smoothstep(-clampedEyePitch, 0.06, 0.28);
    const blinkFade = 1 - blinkT * 0.62;
    const pitchAlphaMult = 1 + downT * 0.18 - upT * 0.32;
    const awarenessBoost = mood === 'chase' ? 0 : awarenessT * 0.09;
    lastScaleZ = 1 - downT * 0.12 + upT * 0.06;
    if (Math.abs(fovCone.scale.z - lastScaleZ) > 1e-4) {
      fovCone.scale.set(1, 1, lastScaleZ);
      fovDirty = true;
    }
    if (fovDirty) fovCone.updateMatrix();

    if (!isCulled) {
      // Body & eye-head posture: progressive forward hunch, erratic side cocking, and restless tremor
      if (!proneActive) {
        if (stunnedActive) {
          if (bodyPoseActive) {
            bodyPoseActive = false;
            bean.position.set(0, BEAN_CENTER_Y, 0);
            bean.rotation.set(0, 0, 0);
            bean.updateMatrix();
            eyesGroup.position.set(0, 1.44, 0.242);
            eyesGroup.rotation.set(0, 0, 0);
            eyesGroup.updateMatrix();
          }
        } else if (agitatedT > 0.005 || derangedT > 0.005) {
          bodyPoseActive = true;
          const t = tremorPhase;
          // Heavy forward stalker lean when agitated/deranged (much calmer shaking in High mode)
          const highCalm = highEyesActive ? 0.2 : 1.0;
          const hunchPitch = agitatedT * 0.09 + derangedT * 0.14;
          // Unhinged snapped head/body cocking wave (distinct asymmetric jolts)
          const rawCock = Math.sin(t * 0.29) + Math.sin(t * 0.71 + 1.4) * 0.55;
          const snappedCock = Math.sign(rawCock) * Math.pow(Math.abs(rawCock) / 1.55, 0.55);
          const tiltZ =
            agitatedT * Math.sin(t * 0.38) * 0.045 * highCalm +
            derangedT * snappedCock * 0.16 * highCalm;
          // Fast visceral shudder / tremor at high escalation
          const jitterX = (Math.sin(t * 7.3) * 0.6 + Math.cos(t * 11.9) * 0.4) * derangedT * 0.014 * highCalm;
          const jitterZ = Math.sin(t * 9.7 + 0.8) * derangedT * 0.012 * highCalm;
          const jitterRoll = Math.sin(t * 8.1) * derangedT * 0.025 * highCalm;
          const heaveY =
            Math.abs(Math.sin(t * (0.42 + agitatedT * 0.25 + derangedT * 0.45))) *
            (agitatedT * 0.018 + derangedT * 0.032) *
            highCalm;
          const forwardShift = Math.sin(hunchPitch) * 0.32;

          bean.position.set(jitterX, BEAN_CENTER_Y - heaveY * 0.4, forwardShift * 0.25 + jitterZ);
          bean.rotation.set(hunchPitch, 0, tiltZ + jitterRoll);
          bean.updateMatrix();

          // Keep eyes locked naturally onto the forward-hunched, tilted capsule face
          const eyeLiftOffset = 1.44 - BEAN_CENTER_Y;
          const sinP = Math.sin(hunchPitch);
          const cosP = Math.cos(hunchPitch);
          const finalRoll = tiltZ + jitterRoll;
          const exBase = jitterX - Math.sin(finalRoll) * eyeLiftOffset;
          const eyBase = BEAN_CENTER_Y - heaveY * 0.4 + cosP * eyeLiftOffset * Math.cos(finalRoll);
          const ezBase = forwardShift * 0.25 + jitterZ + sinP * eyeLiftOffset + 0.242 * cosP;
          eyesGroup.position.set(exBase, eyBase, ezBase);
          eyesGroup.rotation.set(hunchPitch, 0, finalRoll);
          eyesGroup.updateMatrix();
        } else if (bodyPoseActive) {
          bodyPoseActive = false;
          bean.position.set(0, BEAN_CENTER_Y, 0);
          bean.rotation.set(0, 0, 0);
          bean.updateMatrix();
          eyesGroup.position.set(0, 1.44, 0.242);
          eyesGroup.rotation.set(0, 0, 0);
          eyesGroup.updateMatrix();
        }
      }

      // Keep the center circle naturally ROUND; contract down to a tense pinpoint near attack range
      const attackTighten = eyeCanAttack ? 0.16 : 0;
      const baseSizeRaw =
        mood === 'chase'
          ? Math.max(0.62, 1.04 - focusT * 0.18 - attackTighten + shockT * 0.10 - derangedT * 0.12)
          : mood === 'search'
            ? Math.max(0.68, 1.02 - focusT * 0.08 - agitatedT * 0.10 - derangedT * 0.14)
            : Math.max(0.72, 0.96 + awarenessT * 0.10 - agitatedT * 0.08 - derangedT * 0.12);
      // Slightly wider black pupil in high mode so the red sclera / black hole reads clearly
      const sizeBase = highEyesActive ? Math.max(0.86, baseSizeRaw * 1.18) : baseSizeRaw;

      // Asymmetric brow/eyelid posture: uneven squint when suspicious, wide manic stare when deranged
      const squintT =
        mood === 'chase'
          ? THREE.MathUtils.clamp(focusT * 0.28 + agitatedT * 0.18 - derangedT * 0.34, 0, 0.44)
          : THREE.MathUtils.clamp(
              focusT * 0.20 + awarenessT * 0.34 + agitatedT * 0.22 - derangedT * 0.36,
              0,
              0.48,
            );
      const hidePupilUnderShutLid = blinkT >= 0.82;

      // Nervous pupil micro-tremor grows jagged and unmistakable in Agitated/Deranged (calmer in High mode)
      const highEyeCalm = highEyesActive ? 0.2 : 1.0;
      const tremorAmp =
        (derangedT > 0.05
          ? 0.0012 + derangedT * 0.0028 + (eyeCanAttack ? 0.0008 : 0)
          : eyeCanAttack
            ? 0.0011
            : agitatedT > 0.05
              ? 0.0009 + agitatedT * 0.0011
              : mood === 'search' || (mood === 'patrol' && awarenessT > 0.2)
                ? 0.00075
                : 0) * highEyeCalm;
      const tx =
        tremorAmp > 0
          ? (Math.sin(tremorPhase * 2.7) * 0.65 + Math.sin(tremorPhase * 7.1) * 0.35) * tremorAmp
          : 0;
      const ty =
        tremorAmp > 0
          ? (Math.cos(tremorPhase * 3.1) * 0.65 + Math.cos(tremorPhase * 6.3) * 0.35) * tremorAmp
          : 0;

      const pupilVis = !hidePupilUnderShutLid;
      for (let i = 0; i < eyeballPivots.length; i++) {
        const side = i === 0 ? -1 : 1;
        // Subtle two-eye convergence inward toward the nose bridge when staring closely
        const vergence = -side * convT * 0.09;
        // Slight erratic eye dart jitter when deranged, or slow lazy wander when stoned
        const dartYaw =
          derangedT > 0.1 ? Math.sin(tremorPhase * (1.7 + i * 0.4)) * derangedT * 0.06 * highEyeCalm : 0;
        const dartPitch =
          derangedT > 0.1 ? Math.cos(tremorPhase * (2.1 - i * 0.35)) * derangedT * 0.04 * highEyeCalm : 0;
        const isAiLeftEye = i === 1;
        const highDriftYaw = highEyesActive
          ? isAiLeftEye
            ? -clampedEyeYaw * 0.45 + 0.32 + Math.sin(tremorPhase * 0.068 + 1.3) * 0.1
            : Math.sin(tremorPhase * 0.042) * 0.04 - 0.03
          : 0;
        const highDriftPitch = highEyesActive
          ? isAiLeftEye
            ? -clampedEyePitch * 0.35 - 0.13 + Math.cos(tremorPhase * 0.052 + 0.8) * 0.06
            : Math.cos(tremorPhase * 0.038) * 0.025 - 0.02
          : 0;
        const nextEy = THREE.MathUtils.clamp(
          clampedEyeYaw - side * MOUNT_YAW + vergence + dartYaw + highDriftYaw,
          -0.68,
          0.68,
        );
        const nextEx = THREE.MathUtils.clamp(
          clampedEyePitch + dartPitch + highDriftPitch,
          -0.42,
          0.42,
        );
        const ep = eyeballPivots[i];
        let epDirty = false;
        if (Math.abs(ep.rotation.y - nextEy) > 1e-4) {
          ep.rotation.y = nextEy;
          epDirty = true;
        }
        if (Math.abs(ep.rotation.x - nextEx) > 1e-4) {
          ep.rotation.x = nextEx;
          epDirty = true;
        }
        if (epDirty) ep.updateMatrix();
        if (ep.visible !== pupilVis) ep.visible = pupilVis;

        // Manic asymmetric pupil sizing when deranged (one pinpoint, one slightly wider!)
        const eyeSize =
          derangedT > 0.05
            ? Math.max(0.50, sizeBase * (1 + side * derangedT * 0.24))
            : sizeBase;
        const ps = pupilScales[i];
        let psDirty = false;
        if (Math.abs(ps.position.x - tx) > 1e-5 || Math.abs(ps.position.y - ty) > 1e-5) {
          ps.position.set(tx, ty, 0.0405);
          psDirty = true;
        }
        if (Math.abs(ps.scale.x - eyeSize) > 1e-4) {
          ps.scale.set(eyeSize, eyeSize, 1);
          psDirty = true;
        }
        if (psDirty) ps.updateMatrix();

        // Agitated narrows unevenly; Deranged peels eyes wide open with frantic lid twitch;
        // High mode keeps heavy, droopy half-closed stoned eyelids.
        const lidTwitch =
          derangedT > 0.05
            ? Math.sin(tremorPhase * (3.9 + i * 1.4)) * derangedT * 0.09 * highEyeCalm
            : 0;
        const asymTilt =
          (mood !== 'chase' && awarenessT > 0.08 ? side * awarenessT * 0.13 : 0) +
          side * agitatedT * 0.14 -
          side * derangedT * 0.10 +
          (highEyesActive ? side * 0.06 : 0);
        const manicWide = derangedT * 0.34;
        const highUpperDroop = highEyesActive
          ? 0.50 - shockT * 0.18 + Math.sin(tremorPhase * 0.05 + i * 0.9) * 0.05
          : 0;
        const highLowerRaise = highEyesActive ? 0.18 : 0;
        const upperOpen = THREE.MathUtils.clamp(
          -1.16 +
            squintT * 0.42 +
            clampedEyePitch * 0.36 +
            tiredT * 0.28 * (1 - derangedT) +
            asymTilt -
            shockT * 0.22 -
            manicWide +
            lidTwitch +
            highUpperDroop,
          -1.46,
          highEyesActive ? -0.34 : -0.52,
        );
        const lowerOpen = THREE.MathUtils.clamp(
          1.14 -
            squintT * 0.34 +
            clampedEyePitch * 0.14 -
            tiredT * 0.10 * (1 - derangedT) +
            shockT * 0.14 +
            manicWide * 0.72 -
            lidTwitch * 0.4 -
            highLowerRaise,
          0.54,
          1.44,
        );
        const nextUpperX = THREE.MathUtils.lerp(upperOpen, 0.18, blinkT);
        const nextLowerX = THREE.MathUtils.lerp(lowerOpen, -0.12, blinkT);
        const nextUpperZ =
          (mood !== 'chase' ? side * awarenessT * 0.10 : 0) +
          side * (agitatedT * 0.16 + derangedT * 0.12) +
          (highEyesActive ? -side * 0.07 : 0);
        const ul = upperLids[i];
        let ulDirty = false;
        if (Math.abs(ul.rotation.x - nextUpperX) > 1e-4) {
          ul.rotation.x = nextUpperX;
          ulDirty = true;
        }
        if (Math.abs(ul.rotation.z - nextUpperZ) > 1e-4) {
          ul.rotation.z = nextUpperZ;
          ulDirty = true;
        }
        if (ulDirty) ul.updateMatrix();
        const ll = lowerLids[i];
        if (Math.abs(ll.rotation.x - nextLowerX) > 1e-4) {
          ll.rotation.x = nextLowerX;
          ll.updateMatrix();
        }
      }
    } else {
      detailDirty = true;
    }

    const moodChanged = mood !== lastMood;
    const isInitial = lastMood === null;
    const escVisualChanged = Math.abs(safeEsc - lastEscalationVisual) > 0.008;
    if (moodChanged || escVisualChanged) {
      lastMood = mood;
      lastEscalationVisual = safeEsc;
      if (mood === 'chase') {
        targetBody.copy(instChaseColor);
      } else if (mood === 'search') {
        targetBody.copy(instSearchColor);
      } else if (mood === 'idle') {
        targetBody.copy(COLOR_DISABLED);
      } else {
        targetBody.copy(instPatrolColor);
      }
      if (isActiveMood) {
        if (agitatedT > 0.01) targetBody.lerp(BODY_AGITATED_TINT, agitatedT * 0.55);
        if (derangedT > 0.01) targetBody.lerp(BODY_DERANGED_TINT, derangedT * 0.72);
      }
      if (isInitial) {
        blendedBody.copy(targetBody);
        material.color.copy(targetBody);
        eyelidMat.color.copy(targetBody);
        fovMaterial.uniforms.uColor.value.copy(targetFovColor);
      }
    }
    if (
      Math.abs(blendedBody.r - targetBody.r) > 0.002 ||
      Math.abs(blendedBody.g - targetBody.g) > 0.002 ||
      Math.abs(blendedBody.b - targetBody.b) > 0.002
    ) {
      blendedBody.lerp(targetBody, 0.14);
      material.color.copy(blendedBody);
      eyelidMat.color.copy(blendedBody);
    }

    // Smooth white -> warm amber (suspicious) -> deep red (chase/deranged) iris cross-fade
    const attackPulse =
      eyeCanAttack || derangedT > 0.15
        ? 0.5 + 0.5 * Math.sin(tremorPhase * (2.2 + derangedT * 1.4))
        : 0;
    const manicFlicker =
      derangedT > 0.1 ? (Math.sin(tremorPhase * 5.7) * 0.5 + 0.5) * derangedT : 0;

    if (mood === 'chase') {
      targetFovColor.copy(FOV_COLOR_CHASE);
      if (derangedT > 0.05) {
        targetFovColor.lerp(FOV_COLOR_DERANGED, derangedT * 0.65);
      }
      if (!isCulled) {
        targetIris.copy(IRIS_RED);
        targetCore.copy(IRIS_CORE_RED);
        targetGlint.copy(IRIS_GLINT_RED);
        if (attackPulse > 0) {
          targetCore.lerp(instIrisNormal, attackPulse * (0.25 + derangedT * 0.18));
        }
        pupilHaloMat.opacity = Math.min(0.32, 0.18 + attackPulse * 0.05 + derangedT * 0.09);
      }
    } else if (derangedT > 0.05) {
      targetFovColor
        .copy(mood === 'search' ? FOV_COLOR_SEARCH : instFovPatrol)
        .lerp(FOV_COLOR_DERANGED, Math.min(1, derangedT * 0.85));
      if (!isCulled) {
        const redMix = Math.min(1, 0.35 + derangedT * 0.65);
        targetIris.copy(IRIS_AMBER).lerp(IRIS_RED, redMix);
        targetCore.copy(IRIS_AMBER).lerp(IRIS_CORE_RED, redMix);
        targetGlint.copy(IRIS_GLINT_RED);
        if (manicFlicker > 0) {
          targetCore.lerp(instIrisNormal, manicFlicker * 0.22);
        }
        pupilHaloMat.opacity = Math.min(0.30, 0.16 + derangedT * 0.11 + manicFlicker * 0.03);
      }
    } else if (agitatedT > 0.05) {
      const heatMix = Math.min(1, Math.max(awarenessT, agitatedT * 0.85));
      targetFovColor
        .copy(mood === 'search' ? FOV_COLOR_SEARCH : instFovPatrol)
        .lerp(FOV_COLOR_AGITATED, agitatedT * 0.78);
      if (!isCulled) {
        targetIris.copy(instIrisNormal).lerp(IRIS_AMBER, heatMix);
        targetIris.lerp(IRIS_RED, agitatedT * 0.38);
        targetCore.copy(instIrisNormal).lerp(IRIS_AMBER, heatMix * 0.9);
        targetCore.lerp(IRIS_CORE_RED, agitatedT * 0.28);
        targetGlint.copy(instIrisNormal).lerp(IRIS_GLINT_RED, agitatedT * 0.35);
        pupilHaloMat.opacity = 0.13 + agitatedT * 0.07;
      }
    } else if (awarenessT > 0.05) {
      const amberMix = Math.min(1, awarenessT * 1.15);
      targetFovColor.copy(instFovPatrol).lerp(FOV_COLOR_SEARCH, amberMix);
      if (!isCulled) {
        targetIris.copy(instIrisNormal).lerp(IRIS_AMBER, amberMix);
        targetCore.copy(instIrisNormal).lerp(IRIS_AMBER, amberMix * 0.85);
        targetGlint.copy(instIrisNormal);
        pupilHaloMat.opacity = 0.12 + amberMix * 0.06;
      }
    } else {
      targetFovColor.copy(
        mood === 'search' ? FOV_COLOR_SEARCH : mood === 'idle' ? FOV_COLOR_DISABLED : instFovPatrol,
      );
      if (!isCulled) {
        targetIris.copy(instIrisNormal);
        targetCore.copy(instIrisNormal);
        targetGlint.copy(instIrisNormal);
        pupilHaloMat.opacity = mood === 'search' ? 0.14 : mood === 'idle' ? 0.08 : 0.12;
      }
    }

    if (!isCulled) {
      // Preserve the normal-mode eye colors so exiting high mode restores them immediately
      savedNormalIris.copy(targetIris);
      savedNormalCore.copy(targetCore);
      savedNormalGlint.copy(targetGlint);
      savedNormalHaloOpacity = pupilHaloMat.opacity;

      if (highEyesActive) {
        // High mode keeps the pupil firmly black inside the bloodshot red sclera
        targetIris.copy(HIGH_IRIS_BLACK);
        targetCore.copy(HIGH_CORE_BLACK);
        targetGlint.copy(HIGH_GLINT_WET);
        pupilHaloMat.color.copy(HIGH_HALO_CRIMSON);
        pupilHaloMat.opacity = 0.48;
        if (bloodshotScleraTex) {
          socketOuterMat.color.copy(mood === 'chase' || derangedT > 0.2 ? HIGH_SCLERA_CHASE : HIGH_SCLERA_BASE);
        }
      }
      // Snap cleanly on explicit instant mood switches or re-entering view; cross-fade during live gameplay
      const instantColorSnap =
        highEyesActive ||
        (moodChanged && awarenessT === 0 && shockT === 0 && safeEsc < 0.01) ||
        detailDirty;
      const colorLerp = instantColorSnap ? 1 : 0.16;
      const epsSq = 1e-6;
      const irisDr = targetIris.r - blendedIris.r;
      const irisDg = targetIris.g - blendedIris.g;
      const irisDb = targetIris.b - blendedIris.b;
      if (instantColorSnap || irisDr * irisDr + irisDg * irisDg + irisDb * irisDb > epsSq) {
        if (instantColorSnap) blendedIris.copy(targetIris);
        else blendedIris.lerp(targetIris, colorLerp);
        pupilOrbMat.color.copy(blendedIris);
        if (!highEyesActive) pupilHaloMat.color.copy(blendedIris);
      }
      const coreDr = targetCore.r - blendedCore.r;
      const coreDg = targetCore.g - blendedCore.g;
      const coreDb = targetCore.b - blendedCore.b;
      if (instantColorSnap || coreDr * coreDr + coreDg * coreDg + coreDb * coreDb > epsSq) {
        if (instantColorSnap) blendedCore.copy(targetCore);
        else blendedCore.lerp(targetCore, colorLerp);
        pupilCoreMat.color.copy(blendedCore);
      }
      const glintDr = targetGlint.r - blendedGlint.r;
      const glintDg = targetGlint.g - blendedGlint.g;
      const glintDb = targetGlint.b - blendedGlint.b;
      if (instantColorSnap || glintDr * glintDr + glintDg * glintDg + glintDb * glintDb > epsSq) {
        if (instantColorSnap) blendedGlint.copy(targetGlint);
        else blendedGlint.lerp(targetGlint, colorLerp);
        pupilGlintMat.color.copy(blendedGlint);
      }
      detailDirty = false;
    }

    const escPulse = derangedT > 0.05 ? manicFlicker * 0.045 : 0;
    let desiredFill = (0.14 + awarenessBoost * 0.7 + agitatedT * 0.03 + derangedT * 0.04 + escPulse) * pitchAlphaMult;
    let desiredEdge = (0.26 + awarenessBoost + agitatedT * 0.04 + derangedT * 0.06 + escPulse * 1.2) * pitchAlphaMult;
    if (mood === 'chase') {
      desiredFill = (0.20 + focusT * 0.05 + attackPulse * 0.03 + derangedT * 0.04 + escPulse) * pitchAlphaMult;
      desiredEdge = (0.34 + focusT * 0.05 + attackPulse * 0.04 + derangedT * 0.06 + escPulse * 1.2) * pitchAlphaMult;
    } else if (mood === 'search') {
      desiredFill = (0.17 + awarenessBoost * 0.5 + agitatedT * 0.03 + derangedT * 0.04 + escPulse) * pitchAlphaMult;
      desiredEdge = (0.30 + awarenessBoost * 0.7 + agitatedT * 0.04 + derangedT * 0.06 + escPulse * 1.2) * pitchAlphaMult;
    } else if (mood === 'idle') {
      desiredFill = 0.05;
      desiredEdge = 0.11;
    }

    // Smooth blend eliminates sudden FOV brightness/color snaps on mood transitions,
    // while blinkFade applies directly since eyeBlink itself is already smoothly animated.
    const fillDiff = desiredFill - currentFillAlpha;
    if (Math.abs(fillDiff) > 1e-4) {
      currentFillAlpha += fillDiff * 0.22;
    } else {
      currentFillAlpha = desiredFill;
    }
    const edgeDiff = desiredEdge - currentEdgeAlpha;
    if (Math.abs(edgeDiff) > 1e-4) {
      currentEdgeAlpha += edgeDiff * 0.22;
    } else {
      currentEdgeAlpha = desiredEdge;
    }
    const effectiveBlink = mood === 'idle' ? 1.0 : blinkFade;
    const fillOut = currentFillAlpha * effectiveBlink;
    const edgeOut = currentEdgeAlpha * effectiveBlink;
    const uFovColor = fovMaterial.uniforms.uColor.value as THREE.Color;
    const fDr = targetFovColor.r - uFovColor.r;
    const fDg = targetFovColor.g - uFovColor.g;
    const fDb = targetFovColor.b - uFovColor.b;
    if (fDr * fDr + fDg * fDg + fDb * fDb > 1e-6) {
      uFovColor.lerp(targetFovColor, 0.18);
    }
    if (Math.abs(fovMaterial.uniforms.uFillAlpha.value - fillOut) > 1e-4) {
      fovMaterial.uniforms.uFillAlpha.value = fillOut;
    }
    if (Math.abs(fovMaterial.uniforms.uEdgeAlpha.value - edgeOut) > 1e-4) {
      fovMaterial.uniforms.uEdgeAlpha.value = edgeOut;
    }
    const showFov = explicitFovVisible && (fillOut > 0.002 || edgeOut > 0.002);
    if (fovCone.visible !== showFov) fovCone.visible = showFov;

    // Subtle weapon carry posture synced to mood + escalation when not mid-attack swing
    if (!isCulled && !stunnedActive) {
      weapon.updateIdlePosture(mood, tremorPhase, eyeCanAttack, safeEsc);
    }
  };

  let proneActive = false;
  const setPronePeek: NonNullable<EnemyMeshHandle['setPronePeek']> = (progress) => {
    const p = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    if (p <= 0.001) {
      if (proneActive) {
        proneActive = false;
        bodyPoseActive = false;
        weapon.setSwingingState(false, null);
        bean.position.set(0, BEAN_CENTER_Y, 0);
        bean.rotation.set(0, 0, 0);
        bean.updateMatrix();
        eyesGroup.position.set(0, 1.44, 0.242);
        eyesGroup.rotation.set(0, 0, 0);
        eyesGroup.updateMatrix();
        mouthJointPivot.visible = aiJointRequested;
      }
      return;
    }
    proneActive = true;
    mouthJointPivot.visible = false;
    weapon.setSwingingState(true, 'prone');
    const e = p * p * (3 - 2 * p);
    const headHalfLen = BEAN_LENGTH * 0.5;
    const angle = e * Math.PI * 0.5;
    const headY = THREE.MathUtils.lerp(BEAN_CENTER_Y + headHalfLen, BEAN_RADIUS, e);
    const headZ = THREE.MathUtils.lerp(0, 0.18, e);
    bean.position.set(0, headY - headHalfLen * Math.cos(angle), headZ - headHalfLen * Math.sin(angle));
    bean.rotation.set(angle, 0, 0);
    bean.updateMatrix();
    eyesGroup.position.set(0, headY + 0.08 * (1 - e), headZ + 0.242);
    eyesGroup.rotation.set(0, 0, 0);
    eyesGroup.updateMatrix();
    weapon.pivot.position.set(
      THREE.MathUtils.lerp(-0.37, -0.39, e),
      THREE.MathUtils.lerp(0.92, 0.16, e),
      THREE.MathUtils.lerp(0.14, 0.22, e),
    );
    weapon.pivot.rotation.set(
      THREE.MathUtils.lerp(0.52, 1.48, e),
      THREE.MathUtils.lerp(0.08, 0.04, e),
      THREE.MathUtils.lerp(0.20, 0.12, e),
    );
    weapon.pivot.updateMatrix();
  };

  const setStunned: NonNullable<EnemyMeshHandle['setStunned']> = (stunned, _clockSec = 0) => {
    stunnedActive = stunned;
    if (bodyPoseActive && !proneActive) {
      bodyPoseActive = false;
      bean.position.set(0, BEAN_CENTER_Y, 0);
      bean.rotation.set(0, 0, 0);
      bean.updateMatrix();
      eyesGroup.position.set(0, 1.44, 0.242);
      eyesGroup.rotation.set(0, 0, 0);
      eyesGroup.updateMatrix();
    }
  };

  return {
    root,
    setPose,
    setAttackSwing: weapon.setAttackSwing,
    setPullReach: weapon.setPullReach,
    setPronePeek,
    setStunned,
    setFovRays,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    setFovVisible: (visible: boolean) => {
      explicitFovVisible = visible;
      fovCone.visible = visible;
    },
    setCulled: (culled: boolean) => {
      if (isCulled !== culled) {
        isCulled = culled;
        if (!culled) detailDirty = true;
      }
    },
    setViewPosition: (camX: number, camZ: number) => {
      if (proneActive || !root.visible) {
        eyesBackfaced = false;
      } else {
        const dx = camX - root.position.x;
        const dz = camZ - root.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.25) {
          const fwdX = Math.sin(root.rotation.y);
          const fwdZ = Math.cos(root.rotation.y);
          const dot = (fwdX * dx + fwdZ * dz) / Math.sqrt(distSq);
          eyesBackfaced = dot < -0.35;
        } else {
          eyesBackfaced = false;
        }
      }
      const showEyes = eyesAllowed && !eyesBackfaced;
      if (eyesGroup.visible !== showEyes) eyesGroup.visible = showEyes;
    },
    setJointVisible: (visible: boolean) => {
      aiJointRequested = visible;
      mouthJointPivot.visible = visible && !proneActive && smokeRaise < 0.25;
      foreheadShades.group.visible = visible;
      if (visible) {
        if (mouthJointPivot.parent !== bean) bean.add(mouthJointPivot);
        if (foreheadShades.group.parent !== bean) bean.add(foreheadShades.group);
      } else {
        bean.remove(mouthJointPivot);
        bean.remove(foreheadShades.group);
      }
      if (highEyesActive !== visible) {
        highEyesActive = visible;
        detailDirty = true;
        exhaleBurstRemaining = 0;
        exhaleBurstTimer = 0;
        smokeRaise = 0;
        smokeInhale = 0;
        smokeBigExhaleActive = false;
        tipCurlTimer = 0;
        aiJointClock = 0;
        exhaleCooldown = 1.6 + Math.random() * 1.4;
        if (visible) {
          socketOuterMat.map = bloodshotScleraTex;
          socketOuterMat.color.copy(bloodshotScleraTex ? HIGH_SCLERA_BASE : HIGH_SCLERA_FALLBACK);
          socketRimMat.color.copy(HIGH_RIM_COLOR);
          lidSeamMat.color.copy(HIGH_LID_SEAM_COLOR);
          scleraGlintMat.color.copy(HIGH_GLINT_WET);
          scleraGlintMat.opacity = 0.44;
          pupilOrbMat.color.copy(HIGH_IRIS_BLACK);
          pupilCoreMat.color.copy(HIGH_CORE_BLACK);
          pupilHaloMat.color.copy(HIGH_HALO_CRIMSON);
          pupilHaloMat.opacity = 0.48;
          pupilGlintMat.color.copy(HIGH_GLINT_WET);
          blendedIris.copy(HIGH_IRIS_BLACK);
          blendedCore.copy(HIGH_CORE_BLACK);
          blendedGlint.copy(HIGH_GLINT_WET);
        } else {
          socketOuterMat.map = null;
          socketOuterMat.color.setHex(0x000000);
          socketRimMat.color.copy(NORMAL_RIM_COLOR);
          lidSeamMat.color.copy(NORMAL_LID_SEAM_COLOR);
          scleraGlintMat.color.copy(NORMAL_SCLERA_GLINT);
          scleraGlintMat.opacity = 0.28;
          targetIris.copy(savedNormalIris);
          targetCore.copy(savedNormalCore);
          targetGlint.copy(savedNormalGlint);
          blendedIris.copy(savedNormalIris);
          blendedCore.copy(savedNormalCore);
          blendedGlint.copy(savedNormalGlint);
          pupilOrbMat.color.copy(savedNormalIris);
          pupilCoreMat.color.copy(savedNormalCore);
          pupilHaloMat.color.copy(savedNormalIris);
          pupilHaloMat.opacity = savedNormalHaloOpacity;
          pupilGlintMat.color.copy(savedNormalGlint);
        }
        socketOuterMat.needsUpdate = true;
      }
      weapon.setUseJoint(visible);
      if (!visible) weapon.setSmokePose(0, 0);
    },
    setSmokeSystem: (smoke: WorldSmokeSystem | null) => {
      smokeSystem = smoke;
    },
    setSmokePose: (raiseBlend: number, inhaleAmount: number, triggerExhale = false) => {
      smokeRaise = THREE.MathUtils.clamp(raiseBlend, 0, 1);
      smokeInhale = THREE.MathUtils.clamp(inhaleAmount, 0, 1);
      mouthJointPivot.visible = aiJointRequested && !proneActive && smokeRaise < 0.25;
      weapon.setSmokePose(smokeRaise, smokeInhale);
      if (aiJointRequested && !proneActive && !stunnedActive) {
        if (smokeRaise > 0.001) {
          eyesGroup.rotation.x = -0.09 * smokeRaise - 0.08 * smokeInhale;
          eyesGroup.updateMatrix();
        } else if (!bodyPoseActive && Math.abs(eyesGroup.rotation.x) > 1e-4) {
          eyesGroup.rotation.x = 0;
          eyesGroup.updateMatrix();
        }
      }
      if (triggerExhale && aiJointRequested && !proneActive) {
        exhaleBurstRemaining = Math.max(exhaleBurstRemaining, 30);
        exhaleBurstTimer = 0;
        smokeBigExhaleActive = true;
        exhaleCooldown = 4.2 + Math.random() * 2.4;
      }
    },
    getEyeWorldPosition: (out: THREE.Vector3) => {
      root.updateMatrixWorld();
      out.set(0, 0, 0.04);
      eyesGroup.localToWorld(out);
    },
    updateJoint: (rawDt: number) => {
      if (!aiJointRequested) return;
      const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
      aiJointClock += dt;
      const pulse = 0.84 + 0.16 * Math.sin(aiJointClock * 4.2);
      aiJoint.emberMat.emissiveIntensity = 1.65 + pulse * 1.15;
      aiJoint.cherryGlowMat.opacity = 0.44 + pulse * 0.28;
      aiJoint.cherryGlow.scale.setScalar(0.12 + pulse * 0.025);
      weapon.updateJointVisual(aiJointClock);
      if (smokeRaise > 0.001 && !proneActive && !stunnedActive) {
        weapon.updateIdlePosture('idle', aiJointClock * 2.2, false, 0);
      }

      if (!smokeSystem || !root.visible || isCulled) return;
      root.updateMatrixWorld();

      // Periodic long breathed-out 3D exhale smoke plume from the AI (extra thick after giant blunt drag)
      if (exhaleBurstRemaining > 0) {
        exhaleBurstTimer -= dt;
        if (exhaleBurstTimer <= 0) {
          exhaleBurstTimer = smokeBigExhaleActive ? 0.062 : 0.072;
          exhaleBurstRemaining -= 1;

          aiForwardScratch.set(0, 0, 1).applyQuaternion(root.quaternion).normalize();
          aiMouthWorldScratch.set(0.03, 1.32, 0.34);
          root.localToWorld(aiMouthWorldScratch);
          aiMouthWorldScratch.x += (Math.random() - 0.5) * 0.08;
          aiMouthWorldScratch.y += (Math.random() - 0.5) * 0.06;
          aiMouthWorldScratch.z += (Math.random() - 0.5) * 0.08;

          const speed = (smokeBigExhaleActive ? 1.85 : 1.65) + Math.random() * 0.45;
          aiVelScratch.set(
            aiForwardScratch.x * speed + (Math.random() - 0.5) * (smokeBigExhaleActive ? 0.34 : 0.2),
            (smokeBigExhaleActive ? 0.16 : 0.12) + Math.random() * 0.14,
            aiForwardScratch.z * speed + (Math.random() - 0.5) * (smokeBigExhaleActive ? 0.34 : 0.2),
          );
          smokeSystem.spawn(aiMouthWorldScratch, aiVelScratch, {
            life: (smokeBigExhaleActive ? 5.8 : 4.9) + Math.random() * 1.4,
            startScale: smokeBigExhaleActive ? 0.32 : 0.26,
            maxScale: (smokeBigExhaleActive ? 2.15 : 1.72) + Math.random() * 0.5,
            opacity: smokeBigExhaleActive ? 0.62 : 0.46,
            isExhale: true,
            source: 'ai',
          });
          if (exhaleBurstRemaining === 0) smokeBigExhaleActive = false;
        }
      } else {
        exhaleCooldown -= dt;
        if (exhaleCooldown <= 0 && !proneActive) {
          exhaleCooldown = 3.2 + Math.random() * 2.6;
          exhaleBurstRemaining = 14;
          exhaleBurstTimer = 0;
          smokeBigExhaleActive = false;
        }
      }

      // Connected rising 3D smoke curls trailing off BOTH the mouth joint and the big hand joint
      tipCurlTimer -= dt;
      if (tipCurlTimer <= 0) {
        tipCurlTimer = smokeRaise > 0.05 ? 0.075 : 0.14;
        if (mouthJointPivot.visible) {
          aiTipScratch.copy(aiJoint.tipOffset);
          aiJoint.group.localToWorld(aiTipScratch);
          aiVelScratch.set(
            (Math.random() - 0.5) * 0.09,
            0.34 + Math.random() * 0.14,
            (Math.random() - 0.5) * 0.09,
          );
          smokeSystem.spawn(aiTipScratch, aiVelScratch, {
            life: 2.3 + Math.random() * 0.6,
            startScale: 0.13,
            maxScale: 0.68 + Math.random() * 0.18,
            opacity: 0.34,
            isExhale: false,
            source: 'ai',
          });
        }

        weapon.getJointTipWorld(aiBigTipScratch);
        aiVelScratch.set(
          (Math.random() - 0.5) * 0.12,
          0.38 + Math.random() * 0.16,
          (Math.random() - 0.5) * 0.12,
        );
        smokeSystem.spawn(aiBigTipScratch, aiVelScratch, {
          life: 2.6 + Math.random() * 0.7,
          startScale: 0.21,
          maxScale: 1.05 + Math.random() * 0.24,
          opacity: 0.4,
          isExhale: false,
          source: 'ai',
        });
      }
    },
    dispose: () => {
      scene.remove(root);
      geometry.dispose();
      material.dispose();
      socketOuterGeom.dispose();
      socketOuterMat.dispose();
      bloodshotScleraTex?.dispose();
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
      fov.dispose();
      weapon.dispose();
      aiJoint.dispose();
      foreheadShades.dispose();
    },
  };
}
