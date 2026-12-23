import { memo, useEffect, useRef } from 'react';
import type { CaughtPhase, CaughtVariant } from '../../engine/renderer/caughtSequence';

interface BloodOverlayProps {
  caught: boolean;
  caughtPhase: CaughtPhase;
  caughtVariant: CaughtVariant;
  isTrapped: boolean;
  isHardLanding: boolean;
  highMode?: boolean;
}

type SplatterProfile =
  | 'sideswing'
  | 'overhead'
  | 'uppercut'
  | 'rush-first'
  | 'rush-second'
  | 'underbed'
  | 'trap'
  | 'hard-landing';

interface EdgeWeights {
  top: number;
  right: number;
  bottom: number;
  left: number;
  centerBurst?: { x: number; y: number; angle: number; spread: number; count: number };
}

/** Fast deterministic PRNG (Mulberry32) so every trigger paints a unique layout */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks a fresh crimson tone matching layered spray splatter depth */
function pickBloodColor(rng: () => number, freshness: number): {
  rgb: string;
  alpha: number;
} {
  const tone = rng();
  // Granny-style gritty horror palette: deep arterial crimson, dark maroon clots, restrained wet highlights
  if (tone < 0.16 + freshness * 0.14) {
    // Rich dark scarlet highlight (never neon paint-red)
    const r = 158 + Math.floor(rng() * 36);
    const g = 7 + Math.floor(rng() * 10);
    const b = 9 + Math.floor(rng() * 10);
    return { rgb: `${r},${g},${b}`, alpha: 0.68 + rng() * 0.28 };
  }
  if (tone < 0.64) {
    // Deep classic horror blood red
    const r = 112 + Math.floor(rng() * 44);
    const g = 4 + Math.floor(rng() * 7);
    const b = 6 + Math.floor(rng() * 8);
    return { rgb: `${r},${g},${b}`, alpha: 0.78 + rng() * 0.2 };
  }
  // Dried clotted near-black maroon core
  const r = 54 + Math.floor(rng() * 38);
  const g = 2 + Math.floor(rng() * 4);
  const b = 3 + Math.floor(rng() * 5);
  return { rgb: `${r},${g},${b}`, alpha: 0.86 + rng() * 0.14 };
}

