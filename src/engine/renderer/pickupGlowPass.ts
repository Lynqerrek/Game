import * as THREE from 'three';
import { PickupItem } from '../types';
import {
  computeDistanceFade,
  createGlowMaterials,
  FADE_END_DIST,
  STAR_ANCHORS,
} from './pickupGlowShaders';

interface CachedPickupVisuals {
  bodyMeshes: THREE.Mesh[];
  sprite: THREE.Sprite | null;
  proxies: Array<{ source: THREE.Mesh; proxy: THREE.Mesh; mat: THREE.MeshBasicMaterial }>;
  localCenter: THREE.Vector3;
  localHalf: THREE.Vector3;
  localRadius: number;
  phaseOffset: number;
}

const MAX_RT_W = 240;
const MAX_RT_H = 135;
const BLUR_SPREAD = 0.85;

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
    precomputedProjScreenMat?: THREE.Matrix4,
  ) => void;
  dispose: () => void;
}

export function createPickupGlowPass(): PickupGlowPassHandle {
  const quadGeom = new THREE.PlaneGeometry(2, 2);
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const maskScene = new THREE.Scene();

  const mats = createGlowMaterials();
  const { depthOnlyMat, blurMat, compositeMat, starMat } = mats;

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

  interface CachedOccluder {
    obj: THREE.Mesh;
    isStatic: boolean;
    worldSphere: THREE.Sphere;
    localSphere: THREE.Sphere | null;
  }

  // Cached scene non-occluders & occluders to avoid full scene.traverse() every frame
  let cachedSceneRef: THREE.Scene | null = null;
  let cachedSceneOccluderRootCount = -1;
  let cachedPickupsCount = -1;
  const cachedNonOccluders: THREE.Object3D[] = [];
  const cachedOccluders: CachedOccluder[] = [];
  const cachedSprites: THREE.Sprite[] = [];
  let cachedSpritesPickupsLen = -1;
  let cachedSpritesFirstRef: PickupItem | null = null;
  const occluderSphereScratch = new THREE.Sphere();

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
    mesh: THREE.Object3D;
    itemIdx: number;
    op: number;
    distFade: number;
    fadedOp: number;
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
        mesh: null as unknown as THREE.Object3D,
        itemIdx: 0,
        op: 0,
        distFade: 0,
        fadedOp: 0,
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
    const targetW = Math.max(96, Math.min(MAX_RT_W, Math.round(w * 0.32)));
    const targetH = Math.max(54, Math.min(MAX_RT_H, Math.round(h * 0.32)));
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
    // Count only occluder-eligible root children so spawning/fading bear traps & smoke never busts the cache.
    let occluderRootCount = 0;
    const children = scene.children;
    for (let i = 0; i < children.length; i++) {
      if (!children[i].userData?.noGlowOcclude) {
        occluderRootCount++;
      }
    }
    if (
      cachedSceneRef === scene &&
      cachedSceneOccluderRootCount === occluderRootCount &&
      cachedPickupsCount === pickupCount
    ) {
      return;
    }
    cachedSceneRef = scene;
    cachedSceneOccluderRootCount = occluderRootCount;
    cachedPickupsCount = pickupCount;
    cachedNonOccluders.length = 0;
    cachedOccluders.length = 0;
    cacheValid = false;

    const isNonOccluderMat = (m: THREE.Material | undefined) =>
      !m || m.visible === false || m.transparent === true || m.depthWrite === false;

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
        const skipMesh = Array.isArray(mat)
          ? mat.length > 0 && mat.every(isNonOccluderMat)
          : isNonOccluderMat(mat);
        if (skipMesh) {
          cachedNonOccluders.push(obj);
          return;
        }
        const geom = obj.geometry as THREE.BufferGeometry | undefined;
        if (geom) {
          if (!geom.boundingSphere) geom.computeBoundingSphere();
          const localSphere = geom.boundingSphere;
          if (localSphere) {
            let isStatic = obj.matrixAutoUpdate === false;
            if (isStatic) {
              let parent = obj.parent;
              while (parent && parent !== scene) {
                if (parent.matrixAutoUpdate !== false) {
                  isStatic = false;
                  break;
                }
                parent = parent.parent;
              }
            }
            const worldSphere = new THREE.Sphere();
            if (isStatic) {
              obj.updateMatrixWorld();
              worldSphere.copy(localSphere).applyMatrix4(obj.matrixWorld);
            }
            cachedOccluders.push({
              obj,
              isStatic,
              worldSphere,
              localSphere: isStatic ? null : localSphere,
            });
          }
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
    if (
      cachedSpritesPickupsLen !== pickups.length ||
      (pickups.length > 0 && cachedSpritesFirstRef !== pickups[0])
    ) {
      cachedSprites.length = 0;
      cachedSpritesPickupsLen = pickups.length;
      cachedSpritesFirstRef = pickups.length > 0 ? pickups[0] : null;
      for (let i = 0; i < pickups.length; i++) {
        const visuals = getVisuals(pickups[i]);
        if (visuals.sprite) cachedSprites.push(visuals.sprite);
      }
    }
    hiddenSprites.length = 0;
    for (let i = 0; i < cachedSprites.length; i++) {
      const s = cachedSprites[i];
      if (s.visible) {
        s.visible = false;
        hiddenSprites.push(s);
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
    precomputedProjScreenMat?: THREE.Matrix4,
  ) => {
    if (pickups.length === 0) return;

    // Reuse caller frustum & projScreen matrix when available (zero redundant Matrix4 multiplies)
    let activeProjScreenMat: THREE.Matrix4;
    if (precomputedProjScreenMat) {
      activeProjScreenMat = precomputedProjScreenMat;
    } else {
      projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      activeProjScreenMat = projScreenMat;
    }
    let activeFrustum: THREE.Frustum;
    if (precomputedFrustum) {
      activeFrustum = precomputedFrustum;
    } else {
      frustum.setFromProjectionMatrix(activeProjScreenMat);
      activeFrustum = frustum;
    }

    visibleItems.length = 0;
    activeProxies.length = 0;
    curSigBuf.length = 0;
    let minFrontDist = Infinity;
    let maxPickupBackDist = 0;
    let maxFadedOp = 0;
    let unionMinNdcX = Infinity;
    let unionMaxNdcX = -Infinity;
    let unionMinNdcY = Infinity;
    let unionMaxNdcY = -Infinity;
    let unionAnyInClip = false;
    let anyBehindNear = false;
    const maxFadeDistSq = FADE_END_DIST * FADE_END_DIST;

    for (let i = 0; i < pickups.length; i++) {
      const item = pickups[i];
      if (item.isHeld) continue;
      const visuals = getVisuals(item);
      const spriteMat = visuals.sprite?.material as THREE.SpriteMaterial | undefined;
      const op = spriteMat ? spriteMat.opacity : 0.5;
      if (op <= 0.01) continue;

      if (item.mesh.matrixAutoUpdate || item.mesh.matrixWorldNeedsUpdate) {
        item.mesh.updateMatrixWorld();
      }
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
      rec.mesh = item.mesh;
      rec.itemIdx = i;
      rec.op = op;
      rec.distFade = distFade;
      const fadedOp = op * distFade;
      rec.fadedOp = fadedOp;
      if (fadedOp > maxFadedOp) maxFadedOp = fadedOp;
      const anchors = rec.anchors;
      anchors[0].score = -Infinity;
      anchors[1].score = -Infinity;
      anchors[2].score = -Infinity;
      let minNdcX = Infinity;
      let maxNdcX = -Infinity;
      let minNdcY = Infinity;
      let maxNdcY = -Infinity;
      let anyInClip = false;

      // Project all 8 corners ONCE using precomputed viewProj (and inline view-Z dot) — 2x faster than .project(camera)
      const { localCenter, localHalf } = visuals;
      const vme = camera.matrixWorldInverse.elements;
      const v2 = vme[2];
      const v6 = vme[6];
      const v10 = vme[10];
      const v14 = vme[14];
      for (let xi = 0; xi <= 1; xi++) {
        const lx = localCenter.x + (xi ? localHalf.x : -localHalf.x);
        for (let yi = 0; yi <= 1; yi++) {
          const ly = localCenter.y + (yi ? localHalf.y : -localHalf.y);
          for (let zi = 0; zi <= 1; zi++) {
            const lz = localCenter.z + (zi ? localHalf.z : -localHalf.z);
            cornerScratch.set(lx, ly, lz).applyMatrix4(item.mesh.matrixWorld);
            const rawD = -(v2 * cornerScratch.x + v6 * cornerScratch.y + v10 * cornerScratch.z + v14);
            if (rawD <= camera.near) {
              anyBehindNear = true;
            }
            const d = rawD > camera.near ? rawD : camera.near;
            if (d < minFrontDist) minFrontDist = d;
            if (d > maxPickupBackDist) maxPickupBackDist = d;

            if (rawD <= camera.near) continue;
            projCorner.copy(cornerScratch).applyMatrix4(activeProjScreenMat);
            const nx = projCorner.x;
            const ny = projCorner.y;
            const cnx = nx < -1 ? -1 : nx > 1 ? 1 : nx;
            const cny = ny < -1 ? -1 : ny > 1 ? 1 : ny;
            if (cnx < minNdcX) minNdcX = cnx;
            if (cnx > maxNdcX) maxNdcX = cnx;
            if (cny < minNdcY) minNdcY = cny;
            if (cny > maxNdcY) maxNdcY = cny;
            if (projCorner.z >= -1 && projCorner.z <= 1) {
              anyInClip = true;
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
    }

    if (visibleItems.length === 0) return;

    // Normalize proxy mask intensity so pulsing opacity updates uMaxOpacity in Pass 5 without busting Passes 1-4 cache
    const singleVisible = visibleItems.length === 1;
    const invMaxOp = maxFadedOp > 1e-4 ? 1.0 / maxFadedOp : 1.0;
    for (let v = 0; v < visibleItems.length; v++) {
      const rec = visibleItems[v];
      const normOp = singleVisible ? 1.0 : Math.min(1.0, rec.fadedOp * invMaxOp);
      const m = rec.mesh.matrixWorld.elements;
      if (singleVisible) {
        curSigBuf.push(rec.itemIdx, m[12], m[13], m[14], m[0], m[5], m[10]);
      } else {
        curSigBuf.push(
          rec.itemIdx,
          Math.round(normOp * 20),
          m[12],
          m[13],
          m[14],
          m[0],
          m[5],
          m[10],
        );
      }
      const proxies = rec.visuals.proxies;
      for (let p = 0; p < proxies.length; p++) {
        const pr = proxies[p];
        if (pr.source.matrixAutoUpdate || pr.source.matrixWorldNeedsUpdate) {
          pr.source.updateMatrixWorld();
        }
        pr.proxy.matrix.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorld.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorldNeedsUpdate = false;
        pr.proxy.visible = true;
        pr.mat.color.setRGB(normOp, normOp, normOp);
        activeProxies.push(pr.proxy);
      }
    }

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
      !anyBehindNear &&
      Number.isFinite(unionMinNdcX) &&
      Number.isFinite(unionMaxNdcX)
    ) {
      const rtPad = 16;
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
        // 3D depth-based occluder culling: any mesh strictly farther than the furthest visible pickup cannot occlude it
        const occCutoff = maxPickupBackDist + 0.6;
        for (let i = 0; i < cachedOccluders.length; i++) {
          const occ = cachedOccluders[i];
          const obj = occ.obj;
          if (!obj.visible) continue;
          let ws = occ.worldSphere;
          if (!occ.isStatic && occ.localSphere) {
            obj.updateMatrixWorld();
            occluderSphereScratch.copy(occ.localSphere).applyMatrix4(obj.matrixWorld);
            ws = occluderSphereScratch;
          }
          const maxReach = occCutoff + ws.radius;
          if (camera.position.distanceToSquared(ws.center) > maxReach * maxReach) {
            obj.visible = false;
            hiddenOccluders.push(obj);
          }
        }

        // Scissor-clear maskRT/blurRT/compositeTarget when tight scissor is active to save fillrate
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(maskRT);
        renderer.setClearColor(0x000000, 0);
        if (useScissor) {
          const cx0 = Math.max(0, rtSx - 6);
          const cy0 = Math.max(0, rtSy - 6);
          const cx1 = Math.min(rtW, rtSx + rtSw + 6);
          const cy1 = Math.min(rtH, rtSy + rtSh + 6);
          renderer.setScissor(cx0, cy0, cx1 - cx0, cy1 - cy0);
          renderer.setScissorTest(true);
          renderer.clear(true, true, false);
          renderer.setScissor(rtSx, rtSy, rtSw, rtSh);
        } else {
          renderer.setScissorTest(false);
          renderer.clear(true, true, false);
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
        if (useScissor) {
          const cx0 = Math.max(0, rtSx - 6);
          const cy0 = Math.max(0, rtSy - 6);
          const cx1 = Math.min(rtW, rtSx + rtSw + 6);
          const cy1 = Math.min(rtH, rtSy + rtSh + 6);
          renderer.setScissor(cx0, cy0, cx1 - cx0, cy1 - cy0);
          renderer.setScissorTest(true);
          renderer.clear(true, false, false);
          renderer.setScissor(rtSx, rtSy, rtSw, rtSh);
        } else {
          renderer.setScissorTest(false);
          renderer.clear(true, false, false);
        }
        renderer.render(quadScene, quadCam);

        // Pass 4: Vertical blur blurRT -> compositeTarget
        blurMat.uniforms.uTex.value = blurRT.texture;
        blurMat.uniforms.uDir.value.set(0, BLUR_SPREAD / rtH);
        renderer.setRenderTarget(compositeTarget);
        if (useScissor) {
          const cx0 = Math.max(0, rtSx - 6);
          const cy0 = Math.max(0, rtSy - 6);
          const cx1 = Math.min(rtW, rtSx + rtSw + 6);
          const cy1 = Math.min(rtH, rtSy + rtSh + 6);
          renderer.setScissor(cx0, cy0, cx1 - cx0, cy1 - cy0);
          renderer.setScissorTest(true);
          renderer.clear(true, false, false);
          renderer.setScissor(rtSx, rtSy, rtSw, rtSh);
        } else {
          renderer.setScissorTest(false);
          renderer.clear(true, false, false);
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
      compositeMat.uniforms.uMaxOpacity.value = maxFadedOp;
      compositeMat.uniforms.uItemFrontDist.value = canReuseMask
        ? lastMinFrontDist
        : Number.isFinite(minFrontDist)
          ? minFrontDist
          : 1000.0;
      renderer.render(quadScene, quadCam);

      // Pass 6: Twinkling 4-point star glints strictly depth-gated at anchor AND per-ray pixel (keep tight scissor!)
      if (useScissor) {
        renderer.setScissor(mainSx, mainSy, mainSw, mainSh);
        renderer.setScissorTest(true);
      }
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
      mats.dispose();
      maskScene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
          obj.material.dispose();
        }
      });
    },
  };
}
