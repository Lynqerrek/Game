import * as THREE from 'three';

export const DEG2RAD = Math.PI / 180;

export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export function evalTimeHermite(
  frames: ReadonlyArray<readonly number[]>,
  idx: number,
  col: number,
  ct: number,
): number {
  const f1 = frames[idx];
  const f2 = frames[idx + 1];
  const dt12 = Math.max(0.0001, f2[0] - f1[0]);
  const u = THREE.MathUtils.clamp((ct - f1[0]) / dt12, 0, 1);

  const v1 = f1[col];
  const v2 = f2[col];

  let m1: number;
  if (idx === 0) {
    m1 = v2 - v1;
  } else {
    const f0 = frames[idx - 1];
    const dt01 = Math.max(0.0001, f1[0] - f0[0]);
    m1 = 0.5 * ((v1 - f0[col]) / dt01 + (v2 - v1) / dt12) * dt12;
  }

  let m2: number;
  if (idx >= frames.length - 2) {
    m2 = v2 - v1;
  } else {
    const f3 = frames[idx + 2];
    const dt23 = Math.max(0.0001, f3[0] - f2[0]);
    m2 = 0.5 * ((v2 - v1) / dt12 + (f3[col] - v2) / dt23) * dt12;
  }

  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * v1 +
    (u3 - 2 * u2 + u) * m1 +
    (-2 * u3 + 3 * u2) * v2 +
    (u3 - u2) * m2
  );
}

export function evalMonotoneHermite(
  frames: ReadonlyArray<readonly number[]>,
  idx: number,
  col: number,
  ct: number,
): number {
  const f1 = frames[idx];
  const f2 = frames[idx + 1];
  const dt12 = Math.max(0.0001, f2[0] - f1[0]);
  const u = THREE.MathUtils.clamp((ct - f1[0]) / dt12, 0, 1);

  const v1 = f1[col];
  const v2 = f2[col];
  const sec12 = (v2 - v1) / dt12;

  let s1 = sec12;
  if (idx > 0) {
    const f0 = frames[idx - 1];
    const dt01 = Math.max(0.0001, f1[0] - f0[0]);
    const sec01 = (v1 - f0[col]) / dt01;
    if (sec01 * sec12 <= 0) {
      s1 = 0;
    } else {
      s1 = (sec01 + sec12) * 0.5;
      if (Math.abs(s1) > 3 * Math.abs(sec12)) s1 = 3 * sec12;
      if (Math.abs(s1) > 3 * Math.abs(sec01)) s1 = 3 * sec01;
    }
  }

  let s2 = sec12;
  if (idx < frames.length - 2) {
    const f3 = frames[idx + 2];
    const dt23 = Math.max(0.0001, f3[0] - f2[0]);
    const sec23 = (f3[col] - v2) / dt23;
    if (sec12 * sec23 <= 0) {
      s2 = 0;
    } else {
      s2 = (sec12 + sec23) * 0.5;
      if (Math.abs(s2) > 3 * Math.abs(sec12)) s2 = 3 * sec12;
      if (Math.abs(s2) > 3 * Math.abs(sec23)) s2 = 3 * sec23;
    }
  }

  const m1 = s1 * dt12;
  const m2 = s2 * dt12;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * v1 +
    (u3 - 2 * u2 + u) * m1 +
    (-2 * u3 + 3 * u2) * v2 +
    (u3 - u2) * m2
  );
}
