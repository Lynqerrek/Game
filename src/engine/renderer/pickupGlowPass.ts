import * as THREE from 'three';
import { PickupItem } from '../types';

interface CachedPickupVisuals {
  bodyMeshes: THREE.Mesh[];
  sprite: THREE.Sprite | null;
  proxies: Array<{ source: THREE.Mesh; proxy: THREE.Mesh; mat: THREE.MeshBasicMaterial }>;
  localCenter: THREE.Vector3;
  localHalf: THREE.Vector3;
  localRadius: number;
  phaseOffset: number;
}

const MAX_RT_W = 480;
const MAX_RT_H = 270;
const BLUR_SPREAD = 0.85;
const FADE_START_DIST = 1.6;
const FADE_END_DIST = 4.6;

function computeDistanceFade(dist: number): number {
  if (dist <= FADE_START_DIST) return 1;
  if (dist >= FADE_END_DIST) return 0;
  const t = (dist - FADE_START_DIST) / (FADE_END_DIST - FADE_START_DIST);
  const s = 1 - t * t * (3 - 2 * t);
  return s * s;
}

const STAR_ANCHORS: ReadonlyArray<{
  freq: number;
  phase: number;
  sizeMul: number;
  intensityMul: number;
}> = [
  { freq: 1.45, phase: 0.2, sizeMul: 1.0, intensityMul: 1.0 },
  { freq: 1.12, phase: 2.35, sizeMul: 0.82, intensityMul: 0.85 },
  { freq: 1.78, phase: 4.5, sizeMul: 0.72, intensityMul: 0.78 },
];

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uDir;
varying vec2 vUv;

void main() {
  float sum = 0.0;
  sum += texture2D(uTex, vUv).r * 0.196482;
  vec2 o1 = uDir * 1.411765;
  vec2 o2 = uDir * 3.294118;
  vec2 o3 = uDir * 5.176471;
  sum += texture2D(uTex, vUv + o1).r * 0.244956;
  sum += texture2D(uTex, vUv - o1).r * 0.244956;
  sum += texture2D(uTex, vUv + o2).r * 0.097254;
  sum += texture2D(uTex, vUv - o2).r * 0.097254;
  sum += texture2D(uTex, vUv + o3).r * 0.029549;
  sum += texture2D(uTex, vUv - o3).r * 0.029549;
  gl_FragColor = vec4(sum, sum, sum, 1.0);
}
`;

const LINEAR_DEPTH_GLSL = /* glsl */ `
${THREE.ShaderChunk.packing}
uniform sampler2D uSceneDepthTex;
uniform float uCameraNear;
uniform float uCameraFar;

float sampleSceneDist(vec2 uv) {
  float d = texture2D(uSceneDepthTex, uv).x;
  if (d >= 0.99999) return 1000.0;
  return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
}
`;

// Direct sRGB-space additive composite (no linearToOutputTexel inflation).
// Stencil NotEqual keeps the item's own pixels 100% untouched; scene depth gating prevents halo bleed through walls/doors/furniture.
const COMPOSITE_FRAG = /* glsl */ `
${LINEAR_DEPTH_GLSL}
uniform sampler2D uGlowTex;
uniform sampler2D uMaskTex;
uniform float uMaxOpacity;
uniform float uItemFrontDist;
varying vec2 vUv;

void main() {
  float blurVal = texture2D(uGlowTex, vUv).r;
  float rawMask = texture2D(uMaskTex, vUv).r;

  // Exclude interior mask pixels (stencil also protects exact full-res pixels)
  float halo = max(0.0, blurVal - rawMask * 0.22);
  if (halo < 0.004) discard;

  // Occlude halo wherever a solid wall, door, locker, cabinet, or leg sits closer than the item
  float pxDist = sampleSceneDist(vUv);
  float depthVis = smoothstep(uItemFrontDist - 0.08, uItemFrontDist - 0.015, pxDist);
  if (depthVis < 0.01) discard;

  // Balanced classic curve: clearly readable without blinding glare
  float rim = smoothstep(0.06, 0.44, blurVal);
  float soft = pow(clamp(blurVal * 2.0, 0.0, 1.0), 1.15);

  vec3 colInner = vec3(1.0, 0.95, 0.80);
  vec3 colOuter = vec3(0.94, 0.81, 0.50);
  vec3 color = mix(colOuter, colInner, rim);

  float strength = (soft * 0.44 + rim * 0.22) * uMaxOpacity * depthVis;
  gl_FragColor = vec4(color, clamp(strength, 0.0, 0.56));
}
`;

const STAR_VERT = /* glsl */ `
uniform vec2 uCenterNdc;
uniform vec2 uHalfSizeNdc;
varying vec2 vLocal;
varying vec2 vScreenUv;

