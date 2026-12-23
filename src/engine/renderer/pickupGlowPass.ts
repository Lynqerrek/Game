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
  proxies: Array<{
    source: THREE.Mesh;
    proxy: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    lastNormOp: number;
  }>;
  localCenter: THREE.Vector3;
  localHalf: THREE.Vector3;
  localRadius: number;
  phaseOffset: number;
}

const MAX_RT_W = 240;
const MAX_RT_H = 135;
const BLUR_SPREAD = 0.85;
const INITIAL_STAR_CAP = 24;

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
    viewportW?: number,
    viewportH?: number,
  ) => void;
  dispose: () => void;
}

export function createPickupGlowPass(): PickupGlowPassHandle {
  const quadGeom = new THREE.PlaneGeometry(2, 2);
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Separate scene for instanced star glints (1 draw call for all visible pickups & anchors)
  const starScene = new THREE.Scene();
  let starCap = INITIAL_STAR_CAP;
  let starRectArr = new Float32Array(starCap * 4);
  let starUvArr = new Float32Array(starCap * 2);
  let starParamsArr = new Float32Array(starCap * 4);

  const starGeom = new THREE.InstancedBufferGeometry();
  starGeom.index = quadGeom.index;
  starGeom.setAttribute('position', quadGeom.getAttribute('position'));
  starGeom.setAttribute('uv', quadGeom.getAttribute('uv'));
  let starRectAttr = new THREE.InstancedBufferAttribute(starRectArr, 4);
  let starUvAttr = new THREE.InstancedBufferAttribute(starUvArr, 2);
  let starParamsAttr = new THREE.InstancedBufferAttribute(starParamsArr, 4);
  starRectAttr.setUsage(THREE.DynamicDrawUsage);
  starUvAttr.setUsage(THREE.DynamicDrawUsage);
  starParamsAttr.setUsage(THREE.DynamicDrawUsage);
  starGeom.setAttribute('aRectNdc', starRectAttr);
  starGeom.setAttribute('aAnchorUv', starUvAttr);
  starGeom.setAttribute('aParams', starParamsAttr);
  starGeom.instanceCount = 0;

  const ensureStarCapacity = (needed: number) => {
    if (needed <= starCap) return;
    while (starCap < needed) starCap *= 2;
    starRectArr = new Float32Array(starCap * 4);
    starUvArr = new Float32Array(starCap * 2);
    starParamsArr = new Float32Array(starCap * 4);
    starRectAttr = new THREE.InstancedBufferAttribute(starRectArr, 4);
    starUvAttr = new THREE.InstancedBufferAttribute(starUvArr, 2);
    starParamsAttr = new THREE.InstancedBufferAttribute(starParamsArr, 4);
    starRectAttr.setUsage(THREE.DynamicDrawUsage);
    starUvAttr.setUsage(THREE.DynamicDrawUsage);
    starParamsAttr.setUsage(THREE.DynamicDrawUsage);
    starGeom.setAttribute('aRectNdc', starRectAttr);
    starGeom.setAttribute('aAnchorUv', starUvAttr);
    starGeom.setAttribute('aParams', starParamsAttr);
  };

  const maskScene = new THREE.Scene();
  const depthOnlyScene = new THREE.Scene();

  const mats = createGlowMaterials();
  const { depthOnlyMat, blurMat, compositeMat, starMat } = mats;

  const quadMesh = new THREE.Mesh(quadGeom, blurMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  const starMesh = new THREE.Mesh(starGeom, starMat);
  starMesh.frustumCulled = false;
  starScene.add(starMesh);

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
  const activeProxies: THREE.Mesh[] = [];
  const boxScratch = new THREE.Box3();
  const cornerScratch = new THREE.Vector3();
  const invParentMat = new THREE.Matrix4();
  const meshToParentMat = new THREE.Matrix4();

  interface DynamicOccluderProxy {
    source: THREE.Mesh;
    proxy: THREE.Mesh;
    localSphere: THREE.Sphere;
  }

  let cachedSceneRef: THREE.Scene | null = null;
  let cachedSceneOccluderRootCount = -1;
  let cachedPickupsCount = -1;
  let staticDepthMesh: THREE.Mesh | null = null;
  let hasStaticDepth = false;
  const dynamicProxies: DynamicOccluderProxy[] = [];
  const pickupBodyMeshSet = new Set<THREE.Object3D>();
  const cachedSprites: THREE.Sprite[] = [];
  let cachedSpritesPickupsLen = -1;
  let cachedSpritesFirstRef: PickupItem | null = null;
  const occluderSphereScratch = new THREE.Sphere();

  let cacheValid = false;
  let lastMinFrontDist = 1000.0;
  let lastCamNear = 0;
  let lastCamFar = 0;
  let lastRtW = 0;
  let lastRtH = 0;
  const lastCamMatrix = new Float32Array(16);
  const lastProjMatrix = new Float32Array(16);
  let sigCap = 64;
  let curSigArr = new Float64Array(sigCap);
  let lastSigArr = new Float64Array(sigCap);
  let curSigLen = 0;
  let lastSigLen = -1;
  const ensureSigCapacity = (needed: number) => {
    if (needed <= sigCap) return;
    while (sigCap < needed) sigCap *= 2;
    const nextCur = new Float64Array(sigCap);
    nextCur.set(curSigArr);
    curSigArr = nextCur;
    const nextLast = new Float64Array(sigCap);
    nextLast.set(lastSigArr);
    lastSigArr = nextLast;
  };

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
      return { source, proxy, mat, lastNormOp: 1 };
    });

    const phaseOffset = pickupSeed * 1.93;
    pickupSeed++;
    entry = { bodyMeshes, sprite, proxies, localCenter, localHalf, localRadius, phaseOffset };
    cache.set(item, entry);
    return entry;
  };

  const disposeStaticDepthMesh = () => {
    if (staticDepthMesh) {
      depthOnlyScene.remove(staticDepthMesh);
      staticDepthMesh.geometry.dispose();
      staticDepthMesh = null;
    }
    hasStaticDepth = false;
  };

  const clearDynamicProxies = () => {
    for (let i = 0; i < dynamicProxies.length; i++) {
      depthOnlyScene.remove(dynamicProxies[i].proxy);
    }
    dynamicProxies.length = 0;
  };

  const isNonOccluderMat = (m: THREE.Material | undefined) =>
    !m || m.visible === false || m.transparent === true || m.depthWrite === false;

  const isAncestorHiddenOrNoOcclude = (obj: THREE.Object3D, root: THREE.Scene): boolean => {
    if (!obj.visible) return true;
    let cur: THREE.Object3D | null = obj.parent;
    while (cur && cur !== root) {
      if (!cur.visible || cur.userData?.noGlowOcclude) return true;
      cur = cur.parent;
    }
    return Boolean(obj.userData?.noGlowOcclude);
  };

  const refreshDepthOccluders = (scene: THREE.Scene, pickups: PickupItem[]) => {
    const pickupCount = pickups.length;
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
    cacheValid = false;

    disposeStaticDepthMesh();
    clearDynamicProxies();

    pickupBodyMeshSet.clear();
    for (let i = 0; i < pickupCount; i++) {
      const visuals = getVisuals(pickups[i]);
      for (let b = 0; b < visuals.bodyMeshes.length; b++) {
        pickupBodyMeshSet.add(visuals.bodyMeshes[b]);
      }
    }

    const staticMeshes: THREE.Mesh[] = [];
    let totalStaticVerts = 0;

    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj instanceof THREE.InstancedMesh) return;
      if (pickupBodyMeshSet.has(obj)) return;
      if (obj.userData?.noGlowOcclude) return;
      const mat = obj.material;
      const skipMesh = Array.isArray(mat)
        ? mat.length > 0 && mat.every(isNonOccluderMat)
        : isNonOccluderMat(mat);
      if (skipMesh) return;

      const geom = obj.geometry as THREE.BufferGeometry | undefined;
      if (!geom) return;
      const posAttr = geom.getAttribute('position');
      if (!posAttr || posAttr.count === 0) return;

      // Determine whether this mesh and its full ancestor chain are static and non-animated
      let isStatic = obj.matrixAutoUpdate === false && !obj.userData?.dynamicGlowOccluder;
      let ancestorNoOcclude = false;
      let ancestorHidden = !obj.visible;
      let parent = obj.parent;
      while (parent && parent !== scene) {
        if (parent.userData?.noGlowOcclude) {
          ancestorNoOcclude = true;
          break;
        }
        if (!parent.visible) ancestorHidden = true;
        if (parent.matrixAutoUpdate !== false || parent.userData?.dynamicGlowOccluder) {
          isStatic = false;
        }
        parent = parent.parent;
      }
      if (ancestorNoOcclude) return;

      if (isStatic && !ancestorHidden) {
        obj.updateMatrixWorld();
        const indexAttr = geom.index;
        totalStaticVerts += indexAttr ? indexAttr.count : posAttr.count;
        staticMeshes.push(obj);
      } else {
        if (!geom.boundingSphere) geom.computeBoundingSphere();
        const localSphere = geom.boundingSphere;
        if (!localSphere) return;
        const proxy = new THREE.Mesh(geom, depthOnlyMat);
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        proxy.visible = false;
        depthOnlyScene.add(proxy);
        dynamicProxies.push({ source: obj, proxy, localSphere });
      }
    });

    if (totalStaticVerts > 0) {
      const mergedPos = new Float32Array(totalStaticVerts * 3);
      let writeOffset = 0;
      for (let m = 0; m < staticMeshes.length; m++) {
        const mesh = staticMeshes[m];
        const geom = mesh.geometry as THREE.BufferGeometry;
        const posAttr = geom.getAttribute('position');
        const indexAttr = geom.index;
        const me = mesh.matrixWorld.elements;
        const m0 = me[0], m1 = me[1], m2 = me[2];
        const m4 = me[4], m5 = me[5], m6 = me[6];
        const m8 = me[8], m9 = me[9], m10 = me[10];
        const m12 = me[12], m13 = me[13], m14 = me[14];

        if (indexAttr) {
          const ic = indexAttr.count;
          for (let i = 0; i < ic; i++) {
            const vi = indexAttr.getX(i);
            const x = posAttr.getX(vi);
            const y = posAttr.getY(vi);
            const z = posAttr.getZ(vi);
            mergedPos[writeOffset++] = m0 * x + m4 * y + m8 * z + m12;
            mergedPos[writeOffset++] = m1 * x + m5 * y + m9 * z + m13;
            mergedPos[writeOffset++] = m2 * x + m6 * y + m10 * z + m14;
          }
        } else {
          const vc = posAttr.count;
          for (let vi = 0; vi < vc; vi++) {
            const x = posAttr.getX(vi);
            const y = posAttr.getY(vi);
            const z = posAttr.getZ(vi);
            mergedPos[writeOffset++] = m0 * x + m4 * y + m8 * z + m12;
            mergedPos[writeOffset++] = m1 * x + m5 * y + m9 * z + m13;
            mergedPos[writeOffset++] = m2 * x + m6 * y + m10 * z + m14;
          }
        }
      }
      const staticGeom = new THREE.BufferGeometry();
      staticGeom.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
      staticDepthMesh = new THREE.Mesh(staticGeom, depthOnlyMat);
      staticDepthMesh.matrixAutoUpdate = false;
      staticDepthMesh.frustumCulled = false;
      depthOnlyScene.add(staticDepthMesh);
      hasStaticDepth = true;
    }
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

  // Renders ALL twinkling 4-point star glints across ALL visible pickups in ONE instanced draw call
  const renderStarGlints = (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    items: VisibleGlowItem[],
    viewW: number,
    viewH: number,
  ) => {
    if (!maskRT || !sceneDepthTex || items.length === 0) return;

    ensureStarCapacity(items.length * STAR_ANCHORS.length);
    const elapsed = (performance.now() - startTimeMs) * 0.001;
    const aspectScaleX = 2.0 / Math.max(1, viewW);
    const aspectScaleY = 2.0 / Math.max(1, viewH);

    let count = 0;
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

        const i2 = count * 2;
        const i4 = count * 4;
        const angle = Math.sin(elapsed * 0.45 + cfg.phase) * 0.14;
        starRectArr[i4] = pt.x;
        starRectArr[i4 + 1] = pt.y;
        starRectArr[i4 + 2] = halfX;
        starRectArr[i4 + 3] = halfY;
        starUvArr[i2] = pt.x * 0.5 + 0.5;
        starUvArr[i2 + 1] = pt.y * 0.5 + 0.5;
        starParamsArr[i4] = twinkle;
        starParamsArr[i4 + 1] = Math.cos(angle);
        starParamsArr[i4 + 2] = Math.sin(angle);
        starParamsArr[i4 + 3] = pt.dist;
        count++;
      }
    }

    if (count === 0) return;

    starGeom.instanceCount = count;
    starRectAttr.clearUpdateRanges();
    starRectAttr.addUpdateRange(0, count * 4);
    starRectAttr.needsUpdate = true;
    starUvAttr.clearUpdateRanges();
    starUvAttr.addUpdateRange(0, count * 2);
    starUvAttr.needsUpdate = true;
    starParamsAttr.clearUpdateRanges();
    starParamsAttr.addUpdateRange(0, count * 4);
    starParamsAttr.needsUpdate = true;

    starMat.uniforms.uMaskTex.value = maskRT.texture;
    starMat.uniforms.uSceneDepthTex.value = sceneDepthTex;
    starMat.uniforms.uDepthAB.value.set(camera.near * camera.far, camera.far - camera.near);
    starMat.uniforms.uCameraFar.value = camera.far;
    starMat.uniforms.uTexel.value.set(1.0 / rtW, 1.0 / rtH);
    renderer.render(starScene, quadCam);
  };

  // Screen-space bounding-sphere overlap check against the tight union pickup NDC rect.
  // Conservative: returns true whenever a sphere crosses the near plane or touches the padded rect.
  const sphereOverlapsNdcRect = (
    center: THREE.Vector3,
    radius: number,
    viewElems: ArrayLike<number>,
    projElems: ArrayLike<number>,
    minNdcX: number,
    maxNdcX: number,
    minNdcY: number,
    maxNdcY: number,
    near: number,
  ): boolean => {
    const cx = center.x;
    const cy = center.y;
    const cz = center.z;
    const vz = viewElems[2] * cx + viewElems[6] * cy + viewElems[10] * cz + viewElems[14];
    const distZ = -vz;
    // Sphere entirely behind camera
    if (distZ + radius <= near) return false;
    // Sphere straddling near plane: conservatively keep it
    if (distZ - radius <= near) return true;

    const vx = viewElems[0] * cx + viewElems[4] * cy + viewElems[8] * cz + viewElems[12];
    const vy = viewElems[1] * cx + viewElems[5] * cy + viewElems[9] * cz + viewElems[13];
    const invD = 1.0 / (distZ - radius);
    const sx = vx / distZ;
    const sy = vy / distZ;
    const p0 = projElems[0];
    const p5 = projElems[5];
    const rNdcX = radius * p0 * invD;
    const rNdcY = radius * p5 * invD;
    const ndcX = sx * p0;
    const ndcY = sy * p5;
    if (
      ndcX + rNdcX < minNdcX ||
      ndcX - rNdcX > maxNdcX ||
      ndcY + rNdcY < minNdcY ||
      ndcY - rNdcY > maxNdcY
    ) {
      return false;
    }
    return true;
  };

  const render = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    pickups: PickupItem[],
    sceneDynamic = false,
    precomputedFrustum?: THREE.Frustum,
    precomputedProjScreenMat?: THREE.Matrix4,
    viewportW?: number,
    viewportH?: number,
  ) => {
    if (pickups.length === 0) return;

    const activeProjScreenMat =
      precomputedProjScreenMat ??
      (projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      projScreenMat);
    const activeFrustum =
      precomputedFrustum ?? (frustum.setFromProjectionMatrix(activeProjScreenMat), frustum);

    visibleItems.length = 0;
    activeProxies.length = 0;
    curSigLen = 0;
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
    const vme = camera.matrixWorldInverse.elements;
    const v2 = vme[2];
    const v6 = vme[6];
    const v10 = vme[10];
    const v14 = vme[14];
    const camPos = camera.position;
    const camNear = camera.near;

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
      const dx = worldPosScratch.x - camPos.x;
      const dy = worldPosScratch.y - camPos.y;
      const dz = worldPosScratch.z - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= maxFadeDistSq) continue;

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

      const { localCenter, localHalf } = visuals;
      const im = item.mesh.matrixWorld.elements;
      const im0 = im[0], im1 = im[1], im2 = im[2];
      const im4 = im[4], im5 = im[5], im6 = im[6];
      const im8 = im[8], im9 = im[9], im10 = im[10];
      const im12 = im[12], im13 = im[13], im14 = im[14];
      const pm = activeProjScreenMat.elements;
      const pm0 = pm[0], pm1 = pm[1], pm2 = pm[2], pm3 = pm[3];
      const pm4 = pm[4], pm5 = pm[5], pm6 = pm[6], pm7 = pm[7];
      const pm8 = pm[8], pm9 = pm[9], pm10 = pm[10], pm11 = pm[11];
      const pm12 = pm[12], pm13 = pm[13], pm14 = pm[14], pm15 = pm[15];
      for (let xi = 0; xi <= 1; xi++) {
        const lx = localCenter.x + (xi ? localHalf.x : -localHalf.x);
        for (let yi = 0; yi <= 1; yi++) {
          const ly = localCenter.y + (yi ? localHalf.y : -localHalf.y);
          for (let zi = 0; zi <= 1; zi++) {
            const lz = localCenter.z + (zi ? localHalf.z : -localHalf.z);
            const wx = im0 * lx + im4 * ly + im8 * lz + im12;
            const wy = im1 * lx + im5 * ly + im9 * lz + im13;
            const wz = im2 * lx + im6 * ly + im10 * lz + im14;
            const rawD = -(v2 * wx + v6 * wy + v10 * wz + v14);
            if (rawD <= camNear) {
              anyBehindNear = true;
            }
            const d = rawD > camNear ? rawD : camNear;
            if (d < minFrontDist) minFrontDist = d;
            if (d > maxPickupBackDist) maxPickupBackDist = d;

            if (rawD <= camNear) continue;
            const invW = 1 / (pm3 * wx + pm7 * wy + pm11 * wz + pm15);
            const nx = (pm0 * wx + pm4 * wy + pm8 * wz + pm12) * invW;
            const ny = (pm1 * wx + pm5 * wy + pm9 * wz + pm13) * invW;
            const nz = (pm2 * wx + pm6 * wy + pm10 * wz + pm14) * invW;
            const cnx = nx < -1 ? -1 : nx > 1 ? 1 : nx;
            const cny = ny < -1 ? -1 : ny > 1 ? 1 : ny;
            if (cnx < minNdcX) minNdcX = cnx;
            if (cnx > maxNdcX) maxNdcX = cnx;
            if (cny < minNdcY) minNdcY = cny;
            if (cny > maxNdcY) maxNdcY = cny;
            if (nz >= -1 && nz <= 1) {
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

    if (visibleItems.length === 0 || maxFadedOp <= 0.004) return;

    const singleVisible = visibleItems.length === 1;
    const invMaxOp = maxFadedOp > 1e-4 ? 1.0 / maxFadedOp : 1.0;
    ensureSigCapacity(visibleItems.length * (singleVisible ? 7 : 8));
    for (let v = 0; v < visibleItems.length; v++) {
      const rec = visibleItems[v];
      const normOp = singleVisible ? 1.0 : Math.min(1.0, rec.fadedOp * invMaxOp);
      const m = rec.mesh.matrixWorld.elements;
      if (singleVisible) {
        curSigArr[curSigLen++] = rec.itemIdx;
        curSigArr[curSigLen++] = m[12];
        curSigArr[curSigLen++] = m[13];
        curSigArr[curSigLen++] = m[14];
        curSigArr[curSigLen++] = m[0];
        curSigArr[curSigLen++] = m[5];
        curSigArr[curSigLen++] = m[10];
      } else {
        curSigArr[curSigLen++] = rec.itemIdx;
        curSigArr[curSigLen++] = Math.round(normOp * 20);
        curSigArr[curSigLen++] = m[12];
        curSigArr[curSigLen++] = m[13];
        curSigArr[curSigLen++] = m[14];
        curSigArr[curSigLen++] = m[0];
        curSigArr[curSigLen++] = m[5];
        curSigArr[curSigLen++] = m[10];
      }
      const proxies = rec.visuals.proxies;
      for (let p = 0; p < proxies.length; p++) {
        const pr = proxies[p];
        let srcVisible = pr.source.visible;
        if (srcVisible) {
          let anc: THREE.Object3D | null = pr.source.parent;
          while (anc && anc !== rec.mesh) {
            if (!anc.visible) {
              srcVisible = false;
              break;
            }
            anc = anc.parent;
          }
        }
        if (!srcVisible) {
          pr.proxy.visible = false;
          continue;
        }
        if (pr.source.matrixAutoUpdate || pr.source.matrixWorldNeedsUpdate) {
          pr.source.updateMatrixWorld();
        }
        pr.proxy.matrix.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorld.copy(pr.source.matrixWorld);
        pr.proxy.matrixWorldNeedsUpdate = false;
        pr.proxy.visible = true;
        if (Math.abs(normOp - pr.lastNormOp) > 1e-4) {
          pr.lastNormOp = normOp;
          pr.mat.color.setRGB(normOp, normOp, normOp);
        }
        activeProxies.push(pr.proxy);
      }
    }

    let viewW: number;
    let viewH: number;
    if (viewportW !== undefined && viewportH !== undefined) {
      viewW = Math.max(1, viewportW);
      viewH = Math.max(1, viewportH);
    } else {
      renderer.getSize(sizeScratch);
      viewW = Math.max(1, sizeScratch.x);
      viewH = Math.max(1, sizeScratch.y);
    }
    ensureTargets(viewW, viewH);
    if (!maskRT || !blurRT || !compositeTarget || !sceneDepthTex) return;

    refreshDepthOccluders(scene, pickups);

    let sigMatches = curSigLen === lastSigLen;
    if (sigMatches) {
      for (let i = 0; i < curSigLen; i++) {
        if (Math.abs(curSigArr[i] - lastSigArr[i]) > 1e-4) {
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
      camNear === lastCamNear &&
      camera.far === lastCamFar &&
      sigMatches &&
      matricesEqual(vme, lastCamMatrix) &&
      matricesEqual(camera.projectionMatrix.elements, lastProjMatrix);

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevScissorTest = renderer.getScissorTest();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    let useScissor = false;
    let rtSx = 0;
    let rtSy = 0;
    let rtSw = rtW;
    let rtSh = rtH;
    let mainSx = 0;
    let mainSy = 0;
    let mainSw = viewW;
    let mainSh = viewH;
    let padNdcMinX = -1;
    let padNdcMaxX = 1;
    let padNdcMinY = -1;
    let padNdcMaxY = 1;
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
        padNdcMinX = (x0 / rtW) * 2 - 1;
        padNdcMaxX = (x1 / rtW) * 2 - 1;
        padNdcMinY = (y0 / rtH) * 2 - 1;
        padNdcMaxY = (y1 / rtH) * 2 - 1;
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
        // Sync and range/NDC-rect cull ONLY dynamic occluders; static geometry is 1 merged draw call.
        const occCutoff = maxPickupBackDist + 0.6;
        const projElems = camera.projectionMatrix.elements;
        let visibleDynCount = 0;
        for (let i = 0; i < dynamicProxies.length; i++) {
          const dp = dynamicProxies[i];
          const obj = dp.source;
          if (isAncestorHiddenOrNoOcclude(obj, scene)) {
            dp.proxy.visible = false;
            continue;
          }
          const mat = obj.material;
          const skipMat = Array.isArray(mat)
            ? mat.length > 0 && mat.every(isNonOccluderMat)
            : isNonOccluderMat(mat);
          if (skipMat) {
            dp.proxy.visible = false;
            continue;
          }
          if (obj.matrixAutoUpdate || obj.matrixWorldNeedsUpdate) {
            obj.updateMatrixWorld();
          }
          occluderSphereScratch.copy(dp.localSphere).applyMatrix4(obj.matrixWorld);
          const maxReach = occCutoff + occluderSphereScratch.radius;
          const odx = occluderSphereScratch.center.x - camPos.x;
          const ody = occluderSphereScratch.center.y - camPos.y;
          const odz = occluderSphereScratch.center.z - camPos.z;
          if (odx * odx + ody * ody + odz * odz > maxReach * maxReach) {
            dp.proxy.visible = false;
            continue;
          }
          if (
            useScissor &&
            !sphereOverlapsNdcRect(
              occluderSphereScratch.center,
              occluderSphereScratch.radius,
              vme,
              projElems,
              padNdcMinX,
              padNdcMaxX,
              padNdcMinY,
              padNdcMaxY,
              camNear,
            )
          ) {
            dp.proxy.visible = false;
            continue;
          }
          dp.proxy.matrix.copy(obj.matrixWorld);
          dp.proxy.matrixWorld.copy(obj.matrixWorld);
          dp.proxy.matrixWorldNeedsUpdate = false;
          dp.proxy.visible = true;
          visibleDynCount++;
        }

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

        // Pass 1: Dedicated occluder depth scene (1 merged static draw call + visible dynamic proxies)
        if (hasStaticDepth || visibleDynCount > 0) {
          renderer.render(depthOnlyScene, camera);
        }

        // Pass 2: Visible pickup silhouettes
        renderer.render(maskScene, camera);

        // Pass 3: Horizontal bilinear 5-tap blur maskRT -> blurRT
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

        // Pass 4: Vertical bilinear 5-tap blur blurRT -> compositeTarget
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
        lastCamNear = camNear;
        lastCamFar = camera.far;
        lastRtW = rtW;
        lastRtH = rtH;
        lastSigLen = curSigLen;
        for (let i = 0; i < curSigLen; i++) {
          lastSigArr[i] = curSigArr[i];
        }
        lastCamMatrix.set(vme);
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
      compositeMat.uniforms.uDepthAB.value.set(camNear * camera.far, camera.far - camNear);
      compositeMat.uniforms.uCameraFar.value = camera.far;
      compositeMat.uniforms.uMaxOpacity.value = maxFadedOp;
      compositeMat.uniforms.uItemFrontDist.value = canReuseMask
        ? lastMinFrontDist
        : Number.isFinite(minFrontDist)
          ? minFrontDist
          : 1000.0;
      renderer.render(quadScene, quadCam);

      // Pass 6: ALL twinkling 4-point star glints in ONE instanced draw call
      renderStarGlints(renderer, camera, visibleItems, viewW, viewH);
    } finally {
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setScissorTest(prevScissorTest);
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClearColor, prevClearAlpha);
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
      disposeStaticDepthMesh();
      clearDynamicProxies();
      pickupBodyMeshSet.clear();
      starGeom.dispose();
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
