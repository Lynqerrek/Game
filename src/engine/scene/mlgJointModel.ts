import * as THREE from 'three';

function seededNoise(x: number, y: number, seed = 1337): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function createMlgPaperTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (
    !ctx ||
    typeof ctx.createLinearGradient !== 'function' ||
    typeof ctx.fillRect !== 'function' ||
    typeof ctx.beginPath !== 'function' ||
    typeof ctx.ellipse !== 'function' ||
    typeof ctx.arc !== 'function' ||
    typeof ctx.fill !== 'function' ||
    typeof ctx.moveTo !== 'function' ||
    typeof ctx.quadraticCurveTo !== 'function' ||
    typeof ctx.stroke !== 'function'
  ) {
    return null;
  }
  {
    // V=0 (top of canvas = narrow mouthpiece at +Z), V=1 (bottom of canvas = fat charred ember end at -Z)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#787471');
    grad.addColorStop(0.05, '#aaa7a3');
    grad.addColorStop(0.16, '#c8c4be');
    grad.addColorStop(0.55, '#beb9b2');
    grad.addColorStop(0.76, '#b0aaa2');
    grad.addColorStop(0.81, '#8c8064'); // subtle olive-brown heat tint
    grad.addColorStop(0.855, '#59482e'); // singed yellow-brown ring
    grad.addColorStop(0.895, '#292219'); // dark char
    grad.addColorStop(0.935, '#12100f'); // black ash crust
    grad.addColorStop(1.0, '#0a0909');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Mottled crumpled rolling-paper blotches matching the iconic MLG meme joint texture
    for (let i = 0; i < 650; i++) {
      const x = seededNoise(i, 1.3) * w;
      const y = seededNoise(i, 4.7) * (h * 0.86);
      const r = 4 + seededNoise(i, 8.9) * 16;
      const light = seededNoise(i, 2.1) > 0.48;
      const alpha = 0.04 + seededNoise(i, 6.2) * 0.09;
      ctx.fillStyle = light ? `rgba(242, 240, 236, ${alpha})` : `rgba(68, 64, 62, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r * (0.7 + seededNoise(i, 3.4) * 0.9), r * 0.45, seededNoise(i, 9.1) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle fine paper grain
    for (let i = 0; i < 1600; i++) {
      const x = seededNoise(i, 11.7, 99) * w;
      const y = seededNoise(i, 13.3, 99) * (h * 0.89);
      const light = seededNoise(i, 15.1, 99) > 0.5;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.06)' : 'rgba(30,28,28,0.07)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Faint longitudinal paper twist crease near the fat end
    ctx.strokeStyle = 'rgba(42, 38, 36, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.48, 0);
    ctx.quadraticCurveTo(w * 0.54, h * 0.45, w * 0.46, h * 0.9);
    ctx.stroke();

    // Irregular jagged burn edge flecks along the char ring
    for (let i = 0; i < 110; i++) {
      const x = seededNoise(i, 21.4, 7) * w;
      const y = h * (0.835 + seededNoise(i, 22.8, 7) * 0.09);
      const rw = 3 + seededNoise(i, 23.1, 7) * 14;
      const rh = 4 + seededNoise(i, 24.9, 7) * 18;
      ctx.fillStyle =
        seededNoise(i, 25.3, 7) > 0.35
          ? `rgba(18, 15, 13, ${0.42 + seededNoise(i, 26.2, 7) * 0.45})`
          : `rgba(116, 86, 40, ${0.22 + seededNoise(i, 27.6, 7) * 0.32})`;
      ctx.beginPath();
      ctx.ellipse(x, y, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tiny glowing ember pinpricks peeking right through the blackened rim
    for (let i = 0; i < 26; i++) {
      const x = seededNoise(i, 31.1, 42) * w;
      const y = h * (0.935 + seededNoise(i, 32.5, 42) * 0.06);
      const r = 1.5 + seededNoise(i, 33.9, 42) * 3.5;
      ctx.fillStyle = seededNoise(i, 34.4, 42) > 0.4 ? 'rgba(255, 118, 28, 0.72)' : 'rgba(255, 200, 72, 0.65)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createEmberTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (
    !ctx ||
    typeof ctx.createRadialGradient !== 'function' ||
    typeof ctx.fillRect !== 'function' ||
    typeof ctx.beginPath !== 'function' ||
    typeof ctx.ellipse !== 'function' ||
    typeof ctx.arc !== 'function' ||
    typeof ctx.fill !== 'function'
  ) {
    return null;
  }
  {
    // Deep magma/ember base
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, '#ffcb52');
    grad.addColorStop(0.32, '#ff7314');
    grad.addColorStop(0.66, '#b82e06');
    grad.addColorStop(0.84, '#24140e');
    grad.addColorStop(1.0, '#0b0a09');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Cracked dark ash veins across the glowing cherry
    for (let i = 0; i < 42; i++) {
      const a = seededNoise(i, 1.1, 77) * Math.PI * 2;
      const dist = seededNoise(i, 2.2, 77) * size * 0.42;
      const cx = size * 0.5 + Math.cos(a) * dist;
      const cy = size * 0.5 + Math.sin(a) * dist;
      const r = 3 + seededNoise(i, 3.3, 77) * 9;
      ctx.fillStyle = `rgba(22, 16, 13, ${0.42 + seededNoise(i, 4.4, 77) * 0.48})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.55, seededNoise(i, 5.5, 77) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hot yellow-orange glowing magma cracks
    for (let i = 0; i < 36; i++) {
      const a = seededNoise(i, 6.1, 55) * Math.PI * 2;
      const dist = seededNoise(i, 7.2, 55) * size * 0.34;
      const cx = size * 0.5 + Math.cos(a) * dist;
      const cy = size * 0.5 + Math.sin(a) * dist;
      const r = 1.5 + seededNoise(i, 8.3, 55) * 4.5;
      ctx.fillStyle = seededNoise(i, 9.4, 55) > 0.4 ? 'rgba(255, 198, 72, 0.9)' : 'rgba(255, 92, 16, 0.85)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHaloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.createRadialGradient !== 'function' || typeof ctx.fillRect !== 'function') {
    return null;
  }
  {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(255, 190, 88, 0.92)');
    grad.addColorStop(0.32, 'rgba(255, 98, 22, 0.52)');
    grad.addColorStop(0.7, 'rgba(200, 48, 8, 0.14)');
    grad.addColorStop(1.0, 'rgba(120, 20, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export interface MlgJointModelHandle {
  group: THREE.Group;
  /** Local tip offset in group coordinates (where smoke rises from) */
  tipOffset: THREE.Vector3;
  emberMat: THREE.MeshStandardMaterial;
  cherryGlow: THREE.Sprite;
  cherryGlowMat: THREE.SpriteMaterial;
  emberLight: THREE.PointLight | null;
  dispose: () => void;
}

/**
 * Shared procedural MLG meme joint/blunt cone:
 * - Long sleek tapered rolling paper (narrow pinched mouthpiece at +Z, chunky charred lit end at -Z)
 * - Mottled grey-white crumpled paper texture with golden-brown singe ring and jagged black ash rim
 * - Glowing cracked fiery magma ember cap + warm additive cherry halo
 */
export function createMlgJointModel(options: {
  length?: number;
  withLight?: boolean;
  scale?: number;
} = {}): MlgJointModelHandle {
  const length = options.length ?? 0.21;
  const mouthR = length * 0.017; // classic ultra-skinny pinched tip
  const litR = length * 0.072; // fat chunky lit end (~1 : 4.2 taper!)
  const ashLen = length * 0.085;
  const bodyLen = length - ashLen;

  const group = new THREE.Group();
  group.name = 'MlgJoint';
  if (options.scale !== undefined && options.scale !== 1) {
    group.scale.setScalar(options.scale);
  }

  const paperTex = createMlgPaperTexture();
  const emberTex = createEmberTexture();
  const haloTex = createHaloTexture();

  // Main sleek tapered rolling paper cone (mouthpiece at +Z, fat lit end at -Z)
  // After rotateX(PI/2), cylinder top (+Y, radiusTop) -> +Z, bottom (-Y, radiusBottom) -> -Z
  const coneGeo = new THREE.CylinderGeometry(mouthR, litR, bodyLen, 22, 10, false);
  coneGeo.rotateX(Math.PI / 2);
  // Subtle organic hand-rolled roughness along vertex radii
  const posAttr = coneGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const t = (bodyLen * 0.5 - vz) / bodyLen; // 0 at mouth, 1 at lit end
    if (t > 0.08 && t < 0.96) {
      const r = Math.hypot(vx, vy);
      if (r > 1e-5) {
        const wobble = 1 + (seededNoise(vx * 300, vz * 140, 21) - 0.5) * 0.045;
        posAttr.setX(i, vx * wobble);
        posAttr.setY(i, vy * wobble);
      }
    }
  }
  posAttr.needsUpdate = true;
  coneGeo.computeVertexNormals();

  const paperMat = new THREE.MeshStandardMaterial({
    map: paperTex ?? undefined,
    color: paperTex ? 0xffffff : 0xbeb9b2,
    roughness: 0.9,
    metalness: 0.0,
  });
  const coneMesh = new THREE.Mesh(coneGeo, paperMat);
  coneMesh.position.z = ashLen * 0.5;
  coneMesh.castShadow = false;
  coneMesh.receiveShadow = false;
  group.add(coneMesh);

  // Rugged jagged charred ash collar around the glowing ember cherry
  const ashGeo = new THREE.CylinderGeometry(litR * 1.02, litR * 0.98, ashLen, 18, 3, true);
  ashGeo.rotateX(Math.PI / 2);
  const ashAttr = ashGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < ashAttr.count; i++) {
    const vx = ashAttr.getX(i);
    const vy = ashAttr.getY(i);
    const vz = ashAttr.getZ(i);
    const ang = Math.atan2(vy, vx);
    const jagR = 1 + (seededNoise(ang * 4.2, vz * 220, 88) - 0.45) * 0.24;
    const jagZ = vz < 0 ? (seededNoise(ang * 5.7, 3.1, 19) - 0.5) * ashLen * 0.65 : 0;
    ashAttr.setXYZ(i, vx * jagR, vy * jagR, vz + jagZ);
  }
  ashAttr.needsUpdate = true;
  ashGeo.computeVertexNormals();

  const ashMat = new THREE.MeshStandardMaterial({
    color: 0x161413,
    roughness: 0.99,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const ashMesh = new THREE.Mesh(ashGeo, ashMat);
  ashMesh.position.z = -bodyLen * 0.5 + ashLen * 0.1;
  ashMesh.castShadow = false;
  ashMesh.receiveShadow = false;
  group.add(ashMesh);

  // Sculpted glowing cracked fiery ember cherry inside the charred rim
  const emberGeo = new THREE.SphereGeometry(litR * 0.92, 16, 12);
  emberGeo.scale(1.0, 1.0, 0.46);
  const emberAttr = emberGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < emberAttr.count; i++) {
    const vx = emberAttr.getX(i);
    const vy = emberAttr.getY(i);
    const vz = emberAttr.getZ(i);
    const bump = 1 + (seededNoise(vx * 350, vy * 350, 61) - 0.5) * 0.22;
    emberAttr.setXYZ(i, vx * bump, vy * bump, vz * bump);
  }
  emberAttr.needsUpdate = true;
  emberGeo.computeVertexNormals();

  const emberMat = new THREE.MeshStandardMaterial({
    map: emberTex ?? undefined,
    color: emberTex ? 0xffffff : 0xff6b14,
    emissive: new THREE.Color(0xff6b14),
    emissiveMap: emberTex ?? undefined,
    emissiveIntensity: 1.85,
    roughness: 0.68,
    metalness: 0.0,
  });
  const emberMesh = new THREE.Mesh(emberGeo, emberMat);
  emberMesh.position.z = -bodyLen * 0.5 - ashLen * 0.16;
  emberMesh.castShadow = false;
  emberMesh.receiveShadow = false;
  group.add(emberMesh);

  const tipOffset = new THREE.Vector3(0, litR * 0.2, -bodyLen * 0.5 - ashLen * 0.3);

  // Additive cherry glow halo right at the ember tip
  const cherryGlowMat = new THREE.SpriteMaterial({
    map: haloTex ?? undefined,
    color: 0xff9238,
    transparent: true,
    opacity: haloTex ? 0.55 : 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const cherryGlow = new THREE.Sprite(cherryGlowMat);
  cherryGlow.position.set(0, 0, -bodyLen * 0.5 - ashLen * 0.38);
  cherryGlow.scale.setScalar(litR * 4.4);
  group.add(cherryGlow);

  let emberLight: THREE.PointLight | null = null;
  if (options.withLight) {
    emberLight = new THREE.PointLight(0xff7224, 0.1, length * 2.1);
    emberLight.position.set(0, litR * 0.4, -bodyLen * 0.5 - ashLen * 0.8);
    group.add(emberLight);
  }

  return {
    group,
    tipOffset,
    emberMat,
    cherryGlow,
    cherryGlowMat,
    emberLight,
    dispose: () => {
      group.removeFromParent();
      coneGeo.dispose();
      paperMat.dispose();
      ashGeo.dispose();
      ashMat.dispose();
      emberGeo.dispose();
      emberMat.dispose();
      cherryGlowMat.dispose();
      paperTex?.dispose();
      emberTex?.dispose();
      haloTex?.dispose();
    },
  };
}
