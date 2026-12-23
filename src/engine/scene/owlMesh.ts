import * as THREE from 'three';

export type OwlAnimationPhase =
  | 'perched'
  | 'alert'
  | 'startled'
  | 'taking_off'
  | 'flying'
  | 'landing'
  | 'vanished';

export interface OwlRenderState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  headYawOffset: number;
  headPitch: number;
  headRoll: number;
  headBobX: number;
  headBobY: number;
  wingSpread: number; // 0 = folded snugly on perch, 1 = fully outstretched in flight
  wingFlapAngle: number; // radians: +up, -down
  wingWristFold: number; // 0..1 wrist bend on upstroke recovery
  wingTwist: number; // radians aerodynamic feather twist (+downstroke, -upstroke)
  wingPuff: number; // 0..1 startle threat flare / ruffle
  tailPitch: number; // radians
  tailFan: number; // 0..1 spread
  legTuck: number; // 0 = talons planted flush at y=0, 1 = tucked under tail
  blink: number; // 0 = open, 1 = closed
  eyeFocus: number; // 0..1 slight amber glint intensity
  breath: number; // subtle chest respiration cycle
  tuftAlert: number; // 0 = flattened (flight), 1 = raised alert (perched/startled)
  vanishProgress: number; // 0 = solid, 1 = dissolved into black fog
  phase: OwlAnimationPhase;
  visible: boolean;
}

export interface OwlMeshHandle {
  root: THREE.Group;
  wingLeftRoot: THREE.Group;
  wingRightRoot: THREE.Group;
  update: (state: OwlRenderState, dt: number) => void;
  triggerBlackFogBurst: (x: number, y: number, z: number) => void;
  resetBurst: () => void;
  setCulled: (culled: boolean) => void;
  dispose: () => void;
}

interface SmokeWisp {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  swirlAngle: number;
  swirlSpeed: number;
  startScale: number;
  endScale: number;
  peakOpacity: number;
  age: number;
  life: number;
  active: boolean;
}

const SMOKE_COUNT = 34;

/** True-to-life Horned/Tawny Owl scale (~0.34m perched height, ~0.95m wingspan). */
export const OWL_MODEL_SCALE = 0.62;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Pure DataTexture scalloped & barred owl plumage albedo maps (zero DOM dependency).
 */
