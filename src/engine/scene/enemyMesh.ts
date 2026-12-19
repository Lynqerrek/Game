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
    eyeYawOffset?: number,
    eyePitch?: number,
    eyeBlink?: number,
    eyeFocus?: number,
    eyeAwareness?: number,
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
const FOV_COLOR_PATROL = new THREE.Color(0xdbe4f0);
const FOV_COLOR_SEARCH = new THREE.Color(0xd9b378);
const FOV_COLOR_CHASE = new THREE.Color(0xf8fafc);

// Slightly taller than the player's 1.58m standing height (total = 1.06 + 2 * 0.30 = 1.66m)
const BEAN_RADIUS = 0.30;
const BEAN_LENGTH = 1.06;
const BEAN_CENTER_Y = BEAN_LENGTH * 0.5 + BEAN_RADIUS;

const FOV_VERT = /* glsl */ `
varying vec2 vPolar;
void main() {
  vPolar = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Smooth radial gradient cone with feathered side edges and delicate leading-arc + side-ray trim
const FOV_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uFillAlpha;
uniform float uEdgeAlpha;
varying vec2 vPolar; // x = normalized angle [-1..1], y = normalized radius [0..1]

void main() {
  float ang = abs(vPolar.x);
  float r = vPolar.y;

  float distFade = pow(clamp(1.0 - r, 0.0, 1.0), 1.35);
  float originFade = smoothstep(0.02, 0.075, r);
  float sideFeather = 1.0 - smoothstep(0.90, 1.0, ang);
  float fill = distFade * originFade * sideFeather * uFillAlpha;

  float sideLine = smoothstep(0.955, 0.992, ang) * (1.0 - smoothstep(0.992, 1.0, ang));
  sideLine *= originFade * pow(clamp(1.0 - r, 0.0, 1.0), 0.7);

  float arcLine = smoothstep(0.972, 0.990, r) * (1.0 - smoothstep(0.990, 1.0, r));
  arcLine *= (1.0 - smoothstep(0.94, 1.0, ang)) * 0.65;

  // Faint mid-range crouch-sight reference arc (~6.8m / 12.2m = 0.557)
  float crouchBand = exp(-pow((r - 0.557) / 0.011, 2.0)) * (1.0 - smoothstep(0.92, 1.0, ang)) * 0.28;

  float alpha = fill + (sideLine + arcLine + crouchBand) * uEdgeAlpha;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.45));
}
`;