/** Paints an irregular ragged organic blood blotch with satellite spikes */
function drawOrganicBlot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  elongation: number,
  angle: number,
  rgb: string,
  alpha: number,
  rng: () => number,
): void {
  const lobes = 7 + Math.floor(rng() * 6);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
  ctx.beginPath();

  const step = (Math.PI * 2) / lobes;
  const pts: Array<{ px: number; py: number }> = [];
  for (let i = 0; i < lobes; i++) {
    const a = i * step + (rng() - 0.5) * step * 0.35;
    const spike = rng() < 0.28 ? 1.28 + rng() * 0.55 : 0.72 + rng() * 0.42;
    const rx = radius * elongation * spike;
    const ry = radius * (0.85 + rng() * 0.35) * spike;
    pts.push({ px: Math.cos(a) * rx, py: Math.sin(a) * ry });
  }

  const last = pts[pts.length - 1];
  ctx.moveTo((last.px + pts[0].px) * 0.5, (last.py + pts[0].py) * 0.5);
  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    ctx.quadraticCurveTo(curr.px, curr.py, (curr.px + next.px) * 0.5, (curr.py + next.py) * 0.5);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Paints a high-velocity directional blood droplet with tapered tail */
function drawSprayDrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  stretch: number,
  rgb: string,
  alpha: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;

  if (stretch <= 1.25) {
    ctx.beginPath();
    ctx.ellipse(0, 0, size * stretch, size, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Classic teardrop/velocity streak pointing toward travel direction (+X)
    const tail = size * stretch * 1.9;
    ctx.beginPath();
    ctx.arc(0, 0, size, -Math.PI * 0.55, Math.PI * 0.55);
    ctx.quadraticCurveTo(-tail * 0.55, size * 0.42, -tail, 0);
    ctx.quadraticCurveTo(-tail * 0.55, -size * 0.42, Math.cos(-Math.PI * 0.55) * size, Math.sin(-Math.PI * 0.55) * size);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Paints a multi-scale cluster (big ragged blot + surrounding medium/fine spatter spray) */
function drawSplatterCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseRadius: number,
  dirAngle: number,
  freshness: number,
  rng: () => number,
  intensity = 1,
): void {
  // Subtle translucent mist halo so clusters blend like wet aerosol spray
  const mistR = baseRadius * (2.1 + rng() * 1.3);
  const mist = ctx.createRadialGradient(cx, cy, baseRadius * 0.1, cx, cy, mistR);
  mist.addColorStop(0, `rgba(145,8,12,${(0.2 * intensity).toFixed(3)})`);
  mist.addColorStop(0.55, `rgba(110,5,9,${(0.08 * intensity).toFixed(3)})`);
  mist.addColorStop(1, 'rgba(90,2,5,0)');
  ctx.fillStyle = mist;
  ctx.beginPath();
  ctx.arc(cx, cy, mistR, 0, Math.PI * 2);
  ctx.fill();

  // Main ragged impact blot
  const mainColor = pickBloodColor(rng, freshness * 0.7);
  drawOrganicBlot(
    ctx,
    cx,
    cy,
    baseRadius,
    1.05 + rng() * 0.48,
    dirAngle + (rng() - 0.5) * 0.9,
    mainColor.rgb,
    mainColor.alpha * intensity,
    rng,
  );

  // Secondary overlapping dark clot near core for rich screenshot-like contrast
  if (rng() < 0.78) {
    const core = pickBloodColor(rng, 0.05);
    drawOrganicBlot(
      ctx,
      cx + (rng() - 0.5) * baseRadius * 0.9,
      cy + (rng() - 0.5) * baseRadius * 0.9,
      baseRadius * (0.45 + rng() * 0.42),
      1.0 + rng() * 0.35,
      rng() * Math.PI * 2,
      core.rgb,
      Math.min(0.95, core.alpha * intensity),
      rng,
    );
  }

  // Satellite medium & fine spray drops fanned inward along dirAngle
  const satellites = Math.floor((8 + rng() * 16) * intensity);
  for (let i = 0; i < satellites; i++) {
    const bias = rng() < 0.65 ? (rng() - 0.5) * 1.35 : (rng() - 0.5) * Math.PI * 2;
    const a = dirAngle + bias;
    const dist = baseRadius * (0.75 + Math.pow(rng(), 0.75) * 4.4);
    const dx = cx + Math.cos(a) * dist;
    const dy = cy + Math.sin(a) * dist;
    const r = Math.max(0.9, baseRadius * (0.045 + Math.pow(rng(), 2.2) * 0.34));
    const stretch = dist > baseRadius * 1.8 && rng() < 0.52 ? 1.35 + rng() * 1.85 : 1 + rng() * 0.38;
    const col = pickBloodColor(rng, freshness + 0.15);
    drawSprayDrop(ctx, dx, dy, r, a, stretch, col.rgb, col.alpha * Math.min(1, intensity));
  }
}

/** Paints a CrunchOs-style golden seasoned tortilla chip matching the in-game parody bag */
function drawCrunchOsChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  alpha: number,
  rng: () => number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = Math.min(1, alpha);

  // Subtle toasted drop shadow for depth
  ctx.save();
  ctx.translate(2, 4);
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.62);
  ctx.quadraticCurveTo(size * 0.14, -size * 0.56, size * 0.62, size * 0.44);
  ctx.quadraticCurveTo(size * 0.64, size * 0.54, size * 0.5, size * 0.54);
  ctx.lineTo(-size * 0.5, size * 0.54);
  ctx.quadraticCurveTo(-size * 0.64, size * 0.54, -size * 0.62, size * 0.44);
  ctx.closePath();
  ctx.fillStyle = 'rgba(56, 12, 4, 0.48)';
  ctx.fill();
  ctx.restore();

  // Golden seasoned chip body (exact CrunchOs palette from chipsBagMesh.ts)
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

  ctx.lineWidth = Math.max(1.2, size * 0.05);
  ctx.strokeStyle = '#c2510a';
  ctx.stroke();

  // Extra cheesy paprika seasoning speckles
  ctx.save();
  ctx.clip();
  const specks = 7 + Math.floor(rng() * 8);
  for (let i = 0; i < specks; i++) {
    const px = (rng() - 0.5) * size * 1.05;
    const py = (rng() - 0.42) * size * 0.96;
    const r = Math.max(0.9, size * (0.04 + rng() * 0.07));
    ctx.fillStyle = i % 3 === 0 ? 'rgba(204, 62, 12, 0.58)' : 'rgba(255, 224, 118, 0.52)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

/** Paints a jagged crunchy chip shard / cheese crumb */
function drawNachoCrumb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  alpha: number,
  rng: () => number,
): void {
  const tone = rng();
  const color =
    tone < 0.34
      ? `rgba(255,212,82,${alpha.toFixed(3)})`
      : tone < 0.72
        ? `rgba(245,158,29,${alpha.toFixed(3)})`
        : `rgba(204,68,14,${alpha.toFixed(3)})`;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.9);
  ctx.lineTo(size * (0.75 + rng() * 0.45), size * (0.45 + rng() * 0.35));
  ctx.lineTo(-size * (0.7 + rng() * 0.4), size * (0.55 + rng() * 0.3));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Paints a warm nacho-cheese dust cloud + golden CrunchOs chip cluster */
function drawNachoCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseRadius: number,
  dirAngle: number,
  rng: () => number,
  intensity = 1,
): void {
  // Translucent cheese-dust puff behind the chip
  const dustR = baseRadius * (1.9 + rng() * 1.15);
  const dust = ctx.createRadialGradient(cx, cy, baseRadius * 0.1, cx, cy, dustR);
  dust.addColorStop(0, `rgba(245,146,20,${(0.24 * intensity).toFixed(3)})`);
  dust.addColorStop(0.55, `rgba(208,82,12,${(0.1 * intensity).toFixed(3)})`);
  dust.addColorStop(1, 'rgba(156,46,6,0)');
  ctx.fillStyle = dust;
  ctx.beginPath();
  ctx.arc(cx, cy, dustR, 0, Math.PI * 2);
  ctx.fill();

  // Main CrunchOs tortilla chip
  const chipSize = baseRadius * (1.85 + rng() * 1.15);
  drawCrunchOsChip(
    ctx,
    cx,
    cy,
    chipSize,
    rng() * Math.PI * 2,
    (0.86 + rng() * 0.14) * intensity,
    rng,
  );

  // Surrounding flying chip crumbs & cheese-dust flecks
  const crumbCount = Math.floor((4 + rng() * 8) * intensity);
  for (let i = 0; i < crumbCount; i++) {
    const a = dirAngle + (rng() - 0.5) * Math.PI * 1.7;
    const dist = baseRadius * (0.9 + Math.pow(rng(), 0.78) * 3.8);
    const dx = cx + Math.cos(a) * dist;
    const dy = cy + Math.sin(a) * dist;
    const sz = Math.max(1.8, baseRadius * (0.14 + Math.pow(rng(), 1.9) * 0.42));
    drawNachoCrumb(ctx, dx, dy, sz, rng() * Math.PI * 2, (0.7 + rng() * 0.3) * intensity, rng);
  }
}