function makePlumageTexture(
  baseRgb: [number, number, number],
  darkRgb: [number, number, number],
  paleRgb: [number, number, number],
  seed: number,
  kind: 'mantle' | 'breast' | 'flight' | 'tail',
): THREE.DataTexture {
  const w = 128;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  const rand = seededRand(seed);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const noise = (rand() - 0.5) * 0.12;
      let darkMix = 0;
      let paleMix = 0;

      if (kind === 'mantle') {
        const rows = 16;
        const cols = 10;
        const row = Math.floor(v * rows);
        const stagger = (row % 2) * 0.5;
        const cu = ((u * cols + stagger) % 1) - 0.5;
        const cv = (v * rows) % 1;
        const shield = 1 - Math.min(1, Math.hypot(cu * 1.9, cv * 1.15));
        const rim = shield > 0.18 && shield < 0.38 ? 1 - Math.abs(shield - 0.28) / 0.1 : 0;
        const shaft = Math.max(0, 1 - Math.abs(cu) * 14) * (1 - cv * 0.65);
        const mottle = Math.sin(u * Math.PI * 14 + v * Math.PI * 16 + Math.sin(v * 18) * 1.4);
        darkMix = Math.min(1, shaft * 0.7 + (mottle > 0.18 ? (mottle - 0.18) * 0.8 : 0));
        paleMix = Math.max(rim * 0.62, shield > 0.82 ? (shield - 0.82) * 2.4 : 0);
      } else if (kind === 'breast') {
        const rows = 13;
        const cols = 8;
        const row = Math.floor(v * rows);
        const stagger = (row % 2) * 0.5;
        const cu = ((u * cols + stagger) % 1) - 0.5;
        const cv = (v * rows) % 1;
        const streak = Math.max(0, 1 - Math.hypot(cu * 3.6, (cv - 0.45) * 2.2));
        const fineBar = Math.max(0, Math.sin(v * Math.PI * 26 + Math.sin(u * Math.PI * 8) * 0.65));
        darkMix = Math.min(1, streak * 0.82 + fineBar * 0.32 * (Math.abs(cu) > 0.1 ? 1 : 0.4));
        paleMix = Math.max(0, 0.38 - Math.abs(cu) * 0.85) * (1 - cv * 0.35);
      } else if (kind === 'flight') {
        // Distinct alternating dark sepia & tawny wing bars along feather length (u)
        const bars = Math.sin(u * Math.PI * 11 + Math.sin(v * Math.PI * 3) * 0.32);
        const barb = Math.sin((u * 40 - Math.abs(v - 0.5) * 34) * Math.PI) * 0.09;
        const shaft = Math.max(0, 1 - Math.abs(v - 0.5) * 22);
        darkMix = Math.max(0, Math.min(1, (bars > 0.02 ? (bars - 0.02) * 1.18 : 0) + barb + shaft * 0.35));
        paleMix = Math.max(shaft * 0.25, u > 0.87 ? (u - 0.87) * 5.2 : 0);
      } else {
        // Tail rectrices: broad crisp horizontal bands across length
        const bars = Math.sin(u * Math.PI * 9 + (v - 0.5) * 0.35);
        const shaft = Math.max(0, 1 - Math.abs(v - 0.5) * 20);
        darkMix = Math.max(0, Math.min(1, (bars > 0.05 ? (bars - 0.05) * 1.2 : 0) + shaft * 0.3));
        paleMix = u > 0.86 ? (u - 0.86) * 5.0 : 0;
      }

      const idx = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let col = baseRgb[c] * (1 - darkMix * 0.64) + darkRgb[c] * (darkMix * 0.64);
        col = col * (1 - paleMix * 0.44) + paleRgb[c] * (paleMix * 0.44);
        col = col * (1 + noise);
        data[idx + c] = Math.max(0, Math.min(255, Math.round(col)));
      }
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Fine diagonal barbule + central rachis bump texture. */
function makeFeatherBumpTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const distShaft = Math.abs(v - 0.5);
      const barb = Math.sin((u * 48 - distShaft * 38) * Math.PI) * 0.5 + 0.5;
      const shaft = Math.max(0, 1 - distShaft * 20);
      const val = Math.round(Math.max(0, Math.min(1, barb * 0.58 + shaft * 0.46)) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Radial striated facial disc texture fading to a sharp charcoal-brown outer ruff. */
function makeFacialDiscTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);
      const rays = Math.sin(ang * 44 + r * 5) * 0.08 + Math.sin(ang * 20) * 0.05;
      const rim = Math.max(0, Math.min(1, (r - 0.64) / 0.34));
      const innerDepth = Math.max(0, 1 - r / 0.42) * 0.28;
      const br = 202 * (1 - rim) + 38 * rim;
      const bg = 184 * (1 - rim) + 27 * rim;
      const bb = 160 * (1 - rim) + 20 * rim;
      const shade = Math.max(0.24, 1 + rays - innerDepth);
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(br * shade)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(bg * shade)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(bb * shade)));
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Realistic amber-orange Great Horned / Eagle-Owl iris with radial stroma fibers. */
function makeIrisTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);
      const fibers =
        Math.sin(ang * 36 + Math.sin(r * 14) * 1.4) * 0.14 +
        Math.sin(ang * 72) * 0.06;
      const idx = (y * size + x) * 4;
      if (r < 0.36) {
        data[idx] = 6;
        data[idx + 1] = 5;
        data[idx + 2] = 6;
      } else if (r < 0.84) {
        const t = (r - 0.36) / 0.48;
        const cr = (244 * (1 - t) + 190 * t) * (1 + fibers);
        const cg = (162 * (1 - t) + 92 * t) * (1 + fibers * 0.85);
        const cb = (32 * (1 - t) + 14 * t) * (1 + fibers * 0.6);
        data[idx] = Math.max(0, Math.min(255, Math.round(cr)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(cg)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(cb)));
      } else {
        const limbal = Math.max(0, 1 - (r - 0.84) / 0.18);
        data[idx] = Math.round(54 * limbal + 10 * (1 - limbal));
        data[idx + 1] = Math.round(26 * limbal + 7 * (1 - limbal));
        data[idx + 2] = Math.round(10 * limbal + 5 * (1 - limbal));
      }
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeBlackSmokeTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  const rand = seededRand(5519);

  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const jitter = (rand() - 0.5) * 0.08;
      const alpha = r < 1 ? Math.pow(Math.max(0, 1 - r + jitter), 1.45) : 0;
      const shade = 4 + Math.round((1 - Math.min(1, r)) * 12);
      const idx = (y * size + x) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade + 3;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Custom organic cambered feather blade extending along +X (length) with vane width on Z
 * and natural airfoil arch on Y. Zero boxy silhouettes.
 */
function createFeatherBlade(
  length: number,
  maxWidth: number,
  camber = 0.015,
  tipSharpness = 0.42,
  sweepBack = 0,
): THREE.BufferGeometry {
  const segL = 9;
  const segW = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segL; i++) {
    const u = i / segL;
    let halfW: number;
    if (u < 0.14) {
      halfW = maxWidth * 0.5 * (0.34 + (u / 0.14) * 0.66);
    } else if (u < 0.72) {
      halfW = maxWidth * 0.5 * (1 - ((u - 0.14) / 0.58) * (1 - tipSharpness) * 0.22);
    } else {
      const tt = (u - 0.72) / 0.28;
      halfW = maxWidth * 0.5 * (1 - (1 - tipSharpness) * 0.22) * Math.sqrt(Math.max(0.01, 1 - tt * tt));
    }
    const archY = Math.sin(u * Math.PI) * camber - u * u * camber * 0.6;
    const sweepZ = u * u * sweepBack;

    for (let j = 0; j <= segW; j++) {
      const v = j / segW;
      const vn = v * 2 - 1;
      const quillY = (1 - vn * vn) * Math.min(0.006, maxWidth * 0.075);
      positions.push(u * length, archY + quillY, vn * halfW + sweepZ);
      uvs.push(u, v);
    }
  }

  const stride = segW + 1;
  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segW; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smoothly curved, hooked raptor beak tapered along a natural curve. */
function createCurvedBeakGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.008, -0.005),
    new THREE.Vector3(0, 0.003, 0.022),
    new THREE.Vector3(0, -0.012, 0.044),
    new THREE.Vector3(0, -0.036, 0.048),
    new THREE.Vector3(0, -0.056, 0.041),
  ]);
  const rings = 10;
  const sides = 8;
  const positions: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3();

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    curve.getPoint(t, pt);
    curve.getTangent(t, tan).normalize();
    up.crossVectors(tan, right).normalize();
    const rx = 0.0155 * Math.pow(1 - t, 0.85) + 0.001;
    const ry = 0.021 * Math.pow(1 - t, 0.74) + 0.001;
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2;
      const cx = Math.cos(ang) * rx;
      const cy = Math.sin(ang) * ry * (Math.sin(ang) > 0 ? 1.18 : 0.84);
      positions.push(
        pt.x + right.x * cx + up.x * cy,
        pt.y + right.y * cx + up.y * cy,
        pt.z + right.z * cx + up.z * cy,
      );
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const n = (j + 1) % sides;
      const a = i * sides + j;
      const b = i * sides + n;
      const c = (i + 1) * sides + j;
      const d = (i + 1) * sides + n;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Curved raptor claw tapering smoothly downward to a sharp point. */
function createCurvedClawGeometry(length = 0.036, baseRadius = 0.0066): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -0.002, length * 0.45),
    new THREE.Vector3(0, -length * 0.34, length * 0.82),
    new THREE.Vector3(0, -length * 0.72, length * 0.96),
  ]);
  const rings = 7;
  const sides = 6;
  const positions: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3();

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    curve.getPoint(t, pt);
    curve.getTangent(t, tan).normalize();
    up.crossVectors(tan, right).normalize();
    const r = baseRadius * Math.pow(1 - t, 0.95) + 0.0005;
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2;
      positions.push(
        pt.x + right.x * Math.cos(ang) * r * 0.85 + up.x * Math.sin(ang) * r,
        pt.y + right.y * Math.cos(ang) * r * 0.85 + up.y * Math.sin(ang) * r,
        pt.z + right.z * Math.cos(ang) * r * 0.85 + up.z * Math.sin(ang) * r,
      );
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const n = (j + 1) % sides;
      const a = i * sides + j;
      const b = i * sides + n;
      const c = (i + 1) * sides + j;
      const d = (i + 1) * sides + n;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Built from scratch with GUARANTEED mathematical bilateral symmetry:
 * Both wings, ear tufts, facial discs, and brows are built ONCE in canonical +X space,
 * then the right half is mounted inside a clean mirror container (`scale.x = -1`) with
 * `DoubleSide` feather/limb materials so left and right wings are 100.000% equal length!
 */
