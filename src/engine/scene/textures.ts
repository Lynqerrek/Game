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
