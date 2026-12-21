import * as THREE from 'three';

export const FADE_START_DIST = 1.6;
export const FADE_END_DIST = 4.6;

export function computeDistanceFade(dist: number): number {
  if (dist <= FADE_START_DIST) return 1;
  if (dist >= FADE_END_DIST) return 0;
  const t = (dist - FADE_START_DIST) / (FADE_END_DIST - FADE_START_DIST);
  const s = 1 - t * t * (3 - 2 * t);
  return s * s;
}

export const STAR_ANCHORS: ReadonlyArray<{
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

  float halo = max(0.0, blurVal - rawMask * 0.22);
  if (halo < 0.004) discard;

  float pxDist = sampleSceneDist(vUv);
  float depthVis = smoothstep(uItemFrontDist - 0.08, uItemFrontDist - 0.015, pxDist);
  if (depthVis < 0.01) discard;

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
  float anchorDist = sampleSceneDist(uAnchorUv);
  if (anchorDist < uStarDist - 0.03) discard;

  vec2 o = uTexel * 1.25;
  float m = texture2D(uMaskTex, uAnchorUv).r;
  m = max(m, texture2D(uMaskTex, uAnchorUv + vec2(o.x, 0.0)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv - vec2(o.x, 0.0)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv + vec2(0.0, o.y)).r);
  m = max(m, texture2D(uMaskTex, uAnchorUv - vec2(0.0, o.y)).r);
  float maskVis = smoothstep(0.01, 0.14, m);
  if (maskVis < 0.01) discard;

  float pxDist = sampleSceneDist(vScreenUv);
  float pxVis = smoothstep(uStarDist - 0.075, uStarDist - 0.015, pxDist);
  if (pxVis < 0.01) discard;

  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 p = vec2(vLocal.x * c - vLocal.y * s, vLocal.x * s + vLocal.y * c);

  float rayH = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 3.2);
  float rayV = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 3.2);
  float mainCross = (rayH + rayV) * 0.92;

  vec2 d = vec2(p.x + p.y, p.y - p.x) * 0.70710678;
  float diagA = exp(-abs(d.y) * 26.0) * exp(-abs(d.x) * 6.5);
  float diagB = exp(-abs(d.x) * 26.0) * exp(-abs(d.y) * 6.5);
  float diagCross = (diagA + diagB) * 0.34;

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

export interface PickupGlowMaterials {
  depthOnlyMat: THREE.MeshBasicMaterial;
  blurMat: THREE.ShaderMaterial;
  compositeMat: THREE.ShaderMaterial;
  starMat: THREE.ShaderMaterial;
  dispose: () => void;
}

export function createGlowMaterials(): PickupGlowMaterials {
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

  return {
    depthOnlyMat,
    blurMat,
    compositeMat,
    starMat,
    dispose: () => {
      depthOnlyMat.dispose();
      blurMat.dispose();
      compositeMat.dispose();
      starMat.dispose();
    },
  };
}