/** Paints a full-screen procedural edge-hugging splatter texture (blood normally, CrunchOs nachos in High Mode) */
function paintBloodCanvas(
  canvas: HTMLCanvasElement,
  profile: SplatterProfile,
  seed: number,
  side: 1 | -1,
  highMode = false,
): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(320, Math.round(rect.width || window.innerWidth || 1280));
  const h = Math.max(200, Math.round(rect.height || window.innerHeight || 720));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const rng = makeRng(seed);
  const minDim = Math.min(w, h);
  const cx = w * 0.5;
  const cy = h * 0.5;

  // Profile configuration for distinct variety across every gameplay trigger
  let weights: EdgeWeights;
  let clusterCount = 44;
  let speckCount = 260;
  let freshness = 0.55;
  let intensity = 1;
  let edgeDepth = 0.19;

  switch (profile) {
    case 'overhead':
      weights = {
        top: 2.25,
        right: 1.05,
        bottom: 0.45,
        left: 1.05,
        centerBurst: { x: w * (0.42 + rng() * 0.16), y: h * 0.04, angle: Math.PI * 0.5, spread: 1.45, count: 16 },
      };
      clusterCount = 52;
      speckCount = 340;
      freshness = 0.52;
      edgeDepth = 0.24;
      break;
    case 'uppercut':
      weights = {
        top: 0.55,
        right: 1.15,
        bottom: 2.2,
        left: 1.15,
        centerBurst: { x: w * (0.4 + rng() * 0.2), y: h * 0.96, angle: -Math.PI * 0.5, spread: 1.35, count: 16 },
      };
      clusterCount = 48;
      speckCount = 320;
      freshness = 0.62;
      edgeDepth = 0.24;
      break;
    case 'sideswing':
      weights = {
        top: 1.05,
        right: side > 0 ? 2.25 : 0.72,
        bottom: 0.85,
        left: side > 0 ? 0.72 : 2.25,
        centerBurst: {
          x: side > 0 ? w * 0.97 : w * 0.03,
          y: h * (0.28 + rng() * 0.36),
          angle: side > 0 ? Math.PI - 0.18 * side : 0.18 * side,
          spread: 1.18,
          count: 18,
        },
      };
      clusterCount = 48;
      speckCount = 330;
      freshness = 0.66;
      edgeDepth = 0.23;
      break;
    case 'rush-first':
      weights = {
        top: 0.9,
        right: side > 0 ? 1.85 : 0.45,
        bottom: 0.55,
        left: side > 0 ? 0.45 : 1.85,
      };
      clusterCount = 30;
      speckCount = 210;
      freshness = 0.72;
      intensity = 0.92;
      edgeDepth = 0.2;
      break;
    case 'rush-second':
      weights = {
        top: 1.35,
        right: side > 0 ? 0.65 : 2.25,
        bottom: 0.95,
        left: side > 0 ? 2.25 : 0.65,
        centerBurst: {
          x: side > 0 ? w * 0.04 : w * 0.96,
          y: h * (0.24 + rng() * 0.42),
          angle: side > 0 ? 0.15 : Math.PI - 0.15,
          spread: 1.25,
          count: 14,
        },
      };
      clusterCount = 38;
      speckCount = 260;
      freshness = 0.55;
      edgeDepth = 0.23;
      break;
    case 'underbed':
      weights = {
        top: 0.55,
        right: 1.35,
        bottom: 2.35,
        left: 1.35,
        centerBurst: { x: w * (0.3 + rng() * 0.4), y: h * 0.98, angle: -Math.PI * 0.5, spread: 1.9, count: 14 },
      };
      clusterCount = 50;
      speckCount = 320;
      freshness = 0.4;
      edgeDepth = 0.22;
      break;
    case 'trap':
      weights = {
        top: 0.22,
        right: 0.85,
        bottom: 2.4,
        left: 0.85,
      };
      clusterCount = 30;
      speckCount = 190;
      freshness = 0.58;
      intensity = 0.86;
      edgeDepth = 0.17;
      break;
    case 'hard-landing':
      weights = {
        top: 0.9,
        right: 1.0,
        bottom: 1.1,
        left: 1.0,
      };
      clusterCount = 22;
      speckCount = 180;
      freshness = 0.78;
      intensity = 0.72;
      edgeDepth = 0.15;
      break;
  }

  const totalW = weights.top + weights.right + weights.bottom + weights.left;

  // Helper to sample a weighted position hugging the screen border with natural inward scatter
  const sampleEdgePoint = (depthMult = 1): { x: number; y: number; edge: 't' | 'r' | 'b' | 'l' } => {
    const pick = rng() * totalW;
    // Skew heavily near the bezel (pow 2.1) just like the reference image
    const d = Math.pow(rng(), 2.1) * minDim * edgeDepth * depthMult;
    if (pick < weights.top) {
      return { x: rng() * w, y: d - 4, edge: 't' };
    }
    if (pick < weights.top + weights.right) {
      return { x: w - d + 4, y: rng() * h, edge: 'r' };
    }
    if (pick < weights.top + weights.right + weights.bottom) {
      return { x: rng() * w, y: h - d + 4, edge: 'b' };
    }
    return { x: d - 4, y: rng() * h, edge: 'l' };
  };

  // Extra corner density boost (classic blood-hit framing from the screenshot)
  const corners = [
    { x: 0, y: 0, weight: (weights.top + weights.left) * 0.5 },
    { x: w, y: 0, weight: (weights.top + weights.right) * 0.5 },
    { x: 0, y: h, weight: (weights.bottom + weights.left) * 0.5 },
    { x: w, y: h, weight: (weights.bottom + weights.right) * 0.5 },
  ];
  for (const corner of corners) {
    const cCount = Math.round((highMode ? 3.2 : 4) * corner.weight * intensity);
    for (let i = 0; i < cCount; i++) {
      const px = corner.x + (corner.x === 0 ? 1 : -1) * Math.pow(rng(), 1.6) * minDim * (edgeDepth * 1.15);
      const py = corner.y + (corner.y === 0 ? 1 : -1) * Math.pow(rng(), 1.6) * minDim * (edgeDepth * 1.15);
      const dir = Math.atan2(cy - py, cx - px);
      const r = minDim * (0.012 + Math.pow(rng(), 1.7) * 0.036);
      if (highMode) {
        drawNachoCluster(ctx, px, py, r, dir, rng, intensity);
      } else {
        drawSplatterCluster(ctx, px, py, r, dir, freshness, rng, intensity);
      }
    }
  }

  // Primary edge splatter clusters
  const effClusters = highMode ? Math.round(clusterCount * 0.72) : clusterCount;
  for (let i = 0; i < effClusters; i++) {
    const p = sampleEdgePoint(1.0);
    const dir = Math.atan2(cy - p.y, cx - p.x);
    const r = minDim * (0.008 + Math.pow(rng(), 1.8) * 0.032);
    if (highMode) {
      drawNachoCluster(ctx, p.x, p.y, r, dir, rng, intensity);
    } else {
      drawSplatterCluster(ctx, p.x, p.y, r, dir, freshness, rng, intensity);
    }
  }

  // Optional directional impact spray burst shooting inward from strike side
  if (weights.centerBurst) {
    const cb = weights.centerBurst;
    const effBurst = highMode ? Math.round(cb.count * 0.78) : cb.count;
    for (let i = 0; i < effBurst; i++) {
      const a = cb.angle + (rng() - 0.5) * cb.spread;
      const dist = minDim * (0.03 + Math.pow(rng(), 0.9) * 0.34);
      const px = cb.x + Math.cos(a) * dist;
      const py = cb.y + Math.sin(a) * dist;
      const r = minDim * (0.005 + Math.pow(rng(), 2.1) * 0.024);
      if (highMode) {
        drawNachoCluster(ctx, px, py, r, a, rng, intensity * 0.92);
      } else {
        drawSplatterCluster(ctx, px, py, r, a, freshness + 0.12, rng, intensity * 0.92);
      }
    }
  }

  // Dense fine aerosol mist & crisp pinprick spray droplets (or crunchy cheese dust crumbs) across the outer 34%
  for (let i = 0; i < speckCount; i++) {
    const p = sampleEdgePoint(1.85);
    const dir = Math.atan2(cy - p.y, cx - p.x) + (rng() - 0.5) * 0.65;
    if (highMode) {
      const size = minDim * (0.002 + Math.pow(rng(), 2.4) * 0.014);
      drawNachoCrumb(ctx, p.x, p.y, size, rng() * Math.PI * 2, (0.68 + rng() * 0.3) * intensity, rng);
    } else {
      const size = minDim * (0.0014 + Math.pow(rng(), 3.0) * 0.012);
      const stretch = rng() < 0.36 ? 1.3 + rng() * 2.2 : 1 + rng() * 0.45;
      const col = pickBloodColor(rng, freshness + 0.1);
      drawSprayDrop(ctx, p.x, p.y, size, dir, stretch, col.rgb, col.alpha * intensity);
    }
  }

  // Keep center 42% crystal-clean by softly feathering away any stray giant blotches near dead center
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const clearGrad = ctx.createRadialGradient(cx, cy, minDim * 0.12, cx, cy, minDim * 0.38);
  clearGrad.addColorStop(0, 'rgba(0,0,0,0.92)');
  clearGrad.addColorStop(0.55, 'rgba(0,0,0,0.38)');
  clearGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = clearGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * Procedural spray-splatter blood overlays (inspired by crisp multi-scale paint/blood hit textures):
 * - Generates a brand-new randomized organic layout every time an event fires
 * - Unique profile for every caught attack variant, bear trap, and hard landing
 * - Rush double-strike layers two separate staggered directional sprays
 * - Solid blood droplets stay steady (never pulse transparent) and linger/fade slowly after traps
 */
