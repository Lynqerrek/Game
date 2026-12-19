import * as THREE from 'three';
import { PickupItem } from '../types';

interface CachedPickupVisuals {
  bodyMeshes: THREE.Mesh[];
  sprite: THREE.Sprite | null;
  proxies: Array<{ source: THREE.Mesh; proxy: THREE.Mesh; mat: THREE.MeshBasicMaterial }>;
}

const MAX_RT_W = 640;
const MAX_RT_H = 360;

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// 9-tap separable Gaussian blur with subtle compact spread (classic understated Granny halo)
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

  const quadMesh = new THREE.Mesh(quadGeom, blurMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  let maskRT: THREE.WebGLRenderTarget | null = null;
  let blurRT: THREE.WebGLRenderTarget | null = null;
  let compositeTarget: THREE.WebGLRenderTarget | null = null;
  let rtW = 0;
  let rtH = 0;

  const sizeScratch = new THREE.Vector2();
  const prevClearColor = new THREE.Color();
  const cache = new WeakMap<PickupItem, CachedPickupVisuals>();
  const hiddenSprites: THREE.Sprite[] = [];
  const hiddenOccluders: THREE.Object3D[] = [];
  const activeProxies: THREE.Mesh[] = [];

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

    const bodyMeshes: THREE.Mesh[] = [];
    let sprite: THREE.Sprite | null = null;
    item.mesh.traverse((child) => {
      if (child instanceof THREE.Mesh && child !== item.hitMesh) {
        bodyMeshes.push(child);
      } else if (child instanceof THREE.Sprite && child.userData.isGlimmer) {
        sprite = child;
      }
    });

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

    entry = { bodyMeshes, sprite, proxies };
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

      hasVisibleGlow = true;
      for (let p = 0; p < visuals.proxies.length; p++) {
        const pr = visuals.proxies[p];
        pr.source.updateMatrixWorld();
        pr.proxy.matrix.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorld.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorldNeedsUpdate = false;
        pr.proxy.visible = true;
        pr.mat.color.setRGB(op, op, op);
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
      blurMat.uniforms.uDir.value.set(1.0 / rtW, 0);
      renderer.setRenderTarget(blurRT);
      renderer.clear(true, false, false);
      renderer.render(quadScene, quadCam);

      // Pass 4: Vertical blur blurRT -> compositeTarget (keeping raw maskRT intact)
      blurMat.uniforms.uTex.value = blurRT.texture;
      blurMat.uniforms.uDir.value.set(0, 1.0 / rtH);
      renderer.setRenderTarget(compositeTarget);
      renderer.clear(true, false, false);
      renderer.render(quadScene, quadCam);

      // Pass 5: Composite softly onto main screen strictly outside stencil=1 item pixels
      renderer.setRenderTarget(prevTarget);
      quadMesh.material = compositeMat;
      compositeMat.uniforms.uGlowTex.value = compositeTarget.texture;
      compositeMat.uniforms.uMaskTex.value = maskRT.texture;
      compositeMat.uniforms.uMaxOpacity.value = 1.0;
      renderer.render(quadScene, quadCam);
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
      maskScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
          obj.material.dispose();
        }
      });
    },
  };
}
