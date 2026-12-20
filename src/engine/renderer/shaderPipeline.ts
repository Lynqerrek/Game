import * as THREE from 'three';

export type ShaderUniformInput =
  | number
  | boolean
  | readonly [number, number]
  | readonly [number, number, number]
  | readonly [number, number, number, number]
  | THREE.Color
  | THREE.Vector2
  | THREE.Vector3
  | THREE.Vector4
  | THREE.Matrix3
  | THREE.Matrix4
  | THREE.Texture;

export interface ShaderPassSpec {
  id?: string;
  name?: string;
  vertexShader?: string;
  fragmentShader: string;
  uniforms?: Record<string, ShaderUniformInput>;
  enabled?: boolean;
  order?: number;
  strength?: number;
}

export interface ShaderPassInfo {
  id: string;
  name: string;
  enabled: boolean;
  order: number;
  strength: number;
  uniformNames: string[];
}

export interface ShaderPassHandle {
  readonly id: string;
  setEnabled: (enabled: boolean) => void;
  setUniform: (name: string, value: ShaderUniformInput) => void;
  setUniforms: (uniforms: Record<string, ShaderUniformInput>) => void;
  setStrength: (strength: number) => void;
  setOrder: (order: number) => void;
  remove: () => void;
}

export interface ShaderMaterialSpec {
  vertexShader?: string;
  fragmentShader: string;
  uniforms?: Record<string, ShaderUniformInput>;
  transparent?: boolean;
  blending?: THREE.Blending;
  side?: THREE.Side;
  depthWrite?: boolean;
  depthTest?: boolean;
  wireframe?: boolean;
  fog?: boolean;
}

export interface MaterialPatchSpec {
  key?: string;
  vertexDefines?: string;
  vertexPars?: string;
  vertexMain?: string;
  fragmentDefines?: string;
  fragmentPars?: string;
  fragmentMain?: string;
  uniforms?: Record<string, ShaderUniformInput>;
}

export interface ShaderPresetDefinition {
  name: string;
  description: string;
  fragmentShader: string;
  uniforms?: Record<string, ShaderUniformInput>;
  strength?: number;
}