void main() {
  vLocal = uv * 2.0 - 1.0;
  vec2 pos = uCenterNdc + vLocal * uHalfSizeNdc;
  vScreenUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// Crisp twinkling 4-point star glint, strictly depth-gated at both the corner anchor AND every ray pixel
const STAR_FRAG = /* glsl */ `
${LINEAR_DEPTH_GLSL}
uniform sampler2D uMaskTex;
uniform vec2 uAnchorUv;
uniform vec2 uTexel;
uniform float uTwinkle;
uniform float uAngle;
uniform float uStarDist;
varying vec2 vLocal;
varying vec2 vScreenUv;

void main() {
  // 1) If the star's corner itself is behind any wall, door, locker, cabinet, or prop -> kill the whole star
  float anchorDist = sampleSceneDist(uAnchorUv);
  if (anchorDist < uStarDist - 0.03) discard;

  // 2) Confirm the tight neighborhood of the anchor actually belongs to the visible item mask
  vec2 o = uTexel * 1.25;
  float m = texture2D(uMaskTex, uAnchorUv).r;
  m = max(m, texture2D(uMaskTex, uAnchorUv + vec2(o.x, 0.0)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv - vec2(o.x, 0.0)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv + vec2(0.0, o.y)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv - vec2(0.0, o.y)).r);
  float maskVis = smoothstep(0.01, 0.14, m);
  if (maskVis < 0.01) discard;

  // 3) Clip individual star rays cleanly against closer walls/pillars/furniture edges
  float pxDist = sampleSceneDist(vScreenUv);
  float pxVis = smoothstep(uStarDist - 0.075, uStarDist - 0.015, pxDist);
  if (pxVis < 0.01) discard;

  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 p = vec2(vLocal.x * c - vLocal.y * s, vLocal.x * s + vLocal.y * c);

  // Tapered main 4-point rays (classic crisp sparkle silhouette)
  float rayH = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 3.2);
  float rayV = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.2);
  float mainCross = (rayH + rayV) * 0.92;

  // Delicate smaller diagonal secondary rays
  vec2 d = vec2(p.x + p.y, p.y - p.x) * 0.70710678;
  float diagA = exp(-abs(d.y) * 26.0) * exp(-abs(d.x) * 6.5);
  float diagB = exp(-abs(d.x) * 26.0) * exp(-abs(d.y) * 6.5);
  float diagCross = (diagA + diagB) * 0.34;

  // Soft glowing core orb
  float r = length(p);
  float core = exp(-r * r * 30.0) * 1.15;
  float softHalo = exp(-r * r * 5.2) * 0.32;

  float edgeMask = smoothstep(1.0, 0.62, max(abs(vLocal.x), abs(vLocal.y)));

  float intensity = (core + mainCross + diagCross + softHalo) * uTwinkle * maskVis * pxVis * edgeMask;
  if (intensity < 0.005) discard;

  vec3 col = mix(vec3(1.0, 0.90, 0.62), vec3(1.0, 0.99, 0.94), clamp(core + mainCross * 0.65, 0.0, 1.0));
  gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.95));
}
`;

export interface PickupGlowPassHandle {
  hideProxySprites: (pickups: PickupItem[]) => void;
  restoreProxySprites: () => void;
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    pickups: PickupItem[],
    sceneDynamic?: boolean,
    precomputedFrustum?: THREE.Frustum,
  ) => void;
  dispose: () => void;
}

