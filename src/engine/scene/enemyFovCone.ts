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

function buildFovSectorGeometry(
  halfAngleRad: number,
  radius: number,
  segments = 128,
): THREE.BufferGeometry {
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
  geom.computeBoundingSphere();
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
  const geometry = buildFovSectorGeometry(halfAngleRad, sightRange, FOV_SEGMENTS);
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const hitAttr = geometry.getAttribute('aHit') as THREE.BufferAttribute;
  const hitArr = hitAttr.array as Float32Array;

  const fovSin = new Float32Array(FOV_SEGMENTS + 1);
  const fovCos = new Float32Array(FOV_SEGMENTS + 1);
  for (let si = 0; si <= FOV_SEGMENTS; si++) {
    const normA = (si / FOV_SEGMENTS) * 2 - 1;
    const ang = normA * halfAngleRad;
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

  const lastRayDists = new Float32Array(FOV_SEGMENTS + 1).fill(-1);
  let lastInvScaleZ = -1;
  const outerRingOffset = FOV_RINGS * (FOV_SEGMENTS + 1);
  const outerPosFloatOffset = outerRingOffset * 3;

  const setRays = (dists: ArrayLike<number>, scaleZ: number): void => {
    const invScaleZ = scaleZ > 0.1 ? 1 / scaleZ : 1;
    const scaleChanged = Math.abs(invScaleZ - lastInvScaleZ) > 1e-5;
    const hitThreshold = sightRange * 0.985;
    let minPosSi = FOV_SEGMENTS + 1;
    let maxPosSi = -1;
    let minHitSi = FOV_SEGMENTS + 1;
    let maxHitSi = -1;
    for (let si = 0; si <= FOV_SEGMENTS; si++) {
      const raw = si < dists.length ? dists[si] : sightRange;
      const clamped = Math.max(0.05, Math.min(sightRange, Number.isFinite(raw) ? raw : sightRange));
      const prev = lastRayDists[si];
      const rayChanged = Math.abs(clamped - prev) > 1e-4;
      const isHit = clamped < hitThreshold ? 1.0 : 0.0;
      if (!rayChanged && !(scaleChanged && isHit > 0.5)) continue;
      lastRayDists[si] = clamped;
      const prevHit = hitArr[si];
      const hitChanged = prevHit !== isHit;
      const zScale = isHit > 0.5 ? invScaleZ : 1.0;
      const outerIdx = outerRingOffset + si;
      if (hitChanged) {
        hitArr[si] = isHit;
        hitArr[outerIdx] = isHit;
        if (si < minHitSi) minHitSi = si;
        if (si > maxHitSi) maxHitSi = si;
      }
      const pIdx = outerIdx * 3;
      posArr[pIdx] = fovSin[si] * clamped;
      posArr[pIdx + 2] = fovCos[si] * clamped * zScale;
      if (si < minPosSi) minPosSi = si;
      if (si > maxPosSi) maxPosSi = si;
    }
    lastInvScaleZ = invScaleZ;
    if (maxPosSi >= minPosSi) {
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(outerPosFloatOffset + minPosSi * 3, (maxPosSi - minPosSi + 1) * 3);
      posAttr.needsUpdate = true;
    }
    if (maxHitSi >= minHitSi) {
      const hitCount = maxHitSi - minHitSi + 1;
      hitAttr.clearUpdateRanges();
      hitAttr.addUpdateRange(minHitSi, hitCount);
      hitAttr.addUpdateRange(outerRingOffset + minHitSi, hitCount);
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