export function buildOwlMesh(scene: THREE.Scene): OwlMeshHandle {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const root = new THREE.Group();
  root.name = 'WatcherOwl';
  root.scale.setScalar(OWL_MODEL_SCALE);
  scene.add(root);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // --- Pure procedural DataTexture materials ---
  const mantleTex = track(
    makePlumageTexture([78, 58, 42], [30, 22, 16], [162, 136, 106], 1903, 'mantle'),
  );
  const breastTex = track(
    makePlumageTexture([188, 170, 142], [72, 54, 38], [224, 212, 192], 2711, 'breast'),
  );
  const flightTex = track(
    makePlumageTexture([126, 104, 80], [34, 24, 18], [198, 176, 142], 3821, 'flight'),
  );
  const tailTex = track(
    makePlumageTexture([112, 92, 70], [34, 24, 18], [188, 166, 134], 4409, 'tail'),
  );
  const bumpTex = track(makeFeatherBumpTexture());
  const faceDiscTex = track(makeFacialDiscTexture());
  const irisTex = track(makeIrisTexture());

  const matMantle = track(
    new THREE.MeshStandardMaterial({
      map: mantleTex,
      bumpMap: bumpTex,
      bumpScale: 0.008,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const matWingPrimary = track(
    new THREE.MeshStandardMaterial({
      map: flightTex,
      bumpMap: bumpTex,
      bumpScale: 0.009,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const matTail = track(
    new THREE.MeshStandardMaterial({
      map: tailTex,
      bumpMap: bumpTex,
      bumpScale: 0.008,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const matCovert = track(
    new THREE.MeshStandardMaterial({
      map: mantleTex,
      bumpMap: bumpTex,
      bumpScale: 0.007,
      color: 0xdccbb6,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const matBreast = track(
    new THREE.MeshStandardMaterial({
      map: breastTex,
      bumpMap: bumpTex,
      bumpScale: 0.006,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const matFaceDisc = track(
    new THREE.MeshStandardMaterial({
      map: faceDiscTex,
      bumpMap: bumpTex,
      bumpScale: 0.004,
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const matDarkFeather = track(
    new THREE.MeshStandardMaterial({
      color: 0x241a13,
      bumpMap: bumpTex,
      bumpScale: 0.006,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const matBeak = track(
    new THREE.MeshStandardMaterial({
      color: 0x201d20,
      roughness: 0.28,
      metalness: 0.24,
    }),
  );
  const matCere = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b3129,
      roughness: 0.65,
      metalness: 0.04,
    }),
  );
  const matTalon = track(
    new THREE.MeshStandardMaterial({
      color: 0x392f26,
      roughness: 0.56,
      metalness: 0.08,
    }),
  );
  const matSocket = track(
    new THREE.MeshStandardMaterial({
      color: 0x090706,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const matEye = track(
    new THREE.MeshPhysicalMaterial({
      map: irisTex,
      emissiveMap: irisTex,
      emissive: 0xffa022,
      emissiveIntensity: 0.36,
      roughness: 0.1,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
  );
  const matEyelid = track(
    new THREE.MeshStandardMaterial({
      color: 0x3c2c20,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const eyeColorTmp = new THREE.Color();
  const eyeAmber = new THREE.Color(0xffa022);
  const eyeWarm = new THREE.Color(0xff6b20);

  // --- Primary Torso (compact barrel-chested Great Horned Owl proportions) ---
  const torsoPts = [
    new THREE.Vector2(0.008, -0.185),
    new THREE.Vector2(0.072, -0.155),
    new THREE.Vector2(0.122, -0.092),
    new THREE.Vector2(0.154, -0.01),
    new THREE.Vector2(0.156, 0.074),
    new THREE.Vector2(0.138, 0.145),
    new THREE.Vector2(0.112, 0.194),
    new THREE.Vector2(0.092, 0.214),
    new THREE.Vector2(0.008, 0.218),
  ];
  const torsoGeo = track(new THREE.LatheGeometry(torsoPts, 20));
  torsoGeo.scale(0.96, 1.0, 0.89);
  const torso = new THREE.Mesh(torsoGeo, matMantle);
  torso.position.set(0, 0.262, -0.006);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const chestGeo = track(new THREE.SphereGeometry(0.126, 16, 14));
  chestGeo.scale(0.92, 1.2, 0.57);
  const chest = new THREE.Mesh(chestGeo, matBreast);
  chest.position.set(0, 0.266, 0.074);
  chest.receiveShadow = true;
  bodyPivot.add(chest);

  const fluffGeo = track(new THREE.SphereGeometry(0.096, 12, 10));
  fluffGeo.scale(1.06, 0.64, 0.82);
  const fluff = new THREE.Mesh(fluffGeo, matBreast);
  fluff.position.set(0, 0.122, 0.01);
  bodyPivot.add(fluff);

  // Seamless neck ruff collar sitting snug between broad shoulders and head
  const collarGeo = track(new THREE.TorusGeometry(0.098, 0.036, 10, 22));
  collarGeo.scale(1.06, 0.96, 0.72);
  collarGeo.rotateX(Math.PI * 0.5);
  const collar = new THREE.Mesh(collarGeo, matMantle);
  collar.position.set(0, 0.415, 0.002);
  collar.castShadow = true;
  bodyPivot.add(collar);

  // Shoulder mantle / scapulars feather cape
  const mantleGeo = track(new THREE.SphereGeometry(0.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6));
  mantleGeo.scale(1.02, 0.82, 0.88);
  const mantle = new THREE.Mesh(mantleGeo, matCovert);
  mantle.position.set(0, 0.356, -0.056);
  mantle.rotation.x = -0.82;
  mantle.castShadow = true;
  bodyPivot.add(mantle);

  // --- Articulated Broad Owl Head (seated deep on shoulders) ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.442, 0.01);
  bodyPivot.add(headPivot);

  const craniumGeo = track(new THREE.SphereGeometry(0.114, 18, 16));
  craniumGeo.scale(1.18, 0.9, 0.98);
  const cranium = new THREE.Mesh(craniumGeo, matMantle);
  cranium.castShadow = true;
  cranium.receiveShadow = true;
  headPivot.add(cranium);

  const crownGeo = track(new THREE.SphereGeometry(0.106, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5));
  crownGeo.scale(1.12, 0.44, 0.9);
  const crown = new THREE.Mesh(crownGeo, matDarkFeather);
  crown.position.set(0, 0.068, 0.008);
  headPivot.add(crown);

  // Shared canonical face geometry mirrored symmetrically across X=0
  const discGeo = track(new THREE.CircleGeometry(0.068, 22));
  const discRimGeo = track(new THREE.TorusGeometry(0.068, 0.011, 8, 20, Math.PI * 1.68));
  const beardGeo = track(createFeatherBlade(0.044, 0.026, 0.004, 0.5));
  const browGeo = track(createFeatherBlade(0.068, 0.022, 0.008, 0.28));
  const tuftMainGeo = track(createFeatherBlade(0.122, 0.038, 0.016, 0.16, 0.018));
  const tuftSubGeo = track(createFeatherBlade(0.088, 0.028, 0.012, 0.2, 0.012));
  const socketGeo = track(new THREE.SphereGeometry(0.0285, 14, 12));
  const eyeGeo = track(new THREE.SphereGeometry(0.0235, 16, 14));
  eyeGeo.rotateY(-Math.PI * 0.5);
  const lidUpperGeo = track(
    new THREE.SphereGeometry(0.0265, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.54),
  );
  const lidLowerGeo = track(
    new THREE.SphereGeometry(0.026, 12, 8, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44),
  );

  const tuftPivots: THREE.Group[] = [];
  const upperLids: THREE.Mesh[] = [];
  const lowerLids: THREE.Mesh[] = [];

  for (const mirrorX of [1, -1] as const) {
    const faceSide = new THREE.Group();
    faceSide.scale.x = mirrorX;
    headPivot.add(faceSide);

    const disc = new THREE.Mesh(discGeo, matFaceDisc);
    disc.position.set(0.044, 0.004, 0.106);
    disc.rotation.y = 0.16;
    disc.scale.set(0.95, 1.04, 1);
    faceSide.add(disc);

    const rim = new THREE.Mesh(discRimGeo, matDarkFeather);
    rim.position.set(0.044, 0.004, 0.104);
    rim.rotation.y = 0.16;
    rim.rotation.z = -Math.PI * 0.65;
    rim.scale.set(0.98, 1.06, 0.55);
    faceSide.add(rim);

    const beard = new THREE.Mesh(beardGeo, matFaceDisc);
    beard.position.set(0.011, -0.026, 0.108);
    beard.rotation.set(0.35, -1.15, -0.42);
    faceSide.add(beard);

    const brow = new THREE.Mesh(browGeo, matDarkFeather);
    brow.position.set(0.014, 0.036, 0.119);
    brow.rotation.set(0.12, -0.22, 0.3);
    faceSide.add(brow);

    // Symmetrical layered plumicorns (ear tufts)
    const tp = new THREE.Group();
    tp.position.set(0.068, 0.07, 0.03);
    const main = new THREE.Mesh(tuftMainGeo, matDarkFeather);
    main.rotation.set(0.24, -0.22, 0.16);
    main.castShadow = true;
    tp.add(main);
    const sub = new THREE.Mesh(tuftSubGeo, matMantle);
    sub.position.set(0.006, -0.005, 0.012);
    sub.rotation.set(0.18, -0.26, 0.1);
    tp.add(sub);
    faceSide.add(tp);
    tuftPivots.push(tp);

    const socket = new THREE.Mesh(socketGeo, matSocket);
    socket.scale.set(1.0, 0.96, 0.55);
    socket.position.set(0.044, 0.011, 0.098);
    faceSide.add(socket);

    const eye = new THREE.Mesh(eyeGeo, matEye);
    eye.position.set(0.044, 0.011, 0.1);
    eye.rotation.y = 0.08;
    faceSide.add(eye);

    const uLid = new THREE.Mesh(lidUpperGeo, matEyelid);
    uLid.position.set(0.044, 0.011, 0.1);
    uLid.rotation.x = -Math.PI * 0.44;
    faceSide.add(uLid);
    upperLids.push(uLid);

    const lLid = new THREE.Mesh(lidLowerGeo, matEyelid);
    lLid.position.set(0.044, 0.011, 0.1);
    lLid.rotation.x = 0.25;
    faceSide.add(lLid);
    lowerLids.push(lLid);
  }

  // Curved hooked raptor beak + cere tucked neatly at center
  const cereGeo = track(new THREE.SphereGeometry(0.016, 10, 8));
  cereGeo.scale(0.95, 0.85, 0.9);
  const cere = new THREE.Mesh(cereGeo, matCere);
  cere.position.set(0, -0.008, 0.112);
  headPivot.add(cere);

  const beakGeo = track(createCurvedBeakGeometry());
  const beak = new THREE.Mesh(beakGeo, matBeak);
  beak.position.set(0, -0.012, 0.11);
  headPivot.add(beak);

  // --- Mathematically Symmetric 3-Joint Articulated Wings ---
  // Built ONCE in canonical +X space; right wing is mounted inside mirror.scale.x = -1!
  interface WingRig {
    mirrorRoot: THREE.Group;
    shoulder: THREE.Group;
    elbow: THREE.Group;
    hand: THREE.Group;
    primaries: THREE.Mesh[];
  }

  const armGeo = track(new THREE.CapsuleGeometry(0.026, 0.21, 5, 10));
  armGeo.rotateZ(Math.PI * 0.5);
  const forearmGeo = track(new THREE.CapsuleGeometry(0.019, 0.155, 5, 8));
  forearmGeo.rotateZ(Math.PI * 0.5);

  const lesserCovGeo = track(createFeatherBlade(0.11, 0.052, 0.012, 0.65));
  const greaterCovGeo = track(createFeatherBlade(0.17, 0.068, 0.016, 0.58));
  const secondaryGeo = track(createFeatherBlade(0.245, 0.078, 0.022, 0.5, -0.014));
  const primaryInnerGeo = track(createFeatherBlade(0.295, 0.064, 0.022, 0.34, -0.018));
  const primaryOuterGeo = track(createFeatherBlade(0.355, 0.064, 0.024, 0.22, -0.028));
  const alulaGeo = track(createFeatherBlade(0.095, 0.03, 0.01, 0.26));

  const buildCanonicalWing = (mirrorSign: 1 | -1): WingRig => {
    const mirrorRoot = new THREE.Group();
    mirrorRoot.name = mirrorSign === 1 ? 'OwlWingLeft' : 'OwlWingRight';
    mirrorRoot.scale.x = mirrorSign;
    bodyPivot.add(mirrorRoot);

    const shoulder = new THREE.Group();
    shoulder.position.set(0.12, 0.362, -0.01);
    mirrorRoot.add(shoulder);

    // Leading-edge wing arm muscle fairing
    const arm = new THREE.Mesh(armGeo, matCovert);
    arm.position.set(0.128, 0.008, 0.02);
    arm.scale.set(1, 0.58, 1.05);
    arm.castShadow = true;
    shoulder.add(arm);

    // Lesser & greater upper wing coverts (2 neat overlapping scalloped rows)
    for (let i = 0; i < 6; i++) {
      const f = i / 5;
      const gcov = new THREE.Mesh(greaterCovGeo, matCovert);
      gcov.position.set(0.015 + f * 0.21, 0.012 - i * 0.0008, 0.018);
      gcov.rotation.set(0.07, -Math.PI * 0.46 + f * 0.12, 0);
      shoulder.add(gcov);

      const lcov = new THREE.Mesh(lesserCovGeo, matMantle);
      lcov.position.set(0.01 + f * 0.2, 0.02 - i * 0.0006, 0.024);
      lcov.rotation.set(0.09, -Math.PI * 0.44 + f * 0.12, 0);
      shoulder.add(lcov);
    }

    // 8 broad curved secondary flight feathers along inner wing trailing edge
    for (let i = 0; i < 8; i++) {
      const f = i / 7;
      const sec = new THREE.Mesh(secondaryGeo, i % 2 === 0 ? matWingPrimary : matCovert);
      sec.position.set(0.012 + f * 0.235, 0.003 - i * 0.0008, 0.012);
      sec.rotation.y = -Math.PI * 0.49 + f * 0.08;
      const len = 0.88 + Math.sin(f * Math.PI) * 0.14;
      sec.scale.set(len, 1, 1);
      sec.castShadow = true;
      shoulder.add(sec);
    }

    // Elbow / wrist joint
    const elbow = new THREE.Group();
    elbow.position.set(0.245, 0.0, 0.01);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(forearmGeo, matCovert);
    forearm.position.set(0.082, 0.005, 0.014);
    forearm.scale.set(1, 0.54, 0.9);
    elbow.add(forearm);

    // Alula (bastard wing) tuft for low-speed silent landing flare
    const alula = new THREE.Mesh(alulaGeo, matDarkFeather);
    alula.position.set(0.014, 0.012, 0.028);
    alula.rotation.y = 0.16;
    elbow.add(alula);

    for (let i = 0; i < 4; i++) {
      const f = i / 3;
      const wcov = new THREE.Mesh(lesserCovGeo, matCovert);
      wcov.position.set(0.018 + f * 0.125, 0.011, 0.012);
      wcov.rotation.y = -Math.PI * 0.36 + f * 0.18;
      elbow.add(wcov);
    }

    // Hand joint holding 8 graduated slotted primary flight feathers
    const hand = new THREE.Group();
    hand.position.set(0.142, 0, 0.006);
    elbow.add(hand);

    const primaries: THREE.Mesh[] = [];
    for (let p = 0; p < 8; p++) {
      const f = p / 7;
      const isOuter = p >= 4;
      const feather = new THREE.Mesh(
        isOuter ? primaryOuterGeo : primaryInnerGeo,
        p === 7 || p === 5 ? matDarkFeather : matWingPrimary,
      );
      feather.position.set(-0.075 + f * 0.095, -0.001 + p * 0.0006, -0.006 + f * 0.022);
      const len = 0.8 + Math.sin(Math.min(1, f * 1.1) * Math.PI * 0.72) * 0.28;
      feather.scale.set(len, 1, 1);
      // Canonical +X fan angles (both wings get identical mirror-symmetric angles!)
      feather.userData.foldedAng = -1.2;
      feather.userData.spreadAng = -1.08 + f * 1.32;
      feather.rotation.y = -1.2;
      feather.castShadow = true;
      hand.add(feather);
      primaries.push(feather);
    }

    return { mirrorRoot, shoulder, elbow, hand, primaries };
  };

  const wingL = buildCanonicalWing(1);
  const wingR = buildCanonicalWing(-1);

  // --- Layered 9-Feather Fan Tail ---
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.15, -0.092);
  bodyPivot.add(tailPivot);

  const tailCovGeo = track(new THREE.SphereGeometry(0.072, 12, 8));
  tailCovGeo.scale(1.12, 0.48, 1.0);
  const tailCov = new THREE.Mesh(tailCovGeo, matCovert);
  tailCov.position.set(0, 0.015, -0.022);
  tailPivot.add(tailCov);

  const tailFeatherGeo = track(createFeatherBlade(0.24, 0.056, 0.01, 0.62));
  tailFeatherGeo.rotateY(Math.PI * 0.5);
  const tailFeathers: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const norm = (i - 4) / 4;
    const f = new THREE.Mesh(tailFeatherGeo, i % 2 === 0 ? matTail : matCovert);
    f.position.set(0, 0.006 - Math.abs(norm) * 0.005, 0);
    f.scale.set(1, 1, 1 - Math.abs(norm) * 0.14);
    f.castShadow = true;
    tailPivot.add(f);
    tailFeathers.push(f);
  }

  // --- Fluffy Feathered Legs & Zygodactyl Raptor Talons ---
  const legsGroup = new THREE.Group();
  bodyPivot.add(legsGroup);

  const trouserGeo = track(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.018, -0.095),
        new THREE.Vector2(0.029, -0.065),
        new THREE.Vector2(0.045, -0.02),
        new THREE.Vector2(0.048, 0.02),
        new THREE.Vector2(0.02, 0.036),
      ],
      10,
    ),
  );
  const toeSegGeo = track(new THREE.CapsuleGeometry(0.0074, 0.032, 4, 6));
  toeSegGeo.rotateX(Math.PI * 0.5);
  const clawGeo = track(createCurvedClawGeometry(0.036, 0.0066));

  const buildLeg = (side: 1 | -1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.064, 0.112, 0.014);
    const trouser = new THREE.Mesh(trouserGeo, matBreast);
    leg.add(trouser);

    for (const toeYaw of [-0.46, 0, 0.46]) {
      const toePivot = new THREE.Group();
      toePivot.position.set(0, -0.102, 0.01);
      toePivot.rotation.y = toeYaw;
      const toe = new THREE.Mesh(toeSegGeo, matTalon);
      toe.position.set(0, 0, 0.018);
      toePivot.add(toe);
      const claw = new THREE.Mesh(clawGeo, matBeak);
      claw.position.set(0, 0, 0.034);
      toePivot.add(claw);
      leg.add(toePivot);
    }

    const rearPivot = new THREE.Group();
    rearPivot.position.set(0, -0.102, -0.012);
    rearPivot.rotation.y = Math.PI;
    const rearToe = new THREE.Mesh(toeSegGeo, matTalon);
    rearToe.scale.set(0.9, 0.9, 0.78);
    rearToe.position.set(0, 0, 0.014);
    rearPivot.add(rearToe);
    const rearClaw = new THREE.Mesh(clawGeo, matBeak);
    rearClaw.scale.setScalar(0.88);
    rearClaw.position.set(0, 0, 0.028);
    rearPivot.add(rearClaw);
    leg.add(rearPivot);

    legsGroup.add(leg);
    return leg;
  };
  const legL = buildLeg(1);
  const legR = buildLeg(-1);

  // --- Pooled Swirling Black Fog Dissolve Burst ---
  const smokeGroup = new THREE.Group();
  smokeGroup.name = 'OwlBlackFogBurst';
  scene.add(smokeGroup);

  const smokeTex = track(makeBlackSmokeTexture());
  const wisps: SmokeWisp[] = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const mat = track(
      new THREE.SpriteMaterial({
        map: smokeTex,
        color: i % 3 === 0 ? 0x090b10 : 0x030406,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.userData.noShadow = true;
    smokeGroup.add(sprite);
    wisps.push({
      sprite,
      mat,
      vx: 0,
      vy: 0,
      vz: 0,
      swirlAngle: (i / SMOKE_COUNT) * Math.PI * 2,
      swirlSpeed: 1.6 + (i % 4) * 0.55,
      startScale: 0.28,
      endScale: 1.6,
      peakOpacity: 0.85,
      age: 0,
      life: 2.4,
      active: false,
    });
  }

  let burstActive = false;
  let lastEyeFocus = -1;

  const triggerBlackFogBurst = (x: number, y: number, z: number): void => {
    burstActive = true;
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      const ang = (i / wisps.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const isCore = i < 10;
      const spd = isCore ? 0.28 + Math.random() * 0.55 : 0.7 + Math.random() * 1.4;
      w.sprite.position.set(
        x + (Math.random() - 0.5) * 0.2,
        y + (Math.random() - 0.5) * 0.2,
        z + (Math.random() - 0.5) * 0.2,
      );
      w.vx = Math.cos(ang) * spd;
      w.vy = isCore ? 0.16 + Math.random() * 0.42 : -0.26 + Math.random() * 1.1;
      w.vz = Math.sin(ang) * spd;
      w.swirlAngle = ang;
      w.swirlSpeed = (i % 2 === 0 ? 1 : -1) * (1.2 + Math.random() * 1.8);
      w.startScale = isCore ? 0.36 : 0.22 + Math.random() * 0.16;
      w.endScale = isCore ? 1.8 + Math.random() * 0.65 : 1.25 + Math.random() * 0.85;
      w.peakOpacity = isCore ? 0.94 : 0.68 + Math.random() * 0.2;
      w.age = 0;
      w.life = isCore ? 2.2 + Math.random() * 1.0 : 1.6 + Math.random() * 1.2;
      w.active = true;
      w.sprite.scale.set(w.startScale, w.startScale, 1);
      w.mat.opacity = 0;
      w.sprite.visible = true;
    }
  };

  const resetBurst = (): void => {
    burstActive = false;
    for (let i = 0; i < wisps.length; i++) {
      wisps[i].active = false;
      wisps[i].mat.opacity = 0;
      wisps[i].sprite.visible = false;
    }
  };

  // Canonical +X wing pose — identical for both left and mirrored right wing!
  const applyWingPose = (
    rig: WingRig,
    spread: number,
    flapAngle: number,
    wristFold: number,
    wingTwist: number,
    puff: number,
  ) => {
    const foldYaw = -1.32 + puff * 0.38;
    const openYaw = 0.04;
    const foldRoll = -1.42 + puff * 0.42;
    const openRoll = flapAngle;
    const foldPitch = -0.34;
    const openPitch = 0.08 + wingTwist;

    const effSpread = Math.min(1, spread + puff * 0.25);

    rig.shoulder.position.set(
      0.118 + effSpread * 0.015 + puff * 0.012,
      0.362 + effSpread * 0.008,
      -0.012 + effSpread * 0.036,
    );
    rig.shoulder.rotation.set(
      foldPitch + (openPitch - foldPitch) * effSpread,
      foldYaw + (openYaw - foldYaw) * effSpread,
      foldRoll + (openRoll - foldRoll) * effSpread,
    );

    const elbowFoldRoll = -0.14;
    const elbowOpenRoll = -wristFold * 0.66 + 0.06;
    const elbowFoldYaw = 0.16;
    const elbowOpenYaw = -wristFold * 0.22;
    rig.elbow.rotation.set(
      wristFold * 0.16 * effSpread,
      elbowFoldYaw + (elbowOpenYaw - elbowFoldYaw) * effSpread,
      elbowFoldRoll + (elbowOpenRoll - elbowFoldRoll) * effSpread,
    );

    rig.hand.rotation.set(
      wingTwist * 0.52 * effSpread,
      0,
      -wristFold * 0.32 * effSpread,
    );

    for (let i = 0; i < rig.primaries.length; i++) {
      const p = rig.primaries[i];
      const fAng = p.userData.foldedAng as number;
      const sAng = p.userData.spreadAng as number;
      p.rotation.y = fAng + (sAng - fAng) * effSpread;
    }
  };

  const update = (state: OwlRenderState, dt: number): void => {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    root.visible = state.visible;
    if (state.visible) {
      root.position.set(state.x, state.y, state.z);
      root.rotation.set(0, state.yaw, 0);

      const dissolveScale = Math.max(0.01, 1 - state.vanishProgress * state.vanishProgress);
      const s = OWL_MODEL_SCALE * dissolveScale;
      root.scale.set(s, s, s);

      const puffScale = 1 + state.wingPuff * 0.07;
      const breathY = 1 + state.breath * 0.026;
      const breathXZ = (1 + state.breath * 0.016) * puffScale;
      torso.scale.set(0.96 * breathXZ, breathY, 0.89 * breathXZ);

      bodyPivot.position.set(0, state.legTuck * 0.08 + state.breath * 0.005 + state.headBobY * 0.4, 0);
      bodyPivot.rotation.set(state.pitch, 0, state.roll);

      headPivot.position.set(state.headBobX, 0.442 + state.headBobY, 0.01);
      headPivot.rotation.set(state.headPitch, state.headYawOffset, state.headRoll);

      // Symmetrical ear tufts perk tall when alert/startled, flatten sleekly in flight
      const tuftRx = -0.16 + (1 - state.tuftAlert) * -0.6;
      const tuftRz = 0.24 + (1 - state.tuftAlert) * 0.26;
      for (let i = 0; i < tuftPivots.length; i++) {
        tuftPivots[i].rotation.set(tuftRx, -0.12 - (1 - state.tuftAlert) * 0.14, tuftRz);
      }

      applyWingPose(
        wingL,
        state.wingSpread,
        state.wingFlapAngle,
        state.wingWristFold,
        state.wingTwist,
        state.wingPuff,
      );
      applyWingPose(
        wingR,
        state.wingSpread,
        state.wingFlapAngle,
        state.wingWristFold,
        state.wingTwist,
        state.wingPuff,
      );

      tailPivot.rotation.x = state.tailPitch;
      const spreadMax = 0.08 + state.tailFan * 0.64;
      for (let i = 0; i < tailFeathers.length; i++) {
        const norm = (i - 4) / 4;
        tailFeathers[i].rotation.y = norm * spreadMax;
      }

      const legPitch = state.legTuck * 1.15;
      legL.rotation.x = legPitch;
      legR.rotation.x = legPitch;
      legL.position.y = 0.112 + state.legTuck * 0.036;
      legR.position.y = 0.112 + state.legTuck * 0.036;

      const uLid = -Math.PI * 0.44 + state.blink * (Math.PI * 0.54);
      const lLid = 0.25 - state.blink * 0.34;
      for (let i = 0; i < upperLids.length; i++) {
        upperLids[i].rotation.x = uLid;
        lowerLids[i].rotation.x = lLid;
      }

      if (Math.abs(state.eyeFocus - lastEyeFocus) > 0.01) {
        lastEyeFocus = state.eyeFocus;
        eyeColorTmp.copy(eyeAmber).lerp(eyeWarm, state.eyeFocus * 0.38);
        matEye.emissive.copy(eyeColorTmp);
        matEye.emissiveIntensity = 0.24 + state.eyeFocus * 0.68;
      }
    }

    if (burstActive && safeDt > 0) {
      let anyAlive = false;
      const drag = Math.exp(-safeDt * 1.85);
      for (let i = 0; i < wisps.length; i++) {
        const w = wisps[i];
        if (!w.active) continue;
        w.age += safeDt;
        if (w.age >= w.life) {
          w.active = false;
          w.mat.opacity = 0;
          w.sprite.visible = false;
          continue;
        }
        anyAlive = true;
        const t = w.age / w.life;
        w.swirlAngle += w.swirlSpeed * safeDt;
        w.vx = w.vx * drag + Math.cos(w.swirlAngle) * 0.32 * safeDt;
        w.vz = w.vz * drag + Math.sin(w.swirlAngle) * 0.32 * safeDt;
        w.vy = w.vy * drag + 0.1 * safeDt;

        w.sprite.position.x += w.vx * safeDt;
        w.sprite.position.y += w.vy * safeDt;
        w.sprite.position.z += w.vz * safeDt;

        const scale = w.startScale + (w.endScale - w.startScale) * (1 - Math.pow(1 - t, 2.2));
        w.sprite.scale.set(scale, scale, 1);

        const fadeIn = Math.min(1, t / 0.1);
        const fadeOut = Math.pow(1 - t, 1.35);
        w.mat.opacity = w.peakOpacity * fadeIn * fadeOut;
      }
      if (!anyAlive) burstActive = false;
    }
  };

  const setCulled = (culled: boolean): void => {
    root.visible = !culled;
  };

  const dispose = (): void => {
    for (let i = 0; i < disposables.length; i++) {
      disposables[i].dispose();
    }
    root.removeFromParent();
    smokeGroup.removeFromParent();
  };

  return {
    root,
    wingLeftRoot: wingL.mirrorRoot,
    wingRightRoot: wingR.mirrorRoot,
    update,
    triggerBlackFogBurst,
    resetBurst,
    setCulled,
    dispose,
  };
}