export function createPickupGlowPass(): PickupGlowPassHandle {
  const quadGeom = new THREE.PlaneGeometry(2, 2);
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const maskScene = new THREE.Scene();

  const depthOnlyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthTest: true,
    depthWrite: true,
    fog: false,
    toneMapped: false,
  });

  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: null },
      uDir: { value: new THREE.Vector2(1 / 320, 0) },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: BLUR_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });

  const compositeMat = new THREE.ShaderMaterial({
    uniforms: {
      uGlowTex: { value: null },
      uMaskTex: { value: null },
      uSceneDepthTex: { value: null },
      uCameraNear: { value: 0.08 },
      uCameraFar: { value: 120 },
      uMaxOpacity: { value: 1 },
      uItemFrontDist: { value: 10 },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: COMPOSITE_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    stencilWrite: true,
    stencilWriteMask: 0x00,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilFuncMask: 0xff,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp,
  });

  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uMaskTex: { value: null },
      uSceneDepthTex: { value: null },
      uCameraNear: { value: 0.08 },
      uCameraFar: { value: 120 },
      uAnchorUv: { value: new THREE.Vector2(0.5, 0.5) },
      uTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
      uCenterNdc: { value: new THREE.Vector2(0, 0) },
      uHalfSizeNdc: { value: new THREE.Vector2(0.04, 0.06) },
      uTwinkle: { value: 0 },
      uAngle: { value: 0 },
      uStarDist: { value: 10 },
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    stencilWrite: true,
    stencilWriteMask: 0x00,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilFuncMask: 0xff,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp,
  });

  const quadMesh = new THREE.Mesh(quadGeom, blurMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  let maskRT: THREE.WebGLRenderTarget | null = null;
  let blurRT: THREE.WebGLRenderTarget | null = null;
  let compositeTarget: THREE.WebGLRenderTarget | null = null;
  let sceneDepthTex: THREE.DepthTexture | null = null;
  let rtW = 0;
  let rtH = 0;

  const startTimeMs = performance.now();
  const sizeScratch = new THREE.Vector2();
  const worldPosScratch = new THREE.Vector3();
  const viewPosScratch = new THREE.Vector3();
  const prevClearColor = new THREE.Color();
  const projScreenMat = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const sphereScratch = new THREE.Sphere();
  const cache = new WeakMap<PickupItem, CachedPickupVisuals>();
  const hiddenSprites: THREE.Sprite[] = [];
  const hiddenOccluders: THREE.Object3D[] = [];
  const activeProxies: THREE.Mesh[] = [];
  const projCorner = new THREE.Vector3();
  const boxScratch = new THREE.Box3();
  const cornerScratch = new THREE.Vector3();
  const invParentMat = new THREE.Matrix4();
  const meshToParentMat = new THREE.Matrix4();

  // Cached scene non-occluders (invisible hitboxes & sprites) to avoid full scene.traverse() every frame
  let cachedSceneRef: THREE.Scene | null = null;
  let cachedSceneChildCount = -1;
  let cachedPickupsCount = -1;
  const cachedNonOccluders: THREE.Object3D[] = [];

  // Mask/blur cache so standing still looking at a glowing pickup skips Passes 1–4 completely
  let cacheValid = false;
  let lastMinFrontDist = 1000.0;
  let lastCamNear = 0;
  let lastCamFar = 0;
  let lastRtW = 0;
  let lastRtH = 0;
  const lastCamMatrix = new Float32Array(16);
  const lastProjMatrix = new Float32Array(16);
  const curSigBuf: number[] = [];
  const lastSigBuf: number[] = [];
  let lastSigLen = -1;

  interface AnchorPt {
    x: number;
    y: number;
    dist: number;
    score: number;
  }
  interface VisibleGlowItem {
    visuals: CachedPickupVisuals;
    op: number;
    distFade: number;
    minNdcX: number;
    maxNdcX: number;
    minNdcY: number;
    maxNdcY: number;
    anyInClip: boolean;
    anchors: [AnchorPt, AnchorPt, AnchorPt];
  }
  const visiblePool: VisibleGlowItem[] = [];
  const visibleItems: VisibleGlowItem[] = [];
  const acquireVisibleRecord = (idx: number): VisibleGlowItem => {
    let rec = visiblePool[idx];
    if (!rec) {
      rec = {
        visuals: null as unknown as CachedPickupVisuals,
        op: 0,
        distFade: 0,
        minNdcX: 0,
        maxNdcX: 0,
        minNdcY: 0,
        maxNdcY: 0,
        anyInClip: false,
        anchors: [
          { x: 0, y: 0, dist: 10, score: -Infinity },
          { x: 0, y: 0, dist: 10, score: -Infinity },
          { x: 0, y: 0, dist: 10, score: -Infinity },
        ],
      };
      visiblePool[idx] = rec;
    }
    return rec;
  };
  let pickupSeed = 0;

  const ensureTargets = (w: number, h: number) => {
    const targetW = Math.max(128, Math.min(MAX_RT_W, Math.round(w * 0.5)));
    const targetH = Math.max(72, Math.min(MAX_RT_H, Math.round(h * 0.5)));
    if (
      maskRT &&
      blurRT &&
      compositeTarget &&
      sceneDepthTex &&
      targetW === rtW &&
      targetH === rtH
    ) {
      return;
    }

    maskRT?.dispose();
    blurRT?.dispose();
    compositeTarget?.dispose();
    sceneDepthTex?.dispose();
    rtW = targetW;
    rtH = targetH;
    cacheValid = false;

    sceneDepthTex = new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType);
    sceneDepthTex.minFilter = THREE.NearestFilter;
    sceneDepthTex.magFilter = THREE.NearestFilter;
    sceneDepthTex.generateMipmaps = false;

    maskRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      depthTexture: sceneDepthTex,
      stencilBuffer: false,
    });
    blurRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    compositeTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
  };

  const getVisuals = (item: PickupItem): CachedPickupVisuals => {
    let entry = cache.get(item);
    if (entry) return entry;

    item.mesh.updateMatrixWorld(true);
    invParentMat.copy(item.mesh.matrixWorld).invert();
    boxScratch.makeEmpty();

    const bodyMeshes: THREE.Mesh[] = [];
    let sprite: THREE.Sprite | null = null;
    item.mesh.traverse((child) => {
      if (child instanceof THREE.Mesh && child !== item.hitMesh) {
        bodyMeshes.push(child);
        const geom = child.geometry as THREE.BufferGeometry | undefined;
        if (geom) {
          if (!geom.boundingBox) geom.computeBoundingBox();
          const bb = geom.boundingBox;
          if (bb) {
            child.updateMatrixWorld(true);
            meshToParentMat.multiplyMatrices(invParentMat, child.matrixWorld);
            for (let xi = 0; xi <= 1; xi++) {
              for (let yi = 0; yi <= 1; yi++) {
                for (let zi = 0; zi <= 1; zi++) {
                  cornerScratch
                    .set(
                      xi ? bb.max.x : bb.min.x,
                      yi ? bb.max.y : bb.min.y,
                      zi ? bb.max.z : bb.min.z,
                    )
                    .applyMatrix4(meshToParentMat);
                  boxScratch.expandByPoint(cornerScratch);
                }
              }
            }
          }
        }
      } else if (child instanceof THREE.Sprite && child.userData.isGlimmer) {
        sprite = child;
      }
    });

    const localCenter = new THREE.Vector3(0, 0, 0);
    const localHalf = new THREE.Vector3(
      item.halfWidth ?? 0.11,
      item.halfHeight ?? 0.04,
      item.halfDepth ?? 0.055,
    );
    if (!boxScratch.isEmpty()) {
      boxScratch.getCenter(localCenter);
      boxScratch.getSize(localHalf).multiplyScalar(0.5);
    }
    const localRadius = localHalf.length();

    // depthWrite: false preserves pure occluder scene depth in sceneDepthTex for Pass 5 & Pass 6!
    const proxies = bodyMeshes.map((source) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        depthTest: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      });
      const proxy = new THREE.Mesh(source.geometry, mat);
      proxy.matrixAutoUpdate = false;
      proxy.frustumCulled = false;
      proxy.visible = false;
      maskScene.add(proxy);
      return { source, proxy, mat };
    });

    const phaseOffset = pickupSeed * 1.93;
    pickupSeed++;
    entry = { bodyMeshes, sprite, proxies, localCenter, localHalf, localRadius, phaseOffset };
    cache.set(item, entry);
    return entry;
  };

  const refreshNonOccluders = (scene: THREE.Scene, pickupCount: number) => {
    if (
      cachedSceneRef === scene &&
      cachedSceneChildCount === scene.children.length &&
      cachedPickupsCount === pickupCount
    ) {
      return;
    }
    cachedSceneRef = scene;
    cachedSceneChildCount = scene.children.length;
    cachedPickupsCount = pickupCount;
    cachedNonOccluders.length = 0;
    cacheValid = false;

    scene.traverse((obj) => {
      if (obj instanceof THREE.Sprite) {
        cachedNonOccluders.push(obj);
        return;
      }
      if (obj instanceof THREE.Mesh) {
        if (obj.userData?.noGlowOcclude) {
          cachedNonOccluders.push(obj);
          return;
        }
        const mat = obj.material;
        const isNonOccluderMat = (m: THREE.Material | undefined) =>
          !m || m.visible === false || m.transparent === true || m.depthWrite === false;
        const skipMesh = Array.isArray(mat)
          ? mat.length > 0 && mat.every(isNonOccluderMat)
          : isNonOccluderMat(mat);
        if (skipMesh) {
          cachedNonOccluders.push(obj);
        }
      }
    });
  };

  const matricesEqual = (a: Float32Array | number[], b: Float32Array): boolean => {
    for (let i = 0; i < 16; i++) {
      if (Math.abs(a[i] - b[i]) > 1e-5) return false;
    }
    return true;
  };

  const hideProxySprites = (pickups: PickupItem[]) => {
    hiddenSprites.length = 0;
    for (let i = 0; i < pickups.length; i++) {
      const visuals = getVisuals(pickups[i]);
      if (visuals.sprite && visuals.sprite.visible) {
        visuals.sprite.visible = false;
        hiddenSprites.push(visuals.sprite);
      }
    }
  };

  const restoreProxySprites = () => {
    for (let i = 0; i < hiddenSprites.length; i++) {
      hiddenSprites[i].visible = true;
    }
    hiddenSprites.length = 0;
  };

  const renderStarGlints = (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    items: VisibleGlowItem[],
    viewW: number,
    viewH: number,
  ) => {
    if (!maskRT || !sceneDepthTex || items.length === 0) return;
    const elapsed = (performance.now() - startTimeMs) * 0.001;
    const aspectScaleX = 2.0 / Math.max(1, viewW);
    const aspectScaleY = 2.0 / Math.max(1, viewH);

    quadMesh.material = starMat;
    starMat.uniforms.uMaskTex.value = maskRT.texture;
    starMat.uniforms.uSceneDepthTex.value = sceneDepthTex;
    starMat.uniforms.uCameraNear.value = camera.near;
    starMat.uniforms.uCameraFar.value = camera.far;
    starMat.uniforms.uTexel.value.set(1.0 / rtW, 1.0 / rtH);

    for (let i = 0; i < items.length; i++) {
      const rec = items[i];
      if (!rec.anyInClip) continue;

      const spanPx = Math.max(
        (rec.maxNdcX - rec.minNdcX) * viewW * 0.5,
        (rec.maxNdcY - rec.minNdcY) * viewH * 0.5,
      );
      const basePx = Math.max(9, Math.min(24, spanPx * 0.26));
      const targetBoost = Math.min(1.18, 0.62 + rec.op * 0.58);
      const starDistFade = rec.distFade * rec.distFade;
      const phaseOffset = rec.visuals.phaseOffset;

      for (let s = 0; s < STAR_ANCHORS.length; s++) {
        const cfg = STAR_ANCHORS[s];
        const pt = rec.anchors[s];
        const wave = 0.5 + 0.5 * Math.sin(elapsed * cfg.freq + cfg.phase + phaseOffset);
        const w2 = wave * wave;
        const twinkle = (0.06 + w2 * w2 * w2 * 0.94) * cfg.intensityMul * targetBoost * starDistFade;
        if (twinkle < 0.025) continue;

        const rPx = basePx * cfg.sizeMul * (0.68 + wave * 0.36);
        const halfX = rPx * aspectScaleX;
        const halfY = rPx * aspectScaleY;
        if (pt.x + halfX < -1.0 || pt.x - halfX > 1.0 || pt.y + halfY < -1.0 || pt.y - halfY > 1.0) {
          continue;
        }

        starMat.uniforms.uCenterNdc.value.set(pt.x, pt.y);
        starMat.uniforms.uAnchorUv.value.set(pt.x * 0.5 + 0.5, pt.y * 0.5 + 0.5);
        starMat.uniforms.uHalfSizeNdc.value.set(halfX, halfY);
        starMat.uniforms.uTwinkle.value = twinkle;
        starMat.uniforms.uAngle.value = Math.sin(elapsed * 0.45 + cfg.phase) * 0.14;
        starMat.uniforms.uStarDist.value = pt.dist;
        renderer.render(quadScene, quadCam);
      }
    }
  };

  const render = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    pickups: PickupItem[],
    sceneDynamic = false,
    precomputedFrustum?: THREE.Frustum,
  ) => {
    if (pickups.length === 0) return;

    // Reuse caller frustum when available, otherwise build once for O(1) per-pickup culling
    let activeFrustum: THREE.Frustum;
    if (precomputedFrustum) {
      activeFrustum = precomputedFrustum;
    } else {
      projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreenMat);
      activeFrustum = frustum;
    }

    visibleItems.length = 0;
    activeProxies.length = 0;
    curSigBuf.length = 0;
    let minFrontDist = Infinity;
    let unionMinNdcX = Infinity;
    let unionMaxNdcX = -Infinity;
    let unionMinNdcY = Infinity;
    let unionMaxNdcY = -Infinity;
    let unionAnyInClip = false;
    let anyCornerClipped = false;
    const maxFadeDistSq = FADE_END_DIST * FADE_END_DIST;

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld) continue;
      const visuals = getVisuals(item);
      const spriteMat = visuals.sprite?.material as THREE.SpriteMaterial | undefined;
      const op = spriteMat ? spriteMat.opacity : 0.5;
      if (op <= 0.01) continue;

      item.mesh.updateMatrixWorld();
      worldPosScratch.copy(visuals.localCenter).applyMatrix4(item.mesh.matrixWorld);
      const distSq = camera.position.distanceToSquared(worldPosScratch);
      if (distSq >= maxFadeDistSq) continue;

      // Frustum cull with generous halo padding so offscreen items skip all 6 passes completely
      sphereScratch.center.copy(worldPosScratch);
      sphereScratch.radius = visuals.localRadius + 0.35;
      if (!activeFrustum.intersectsSphere(sphereScratch)) continue;

      const distFade = computeDistanceFade(Math.sqrt(distSq));
      if (distFade <= 0.005) continue;

      const rec = acquireVisibleRecord(visibleItems.length);
      rec.visuals = visuals;
      rec.op = op;
      rec.distFade = distFade;
      const anchors = rec.anchors;
      anchors[0].score = -Infinity;
      anchors[1].score = -Infinity;
      anchors[2].score = -Infinity;
      let minNdcX = Infinity;
      let maxNdcX = -Infinity;
      let minNdcY = Infinity;
      let maxNdcY = -Infinity;
      let anyInClip = false;

      // Project all 8 corners ONCE per visible pickup, feeding both Pass 5 front-depth and Pass 6 star anchors
      const { localCenter, localHalf } = visuals;
      for (let xi = 0; xi <= 1; xi++) {
        const lx = localCenter.x + (xi ? localHalf.x : -localHalf.x);
        for (let yi = 0; yi <= 1; yi++) {
          const ly = localCenter.y + (yi ? localHalf.y : -localHalf.y);
          for (let zi = 0; zi <= 1; zi++) {
            const lz = localCenter.z + (zi ? localHalf.z : -localHalf.z);
            cornerScratch.set(lx, ly, lz).applyMatrix4(item.mesh.matrixWorld);
            viewPosScratch.copy(cornerScratch).applyMatrix4(camera.matrixWorldInverse);
            const d = Math.max(camera.near, -viewPosScratch.z);
            if (d < minFrontDist) minFrontDist = d;

            projCorner.copy(cornerScratch).project(camera);
            if (projCorner.z < -1 || projCorner.z > 1) {
              anyCornerClipped = true;
              continue;
            }
            anyInClip = true;
            const nx = projCorner.x;
            const ny = projCorner.y;
            if (nx < minNdcX) minNdcX = nx;
            if (nx > maxNdcX) maxNdcX = nx;
            if (ny < minNdcY) minNdcY = ny;
            if (ny > maxNdcY) maxNdcY = ny;

            const s0 = nx * 0.72 + ny * 0.72;
            const s1 = -nx * 0.85 + ny * 0.52;
            const s2 = nx * 0.45 - ny * 0.82;
            if (s0 > anchors[0].score) {
              anchors[0].score = s0;
              anchors[0].x = nx;
              anchors[0].y = ny;
              anchors[0].dist = d;
            }
            if (s1 > anchors[1].score) {
              anchors[1].score = s1;
              anchors[1].x = nx;
              anchors[1].y = ny;
              anchors[1].dist = d;
            }
            if (s2 > anchors[2].score) {
              anchors[2].score = s2;
              anchors[2].x = nx;
              anchors[2].y = ny;
              anchors[2].dist = d;
            }
          }
        }
      }

      rec.minNdcX = minNdcX;
      rec.maxNdcX = maxNdcX;
      rec.minNdcY = minNdcY;
      rec.maxNdcY = maxNdcY;
      rec.anyInClip = anyInClip;
      if (anyInClip) {
        unionAnyInClip = true;
        if (minNdcX < unionMinNdcX) unionMinNdcX = minNdcX;
        if (maxNdcX > unionMaxNdcX) unionMaxNdcX = maxNdcX;
        if (minNdcY < unionMinNdcY) unionMinNdcY = minNdcY;
        if (maxNdcY > unionMaxNdcY) unionMaxNdcY = maxNdcY;
      }
      visibleItems.push(rec);

      const fadedOp = op * distFade;
      const m = item.mesh.matrixWorld.elements;
      curSigBuf.push(i, Math.round(fadedOp * 50), m[12], m[13], m[14], m[0], m[5], m[10]);

      for (let p = 0; p < visuals.proxies.length; p++) {
        const pr = visuals.proxies[p];
        pr.source.updateMatrixWorld();
        pr.proxy.matrix.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorld.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorldNeedsUpdate = false;
        pr.proxy.visible = true;
        pr.mat.color.setRGB(fadedOp, fadedOp, fadedOp);
        activeProxies.push(pr.proxy);
      }
    }

    if (visibleItems.length === 0) return;

    renderer.getSize(sizeScratch);
    ensureTargets(sizeScratch.x, sizeScratch.y);
    if (!maskRT || !blurRT || !compositeTarget || !sceneDepthTex) return;

    refreshNonOccluders(scene, pickups.length);

    let sigMatches = curSigBuf.length === lastSigLen;
    if (sigMatches) {
      for (let i = 0; i < curSigBuf.length; i++) {
        if (Math.abs(curSigBuf[i] - lastSigBuf[i]) > 1e-4) {
          sigMatches = false;
          break;
        }
      }
    }

    const canReuseMask =
      cacheValid &&
      !sceneDynamic &&
      rtW === lastRtW &&
      rtH === lastRtH &&
      camera.near === lastCamNear &&
      camera.far === lastCamFar &&
      sigMatches &&
      matricesEqual(camera.matrixWorldInverse.elements, lastCamMatrix) &&
      matricesEqual(camera.projectionMatrix.elements, lastProjMatrix);

    const prevTarget = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevScissorTest = renderer.getScissorTest();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Compute tight scissor rect around all visible pickups (generously padded for blur + star rays)
    const viewW = Math.max(1, sizeScratch.x);
    const viewH = Math.max(1, sizeScratch.y);
    let useScissor = false;
    let rtSx = 0;
    let rtSy = 0;
    let rtSw = rtW;
    let rtSh = rtH;
    let mainSx = 0;
    let mainSy = 0;
    let mainSw = viewW;
    let mainSh = viewH;
    if (
      unionAnyInClip &&
      !anyCornerClipped &&
      Number.isFinite(unionMinNdcX) &&
      Number.isFinite(unionMaxNdcX)
    ) {
      const rtPad = 24;
      const x0 = Math.max(0, Math.floor((unionMinNdcX * 0.5 + 0.5) * rtW) - rtPad);
      const x1 = Math.min(rtW, Math.ceil((unionMaxNdcX * 0.5 + 0.5) * rtW) + rtPad);
      const y0 = Math.max(0, Math.floor((unionMinNdcY * 0.5 + 0.5) * rtH) - rtPad);
      const y1 = Math.min(rtH, Math.ceil((unionMaxNdcY * 0.5 + 0.5) * rtH) + rtPad);
      if (x1 > x0 && y1 > y0) {
        useScissor = true;
        rtSx = x0;
        rtSy = y0;
        rtSw = x1 - x0;
        rtSh = y1 - y0;
        const mPad = 48;
        const mx0 = Math.max(0, Math.floor((unionMinNdcX * 0.5 + 0.5) * viewW) - mPad);
        const mx1 = Math.min(viewW, Math.ceil((unionMaxNdcX * 0.5 + 0.5) * viewW) + mPad);
        const my0 = Math.max(0, Math.floor((unionMinNdcY * 0.5 + 0.5) * viewH) - mPad);
        const my1 = Math.min(viewH, Math.ceil((unionMaxNdcY * 0.5 + 0.5) * viewH) + mPad);
        mainSx = mx0;
        mainSy = my0;
        mainSw = Math.max(1, mx1 - mx0);
        mainSh = Math.max(1, my1 - my0);
      }
    }

    try {
      if (!canReuseMask) {
        hiddenOccluders.length = 0;
        // Hide cached invisible hitboxes & sprites without traversing the entire scene graph
        for (let i = 0; i < cachedNonOccluders.length; i++) {
          const obj = cachedNonOccluders[i];
          if (obj.visible) {
            obj.visible = false;
            hiddenOccluders.push(obj);
          }
        }
        for (let i = 0; i < pickups.length; i++) {
          if (pickups[i].isHeld) continue;
          const visuals = getVisuals(pickups[i]);
          for (let b = 0; b < visuals.bodyMeshes.length; b++) {
            const bm = visuals.bodyMeshes[b];
            if (bm.visible) {
              bm.visible = false;
              hiddenOccluders.push(bm);
            }
          }
        }

        // Clear full maskRT with scissor off so stale border pixels never leak into blur taps
        renderer.shadowMap.autoUpdate = false;
        renderer.setScissorTest(false);
        renderer.setRenderTarget(maskRT);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);

        if (useScissor) {
          renderer.setScissor(rtSx, rtSy, rtSw, rtSh);
          renderer.setScissorTest(true);
        }

        // Pass 1: Pure occluder depth into maskRT.depthTexture (scissored to visible pickup halo rect)
        scene.overrideMaterial = depthOnlyMat;
        renderer.render(scene, camera);
        scene.overrideMaterial = null;

        // Pass 2: Visible pickup silhouettes (depthTest=true against occluders, depthWrite=false preserves pure occluder depth)
        renderer.render(maskScene, camera);

        // Pass 3: Horizontal blur maskRT -> blurRT
        quadMesh.material = blurMat;
        blurMat.uniforms.uTex.value = maskRT.texture;
        blurMat.uniforms.uDir.value.set(BLUR_SPREAD / rtW, 0);
        renderer.setRenderTarget(blurRT);
        renderer.setScissorTest(false);
        renderer.clear(true, false, false);
        if (useScissor) {
          renderer.setScissor(rtSx, rtSy, rtSw, rtSh);
          renderer.setScissorTest(true);
        }
        renderer.render(quadScene, quadCam);

        // Pass 4: Vertical blur blurRT -> compositeTarget
        blurMat.uniforms.uTex.value = blurRT.texture;
        blurMat.uniforms.uDir.value.set(0, BLUR_SPREAD / rtH);
        renderer.setRenderTarget(compositeTarget);
        renderer.setScissorTest(false);
        renderer.clear(true, false, false);
        if (useScissor) {
          renderer.setScissor(rtSx, rtSy, rtSw, rtSh);
          renderer.setScissorTest(true);
        }
        renderer.render(quadScene, quadCam);

        lastMinFrontDist = Number.isFinite(minFrontDist) ? minFrontDist : 1000.0;
        lastCamNear = camera.near;
        lastCamFar = camera.far;
        lastRtW = rtW;
        lastRtH = rtH;
        lastSigLen = curSigBuf.length;
        lastSigBuf.length = lastSigLen;
        for (let i = 0; i < lastSigLen; i++) {
          lastSigBuf[i] = curSigBuf[i];
        }
        lastCamMatrix.set(camera.matrixWorldInverse.elements);
        lastProjMatrix.set(camera.projectionMatrix.elements);
        cacheValid = !sceneDynamic;
      }

      // Pass 5: Composite soft halo onto main screen strictly outside stencil=1 AND behind closer occluders
      renderer.setRenderTarget(prevTarget);
      if (useScissor) {
        renderer.setScissor(mainSx, mainSy, mainSw, mainSh);
        renderer.setScissorTest(true);
      } else {
        renderer.setScissorTest(false);
      }
      quadMesh.material = compositeMat;
      compositeMat.uniforms.uGlowTex.value = compositeTarget.texture;
      compositeMat.uniforms.uMaskTex.value = maskRT.texture;
      compositeMat.uniforms.uSceneDepthTex.value = sceneDepthTex;
      compositeMat.uniforms.uCameraNear.value = camera.near;
      compositeMat.uniforms.uCameraFar.value = camera.far;
      compositeMat.uniforms.uMaxOpacity.value = 1.0;
      compositeMat.uniforms.uItemFrontDist.value = canReuseMask
        ? lastMinFrontDist
        : Number.isFinite(minFrontDist)
          ? minFrontDist
          : 1000.0;
      renderer.render(quadScene, quadCam);

      // Pass 6: Twinkling 4-point star glints strictly depth-gated at anchor AND per-ray pixel
      renderer.setScissorTest(false);
      renderStarGlints(renderer, camera, visibleItems, sizeScratch.x, sizeScratch.y);
    } finally {
      scene.overrideMaterial = prevOverride;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setScissorTest(prevScissorTest);
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      for (let i = 0; i < hiddenOccluders.length; i++) {
        hiddenOccluders[i].visible = true;
      }
      hiddenOccluders.length = 0;
      for (let i = 0; i < activeProxies.length; i++) {
        activeProxies[i].visible = false;
      }
      activeProxies.length = 0;
    }
  };

  return {
    hideProxySprites,
    restoreProxySprites,
    render,
    dispose: () => {
      maskRT?.dispose();
      blurRT?.dispose();
      compositeTarget?.dispose();
      sceneDepthTex?.dispose();
      quadGeom.dispose();
      depthOnlyMat.dispose();
      blurMat.dispose();
      compositeMat.dispose();
      starMat.dispose();
      maskScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
          obj.material.dispose();
        }
      });
    },
  };
}