export const DEFAULT_POST_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const DEFAULT_OBJECT_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vPosWorld;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosWorld = wp.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SHADER_PRESETS: Readonly<Record<string, ShaderPresetDefinition>> = Object.freeze({
  vhs: {
    name: 'VHS Tape',
    description: 'Scanlines, chromatic bleed, tracking jitter, and tape grain',
    strength: 1,
    uniforms: { uNoise: 0.06, uScanline: 0.22, uAberration: 0.0035 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uTime;
      uniform float uStrength;
      uniform float uNoise;
      uniform float uScanline;
      uniform float uAberration;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float wobble = sin(vUv.y * 80.0 + uTime * 7.0) * 0.0008 + sin(vUv.y * 12.0 - uTime * 2.1) * 0.0012;
        float bar = smoothstep(0.985, 1.0, sin(vUv.y * 3.0 - uTime * 0.8));
        vec2 uv = clamp(vUv + vec2(wobble + bar * 0.015, 0.0), 0.001, 0.999);
        float off = uAberration * (1.0 + bar * 2.5);
        vec3 col;
        col.r = texture2D(tDiffuse, clamp(uv + vec2(off, 0.0), 0.0, 1.0)).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, clamp(uv - vec2(off, 0.0), 0.0, 1.0)).b;
        float scan = sin(vUv.y * uResolution.y * 1.15) * uScanline;
        col -= scan * 0.35;
        float grain = (hash(vUv * uResolution + fract(uTime * 17.3) * 100.0) - 0.5) * uNoise;
        col += grain + bar * 0.06;
        col = mix(col, col * vec3(1.06, 0.98, 0.90), 0.35);
        gl_FragColor = vec4(mix(base.rgb, clamp(col, 0.0, 1.0), clamp(uStrength, 0.0, 2.0)), base.a);
      }
    `,
  },
  crt: {
    name: 'CRT Monitor',
    description: 'Curved glass barrel distortion, phosphor grille, scanlines, and dark corners',
    strength: 1,
    uniforms: { uCurvature: 0.14, uScanline: 0.25 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform float uCurvature;
      uniform float uScanline;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec2 c = vUv * 2.0 - 1.0;
        vec2 curved = c * (1.0 + dot(c, c) * uCurvature);
        vec2 uv = curved * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
          gl_FragColor = vec4(mix(base.rgb, vec3(0.0), clamp(uStrength, 0.0, 1.0)), 1.0);
          return;
        }
        vec3 col = texture2D(tDiffuse, uv).rgb;
        float scan = 1.0 - uScanline * (0.5 + 0.5 * sin(uv.y * uResolution.y * 3.14159));
        float grille = 0.94 + 0.06 * sin(uv.x * uResolution.x * 2.094);
        float vig = smoothstep(1.35, 0.35, dot(c, c));
        col *= scan * grille * vig * 1.12;
        gl_FragColor = vec4(mix(base.rgb, clamp(col, 0.0, 1.0), clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  nightvision: {
    name: 'Night Vision',
    description: 'Amplified green phosphor vision with sensor grain and optic vignette',
    strength: 1,
    uniforms: { uGain: 2.2, uNoise: 0.09, uTint: [0.35, 1.0, 0.42] as readonly [number, number, number] },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uTime;
      uniform float uStrength;
      uniform float uGain;
      uniform float uNoise;
      uniform vec3 uTint;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
        float amp = pow(clamp(luma * uGain, 0.0, 1.5), 0.85);
        float n = (hash(vUv * uResolution + uTime * 31.7) - 0.5) * uNoise;
        float scan = 0.95 + 0.05 * sin(vUv.y * uResolution.y * 1.5);
        vec2 c = vUv - 0.5;
        float vig = smoothstep(0.75, 0.25, length(c));
        vec3 col = (amp + n) * uTint * scan * vig;
        gl_FragColor = vec4(mix(base.rgb, clamp(col, 0.0, 1.0), clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  psx: {
    name: 'PS1 Retro',
    description: 'Low-res pixelation with 4x4 ordered Bayer dithering and reduced color depth',
    strength: 1,
    uniforms: { uPixelSize: 3.0, uLevels: 12.0 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform float uPixelSize;
      uniform float uLevels;
      varying vec2 vUv;

      float bayer4(vec2 p) {
        vec2 m = mod(floor(p), 4.0);
        int i = int(m.x) + int(m.y) * 4;
        if (i == 0) return 0.0/16.0; if (i == 1) return 8.0/16.0; if (i == 2) return 2.0/16.0; if (i == 3) return 10.0/16.0;
        if (i == 4) return 12.0/16.0; if (i == 5) return 4.0/16.0; if (i == 6) return 14.0/16.0; if (i == 7) return 6.0/16.0;
        if (i == 8) return 3.0/16.0; if (i == 9) return 11.0/16.0; if (i == 10) return 1.0/16.0; if (i == 11) return 9.0/16.0;
        if (i == 12) return 15.0/16.0; if (i == 13) return 7.0/16.0; if (i == 14) return 13.0/16.0;
        return 5.0/16.0;
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float px = max(1.0, uPixelSize);
        vec2 grid = max(vec2(1.0), uResolution / px);
        vec2 uv = (floor(vUv * grid) + 0.5) / grid;
        vec3 col = texture2D(tDiffuse, uv).rgb;
        float d = (bayer4(vUv * grid) - 0.5) / max(2.0, uLevels);
        col = floor(clamp(col + d, 0.0, 1.0) * uLevels + 0.5) / uLevels;
        gl_FragColor = vec4(mix(base.rgb, col, clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  thermal: {
    name: 'Thermal Vision',
    description: 'False-color infrared luminance heat map',
    strength: 1,
    uniforms: { uContrast: 1.5 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uStrength;
      uniform float uContrast;
      varying vec2 vUv;

      vec3 heatMap(float t) {
        vec3 c0 = vec3(0.05, 0.02, 0.25);
        vec3 c1 = vec3(0.45, 0.0, 0.65);
        vec3 c2 = vec3(0.95, 0.2, 0.08);
        vec3 c3 = vec3(1.0, 0.85, 0.15);
        vec3 c4 = vec3(1.0, 1.0, 0.98);
        if (t < 0.25) return mix(c0, c1, t / 0.25);
        if (t < 0.5) return mix(c1, c2, (t - 0.25) / 0.25);
        if (t < 0.75) return mix(c2, c3, (t - 0.5) / 0.25);
        return mix(c3, c4, (t - 0.75) / 0.25);
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
        float t = clamp(luma * uContrast, 0.0, 1.0);
        gl_FragColor = vec4(mix(base.rgb, heatMap(t), clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  noir: {
    name: 'Film Noir',
    description: 'High-contrast monochrome with subtle film grain and vignette',
    strength: 1,
    uniforms: { uContrast: 1.35, uGrain: 0.045 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uTime;
      uniform float uStrength;
      uniform float uContrast;
      uniform float uGrain;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float l = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
        l = clamp((l - 0.5) * uContrast + 0.5, 0.0, 1.0);
        float g = (hash(vUv * uResolution + fract(uTime * 11.3) * 50.0) - 0.5) * uGrain;
        float vig = smoothstep(0.9, 0.25, length(vUv - 0.5));
        vec3 col = vec3(clamp(l * vig + g, 0.0, 1.0)) * vec3(1.0, 0.99, 0.96);
        gl_FragColor = vec4(mix(base.rgb, col, clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  chromatic: {
    name: 'Chromatic Aberration',
    description: 'Radial lens RGB color fringing',
    strength: 1,
    uniforms: { uAmount: 0.008 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uStrength;
      uniform float uAmount;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec2 dir = vUv - 0.5;
        vec2 off = dir * uAmount * uStrength;
        vec3 col;
        col.r = texture2D(tDiffuse, clamp(vUv + off, 0.0, 1.0)).r;
        col.g = base.g;
        col.b = texture2D(tDiffuse, clamp(vUv - off, 0.0, 1.0)).b;
        gl_FragColor = vec4(col, base.a);
      }
    `,
  },
  glitch: {
    name: 'Digital Glitch',
    description: 'Intermittent horizontal slice tearing and RGB desync',
    strength: 1,
    uniforms: { uSpeed: 4.0, uAmount: 0.035 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uStrength;
      uniform float uSpeed;
      uniform float uAmount;
      varying vec2 vUv;

      float hash(float n) { return fract(sin(n) * 43758.5453); }

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float t = floor(uTime * uSpeed);
        float band = floor(vUv.y * 22.0);
        float r = hash(band * 17.3 + t * 31.7);
        float gate = step(0.84, r) * step(0.35, hash(t * 9.1));
        float shift = (hash(band + t * 7.0) - 0.5) * 2.0 * uAmount * gate * uStrength;
        vec2 uv = clamp(vUv + vec2(shift, 0.0), 0.0, 1.0);
        vec3 col;
        col.r = texture2D(tDiffuse, clamp(uv + vec2(shift * 0.45, 0.0), 0.0, 1.0)).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, clamp(uv - vec2(shift * 0.45, 0.0), 0.0, 1.0)).b;
        gl_FragColor = vec4(col, base.a);
      }
    `,
  },
  pixelate: {
    name: 'Pixelate',
    description: 'Configurable chunky mosaic pixel grid',
    strength: 1,
    uniforms: { uPixelSize: 6.0 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform float uPixelSize;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec2 grid = max(vec2(1.0), uResolution / max(1.0, uPixelSize));
        vec2 uv = (floor(vUv * grid) + 0.5) / grid;
        vec3 col = texture2D(tDiffuse, uv).rgb;
        gl_FragColor = vec4(mix(base.rgb, col, clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  'bloom-tint': {
    name: 'Soft Bloom',
    description: '9-tap bright-pass glow halo around highlights',
    strength: 1,
    uniforms: { uThreshold: 0.45, uRadius: 3.0, uIntensity: 0.85 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform float uThreshold;
      uniform float uRadius;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec2 px = (uRadius / max(uResolution, vec2(1.0)));
        vec3 glow = vec3(0.0);
        for (int x = -1; x <= 1; x++) {
          for (int y = -1; y <= 1; y++) {
            vec3 s = texture2D(tDiffuse, clamp(vUv + vec2(float(x), float(y)) * px, 0.0, 1.0)).rgb;
            float l = dot(s, vec3(0.299, 0.587, 0.114));
            glow += s * max(0.0, l - uThreshold);
          }
        }
        glow /= 9.0;
        vec3 col = base.rgb + glow * uIntensity * 2.2 * uStrength;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
      }
    `,
  },
  drunk: {
    name: 'Drunk / Dizzy',
    description: 'Wavy sinusoidal screen warp with subtle double-vision ghost',
    strength: 1,
    uniforms: { uSpeed: 2.2, uWarp: 0.012 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uStrength;
      uniform float uSpeed;
      uniform float uWarp;
      varying vec2 vUv;

      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float w = uWarp * uStrength;
        vec2 off = vec2(sin(vUv.y * 8.0 + uTime * uSpeed), cos(vUv.x * 7.0 + uTime * uSpeed * 0.85)) * w;
        vec3 a = texture2D(tDiffuse, clamp(vUv + off, 0.0, 1.0)).rgb;
        vec3 b = texture2D(tDiffuse, clamp(vUv - off * 1.4, 0.0, 1.0)).rgb;
        gl_FragColor = vec4(mix(base.rgb, mix(a, b, 0.35), clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  invert: {
    name: 'Invert Colors',
    description: 'Photographic negative inversion',
    strength: 1,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        gl_FragColor = vec4(mix(base.rgb, 1.0 - base.rgb, clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  posterize: {
    name: 'Posterize',
    description: 'Quantized cel-shaded color bands',
    strength: 1,
    uniforms: { uLevels: 5.0 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uStrength;
      uniform float uLevels;
      varying vec2 vUv;
      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        float lv = max(2.0, uLevels);
        vec3 p = floor(base.rgb * lv + 0.5) / lv;
        gl_FragColor = vec4(mix(base.rgb, p, clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  underwater: {
    name: 'Underwater',
    description: 'Cool teal-blue tint with slow caustic wave distortion',
    strength: 1,
    uniforms: { uTint: [0.35, 0.78, 0.95] as readonly [number, number, number], uWave: 0.008 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uStrength;
      uniform vec3 uTint;
      uniform float uWave;
      varying vec2 vUv;
      void main() {
        vec4 base = texture2D(tDiffuse, vUv);
        vec2 uv = clamp(vUv + vec2(sin(vUv.y * 16.0 + uTime * 2.0), cos(vUv.x * 14.0 + uTime * 1.6)) * uWave, 0.0, 1.0);
        vec3 col = texture2D(tDiffuse, uv).rgb * uTint;
        gl_FragColor = vec4(mix(base.rgb, col, clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
  sharpen: {
    name: 'Sharpen',
    description: 'Crisp 3x3 unsharp mask filter',
    strength: 1,
    uniforms: { uAmount: 0.9 },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform float uAmount;
      varying vec2 vUv;
      void main() {
        vec2 px = 1.0 / max(uResolution, vec2(1.0));
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 blur =
          texture2D(tDiffuse, vUv + vec2(-px.x, 0.0)).rgb +
          texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb +
          texture2D(tDiffuse, vUv + vec2(0.0, -px.y)).rgb +
          texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
        vec3 sharp = c.rgb * (1.0 + 4.0 * uAmount * uStrength) - blur * (uAmount * uStrength);
        gl_FragColor = vec4(clamp(sharp, 0.0, 1.0), c.a);
      }
    `,
  },
  edge: {
    name: 'Sobel Edge Outline',
    description: 'Stylized glowing wireframe/horror sketch edge detection',
    strength: 1,
    uniforms: {
      uEdgeColor: [0.95, 0.25, 0.25] as readonly [number, number, number],
      uThreshold: 0.14,
      uBgMix: 0.18,
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uStrength;
      uniform vec3 uEdgeColor;
      uniform float uThreshold;
      uniform float uBgMix;
      varying vec2 vUv;

      float lum(vec2 uv) {
        return dot(texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb, vec3(0.299, 0.587, 0.114));
      }

      void main() {
        vec2 px = 1.0 / max(uResolution, vec2(1.0));
        float tl = lum(vUv + vec2(-px.x, px.y));
        float t  = lum(vUv + vec2(0.0, px.y));
        float tr = lum(vUv + vec2(px.x, px.y));
        float l  = lum(vUv + vec2(-px.x, 0.0));
        float r  = lum(vUv + vec2(px.x, 0.0));
        float bl = lum(vUv + vec2(-px.x, -px.y));
        float b  = lum(vUv + vec2(0.0, -px.y));
        float br = lum(vUv + vec2(px.x, -px.y));
        float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
        float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
        float edge = smoothstep(uThreshold, uThreshold + 0.2, length(vec2(gx, gy)));
        vec4 base = texture2D(tDiffuse, vUv);
        vec3 col = base.rgb * uBgMix + uEdgeColor * edge;
        gl_FragColor = vec4(mix(base.rgb, clamp(col, 0.0, 1.0), clamp(uStrength, 0.0, 1.0)), base.a);
      }
    `,
  },
});

export function normalizeUniformValue(value: ShaderUniformInput): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (Array.isArray(value)) {
    const safe = value.map((n) => (typeof n === 'number' && Number.isFinite(n) ? n : 0));
    if (safe.length === 2) return new THREE.Vector2(safe[0], safe[1]);
    if (safe.length === 3) return new THREE.Vector3(safe[0], safe[1], safe[2]);
    if (safe.length === 4) return new THREE.Vector4(safe[0], safe[1], safe[2], safe[3]);
    return safe[0] ?? 0;
  }
  if (
    value instanceof THREE.Color ||
    value instanceof THREE.Vector2 ||
    value instanceof THREE.Vector3 ||
    value instanceof THREE.Vector4 ||
    value instanceof THREE.Matrix3 ||
    value instanceof THREE.Matrix4 ||
    value instanceof THREE.Texture
  ) {
    return value;
  }
  return 0;
}

export function buildUniformsRecord(
  input: Record<string, ShaderUniformInput> | undefined,
  includePostDefaults: boolean,
  width: number,
  height: number,
  strength = 1,
): Record<string, THREE.IUniform> {
  const out: Record<string, THREE.IUniform> = {};
  if (includePostDefaults) {
    out.tDiffuse = { value: null };
    out.uResolution = { value: new THREE.Vector2(Math.max(1, width), Math.max(1, height)) };
    out.uTime = { value: 0 };
    out.uDelta = { value: 0 };
    out.uStrength = { value: Number.isFinite(strength) ? strength : 1 };
  }
  if (input) {
    for (const key of Object.keys(input)) {
      out[key] = { value: normalizeUniformValue(input[key]) };
    }
  }
  return out;
}

interface InternalPass {
  id: string;
  name: string;
  enabled: boolean;
  order: number;
  strength: number;
  material: THREE.ShaderMaterial;
  uniforms: Record<string, THREE.IUniform>;
  customUniformNames: string[];
}

export interface ShaderPipeline {
  hasActivePasses: () => boolean;
  addPass: (spec: ShaderPassSpec) => ShaderPassHandle;
  removePass: (id: string) => boolean;
  clearPasses: () => void;
  setPassEnabled: (id: string, enabled: boolean) => boolean;
  setPassUniform: (id: string, name: string, value: ShaderUniformInput) => boolean;
  setPassUniforms: (id: string, uniforms: Record<string, ShaderUniformInput>) => boolean;
  getPasses: () => ShaderPassInfo[];
  trackMaterial: (material: THREE.ShaderMaterial) => () => void;
  tickMaterials: (dt: number) => void;
  setSize: (width: number, height: number) => void;
  beginSceneRender: () => boolean;
  endAndPresent: (dt: number) => void;
  dispose: () => void;
}

export function createShaderPipeline(
  renderer: THREE.WebGLRenderer,
  initialWidth: number,
  initialHeight: number,
): ShaderPipeline {
  let width = Math.max(1, Math.floor(initialWidth));
  let height = Math.max(1, Math.floor(initialHeight));
  let targetA: THREE.WebGLRenderTarget | null = null;
  let targetB: THREE.WebGLRenderTarget | null = null;
  let quadScene: THREE.Scene | null = null;
  let quadCamera: THREE.OrthographicCamera | null = null;
  let quadGeo: THREE.PlaneGeometry | null = null;
  let quadMesh: THREE.Mesh | null = null;
  let passSeq = 1;
  let elapsed = 0;

  const passes: InternalPass[] = [];
  const trackedMaterials = new Set<THREE.ShaderMaterial>();

  const ensureTargets = () => {
    const dpr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    const rw = Math.max(1, Math.floor(width * dpr));
    const rh = Math.max(1, Math.floor(height * dpr));
    if (!targetA) {
      const opts: THREE.RenderTargetOptions = {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: true,
      };
      targetA = new THREE.WebGLRenderTarget(rw, rh, opts);
      targetB = new THREE.WebGLRenderTarget(rw, rh, opts);
    } else if (targetA.width !== rw || targetA.height !== rh) {
      targetA.setSize(rw, rh);
      targetB!.setSize(rw, rh);
    }
    if (!quadScene) {
      quadScene = new THREE.Scene();
      quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      quadGeo = new THREE.PlaneGeometry(2, 2);
      quadMesh = new THREE.Mesh(quadGeo);
      quadMesh.frustumCulled = false;
      quadScene.add(quadMesh);
    }
  };

  const sortPasses = () => {
    passes.sort((a, b) => a.order - b.order);
  };

  const removePass = (id: string): boolean => {
    const idx = passes.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    passes[idx].material.dispose();
    passes.splice(idx, 1);
    return true;
  };

  const updateUniform = (pass: InternalPass, name: string, value: ShaderUniformInput) => {
    const existing = pass.uniforms[name];
    const nextVal = normalizeUniformValue(value);
    if (existing) {
      if (
        existing.value instanceof THREE.Vector2 &&
        nextVal instanceof THREE.Vector2
      ) {
        existing.value.copy(nextVal);
      } else if (
        existing.value instanceof THREE.Vector3 &&
        nextVal instanceof THREE.Vector3
      ) {
        existing.value.copy(nextVal);
      } else if (
        existing.value instanceof THREE.Vector4 &&
        nextVal instanceof THREE.Vector4
      ) {
        existing.value.copy(nextVal);
      } else if (
        existing.value instanceof THREE.Color &&
        nextVal instanceof THREE.Color
      ) {
        existing.value.copy(nextVal);
      } else {
        existing.value = nextVal;
      }
    } else {
      pass.uniforms[name] = { value: nextVal };
      if (!pass.customUniformNames.includes(name)) {
        pass.customUniformNames.push(name);
      }
    }
  };

  const hasActivePasses = () => {
    for (let i = 0; i < passes.length; i++) {
      if (passes[i].enabled) return true;
    }
    return false;
  };

  const addPass = (spec: ShaderPassSpec): ShaderPassHandle => {
    const id = spec.id && spec.id.trim().length > 0 ? spec.id.trim() : `shader-pass-${passSeq++}`;
    removePass(id);
    const dpr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    const rw = Math.max(1, Math.floor(width * dpr));
    const rh = Math.max(1, Math.floor(height * dpr));
    const strength =
      typeof spec.strength === 'number' && Number.isFinite(spec.strength) ? spec.strength : 1;
    const uniforms = buildUniformsRecord(spec.uniforms, true, rw, rh, strength);
    const material = new THREE.ShaderMaterial({
      vertexShader: spec.vertexShader ?? DEFAULT_POST_VERTEX_SHADER,
      fragmentShader: spec.fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    const entry: InternalPass = {
      id,
      name: spec.name ?? id,
      enabled: spec.enabled !== false,
      order: typeof spec.order === 'number' && Number.isFinite(spec.order) ? spec.order : 0,
      strength,
      material,
      uniforms,
      customUniformNames: spec.uniforms ? Object.keys(spec.uniforms) : [],
    };
    passes.push(entry);
    sortPasses();

    return {
      id,
      setEnabled: (enabled) => {
        entry.enabled = Boolean(enabled);
      },
      setUniform: (name, value) => updateUniform(entry, name, value),
      setUniforms: (map) => {
        for (const k of Object.keys(map)) updateUniform(entry, k, map[k]);
      },
      setStrength: (next) => {
        if (!Number.isFinite(next)) return;
        entry.strength = next;
        if (entry.uniforms.uStrength) entry.uniforms.uStrength.value = next;
      },
      setOrder: (next) => {
        if (!Number.isFinite(next)) return;
        entry.order = next;
        sortPasses();
      },
      remove: () => {
        removePass(id);
      },
    };
  };

  const tickMaterials = (dt: number) => {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    elapsed += safeDt;
    if (trackedMaterials.size === 0) return;
    const dpr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
    const rw = Math.max(1, Math.floor(width * dpr));
    const rh = Math.max(1, Math.floor(height * dpr));
    trackedMaterials.forEach((mat) => {
      if (mat.uniforms.uTime) mat.uniforms.uTime.value = elapsed;
      if (mat.uniforms.uDelta) mat.uniforms.uDelta.value = safeDt;
      if (mat.uniforms.uResolution?.value instanceof THREE.Vector2) {
        mat.uniforms.uResolution.value.set(rw, rh);
      }
    });
  };

  return {
    hasActivePasses,
    addPass,
    removePass,
    clearPasses: () => {
      for (let i = 0; i < passes.length; i++) passes[i].material.dispose();
      passes.length = 0;
    },
    setPassEnabled: (id, enabled) => {
      const p = passes.find((x) => x.id === id);
      if (!p) return false;
      p.enabled = Boolean(enabled);
      return true;
    },
    setPassUniform: (id, name, value) => {
      const p = passes.find((x) => x.id === id);
      if (!p) return false;
      updateUniform(p, name, value);
      return true;
    },
    setPassUniforms: (id, uniforms) => {
      const p = passes.find((x) => x.id === id);
      if (!p) return false;
      for (const k of Object.keys(uniforms)) updateUniform(p, k, uniforms[k]);
      return true;
    },
    getPasses: () =>
      passes.map((p) => ({
        id: p.id,
        name: p.name,
        enabled: p.enabled,
        order: p.order,
        strength: p.strength,
        uniformNames: p.customUniformNames.slice(),
      })),
    trackMaterial: (mat) => {
      trackedMaterials.add(mat);
      return () => trackedMaterials.delete(mat);
    },
    tickMaterials,
    setSize: (w, h) => {
      width = Math.max(1, Math.floor(w));
      height = Math.max(1, Math.floor(h));
      if (targetA && targetB) {
        const dpr = renderer.getPixelRatio ? renderer.getPixelRatio() : 1;
        targetA.setSize(Math.max(1, Math.floor(width * dpr)), Math.max(1, Math.floor(height * dpr)));
        targetB.setSize(Math.max(1, Math.floor(width * dpr)), Math.max(1, Math.floor(height * dpr)));
      }
    },
    beginSceneRender: () => {
      if (!hasActivePasses()) return false;
      ensureTargets();
      renderer.setRenderTarget(targetA);
      renderer.clear(true, true, true);
      return true;
    },
    endAndPresent: (dt) => {
      if (!targetA || !targetB || !quadScene || !quadCamera || !quadMesh) return;
      const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
      const active = passes.filter((p) => p.enabled);
      if (active.length === 0) {
        renderer.setRenderTarget(null);
        return;
      }
      const rw = targetA.width;
      const rh = targetA.height;
      let readTarget = targetA;
      let writeTarget = targetB;
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = true;
      for (let i = 0; i < active.length; i++) {
        const p = active[i];
        const isLast = i === active.length - 1;
        p.uniforms.tDiffuse.value = readTarget.texture;
        p.uniforms.uTime.value = elapsed;
        p.uniforms.uDelta.value = safeDt;
        p.uniforms.uStrength.value = p.strength;
        if (p.uniforms.uResolution?.value instanceof THREE.Vector2) {
          p.uniforms.uResolution.value.set(rw, rh);
        }
        quadMesh.material = p.material;
        renderer.setRenderTarget(isLast ? null : writeTarget);
        renderer.render(quadScene, quadCamera);
        if (!isLast) {
          const tmp = readTarget;
          readTarget = writeTarget;
          writeTarget = tmp;
        }
      }
      renderer.autoClear = prevAutoClear;
    },
    dispose: () => {
      for (let i = 0; i < passes.length; i++) passes[i].material.dispose();
      passes.length = 0;
      trackedMaterials.clear();
      targetA?.dispose();
      targetB?.dispose();
      quadGeo?.dispose();
      targetA = null;
      targetB = null;
      quadGeo = null;
      quadMesh = null;
      quadScene = null;
      quadCamera = null;
    },
  };
}
