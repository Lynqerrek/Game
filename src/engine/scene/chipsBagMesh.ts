import * as THREE from 'three';
import type { ResourceTracker } from './meshHelpers';

function drawTortillaChip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angle: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Soft drop shadow
  ctx.save();
  ctx.translate(4, 9);
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.62);
  ctx.quadraticCurveTo(size * 0.14, -size * 0.56, size * 0.62, size * 0.44);
  ctx.quadraticCurveTo(size * 0.64, size * 0.54, size * 0.5, size * 0.54);
  ctx.lineTo(-size * 0.5, size * 0.54);
  ctx.quadraticCurveTo(-size * 0.64, size * 0.54, -size * 0.62, size * 0.44);
  ctx.closePath();
  ctx.fillStyle = 'rgba(56, 8, 4, 0.45)';
  ctx.fill();
  ctx.restore();

  // Golden seasoned chip body
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.62);
  ctx.quadraticCurveTo(size * 0.14, -size * 0.56, size * 0.62, size * 0.44);
  ctx.quadraticCurveTo(size * 0.64, size * 0.54, size * 0.5, size * 0.54);
  ctx.lineTo(-size * 0.5, size * 0.54);
  ctx.quadraticCurveTo(-size * 0.64, size * 0.54, -size * 0.62, size * 0.44);
  ctx.closePath();

  const grad = ctx.createLinearGradient(-size * 0.5, -size * 0.5, size * 0.5, size * 0.55);
  grad.addColorStop(0, '#ffd452');
  grad.addColorStop(0.5, '#f59e1d');
  grad.addColorStop(1, '#d96912');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = Math.max(2, size * 0.04);
  ctx.strokeStyle = '#c2510a';
  ctx.stroke();

  // Crispy cheese seasoning speckles (deterministic pseudo-random)
  ctx.save();
  ctx.clip();
  let seed = (Math.round(cx * 17 + cy * 31 + size * 13) >>> 0) || 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 42; i++) {
    const px = (rand() - 0.5) * size * 1.15;
    const py = (rand() - 0.42) * size * 1.05;
    const r = 1.5 + rand() * (size * 0.065);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(204, 62, 12, 0.52)' : 'rgba(255, 224, 118, 0.45)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

/**
 * Procedural glossy red parody chips bag texture ("CRUNCHOS — Extra Cheesy").
 * Zero copyrighted trademarks, zero watermarks, safe in headless Node tests.
 */
function createChipsBagTexture(side: 'front' | 'back'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.createLinearGradient !== 'function') return null;

  // Glossy metallic crimson-red foil base
  const bg = ctx.createLinearGradient(0, 0, w, 0);
  bg.addColorStop(0, '#8a0f0c');
  bg.addColorStop(0.16, '#c81c14');
  bg.addColorStop(0.36, '#e62d1e');
  bg.addColorStop(0.55, '#c61b12');
  bg.addColorStop(0.8, '#dc2618');
  bg.addColorStop(1, '#7a0c0a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical foil sheen & crinkle highlights
  const sheen = ctx.createLinearGradient(w * 0.14, 0, w * 0.42, h);
  sheen.addColorStop(0, 'rgba(255, 195, 160, 0.24)');
  sheen.addColorStop(0.35, 'rgba(255, 220, 200, 0.04)');
  sheen.addColorStop(0.68, 'rgba(255, 160, 130, 0.18)');
  sheen.addColorStop(1, 'rgba(80, 0, 0, 0.28)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Top & bottom crimp-sealed serrated foil bands
  const drawCrimp = (y0: number, height: number) => {
    const cg = ctx.createLinearGradient(0, y0, 0, y0 + height);
    cg.addColorStop(0, '#780b08');
    cg.addColorStop(0.5, '#b81d14');
    cg.addColorStop(1, '#610706');
    ctx.fillStyle = cg;
    ctx.fillRect(0, y0, w, height);
    ctx.fillStyle = 'rgba(255, 210, 185, 0.28)';
    for (let x = 0; x < w; x += 12) {
      ctx.fillRect(x, y0 + 2, 4, height - 4);
    }
    ctx.fillStyle = 'rgba(40, 0, 0, 0.35)';
    for (let x = 6; x < w; x += 12) {
      ctx.fillRect(x, y0 + 2, 3, height - 4);
    }
  };
  drawCrimp(0, 34);
  drawCrimp(h - 34, 34);

  if (side === 'front') {
    // Original brand emblem: tilted diamond-chevron flame shield (distinct from Doritos triangle)
    ctx.save();
    ctx.translate(w * 0.5, h * 0.285);
    ctx.rotate(-0.1);
    ctx.beginPath();
    ctx.moveTo(0, -96);
    ctx.lineTo(106, -16);
    ctx.lineTo(68, 92);
    ctx.lineTo(0, 114);
    ctx.lineTo(-68, 92);
    ctx.lineTo(-106, -16);
    ctx.closePath();

    const shieldGlow = ctx.createLinearGradient(-90, -80, 90, 90);
    shieldGlow.addColorStop(0, '#ffe04a');
    shieldGlow.addColorStop(0.5, '#ff7b14');
    shieldGlow.addColorStop(1, '#d92114');
    ctx.lineWidth = 14;
    ctx.strokeStyle = shieldGlow;
    ctx.stroke();

    ctx.fillStyle = '#141013';
    ctx.fill();

    // Inner bright lime-gold accent slash across top chevron
    ctx.beginPath();
    ctx.moveTo(-78, -14);
    ctx.lineTo(0, -74);
    ctx.lineTo(78, -14);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffcf3f';
    ctx.stroke();
    ctx.restore();

    // Original parody wordmark: "CRUNCHOS"
    ctx.save();
    ctx.translate(w * 0.5, h * 0.305);
    ctx.rotate(-0.045);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px "Arial Black", Impact, system-ui, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 18;
    ctx.strokeStyle = '#0e0a0b';
    ctx.strokeText('CRUNCHOS', 0, 0);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ff6a13';
    ctx.strokeText('CRUNCHOS', 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CRUNCHOS', 0, 0);
    ctx.restore();

    // Small golden floating accent chips behind the flavor swoosh
    drawTortillaChip(ctx, 110, 265, 62, -0.35);
    drawTortillaChip(ctx, 412, 290, 58, 0.42);

    // Curved golden-cream flavor ribbon: "EXTRA CHEESY"
    ctx.save();
    ctx.translate(w * 0.5, h * 0.54);
    ctx.rotate(-0.08);
    ctx.beginPath();
    ctx.ellipse(0, 0, 152, 54, 0, 0, Math.PI * 2);
    const swooshGrad = ctx.createLinearGradient(-150, -30, 150, 30);
    swooshGrad.addColorStop(0, '#ffcb38');
    swooshGrad.addColorStop(0.5, '#ff9814');
    swooshGrad.addColorStop(1, '#ffd95e');
    ctx.fillStyle = swooshGrad;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 900 35px Georgia, "Times New Roman", serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#5a1608';
    ctx.strokeText('EXTRA', 0, -16);
    ctx.strokeText('CHEESY', 0, 19);
    ctx.fillStyle = '#fff9e6';
    ctx.fillText('EXTRA', 0, -16);
    ctx.fillText('CHEESY', 0, 19);
    ctx.restore();

    // Big hero seasoned tortilla chips at bottom front
    drawTortillaChip(ctx, 326, 392, 118, 0.36);
    drawTortillaChip(ctx, 188, 398, 128, -0.22);

    // Parody net weight text
    ctx.save();
    ctx.font = 'bold 18px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255, 240, 210, 0.85)';
    ctx.fillText('NET 420g', w - 42, h - 50);
    ctx.restore();
  } else {
    // Back of bag: mini logo + parody snack facts box
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '900 44px "Arial Black", Impact, system-ui, sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#140c0d';
    ctx.strokeText('CRUNCHOS', w * 0.5, 98);
    ctx.fillStyle = '#ffe082';
    ctx.fillText('CRUNCHOS', w * 0.5, 98);
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 250, 240, 0.92)';
    ctx.fillRect(108, 152, 296, 232);
    ctx.strokeStyle = '#201516';
    ctx.lineWidth = 5;
    ctx.strokeRect(108, 152, 296, 232);

    ctx.fillStyle = '#1a1212';
    ctx.font = '900 28px Arial, sans-serif';
    ctx.fillText('MUNCHIE FACTS', 128, 192);
    ctx.fillRect(126, 206, 260, 8);
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillText('Cursed Level: MAX', 128, 244);
    ctx.fillText('Cheese Dust: 100%', 128, 278);
    ctx.fillText('Loud Crunch: YES', 128, 312);
    ctx.fillText('Shareable: NOPE', 128, 346);
  }

  // Soft glossy highlight crease along left & right foil curves
  const edgeShade = ctx.createLinearGradient(0, 0, w, 0);
  edgeShade.addColorStop(0, 'rgba(25, 0, 0, 0.42)');
  edgeShade.addColorStop(0.12, 'rgba(255, 225, 205, 0.14)');
  edgeShade.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  edgeShade.addColorStop(0.88, 'rgba(255, 225, 205, 0.14)');
  edgeShade.addColorStop(1, 'rgba(25, 0, 0, 0.42)');
  ctx.fillStyle = edgeShade;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Custom crinkled pillow-style chip bag BufferGeometry with pinched top/bottom seams
 * and puffy foil belly. Centered at origin with height `bagH` matching the cursed item.
 */
function createPillowBagGeometry(bagW: number, bagH: number, bagD: number): THREE.BufferGeometry {
  const segX = 16;
  const segY = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushSide = (side: 1 | -1) => {
    const baseVert = positions.length / 3;
    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY; // 0 = bottom, 1 = top
      const y = (v - 0.5) * bagH;

      // Pinched crimp seams at top & bottom, full pillow belly in the middle
      const inSeal = v < 0.08 || v > 0.92;
      const tBody = Math.max(0, Math.min(1, (v - 0.08) / 0.84));
      const bellyY = inSeal ? 0.08 : Math.sin(tBody * Math.PI);
      const flareX = inSeal ? 1.03 : 0.94 + Math.sin(tBody * Math.PI) * 0.08;

      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const nx = (u - 0.5) * 2; // -1..1
        const bellyX = Math.cos(nx * Math.PI * 0.5);
        const wrinkle = inSeal
          ? Math.sin(u * Math.PI * 22) * 0.0022
          : Math.sin(u * 15 + v * 11) * 0.0018 * (1 - Math.abs(nx) * 0.35);

        const x = (u - 0.5) * bagW * flareX;
        const z = side * (bagD * 0.5 * Math.pow(Math.max(0, bellyX), 0.72) * Math.pow(bellyY, 0.65) + 0.0025 + wrinkle);
        positions.push(x, y, z);
        uvs.push(side === 1 ? u : 1 - u, v);
      }
    }
    const stride = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVert + iy * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (side === 1) {
          indices.push(a, b, c, b, d, c);
        } else {
          indices.push(a, c, b, b, c, d);
        }
      }
    }
  };

  pushSide(1);
  pushSide(-1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildParodyChipsBag(track: ResourceTracker, height = 0.26): THREE.Group {
  const bagGroup = new THREE.Group();
  bagGroup.name = 'cursed-crunchos-bag';

  const bagW = height * 0.74;
  const bagD = height * 0.31;

  const frontTex = createChipsBagTexture('front');
  const backTex = createChipsBagTexture('back');
  if (frontTex) track(frontTex);
  if (backTex) track(backTex);

  const fullGeo = createPillowBagGeometry(bagW, height, bagD);
  track(fullGeo);

  // Split index buffer into front & back material groups (2 draw calls total)
  const totalIdx = fullGeo.index ? fullGeo.index.count : 0;
  const halfIdx = totalIdx / 2;
  fullGeo.addGroup(0, halfIdx, 0);
  fullGeo.addGroup(halfIdx, halfIdx, 1);

  const frontMat = track(
    new THREE.MeshStandardMaterial({
      color: frontTex ? 0xffffff : 0xd62218,
      map: frontTex ?? undefined,
      roughness: 0.3,
      metalness: 0.22,
    }),
  );
  const backMat = track(
    new THREE.MeshStandardMaterial({
      color: backTex ? 0xffffff : 0xc01a12,
      map: backTex ?? undefined,
      roughness: 0.32,
      metalness: 0.22,
    }),
  );

  const bagMesh = new THREE.Mesh(fullGeo, [frontMat, backMat]);
  bagMesh.castShadow = true;
  bagMesh.receiveShadow = true;
  bagMesh.matrixAutoUpdate = false;
  bagMesh.updateMatrix();
  bagGroup.add(bagMesh);

  return bagGroup;
}
