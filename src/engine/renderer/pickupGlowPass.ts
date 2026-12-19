import * as THREE from 'three';
import { PickupItem } from '../types';

interface CachedPickupVisuals {
  bodyMeshes: THREE.Mesh[];
  sprite: THREE.Sprite | null;
  proxies: Array<{ source: THREE.Mesh; proxy: THREE.Mesh; mat: THREE.MeshBasicMaterial }>;
  localCenter: THREE.Vector3;
  localHalf: THREE.Vector3;
  phaseOffset: number;
}

const MAX_RT_W = 640;
const MAX_RT_H = 360;
const BLUR_SPREAD = 1.0;
const FADE_START_DIST = 3.0;
const FADE_END_DIST = 10.5;

function computeDistanceFade(dist: number): number {
  if (dist <= FADE_START_DIST) return 1;
  if (dist >= FADE_END_DIST) return 0;
  const t = (dist - FADE_START_DIST) / (FADE_END_DIST - FADE_START_DIST);
  return 1 - t * t * (3 - 2 * t);
}

// Normalized local box corner offsets (multiplied by half-extents) for natural edge star placement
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

// 9-tap separable Gaussian blur with slightly wider dreamy Granny spread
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

// Direct sRGB-space additive composite (no linearToOutputTexel inflation)
// Stencil NotEqual keeps the item's own pixels 100% untouched; depthTest=false prevents table/floor clipping.
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D uGlowTex;
uniform sampler2D uMaskTex;
uniform float uMaxOpacity;
varying vec2 vUv;

void main() {
  float blurVal = texture2D(uGlowTex, vUv).r;
  float rawMask = texture2D(uMaskTex, vUv).r;

  // Exclude interior mask pixels (stencil also protects exact full-res pixels)
  float halo = max(0.0, blurVal - rawMask * 0.22);
  if (halo < 0.004) discard;

  // Balanced classic Granny curve: clearly readable without blinding glare
  float rim = smoothstep(0.06, 0.44, blurVal);
  float soft = pow(clamp(blurVal * 2.0, 0.0, 1.0), 1.15);

  vec3 colInner = vec3(1.0, 0.95, 0.80);
  vec3 colOuter = vec3(0.94, 0.81, 0.50);
  vec3 color = mix(colOuter, colInner, rim);

  float strength = (soft * 0.58 + rim * 0.28) * uMaxOpacity;
  gl_FragColor = vec4(color, clamp(strength, 0.0, 0.72));
}
`;

const STAR_VERT = /* glsl */ `
uniform vec2 uCenterNdc;
uniform vec2 uHalfSizeNdc;
varying vec2 vLocal;

