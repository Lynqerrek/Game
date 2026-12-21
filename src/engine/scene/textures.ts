import * as THREE from 'three';

import { CONTROLLER_CONSTANTS } from '../controller/constants';

export function makeGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#242934';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Weathered dark oak plank floor texture for the arena.
 * Uses staggered horizontal planks, subtle grain variation, knots, and muted seams.
 */
export function makeWoodFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(42071);

  ctx.fillStyle = '#241b14';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const plankH = size / rows;
  const plankPalette = [
    [66, 48, 35],
    [59, 43, 31],
    [72, 53, 38],
    [55, 40, 29],
    [63, 46, 33],
    [76, 56, 40],
  ];

  for (let r = 0; r < rows; r++) {
    const y = r * plankH;
    const cols = 2 + (r % 2);
    const offset = ((r * 173) % size);
    const plankW = size / cols;

    for (let c = -1; c <= cols; c++) {
      const x = c * plankW + offset;
      const base = plankPalette[Math.floor(rand() * plankPalette.length)];
      const shade = Math.round((rand() - 0.5) * 14);
      const cr = Math.max(20, base[0] + shade);
      const cg = Math.max(15, base[1] + shade);
      const cb = Math.max(10, base[2] + shade);

      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(x, y + 1, plankW - 2, plankH - 2);

      // Subtle lengthwise grain streaks
      const streakCount = 10;
      for (let s = 0; s < streakCount; s++) {
        const sy = y + 3 + rand() * (plankH - 6);
        const alpha = 0.05 + rand() * 0.09;
        ctx.strokeStyle = rand() > 0.35
          ? `rgba(22,14,9,${alpha.toFixed(3)})`
          : `rgba(128,96,68,${(alpha * 0.65).toFixed(3)})`;
        ctx.lineWidth = 1 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, sy);
        const midY = sy + (rand() - 0.5) * 4;
        const endY = sy + (rand() - 0.5) * 3;
        if (typeof ctx.quadraticCurveTo === 'function') {
          ctx.quadraticCurveTo(x + plankW * 0.5, midY, x + plankW - 2, endY);
        } else {
          ctx.lineTo(x + plankW * 0.5, midY);
          ctx.lineTo(x + plankW - 2, endY);
        }
        ctx.stroke();
      }

      // Occasional knot
      if (rand() < 0.32) {
        const kx = x + 20 + rand() * (plankW - 40);
        const ky = y + 10 + rand() * (plankH - 20);
        const rx = 5 + rand() * 5;
        const ry = 2.5 + rand() * 2;
        ctx.fillStyle = 'rgba(26,17,11,0.42)';
        if (typeof ctx.ellipse === 'function' && typeof ctx.fill === 'function') {
          ctx.beginPath();
          ctx.ellipse(kx, ky, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(kx - rx, ky - ry, rx * 2, ry * 2);
        }
      }

      // Subtle end seam & nails
      ctx.fillStyle = 'rgba(12,8,5,0.65)';
      ctx.fillRect(x + plankW - 2, y, 2, plankH);

      ctx.fillStyle = 'rgba(18,16,15,0.55)';
      if (typeof ctx.arc === 'function' && typeof ctx.fill === 'function') {
        ctx.beginPath();
        ctx.arc(x + 7, y + plankH * 0.28, 1.8, 0, Math.PI * 2);
        ctx.arc(x + 7, y + plankH * 0.72, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x + 5, y + plankH * 0.28 - 1.5, 3, 3);
        ctx.fillRect(x + 5, y + plankH * 0.72 - 1.5, 3, 3);
      }
    }

    // Horizontal dark seam between planks
    ctx.fillStyle = 'rgba(10,7,4,0.82)';
    ctx.fillRect(0, y, size, 2);
    // Faint highlight lip on top edge
    ctx.fillStyle = 'rgba(155,120,86,0.08)';
    ctx.fillRect(0, y + 2, size, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Distinct, worn & cracked loose floorboard patch texture so players can spot
 * creaking floorboards at a glance against the darker oak floor.
 */
export function makeCreakBoardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(99173);

  // Dark widened subfloor border so loose planks visually pop from the floor
  ctx.fillStyle = '#140d08';
  ctx.fillRect(0, 0, W, H);

  const boards = 3;
  const pad = 10;
  const gap = 10;
  const boardH = (H - pad * 2 - gap * (boards - 1)) / boards;
  const tones = ['#7d5e42', '#8a6849', '#75573d'];

  for (let i = 0; i < boards; i++) {
    const y = pad + i * (boardH + gap);
    ctx.fillStyle = tones[i % tones.length];
    ctx.fillRect(pad, y, W - pad * 2, boardH);

    // Scuffed pale wear along center of each loose board
    if (typeof ctx.createRadialGradient === 'function') {
      const wearGrad = ctx.createRadialGradient(
        W * 0.5,
        y + boardH * 0.5,
        16,
        W * 0.5,
        y + boardH * 0.5,
        W * 0.44,
      );
      wearGrad.addColorStop(0, 'rgba(204, 174, 136, 0.28)');
      wearGrad.addColorStop(1, 'rgba(40, 26, 16, 0.22)');
      ctx.fillStyle = wearGrad;
      ctx.fillRect(pad, y, W - pad * 2, boardH);
    }

    // Prominent grain lines
    for (let s = 0; s < 14; s++) {
      const sy = y + 4 + rand() * (boardH - 8);
      ctx.strokeStyle = `rgba(38,24,14,${(0.12 + rand() * 0.14).toFixed(3)})`;
      ctx.lineWidth = 1 + rand() * 1.5;
      ctx.beginPath();
      ctx.moveTo(pad, sy);
      ctx.lineTo(W - pad, sy + (rand() - 0.5) * 4);
      ctx.stroke();
    }

    // Jagged splintered crack running across the board
    ctx.strokeStyle = 'rgba(18,10,5,0.88)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    const cx0 = W * (0.28 + rand() * 0.44);
    let cx = cx0;
    const cy = y + boardH * 0.5;
    ctx.moveTo(cx - 55, cy + (rand() - 0.5) * 14);
    for (let k = 0; k < 6; k++) {
      cx = cx0 - 35 + k * 20;
      ctx.lineTo(cx, cy + (rand() - 0.5) * 18);
    }
    ctx.stroke();

    // Rusted popped nail heads near both ends
    const nailXs = [pad + 22, pad + 38, W - pad - 22, W - pad - 38];
    const hasArcFill = typeof ctx.arc === 'function' && typeof ctx.fill === 'function';
    for (let n = 0; n < nailXs.length; n++) {
      const nx = nailXs[n];
      const ny = y + (n % 2 === 0 ? boardH * 0.3 : boardH * 0.7);
      if (hasArcFill) {
        // Rust halo
        ctx.fillStyle = 'rgba(116,52,26,0.6)';
        ctx.beginPath();
        ctx.arc(nx, ny, 7.5, 0, Math.PI * 2);
        ctx.fill();
        // Nail cap
        ctx.fillStyle = '#3a2b26';
        ctx.beginPath();
        ctx.arc(nx, ny, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(195,140,104,0.45)';
        ctx.beginPath();
        ctx.arc(nx - 1, ny - 1, 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(116,52,26,0.6)';
        ctx.fillRect(nx - 7, ny - 7, 14, 14);
        ctx.fillStyle = '#3a2b26';
        ctx.fillRect(nx - 4, ny - 4, 8, 8);
      }
    }

    // Faint pale bevel rim marking the loose board edge
    ctx.strokeStyle = 'rgba(210,180,140,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad + 1, y + 1, W - pad * 2 - 2, boardH - 2);
  }

  // Outer warning hairline border of cracked gap around the creak spot
  ctx.strokeStyle = 'rgba(196,158,112,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

interface MetricMarker {
  meters: number;
  label: string;
  color: string;
  column: 'body' | 'eye';
  highlight?: boolean;
}

export function makeMetricWallTexture(
  maxAnisotropy: number,
  wallHeightMeters = 2.0,
): THREE.CanvasTexture {
  const W = 1024;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const toPy = (m: number) => H * (1 - m / wallHeightMeters);

  // Dark matte test-wall backboard
  ctx.fillStyle = '#1b212c';
  ctx.fillRect(0, 0, W, H);

  // Left metric ruler column backdrop
  const rulerRight = 185;
  ctx.fillStyle = '#141922';
  ctx.fillRect(0, 0, rulerRight, H);

  // Header strip at very top (above 1.82m)
  ctx.fillStyle = '#11161f';
  ctx.fillRect(0, 0, W, 86);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('METRIC HEIGHT WALL  (1:1 SCALE)', 28, 32);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('LEFT: BODY / CLEARANCE HEIGHTS   |   RIGHT: CAMERA EYE HEIGHTS', 28, 64);

  // Horizontal 0.10m gridlines + 0.05m/0.02m ruler graduations
  const maxSteps = Math.round(wallHeightMeters * 50); // 2cm increments
  for (let step = 0; step <= maxSteps; step++) {
    const m = step * 0.02;
    const py = toPy(m);
    if (py < 92) continue;

    const isMajor10 = step % 5 === 0;
    const isHalf50 = step % 25 === 0;

    if (isMajor10) {
      ctx.strokeStyle = isHalf50 ? 'rgba(226, 232, 240, 0.22)' : 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = isHalf50 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(rulerRight, py);
      ctx.lineTo(W, py);
      ctx.stroke();

      ctx.strokeStyle = isHalf50 ? '#e2e8f0' : '#94a3b8';
      ctx.lineWidth = isHalf50 ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(rulerRight - (isHalf50 ? 44 : 26), py);
      ctx.lineTo(rulerRight, py);
      ctx.stroke();

      ctx.fillStyle = isHalf50 ? '#f8fafc' : '#94a3b8';
      ctx.font = `${isHalf50 ? 'bold 22px' : '18px'} ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${m.toFixed(2)}m`, rulerRight - 52, Math.min(H - 14, py));
    } else {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rulerRight - 12, py);
      ctx.lineTo(rulerRight, py);
      ctx.stroke();
    }
  }

  // Ruler vertical spine
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rulerRight, 86);
  ctx.lineTo(rulerRight, H);
  ctx.stroke();

  const markers: MetricMarker[] = [
    { meters: CONTROLLER_CONSTANTS.STAND_HEIGHT, label: `STAND HEIGHT · ${CONTROLLER_CONSTANTS.STAND_HEIGHT.toFixed(2)}m`, color: '#94a3b8', column: 'body' },
    { meters: 1.08, label: 'ARCH CLEARANCE · 1.08m', color: '#d6b494', column: 'body' },
    { meters: 0.88, label: 'OG CROUCH · 0.88m', color: '#fbbf24', column: 'body', highlight: true },
    { meters: 0.78, label: 'CABINET CROUCH · 0.78m', color: '#fb923c', column: 'body', highlight: true },
    { meters: CONTROLLER_CONSTANTS.CROUCH_HEIGHT, label: `CURRENT CROUCH · ${CONTROLLER_CONSTANTS.CROUCH_HEIGHT.toFixed(2)}m`, color: '#34d399', column: 'body', highlight: true },
    { meters: 0.42, label: 'UNDER-BED CROUCH · 0.42m', color: '#a78bfa', column: 'body', highlight: true },

    { meters: CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT, label: `STAND EYE · ${CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT.toFixed(2)}m`, color: '#cbd5e1', column: 'eye' },
    { meters: 0.74, label: 'OG CROUCH EYE · 0.74m', color: '#fde68a', column: 'eye' },
    { meters: CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT, label: `CURRENT & CABINET EYE · ${CONTROLLER_CONSTANTS.CROUCH_EYE_HEIGHT.toFixed(2)}m`, color: '#6ee7b7', column: 'eye', highlight: true },
    { meters: CONTROLLER_CONSTANTS.BED_EYE_HEIGHT, label: `UNDER-BED EYE · ${CONTROLLER_CONSTANTS.BED_EYE_HEIGHT.toFixed(2)}m`, color: '#c4b5fd', column: 'eye' },
  ];

  for (let i = 0; i < markers.length; i++) {
    const mk = markers[i];
    const py = toPy(mk.meters);

    ctx.strokeStyle = mk.color;
    ctx.lineWidth = mk.highlight ? 4 : 3;
    if (mk.column === 'eye') {
      ctx.setLineDash([12, 8]);
    } else {
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.moveTo(rulerRight + 2, py);
    ctx.lineTo(W - 14, py);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small tick pointer on the ruler edge
    ctx.fillStyle = mk.color;
    ctx.fillRect(rulerRight - 8, py - 3, 16, 6);

    // Label badge placed above or slightly offset cleanly per column
    ctx.font = 'bold 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    const labelY = py - 18;

    if (mk.column === 'body') {
      ctx.fillStyle = 'rgba(15, 20, 29, 0.88)';
      ctx.fillRect(202, labelY - 14, 375, 27);
      ctx.fillStyle = mk.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(mk.label, 212, labelY);
    } else {
      ctx.fillStyle = 'rgba(15, 20, 29, 0.88)';
      ctx.fillRect(606, labelY - 14, 398, 27);
      ctx.fillStyle = mk.color;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(mk.label, W - 28, labelY);
    }
  }

  // Crisp outer border
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
