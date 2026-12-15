import * as THREE from 'three';

export interface TimedFrame {
  readonly t: number;
}

export interface HermiteCursor {
  idx: number;
  hasPrev: boolean;
  hasNext: boolean;
  invDt01: number;
  invDt12: number;
  invDt23: number;
  h00: number;
  h10: number;
  h01: number;
  h11: number;
}

export function findFrameIndex<T extends TimedFrame>(frames: ReadonlyArray<T>, t: number): number {
  let idx = 0;
  const last = frames.length - 2;
  while (idx < last && t > frames[idx + 1].t) idx++;
  return idx;
}

export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t2 * t)
  );
}

export function evalCatmullField<T extends TimedFrame & Record<K, number>, K extends keyof T>(
  f0: T,
  f1: T,
  f2: T,
  f3: T,
  field: K,
  u: number,
): number {
  return catmullRom(f0[field], f1[field], f2[field], f3[field], u);
}

export function createHermiteCursor(): HermiteCursor {
  return {
    idx: 0,
    hasPrev: false,
    hasNext: false,
    invDt01: 0,
    invDt12: 1,
    invDt23: 0,
    h00: 1,
    h10: 0,
    h01: 0,
    h11: 0,
  };
}

export function prepareHermiteCursor<T extends TimedFrame>(
  frames: ReadonlyArray<T>,
  ct: number,
  out: HermiteCursor,
): void {
  const idx = findFrameIndex(frames, ct);
  const f1 = frames[idx];
  const f2 = frames[idx + 1];
  const dt12 = Math.max(0.0001, f2.t - f1.t);
  const u = THREE.MathUtils.clamp((ct - f1.t) / dt12, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;

  out.idx = idx;
  out.invDt12 = 1 / dt12;
  out.hasPrev = idx > 0;
  out.invDt01 = idx > 0 ? 1 / Math.max(0.0001, f1.t - frames[idx - 1].t) : 0;
  out.hasNext = idx < frames.length - 2;
  out.invDt23 = idx < frames.length - 2 ? 1 / Math.max(0.0001, frames[idx + 2].t - f2.t) : 0;
  out.h00 = 2 * u3 - 3 * u2 + 1;
  out.h01 = -2 * u3 + 3 * u2;
  out.h10 = (u3 - 2 * u2 + u) * dt12;
  out.h11 = (u3 - u2) * dt12;
}

export function evalHermiteField<T extends TimedFrame & Record<K, number>, K extends keyof T>(
  frames: ReadonlyArray<T>,
  c: HermiteCursor,
  field: K,
): number {
  const idx = c.idx;
  const v1: number = frames[idx][field];
  const v2: number = frames[idx + 1][field];
  const sec12 = (v2 - v1) * c.invDt12;
  const s1 = c.hasPrev ? 0.5 * ((v1 - frames[idx - 1][field]) * c.invDt01 + sec12) : sec12;
  const s2 = c.hasNext ? 0.5 * (sec12 + (frames[idx + 2][field] - v2) * c.invDt23) : sec12;
  return c.h00 * v1 + c.h10 * s1 + c.h01 * v2 + c.h11 * s2;
}

export function evalMonotoneField<T extends TimedFrame & Record<K, number>, K extends keyof T>(
  frames: ReadonlyArray<T>,
  c: HermiteCursor,
  field: K,
): number {
  const idx = c.idx;
  const v1: number = frames[idx][field];
  const v2: number = frames[idx + 1][field];
  const sec12 = (v2 - v1) * c.invDt12;

  let s1 = sec12;
  if (c.hasPrev) {
    const sec01 = (v1 - frames[idx - 1][field]) * c.invDt01;
    if (sec01 * sec12 <= 0) {
      s1 = 0;
    } else {
      s1 = (sec01 + sec12) * 0.5;
      if (Math.abs(s1) > 3 * Math.abs(sec12)) s1 = 3 * sec12;
      if (Math.abs(s1) > 3 * Math.abs(sec01)) s1 = 3 * sec01;
    }
  }

  let s2 = sec12;
  if (c.hasNext) {
    const sec23 = (frames[idx + 2][field] - v2) * c.invDt23;
    if (sec12 * sec23 <= 0) {
      s2 = 0;
    } else {
      s2 = (sec12 + sec23) * 0.5;
      if (Math.abs(s2) > 3 * Math.abs(sec12)) s2 = 3 * sec12;
      if (Math.abs(s2) > 3 * Math.abs(sec23)) s2 = 3 * sec23;
    }
  }

  return c.h00 * v1 + c.h10 * s1 + c.h01 * v2 + c.h11 * s2;
}