export const BloodOverlay = memo(function BloodOverlay({
  caught,
  caughtPhase,
  caughtVariant,
  isTrapped,
  isHardLanding,
  highMode = false,
}: BloodOverlayProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const secondaryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const landingCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const seedRef = useRef<number>(Math.floor(Math.random() * 0xffffffff));
  const sideRef = useRef<1 | -1>(Math.random() < 0.5 ? -1 : 1);
  const prevCaughtImpactRef = useRef(false);
  const prevTrappedRef = useRef(false);
  const prevHardLandingRef = useRef(false);

  const showCaughtImpact = caught && caughtPhase !== 'hit';
  const isRush = caughtVariant === 'rush';

  // Generate fresh procedural caught blood splatter when impact begins
  useEffect(() => {
    if (showCaughtImpact && !prevCaughtImpactRef.current) {
      const seed = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
      const side: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
      seedRef.current = seed;
      sideRef.current = side;

      const main = mainCanvasRef.current;
      if (main) {
        const profile: SplatterProfile = isRush ? 'rush-first' : caughtVariant;
        paintBloodCanvas(main, profile, seed, side, highMode);
      }
      if (isRush && secondaryCanvasRef.current) {
        paintBloodCanvas(secondaryCanvasRef.current, 'rush-second', seed + 1337, side, highMode);
      } else if (secondaryCanvasRef.current) {
        const ctx = secondaryCanvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, secondaryCanvasRef.current.width, secondaryCanvasRef.current.height);
      }
    }
    prevCaughtImpactRef.current = showCaughtImpact;
  }, [showCaughtImpact, caughtVariant, isRush, highMode]);

  // Generate fresh procedural bear-trap lower blood/nacho splatter every time trapped
  useEffect(() => {
    if (isTrapped && !prevTrappedRef.current && trapCanvasRef.current) {
      const seed = (Date.now() ^ (Math.random() * 0xffffffff) ^ 0x51a7) >>> 0;
      paintBloodCanvas(trapCanvasRef.current, 'trap', seed, Math.random() < 0.5 ? -1 : 1, highMode);
    }
    prevTrappedRef.current = isTrapped;
  }, [isTrapped, highMode]);

  // Generate fresh procedural hard-landing peripheral splatter on every heavy fall
  useEffect(() => {
    if (isHardLanding && !prevHardLandingRef.current && landingCanvasRef.current) {
      const seed = (Date.now() ^ (Math.random() * 0xffffffff) ^ 0x77b1) >>> 0;
      paintBloodCanvas(landingCanvasRef.current, 'hard-landing', seed, Math.random() < 0.5 ? -1 : 1, highMode);
    }
    prevHardLandingRef.current = isHardLanding;
  }, [isHardLanding, highMode]);

  // Soft perimeter crimson haze (only this subtle ambient glow breathes when trapped — never the droplets)
  const hazeOpacityClass = caught
    ? caughtPhase === 'down'
      ? 'opacity-90 delay-0 duration-700'
      : caughtPhase === 'fall'
        ? 'opacity-85 delay-0 duration-500'
        : 'opacity-35 delay-0 duration-150'
    : isTrapped
      ? 'opacity-72 delay-0 duration-200'
      : isHardLanding
        ? 'opacity-52 delay-0 duration-120'
        : 'opacity-0 delay-[1200ms] duration-[3200ms]';

  // Trap spray snaps on immediately, stays rock-steady while trapped, holds 3.5s after release, then fades slowly over 8.5s
  const trapCanvasClass = caught
    ? 'opacity-0 delay-0 duration-300'
    : isTrapped
      ? 'opacity-100 delay-0 duration-100'
      : 'opacity-0 delay-[3500ms] duration-[8500ms]';

  // Hard-landing spray flashes in crisp, holds 2s, then clears smoothly over 5.5s
  const landingCanvasClass = caught
    ? 'opacity-0 delay-0 duration-300'
    : isHardLanding
      ? 'opacity-100 delay-0 duration-100'
      : 'opacity-0 delay-[2000ms] duration-[5500ms]';

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[15] overflow-hidden">
      {/* Classic Granny-style deep crimson perimeter haze */}
      <div
        className={`absolute inset-0 transition-opacity ease-out ${hazeOpacityClass} ${
          isTrapped && !caught ? 'blood-haze-breathe' : ''
        }`}
        style={{
          background: highMode
            ? 'radial-gradient(ellipse at center, rgba(0,0,0,0) 34%, rgba(168,68,8,0.38) 72%, rgba(74,24,4,0.82) 100%)'
            : 'radial-gradient(ellipse at center, rgba(0,0,0,0) 34%, rgba(88,4,8,0.44) 72%, rgba(38,1,4,0.86) 100%)',
        }}
      />

      {/* Bear-trap procedural lower blood spray — steady when trapped, slow lingering fade when freed */}
      <canvas
        ref={trapCanvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity ease-out ${trapCanvasClass}`}
      />

      {/* Hard-landing procedural shock blood spray — lingers and clears smoothly */}
      <canvas
        ref={landingCanvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity ease-out ${landingCanvasClass}`}
      />

      {/* Caught primary procedural impact spray */}
      <canvas
        ref={mainCanvasRef}
        className={`absolute inset-0 h-full w-full transition-opacity ease-out ${
          showCaughtImpact
            ? isRush
              ? 'blood-splat-hit-rush-a'
              : 'blood-splat-hit'
            : 'opacity-0 duration-150'
        }`}
      />

      {/* Caught Rush secondary staggered cross-spray */}
      <canvas
        ref={secondaryCanvasRef}
        className={`absolute inset-0 h-full w-full ${
          showCaughtImpact && isRush ? 'blood-splat-hit-rush-b' : 'opacity-0'
        }`}
      />
    </div>
  );
});