void main() {
  vLocal = uv * 2.0 - 1.0;
  vec2 pos = uCenterNdc + vLocal * uHalfSizeNdc;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// Crisp twinkling 4-point Granny star glint, masked against uMaskTex so stars never shine through walls
const STAR_FRAG = /* glsl */ `
uniform sampler2D uMaskTex;
uniform vec2 uAnchorUv;
uniform vec2 uTexel;
uniform float uTwinkle;
uniform float uAngle;
varying vec2 vLocal;

void main() {
  // Sample tight neighborhood around the star anchor in the depth-occluded item mask
  vec2 o = uTexel * 3.0;
  float m = texture2D(uMaskTex, uAnchorUv).r;
  m = max(m, texture2D(uMaskTex, uAnchorUv + vec2(o.x, 0.0)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv - vec2(o.x, 0.0)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv + vec2(0.0, o.y)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv - vec2(0.0, o.y)).r);
  float maskVis = smoothstep(0.01, 0.14, m);
  if (maskVis < 0.01) discard;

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

  // Smooth fade to zero before quad boundary
  float edgeMask = smoothstep(1.0, 0.62, max(abs(vLocal.x), abs(vLocal.y)));

  float intensity = (core + mainCross + diagCross + softHalo) * uTwinkle * maskVis * edgeMask;
  if (intensity < 0.005) discard;

  // Pure ivory-white core blending to soft pale Granny gold along the ray tips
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
      uMaxOpacity: { value: 1 },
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
      uAnchorUv: { value: new THREE.Vector2(0.5, 0.5) },
      uTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
      uCenterNdc: { value: new THREE.Vector2(0, 0) },
      uHalfSizeNdc: { value: new THREE.Vector2(0.04, 0.06) },
      uTwinkle: { value: 0 },
      uAngle: { value: 0 },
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
  let rtW = 0;
  let rtH = 0;

  const startTimeMs = performance.now();
  const sizeScratch = new THREE.Vector2();
  const worldPosScratch = new THREE.Vector3();
  const prevClearColor = new THREE.Color();
  const cache = new WeakMap<PickupItem, CachedPickupVisuals>();
  const hiddenSprites: THREE.Sprite[] = [];
  const hiddenOccluders: THREE.Object3D[] = [];
  const activeProxies: THREE.Mesh[] = [];
  const projCorner = new THREE.Vector3();
  const boxScratch = new THREE.Box3();
  const cornerScratch = new THREE.Vector3();
  const invParentMat = new THREE.Matrix4();
  const meshToParentMat = new THREE.Matrix4();
  const anchorPts: Array<{ x: number; y: number; score: number }> = [
    { x: 0, y: 0, score: -Infinity },
    { x: 0, y: 0, score: -Infinity },
    { x: 0, y: 0, score: -Infinity },
  ];
  let pickupSeed = 0;

  const ensureTargets = (w: number, h: number) => {
    const targetW = Math.max(128, Math.min(MAX_RT_W, Math.round(w * 0.5)));
    const targetH = Math.max(72, Math.min(MAX_RT_H, Math.round(h * 0.5)));
    if (maskRT && blurRT && compositeTarget && targetW === rtW && targetH === rtH) return;

    maskRT?.dispose();
    blurRT?.dispose();
    compositeTarget?.dispose();
    rtW = targetW;
    rtH = targetH;

    maskRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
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

    const proxies = bodyMeshes.map((source) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        depthTest: true,
        depthWrite: true,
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
    entry = { bodyMeshes, sprite, proxies, localCenter, localHalf, phaseOffset };
    cache.set(item, entry);
    return entry;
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
    pickups: PickupItem[],
    viewW: number,
    viewH: number,
  ) => {
    if (!maskRT) return;
    const elapsed = (performance.now() - startTimeMs) * 0.001;
    const aspectScaleX = 2.0 / Math.max(1, viewW);
    const aspectScaleY = 2.0 / Math.max(1, viewH);

    quadMesh.material = starMat;
    starMat.uniforms.uMaskTex.value = maskRT.texture;
    starMat.uniforms.uTexel.value.set(1.0 / rtW, 1.0 / rtH);

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld) continue;
      const visuals = getVisuals(item);
      const spriteMat = visuals.sprite?.material as THREE.SpriteMaterial | undefined;
      const op = spriteMat ? spriteMat.opacity : 0.5;
      if (op <= 0.01) continue;

      const { localCenter, localHalf, phaseOffset } = visuals;
      item.mesh.updateMatrixWorld();
      worldPosScratch.copy(localCenter).applyMatrix4(item.mesh.matrixWorld);
      const distFade = computeDistanceFade(camera.position.distanceTo(worldPosScratch));
      if (distFade <= 0.005) continue;

      // Pick 3 well-separated extreme corners in NDC: top-right, left-mid/top, bottom-right/front
      anchorPts[0].score = -Infinity;
      anchorPts[1].score = -Infinity;
      anchorPts[2].score = -Infinity;
      let minNdcX = Infinity;
      let maxNdcX = -Infinity;
      let minNdcY = Infinity;
      let maxNdcY = -Infinity;
      let anyVisible = false;
      for (let xi = 0; xi <= 1; xi++) {
        const lx = localCenter.x + (xi ? localHalf.x : -localHalf.x);
        for (let yi = 0; yi <= 1; yi++) {
          const ly = localCenter.y + (yi ? localHalf.y : -localHalf.y);
          for (let zi = 0; zi <= 1; zi++) {
            const lz = localCenter.z + (zi ? localHalf.z : -localHalf.z);
            projCorner.set(lx, ly, lz).applyMatrix4(item.mesh.matrixWorld).project(camera);
            if (projCorner.z < -1 || projCorner.z > 1) continue;
            anyVisible = true;
            const nx = projCorner.x;
            const ny = projCorner.y;
            if (nx < minNdcX) minNdcX = nx;
            if (nx > maxNdcX) maxNdcX = nx;
            if (ny < minNdcY) minNdcY = ny;
            if (ny > maxNdcY) maxNdcY = ny;

            const s0 = nx * 0.72 + ny * 0.72;
            const s1 = -nx * 0.85 + ny * 0.52;
            const s2 = nx * 0.45 - ny * 0.82;
            if (s0 > anchorPts[0].score) {
              anchorPts[0].score = s0;
              anchorPts[0].x = nx;
              anchorPts[0].y = ny;
            }
            if (s1 > anchorPts[1].score) {
              anchorPts[1].score = s1;
              anchorPts[1].x = nx;
              anchorPts[1].y = ny;
            }
            if (s2 > anchorPts[2].score) {
              anchorPts[2].score = s2;
              anchorPts[2].x = nx;
              anchorPts[2].y = ny;
            }
          }
        }
      }

      if (!anyVisible) continue;
      // Scale star radius gracefully with the item's on-screen footprint (compact up close & across rooms)
      const spanPx = Math.max(
        (maxNdcX - minNdcX) * viewW * 0.5,
        (maxNdcY - minNdcY) * viewH * 0.5,
      );
      const basePx = Math.max(15, Math.min(36, spanPx * 0.34));
      const targetBoost = Math.min(1.38, 0.78 + op * 0.65);

      for (let s = 0; s < STAR_ANCHORS.length; s++) {
        const cfg = STAR_ANCHORS[s];
        const pt = anchorPts[s];
        if (pt.x < -1.1 || pt.x > 1.1 || pt.y < -1.1 || pt.y > 1.1) continue;

        // Smooth staggered twinkle peak — classy Granny sparkle rhythm
        const wave = 0.5 + 0.5 * Math.sin(elapsed * cfg.freq + cfg.phase + phaseOffset);
        const w2 = wave * wave;
        const twinkle = (0.14 + w2 * w2 * w2 * 0.86) * cfg.intensityMul * targetBoost * distFade;
        if (twinkle < 0.02) continue;

        const rPx = basePx * cfg.sizeMul * (0.72 + wave * 0.42);
        starMat.uniforms.uCenterNdc.value.set(pt.x, pt.y);
        starMat.uniforms.uAnchorUv.value.set(pt.x * 0.5 + 0.5, pt.y * 0.5 + 0.5);
        starMat.uniforms.uHalfSizeNdc.value.set(rPx * aspectScaleX, rPx * aspectScaleY);
        starMat.uniforms.uTwinkle.value = twinkle;
        starMat.uniforms.uAngle.value = Math.sin(elapsed * 0.45 + cfg.phase) * 0.14;
        renderer.render(quadScene, quadCam);
      }
    }
  };

  const render = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    pickups: PickupItem[],
  ) => {
    if (pickups.length === 0) return;

    activeProxies.length = 0;
    let hasVisibleGlow = false;
    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld) continue;
      const visuals = getVisuals(item);
      const spriteMat = visuals.sprite?.material as THREE.SpriteMaterial | undefined;
      const op = spriteMat ? spriteMat.opacity : 0.5;
      if (op <= 0.01) continue;

      item.mesh.updateMatrixWorld();
      worldPosScratch.copy(visuals.localCenter).applyMatrix4(item.mesh.matrixWorld);
      const distFade = computeDistanceFade(camera.position.distanceTo(worldPosScratch));
      if (distFade <= 0.005) continue;

      const fadedOp = op * distFade;
      hasVisibleGlow = true;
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

    if (!hasVisibleGlow) return;

    renderer.getSize(sizeScratch);
    ensureTargets(sizeScratch.x, sizeScratch.y);
    if (!maskRT || !blurRT || !compositeTarget) return;

    const prevTarget = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    hiddenOccluders.length = 0;
    try {
      // Hide invisible hitboxes, sprites, and pickup body meshes so only real occluders write depth
      scene.traverse((obj) => {
        if (!obj.visible) return;
        if (obj instanceof THREE.Sprite) {
          obj.visible = false;
          hiddenOccluders.push(obj);
          return;
        }
        if (obj instanceof THREE.Mesh) {
          const mat = obj.material;
          const hiddenMat = Array.isArray(mat)
            ? mat.length > 0 && mat.every((m) => m.visible === false)
            : mat && mat.visible === false;
          if (hiddenMat) {
            obj.visible = false;
            hiddenOccluders.push(obj);
          }
        }
      });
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

      // Pass 1: Occluder depth-only into maskRT
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(maskRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);

      scene.overrideMaterial = depthOnlyMat;
      renderer.render(scene, camera);
      scene.overrideMaterial = null;

      // Pass 2: Visible pickup silhouettes (depth-tested against walls/doors/furniture, unclipped by table underneath)
      renderer.render(maskScene, camera);

      // Pass 3: Horizontal blur maskRT -> blurRT
      quadMesh.material = blurMat;
      blurMat.uniforms.uTex.value = maskRT.texture;
      blurMat.uniforms.uDir.value.set(BLUR_SPREAD / rtW, 0);
      renderer.setRenderTarget(blurRT);
      renderer.clear(true, false, false);
      renderer.render(quadScene, quadCam);

      // Pass 4: Vertical blur blurRT -> compositeTarget (keeping raw maskRT intact)
      blurMat.uniforms.uTex.value = blurRT.texture;
      blurMat.uniforms.uDir.value.set(0, BLUR_SPREAD / rtH);
      renderer.setRenderTarget(compositeTarget);
      renderer.clear(true, false, false);
      renderer.render(quadScene, quadCam);

      // Pass 5: Composite soft halo onto main screen strictly outside stencil=1 item pixels
      renderer.setRenderTarget(prevTarget);
      quadMesh.material = compositeMat;
      compositeMat.uniforms.uGlowTex.value = compositeTarget.texture;
      compositeMat.uniforms.uMaskTex.value = maskRT.texture;
      compositeMat.uniforms.uMaxOpacity.value = 1.0;
      renderer.render(quadScene, quadCam);

      // Pass 6: Twinkling 4-point star glints anchored to visible silhouette corners
      renderStarGlints(renderer, camera, pickups, sizeScratch.x, sizeScratch.y);
    } finally {
      scene.overrideMaterial = prevOverride;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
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
