import * as THREE from 'three';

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

  float sideLine = 0.0;
  if (ang > 0.958) {
    sideLine = smoothstep(0.96, 0.992, ang) * (1.0 - smoothstep(0.992, 1.0, ang));
    sideLine *= originFade * sqrtInvR;
  }

  float arcLine = 0.0;
  float crouchBand = 0.0;
  if (vHit < 0.75) {
    float openMask = 1.0 - smoothstep(0.25, 0.75, vHit);
    if (r > 0.97) {
      float edgeFade = 1.0 - smoothstep(0.94, 1.0, ang);
      arcLine = smoothstep(0.972, 0.990, r) * (1.0 - smoothstep(0.990, 1.0, r));
      arcLine *= edgeFade * 0.65 * openMask;
    }
    // Faint mid-range crouch-sight reference arc (~6.8m / 12.2m = 0.557)
    float cb = (r - 0.557) * 90.90909;
    if (cb > -3.0 && cb < 3.0) {
      crouchBand = exp(-cb * cb) * (1.0 - smoothstep(0.92, 1.0, ang)) * 0.28 * openMask;
    }
  }

  float wallEdge = r > 0.928 && vHit > 0.0 ? smoothstep(0.93, 1.0, r) * vHit * 0.35 : 0.0;
  float alpha = fill + (sideLine + arcLine + crouchBand) * uEdgeAlpha - wallEdge * fill;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.45));
}
`;

/**
 * Keeps the 9x129 vertex attribute layout expected by the FOV contract while
 * indexing ONLY the 128 fan triangles (ring 0 -> ring 8) and updating only the
 * outer ring on the CPU/GPU per frame.
 */
function buildFovSectorGeometry(
  halfAngleRad: number,
  radius: number,
  segments = 128,
  rings = 8,
): THREE.BufferGeometry {
  const stride = segments + 1;
  const vertCount = (rings + 1) * stride;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const hits = new Float32Array(vertCount);
  const indices = new Uint16Array(segments * 3);

  for (let ri = 0; ri <= rings; ri++) {
    const t = ri / rings;
    const r = t * radius;
    const rowOffset = ri * stride;
    for (let si = 0; si <= segments; si++) {
      const normA = (si / segments) * 2 - 1;
      const angle = normA * halfAngleRad;
      const idx = rowOffset + si;
      const pIdx = idx * 3;
      positions[pIdx] = Math.sin(angle) * r;
      positions[pIdx + 2] = Math.cos(angle) * r;
      const uIdx = idx * 2;
      uvs[uIdx] = normA;
      uvs[uIdx + 1] = t;
    }
  }

  const outerOffset = rings * stride;
  const mid = segments >> 1;
  let ii = 0;
  for (let si = 0; si < segments; si++) {
    const c = outerOffset + si;
    const originIdx = si < mid ? si : si + 1;
    indices[ii++] = originIdx;
    indices[ii++] = c;
    indices[ii++] = c + 1;
  }

  const geom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const hitAttr = new THREE.BufferAttribute(hits, 1);
  hitAttr.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', posAttr);
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('aHit', hitAttr);
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, radius * 0.5), radius);
  return geom;
}

export interface EnemyFovConeHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setRays: (dists: ArrayLike<number>, scaleZ: number) => void;
  dispose: () => void;
}

export function createEnemyFovCone(
  halfAngleRad: number,
  sightRange: number,
  initialColor: THREE.Color,
): EnemyFovConeHandle {
  const FOV_SEGMENTS = 128;
  const FOV_RINGS = 8;
  const STRIDE = FOV_SEGMENTS + 1;
  const OUTER_OFFSET = FOV_RINGS * STRIDE;
  const OUTER_POS_OFFSET = OUTER_OFFSET * 3;

  const geometry = buildFovSectorGeometry(halfAngleRad, sightRange, FOV_SEGMENTS, FOV_RINGS);
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const hitAttr = geometry.getAttribute('aHit') as THREE.BufferAttribute;
  const hitArr = hitAttr.array as Float32Array;

  const fovSin = new Float32Array(STRIDE);
  const fovCos = new Float32Array(STRIDE);
  for (let si = 0; si <= FOV_SEGMENTS; si++) {
    const ang = ((si / FOV_SEGMENTS) * 2 - 1) * halfAngleRad;
    fovSin[si] = Math.sin(ang);
    fovCos[si] = Math.cos(ang);
  }

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: initialColor.clone() },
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

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'EnemyFovCone';
  mesh.position.y = 0.025;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;
  mesh.userData.noGlowOcclude = true;

  const lastRayDists = new Float32Array(STRIDE).fill(-1);
  let lastInvScaleZ = -1;
  const hitThreshold = sightRange * 0.985;

  const setRays = (dists: ArrayLike<number>, scaleZ: number): void => {
    const invScaleZ = scaleZ > 0.1 ? 1 / scaleZ : 1;
    const scaleChanged = Math.abs(invScaleZ - lastInvScaleZ) > 1e-5;
    let minPosSi = STRIDE;
    let maxPosSi = -1;
    let minHitSi = STRIDE;
    let maxHitSi = -1;

    for (let si = 0; si <= FOV_SEGMENTS; si++) {
      const raw = si < dists.length ? dists[si] : sightRange;
      const safeRaw = Number.isFinite(raw) ? raw : sightRange;
      const clamped = safeRaw < 0.05 ? 0.05 : safeRaw > sightRange ? sightRange : safeRaw;
      const rayChanged = Math.abs(clamped - lastRayDists[si]) > 1e-4;
      const isHit = clamped < hitThreshold ? 1.0 : 0.0;
      if (!rayChanged && !(scaleChanged && isHit > 0.5)) continue;

      lastRayDists[si] = clamped;
      const outerIdx = OUTER_OFFSET + si;
      if (hitArr[si] !== isHit) {
        hitArr[si] = isHit;
        hitArr[outerIdx] = isHit;
        if (si < minHitSi) minHitSi = si;
        if (si > maxHitSi) maxHitSi = si;
      }
      const pIdx = outerIdx * 3;
      posArr[pIdx] = fovSin[si] * clamped;
      posArr[pIdx + 2] = fovCos[si] * clamped * (isHit > 0.5 ? invScaleZ : 1.0);
      if (si < minPosSi) minPosSi = si;
      if (si > maxPosSi) maxPosSi = si;
    }

    lastInvScaleZ = invScaleZ;
    if (maxPosSi >= minPosSi) {
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(OUTER_POS_OFFSET + minPosSi * 3, (maxPosSi - minPosSi + 1) * 3);
      posAttr.needsUpdate = true;
    }
    if (maxHitSi >= minHitSi) {
      const hitCount = maxHitSi - minHitSi + 1;
      hitAttr.clearUpdateRanges();
      hitAttr.addUpdateRange(minHitSi, hitCount);
      hitAttr.addUpdateRange(OUTER_OFFSET + minHitSi, hitCount);
      hitAttr.needsUpdate = true;
    }
  };

  return {
    mesh,
    material,
    setRays,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