function buildFovSectorGeometry(halfAngleRad: number, radius: number, segments = 64): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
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
    }
  }

  const stride = segments + 1;
  for (let ri = 0; ri < rings; ri++) {
    for (let si = 0; si < segments; si++) {
      const a = ri * stride + si;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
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

  // Inverted human-eye proportions: pure black sclera with a small, crisp colored circle
  // in the center (white normally, red when hunting) and no haze bleeding onto the black.
  const socketOuterGeom = new THREE.SphereGeometry(0.056, 20, 16);
  const socketOuterMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const socketRimGeom = new THREE.SphereGeometry(0.059, 20, 16);
  const socketRimMat = new THREE.MeshBasicMaterial({ color: 0x020203 });

  // Small crisp center circle (~30% of eye width, matching real iris-to-sclera ratio)
  const pupilHaloGeom = new THREE.SphereGeometry(0.0185, 16, 12);
  const pupilHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.12,
  });
  const pupilOrbGeom = new THREE.SphereGeometry(0.017, 18, 14);
  const pupilOrbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilCoreGeom = new THREE.SphereGeometry(0.010, 12, 10);
  const pupilCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilGlintGeom = new THREE.SphereGeometry(0.0030, 8, 8);
  const pupilGlintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const eyesGroup = new THREE.Group();
  eyesGroup.name = 'EnemyEyes';
  eyesGroup.position.set(0, 1.44, 0.242);

  // Curved front-facing eyelid shells matched to the body skin tone so the ENTIRE eye closes
  // (black sclera + iris + glint) instead of squashing only the pupil dot.
  const eyelidMat = new THREE.MeshStandardMaterial({
    color: COLOR_PATROL,
    roughness: 0.78,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  const lidSeamMat = new THREE.MeshBasicMaterial({ color: 0x050507 });
  const upperLidGeom = new THREE.SphereGeometry(
    0.060,
    18,
    10,
    0.04,
    Math.PI - 0.08,
    0,
    Math.PI * 0.5,
  );
  const lowerLidGeom = new THREE.SphereGeometry(
    0.060,
    18,
    10,
    0.04,
    Math.PI - 0.08,
    Math.PI * 0.5,
    Math.PI * 0.5,
  );
  const lidSeamGeom = new THREE.TorusGeometry(0.0603, 0.0015, 6, 18, Math.PI * 0.88);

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
    eyeMount.add(socketRim);

    const socketVoid = new THREE.Mesh(socketOuterGeom, socketOuterMat);
    socketVoid.position.set(0, 0, 0.006);
    socketVoid.scale.set(1.06, 0.84, 0.68);
    socketVoid.castShadow = false;
    socketVoid.receiveShadow = false;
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
    pupilScaleGroup.add(halo);

    // Crisp solid center circle (white normally, red when hunting)
    const orb = new THREE.Mesh(pupilOrbGeom, pupilOrbMat);
    orb.position.set(0, 0, 0.0010);
    orb.scale.set(1.0, 1.0, 0.18);
    orb.castShadow = false;
    orb.receiveShadow = false;
    pupilScaleGroup.add(orb);

    // Matching crisp inner disc
    const core = new THREE.Mesh(pupilCoreGeom, pupilCoreMat);
    core.position.set(0, 0, 0.0020);
    core.scale.set(1.0, 1.0, 0.16);
    core.castShadow = false;
    core.receiveShadow = false;
    pupilScaleGroup.add(core);

    // Tiny subtle wet catchlight
    const glint = new THREE.Mesh(pupilGlintGeom, pupilGlintMat);
    glint.position.set(0.0042, 0.0048, 0.0026);
    glint.scale.set(1.0, 1.0, 0.45);
    glint.castShadow = false;
    glint.receiveShadow = false;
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

    const upperLidPivot = new THREE.Group();
    upperLidPivot.name = `EnemyUpperLid_${i}`;
    const upperLid = new THREE.Mesh(upperLidGeom, eyelidMat);
    upperLid.castShadow = false;
    upperLid.receiveShadow = false;
    upperLidPivot.add(upperLid);

    // Crisp dark eyelid crease along the upper lid rim so shut eyes read cleanly from afar
    const lidSeam = new THREE.Mesh(lidSeamGeom, lidSeamMat);
    lidSeam.rotation.x = Math.PI * 0.5;
    lidSeam.rotation.z = Math.PI * 0.06;
    lidSeam.castShadow = false;
    lidSeam.receiveShadow = false;
    upperLidPivot.add(lidSeam);

    const lowerLidPivot = new THREE.Group();
    lowerLidPivot.name = `EnemyLowerLid_${i}`;
    const lowerLid = new THREE.Mesh(lowerLidGeom, eyelidMat);
    lowerLid.castShadow = false;
    lowerLid.receiveShadow = false;
    lowerLidPivot.add(lowerLid);

    eyelidFrame.add(upperLidPivot);
    eyelidFrame.add(lowerLidPivot);
    eyeMount.add(eyelidFrame);
    upperLids.push(upperLidPivot);
    lowerLids.push(lowerLidPivot);

    eyesGroup.add(eyeMount);
  }
  root.add(eyesGroup);

  // Smooth gradient FOV cone aligned with +Z forward (rotates with eyeYawOffset!)
  const halfAngle = fovOptions.fovHalfAngleRad ?? 1.08;
  const sightRange = fovOptions.sightRange ?? 12.2;
  const fovGeometry = buildFovSectorGeometry(halfAngle, sightRange, 64);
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
    side: THREE.DoubleSide,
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
  const targetFovColor = FOV_COLOR_PATROL.clone();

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
  ) => {
    root.position.set(x, y, z);
    root.rotation.y = yaw;

    const safeYaw = Number.isFinite(eyeYawOffset) ? eyeYawOffset : 0;
    const safePitch = Number.isFinite(eyePitch) ? eyePitch : 0;
    const safeBlink = Number.isFinite(eyeBlink) ? eyeBlink : 0;
    const safeFocus = Number.isFinite(eyeFocus) ? eyeFocus : 0;
    const safeAwareness = Number.isFinite(eyeAwareness) ? eyeAwareness : 0;

    // Rotate monster pupils AND the visible FOV cone identically to match actual gaze direction
    eyesGroup.visible = mood !== 'idle';
    fovCone.rotation.y = safeYaw;
    const clampedEyeYaw = THREE.MathUtils.clamp(safeYaw, -0.58, 0.58);
    const clampedEyePitch = THREE.MathUtils.clamp(safePitch, -0.40, 0.42);
    const blinkT = THREE.MathUtils.clamp(safeBlink, 0, 1);
    const focusT = THREE.MathUtils.clamp(safeFocus, 0, 1);
    const awarenessT = THREE.MathUtils.clamp(safeAwareness, 0, 1);

    // Keep the center circle naturally ROUND; modulate subtle iris dilation with focus/suspicion.
    const sizeBase =
      mood === 'chase'
        ? 1.04 - focusT * 0.16
        : mood === 'search'
          ? 1.02 - focusT * 0.08
          : 0.96 + awarenessT * 0.10;

    // Asymmetric human-like eyelid closure (~68% upper lid drop, ~32% lower lid rise)
    // plus subtle narrowing glare when suspicious/focused and natural pitch follow.
    const squintT =
      mood === 'chase'
        ? THREE.MathUtils.clamp(focusT * 0.28, 0, 0.28)
        : THREE.MathUtils.clamp(focusT * 0.20 + awarenessT * 0.34, 0, 0.44);
    const upperOpen = THREE.MathUtils.clamp(-1.16 + squintT * 0.42 + clampedEyePitch * 0.36, -1.26, -0.62);
    const lowerOpen = THREE.MathUtils.clamp(1.14 - squintT * 0.34 + clampedEyePitch * 0.14, 0.62, 1.24);
    const upperRotX = THREE.MathUtils.lerp(upperOpen, 0.18, blinkT);
    const lowerRotX = THREE.MathUtils.lerp(lowerOpen, -0.12, blinkT);
    const hidePupilUnderShutLid = blinkT >= 0.82;

    // Smooth vertical & blink readability on the floor FOV cone (zero sudden alpha/scale pops)
    const downT = THREE.MathUtils.smoothstep(clampedEyePitch, 0.08, 0.22);
    const upT = THREE.MathUtils.smoothstep(-clampedEyePitch, 0.08, 0.22);
    const blinkFade = 1 - blinkT * 0.62;
    const pitchAlphaMult = 1 + downT * 0.18 - upT * 0.32;
    const awarenessBoost = mood === 'chase' ? 0 : awarenessT * 0.09;
    fovCone.scale.set(1, 1, 1 - downT * 0.12 + upT * 0.06);

    for (let i = 0; i < eyeballPivots.length; i++) {
      const side = i === 0 ? -1 : 1;
      eyeballPivots[i].rotation.y = clampedEyeYaw - side * MOUNT_YAW;
      eyeballPivots[i].rotation.x = clampedEyePitch;
      eyeballPivots[i].visible = !hidePupilUnderShutLid;
      pupilScales[i].scale.set(sizeBase, sizeBase, 1);
      upperLids[i].rotation.x = upperRotX;
      lowerLids[i].rotation.x = lowerRotX;
    }

    if (mood !== lastMood) {
      const isInitial = lastMood === null;
      lastMood = mood;
      if (mood === 'chase') {
        material.color.copy(COLOR_CHASE);
        eyelidMat.color.copy(COLOR_CHASE);
        pupilHaloMat.color.setHex(0xe61919);
        pupilHaloMat.opacity = 0.18;
        pupilOrbMat.color.setHex(0xe61919);
        pupilCoreMat.color.setHex(0xff2a2a);
        pupilGlintMat.color.setHex(0xff9a9a);
        targetFovColor.copy(FOV_COLOR_CHASE);
      } else if (mood === 'search') {
        material.color.copy(COLOR_SEARCH);
        eyelidMat.color.copy(COLOR_SEARCH);
        pupilHaloMat.color.setHex(0xffffff);
        pupilHaloMat.opacity = 0.14;
        pupilOrbMat.color.setHex(0xffffff);
        pupilCoreMat.color.setHex(0xffffff);
        pupilGlintMat.color.setHex(0xffffff);
        targetFovColor.copy(FOV_COLOR_SEARCH);
      } else if (mood === 'idle') {
        material.color.copy(COLOR_DISABLED);
        eyelidMat.color.copy(COLOR_DISABLED);
        pupilHaloMat.color.setHex(0xffffff);
        pupilHaloMat.opacity = 0.08;
        pupilOrbMat.color.setHex(0xffffff);
        pupilCoreMat.color.setHex(0xffffff);
        pupilGlintMat.color.setHex(0xffffff);
        targetFovColor.copy(FOV_COLOR_DISABLED);
      } else {
        material.color.copy(COLOR_PATROL);
        eyelidMat.color.copy(COLOR_PATROL);
        pupilHaloMat.color.setHex(0xffffff);
        pupilHaloMat.opacity = 0.12;
        pupilOrbMat.color.setHex(0xffffff);
        pupilCoreMat.color.setHex(0xffffff);
        pupilGlintMat.color.setHex(0xffffff);
        targetFovColor.copy(FOV_COLOR_PATROL);
      }
      if (isInitial) {
        fovMaterial.uniforms.uColor.value.copy(targetFovColor);
      }
    }

    let desiredFill = (0.14 + awarenessBoost * 0.7) * pitchAlphaMult;
    let desiredEdge = (0.26 + awarenessBoost) * pitchAlphaMult;
    if (mood === 'chase') {
      desiredFill = (0.20 + focusT * 0.05) * pitchAlphaMult;
      desiredEdge = (0.34 + focusT * 0.05) * pitchAlphaMult;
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
    fovMaterial.uniforms.uColor.value.lerp(targetFovColor, 0.18);
    fovMaterial.uniforms.uFillAlpha.value = currentFillAlpha * effectiveBlink;
    fovMaterial.uniforms.uEdgeAlpha.value = currentEdgeAlpha * effectiveBlink;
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
      upperLidGeom.dispose();
      lowerLidGeom.dispose();
      lidSeamGeom.dispose();
      eyelidMat.dispose();
      lidSeamMat.dispose();
      fovGeometry.dispose();
      fovMaterial.dispose();
    },
  };
}
