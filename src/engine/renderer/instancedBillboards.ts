import * as THREE from 'three';

export interface InstancedBillboardPoolOptions {
  name: string;
  capacity: number;
  texture: THREE.Texture | null;
  blending?: THREE.Blending;
  depthTest?: boolean;
  depthWrite?: boolean;
  renderOrder?: number;
  noGlowOcclude?: boolean;
  noShadow?: boolean;
  fog?: boolean;
}

export interface InstancedBillboardPool {
  mesh: THREE.Mesh;
  capacity: number;
  /** Sets the instance transform/color data at slot index (0 <= slot < capacity). */
  setSlot: (
    slot: number,
    x: number,
    y: number,
    z: number,
    scale: number,
    rotation: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ) => void;
  /** Marks active instance count and queues minimal GPU attribute upload. */
  commit: (activeCount: number) => void;
  /** Clears all visible instances (0 draw calls when empty). */
  clear: () => void;
  setTexture: (texture: THREE.Texture | null) => void;
  dispose: () => void;
}

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aInstancePos;
  attribute vec2 aInstanceScaleRot;
  attribute vec4 aInstanceColorAlpha;

  varying vec2 vUv;
  varying vec4 vColorAlpha;

  void main() {
    vUv = uv;
    vColorAlpha = aInstanceColorAlpha;

    float scale = aInstanceScaleRot.x;
    float rot = aInstanceScaleRot.y;
    float c = cos(rot);
    float s = sin(rot);

    vec2 rotated = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    ) * scale;

    // Extract camera right & up axes directly from the view matrix (world-space billboard)
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = aInstancePos + camRight * rotated.x + camUp * rotated.y;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;

  varying vec2 vUv;
  varying vec4 vColorAlpha;

  void main() {
    float alpha = vColorAlpha.a;
    if (alpha <= 0.002) discard;

    vec3 col = vColorAlpha.rgb;
    if (uHasMap > 0.5) {
      vec4 tex = texture2D(uMap, vUv);
      col *= tex.rgb;
      alpha *= tex.a;
    }
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Shared zero-GC instanced camera-facing billboard pool.
 * Replaces N individual THREE.Sprite + THREE.SpriteMaterial objects with a single
 * InstancedBufferGeometry draw call (and 0 draw calls when activeCount === 0).
 */
export function createInstancedBillboardPool(
  options: InstancedBillboardPoolOptions,
): InstancedBillboardPool {
  const capacity = Math.max(1, options.capacity);

  const posData = new Float32Array(capacity * 3);
  const scaleRotData = new Float32Array(capacity * 2);
  const colorAlphaData = new Float32Array(capacity * 4);

  const geometry = new THREE.InstancedBufferGeometry();
  const quadPos = new Float32Array([
    -0.5, -0.5, 0,
     0.5, -0.5, 0,
     0.5,  0.5, 0,
    -0.5,  0.5, 0,
  ]);
  const quadUv = new Float32Array([
    0, 0,
    1, 0,
    1, 1,
    0, 1,
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(quadPos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(quadUv, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  const posAttr = new THREE.InstancedBufferAttribute(posData, 3);
  const scaleRotAttr = new THREE.InstancedBufferAttribute(scaleRotData, 2);
  const colorAlphaAttr = new THREE.InstancedBufferAttribute(colorAlphaData, 4);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  scaleRotAttr.setUsage(THREE.DynamicDrawUsage);
  colorAlphaAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('aInstancePos', posAttr);
  geometry.setAttribute('aInstanceScaleRot', scaleRotAttr);
  geometry.setAttribute('aInstanceColorAlpha', colorAlphaAttr);
  geometry.instanceCount = 0;

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uMap: { value: options.texture },
      uHasMap: { value: options.texture ? 1.0 : 0.0 },
    },
    transparent: true,
    depthTest: options.depthTest ?? true,
    depthWrite: options.depthWrite ?? false,
    blending: options.blending ?? THREE.NormalBlending,
    side: THREE.DoubleSide,
    fog: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = options.name;
  mesh.frustumCulled = false;
  mesh.visible = false;
  if (options.renderOrder !== undefined) mesh.renderOrder = options.renderOrder;
  if (options.noGlowOcclude ?? true) mesh.userData.noGlowOcclude = true;
  if (options.noShadow ?? true) mesh.userData.noShadow = true;

  const setSlot = (
    slot: number,
    x: number,
    y: number,
    z: number,
    scale: number,
    rotation: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ): void => {
    const i3 = slot * 3;
    posData[i3] = x;
    posData[i3 + 1] = y;
    posData[i3 + 2] = z;

    const i2 = slot * 2;
    scaleRotData[i2] = scale;
    scaleRotData[i2 + 1] = rotation;

    const i4 = slot * 4;
    colorAlphaData[i4] = r;
    colorAlphaData[i4 + 1] = g;
    colorAlphaData[i4 + 2] = b;
    colorAlphaData[i4 + 3] = alpha;
  };

  const commit = (activeCount: number): void => {
    const clamped = Math.max(0, Math.min(capacity, activeCount));
    geometry.instanceCount = clamped;
    mesh.visible = clamped > 0;
    if (clamped > 0) {
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(0, clamped * 3);
      posAttr.needsUpdate = true;

      scaleRotAttr.clearUpdateRanges();
      scaleRotAttr.addUpdateRange(0, clamped * 2);
      scaleRotAttr.needsUpdate = true;

      colorAlphaAttr.clearUpdateRanges();
      colorAlphaAttr.addUpdateRange(0, clamped * 4);
      colorAlphaAttr.needsUpdate = true;
    }
  };

  const clear = (): void => {
    geometry.instanceCount = 0;
    mesh.visible = false;
  };

  const setTexture = (texture: THREE.Texture | null): void => {
    material.uniforms.uMap.value = texture;
    material.uniforms.uHasMap.value = texture ? 1.0 : 0.0;
  };

  const dispose = (): void => {
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
  };

  return {
    mesh,
    capacity,
    setSlot,
    commit,
    clear,
    setTexture,
    dispose,
  };
}
