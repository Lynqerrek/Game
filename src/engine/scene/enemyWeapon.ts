import * as THREE from 'three';
import { createMlgJointModel } from './mlgJointModel';

export type WeaponSwingVariant = 'sideswing' | 'overhead' | 'uppercut' | 'rush';

interface WeaponKf {
  t: number;
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface EnemyWeaponHandle {
  pivot: THREE.Group;
  isSwinging: () => boolean;
  setSwingingState: (swinging: boolean, variant: string | null) => void;
  updateIdlePosture: (
    mood: 'idle' | 'patrol' | 'search' | 'chase',
    tremorPhase: number,
    eyeCanAttack: boolean,
    escalationLevel?: number,
  ) => void;
  setPullReach: (progress: number) => void;
  setAttackSwing: (elapsedSec: number, side?: number, variant?: WeaponSwingVariant) => void;
  setUseJoint: (useJoint: boolean) => void;
  getJointTipWorld: (out: THREE.Vector3) => void;
  setSmokePose: (raiseBlend: number, inhaleAmount: number) => void;
  updateJointVisual: (clockSec: number) => void;
  dispose: () => void;
}

function buildSwingTrack(
  variant: WeaponSwingVariant,
  s: number,
  sx: number,
  sy: number,
  sz: number,
  srx: number,
  sry: number,
  srz: number,
): WeaponKf[] {
  if (variant === 'overhead') {
    return [
      { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
      { t: 0.16, px: -0.30 * s, py: 1.38, pz: 0.12, rx: -0.55, ry: -0.06 * s, rz: 0.24 * s },
      { t: 0.34, px: -0.08 * s, py: 1.66, pz: 0.02, rx: -1.10, ry: 0, rz: 0.05 * s },
      { t: 0.46, px: -0.04 * s, py: 1.02, pz: 0.66, rx: 1.38, ry: 0, rz: -0.02 * s },
      { t: 0.62, px: -0.08 * s, py: 0.88, pz: 0.62, rx: 1.56, ry: 0.04 * s, rz: 0.06 * s },
      { t: 1.05, px: -0.32 * s, py: 0.92, pz: 0.26, rx: 1.02, ry: 0.08 * s, rz: 0.16 * s },
      { t: 1.48, px: -0.37, py: 0.90, pz: 0.14, rx: 0.82, ry: 0.06, rz: 0.18 },
    ];
  }
  if (variant === 'uppercut') {
    return [
      { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
      { t: 0.14, px: -0.40 * s, py: 0.78, pz: 0.12, rx: 1.12, ry: -0.08 * s, rz: 0.42 * s },
      { t: 0.30, px: -0.44 * s, py: 0.58, pz: 0.18, rx: 1.64, ry: -0.14 * s, rz: 0.56 * s },
      { t: 0.42, px: 0.16 * s, py: 1.42, pz: 0.60, rx: -0.46, ry: 0.34 * s, rz: -0.42 * s },
      { t: 0.60, px: 0.24 * s, py: 1.50, pz: 0.48, rx: -0.68, ry: 0.40 * s, rz: -0.48 * s },
      { t: 1.05, px: -0.18 * s, py: 1.12, pz: 0.28, rx: 0.38, ry: 0.12 * s, rz: 0.10 * s },
      { t: 1.48, px: -0.37, py: 0.90, pz: 0.14, rx: 0.82, ry: 0.06, rz: 0.18 },
    ];
  }
  if (variant === 'rush') {
    return [
      { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
      { t: 0.18, px: -0.38 * s, py: 1.00, pz: -0.04, rx: 0.96, ry: -0.10 * s, rz: 0.28 * s },
      { t: 0.30, px: -0.14 * s, py: 1.06, pz: 0.58, rx: 1.46, ry: 0.08 * s, rz: -0.06 * s },
      { t: 0.46, px: -0.36 * s, py: 1.14, pz: 0.30, rx: 0.52, ry: -0.08 * s, rz: 0.36 * s },
      { t: 0.74, px: -0.46 * s, py: 1.22, pz: -0.04, rx: -0.35, ry: -0.18 * s, rz: 0.58 * s },
      { t: 0.88, px: 0.18 * s, py: 1.10, pz: 0.56, rx: 1.18, ry: 0.42 * s, rz: -0.52 * s },
      { t: 1.08, px: 0.24 * s, py: 1.04, pz: 0.50, rx: 1.28, ry: 0.48 * s, rz: -0.56 * s },
      { t: 1.50, px: -0.16 * s, py: 0.96, pz: 0.28, rx: 0.92, ry: 0.16 * s, rz: 0.06 * s },
      { t: 1.88, px: -0.37, py: 0.90, pz: 0.14, rx: 0.82, ry: 0.06, rz: 0.18 },
    ];
  }
  return [
    { t: 0.0, px: sx, py: sy, pz: sz, rx: srx, ry: sry, rz: srz },
    { t: 0.15, px: -0.42 * s, py: 1.14, pz: 0.04, rx: 0.04, ry: -0.12 * s, rz: 0.42 * s },
    { t: 0.30, px: -0.46 * s, py: 1.22, pz: -0.04, rx: -0.35, ry: -0.18 * s, rz: 0.58 * s },
    { t: 0.42, px: 0.18 * s, py: 1.12, pz: 0.56, rx: 1.18, ry: 0.42 * s, rz: -0.52 * s },
    { t: 0.58, px: 0.24 * s, py: 1.04, pz: 0.50, rx: 1.28, ry: 0.48 * s, rz: -0.56 * s },
    { t: 1.02, px: -0.16 * s, py: 0.96, pz: 0.28, rx: 0.92, ry: 0.16 * s, rz: 0.06 * s },
    { t: 1.44, px: -0.37, py: 0.90, pz: 0.14, rx: 0.82, ry: 0.06, rz: 0.18 },
  ];
}

/**
 * Builds the enemy's weathered wooden baseball bat rig and exposes smooth C1
 * Catmull-Rom swing keyframes, pull-reach, and mood carry posture updates.
 */
export function createEnemyWeapon(): EnemyWeaponHandle {
  const pivot = new THREE.Group();
  pivot.name = 'EnemyWeaponPivot';
  pivot.rotation.order = 'YXZ';
  pivot.position.set(-0.37, 0.90, 0.14);
  pivot.rotation.set(0.82, 0.06, 0.18);
  pivot.matrixAutoUpdate = false;
  pivot.updateMatrix();

  const batProfile = [
    new THREE.Vector2(0.002, -0.06),
    new THREE.Vector2(0.028, -0.055),
    new THREE.Vector2(0.030, -0.035),
    new THREE.Vector2(0.017, -0.015),
    new THREE.Vector2(0.018, 0.22),
    new THREE.Vector2(0.023, 0.36),
    new THREE.Vector2(0.034, 0.56),
    new THREE.Vector2(0.044, 0.72),
    new THREE.Vector2(0.046, 0.86),
    new THREE.Vector2(0.040, 0.92),
    new THREE.Vector2(0.022, 0.95),
    new THREE.Vector2(0.002, 0.96),
  ];
  const batGeom = new THREE.LatheGeometry(batProfile, 10);
  const batMat = new THREE.MeshStandardMaterial({
    color: 0x6e4f34,
    roughness: 0.74,
    metalness: 0.04,
  });
  const batMesh = new THREE.Mesh(batGeom, batMat);
  batMesh.name = 'EnemyWeaponBat';
  batMesh.castShadow = false;
  batMesh.receiveShadow = false;
  batMesh.matrixAutoUpdate = false;
  batMesh.updateMatrix();
  pivot.add(batMesh);

  const gripGeom = new THREE.CylinderGeometry(0.021, 0.020, 0.24, 10);
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.92,
    metalness: 0.02,
  });
  const gripMesh = new THREE.Mesh(gripGeom, gripMat);
  gripMesh.position.y = 0.105;
  gripMesh.castShadow = false;
  gripMesh.receiveShadow = false;
  gripMesh.matrixAutoUpdate = false;
  gripMesh.updateMatrix();
  pivot.add(gripMesh);

  const stainGeom = new THREE.CylinderGeometry(0.0465, 0.0445, 0.17, 10);
  const stainMat = new THREE.MeshStandardMaterial({
    color: 0x5c1816,
    roughness: 0.58,
    metalness: 0.06,
  });
  const stainMesh = new THREE.Mesh(stainGeom, stainMat);
  stainMesh.position.y = 0.79;
  stainMesh.castShadow = false;
  stainMesh.receiveShadow = false;
  stainMesh.matrixAutoUpdate = false;
  stainMesh.updateMatrix();
  pivot.add(stainMesh);

  // Giant MLG blunt wielded instead of the baseball bat in Too High to Die mode
  const bigJoint = createMlgJointModel({ length: 1.12, withLight: false });
  bigJoint.group.name = 'EnemyWeaponBigJoint';
  // +PI/2 around X puts narrow mouthpiece (+Z) at bottom hand (-Y) and fat fiery tip (-Z) at barrel top (+Y)
  bigJoint.group.rotation.x = Math.PI * 0.5;
  bigJoint.group.position.set(0, 0.49, 0);
  bigJoint.group.visible = false;

  let usingJoint = false;
  let isSwinging = false;
  let lastSwingVariant: string | null = null;
  let smokeRaiseBlend = 0;
  let smokeInhaleAmount = 0;
  const swingStartPos = { x: -0.37, y: 0.90, z: 0.14 };
  const swingStartRot = { x: 0.82, y: 0.06, z: 0.18 };
  let cachedTrackKey = '';
  let cachedTrack: WeaponKf[] = [];

  const evalTrack = (kfs: readonly WeaponKf[], t: number): void => {
    const n = kfs.length;
    if (n === 0) return;
    if (t <= kfs[0].t) {
      const k = kfs[0];
      pivot.position.set(k.px, k.py, k.pz);
      pivot.rotation.set(k.rx, k.ry, k.rz);
      pivot.updateMatrix();
      return;
    }
    if (t >= kfs[n - 1].t) {
      const k = kfs[n - 1];
      pivot.position.set(k.px, k.py, k.pz);
      pivot.rotation.set(k.rx, k.ry, k.rz);
      pivot.updateMatrix();
      return;
    }
    let idx = 0;
    while (idx < n - 2 && t > kfs[idx + 1].t) idx++;
    const k0 = kfs[Math.max(0, idx - 1)];
    const k1 = kfs[idx];
    const k2 = kfs[idx + 1];
    const k3 = kfs[Math.min(n - 1, idx + 2)];
    const dt = Math.max(1e-4, k2.t - k1.t);
    const u = THREE.MathUtils.clamp((t - k1.t) / dt, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    const catmull = (a: number, b: number, c: number, d: number, tPrev: number, tNext: number) => {
      const m1 = 0.5 * ((c - b) / dt + (b - a) / Math.max(dt * 0.6, tPrev));
      const m2 = 0.5 * ((d - c) / Math.max(dt * 0.6, tNext) + (c - b) / dt);
      return h00 * b + h10 * (m1 * dt) + h01 * c + h11 * (m2 * dt);
    };
    const tPrev = k1.t - k0.t;
    const tNext = k3.t - k2.t;
    pivot.position.set(
      catmull(k0.px, k1.px, k2.px, k3.px, tPrev, tNext),
      catmull(k0.py, k1.py, k2.py, k3.py, tPrev, tNext),
      catmull(k0.pz, k1.pz, k2.pz, k3.pz, tPrev, tNext),
    );
    pivot.rotation.set(
      catmull(k0.rx, k1.rx, k2.rx, k3.rx, tPrev, tNext),
      catmull(k0.ry, k1.ry, k2.ry, k3.ry, tPrev, tNext),
      catmull(k0.rz, k1.rz, k2.rz, k3.rz, tPrev, tNext),
    );
    pivot.updateMatrix();
  };

  const updateIdlePosture: EnemyWeaponHandle['updateIdlePosture'] = (
    mood,
    tremorPhase,
    eyeCanAttack,
    escalationLevel = 0,
  ) => {
    if (isSwinging) return;
    const esc = Number.isFinite(escalationLevel) ? THREE.MathUtils.clamp(escalationLevel, 0, 1) : 0;
    const agitated = THREE.MathUtils.smoothstep(esc, 0.45, 0.78);
    const deranged = THREE.MathUtils.smoothstep(esc, 0.75, 0.96);
    const isActive = mood !== 'idle';
    const ag = isActive ? agitated : 0;
    const dg = isActive ? deranged : 0;

    const highCalmScale = usingJoint ? 0.2 : 1.0;
    const swaySpeed = 0.16 + (ag * 0.14 + dg * 0.24) * highCalmScale;
    const sway = Math.sin(tremorPhase * swaySpeed) * (0.045 + (ag * 0.03 + dg * 0.04) * highCalmScale);
    const twitch =
      mood === 'chase' && eyeCanAttack
        ? Math.sin(tremorPhase * 1.9) * 0.06 * highCalmScale
        : 0;
    // Erratic impatient bat twitches / spasmodic tremor when agitated or deranged (chilled out in High mode)
    const spasm =
      dg > 0.01
        ? (Math.sin(tremorPhase * 2.85) * 0.55 + Math.sin(tremorPhase * 6.4 + 1.3) * 0.45) * 0.095 * dg * highCalmScale
        : 0;
    const agTwitch =
      ag > 0.01
        ? Math.pow(Math.max(0, Math.sin(tremorPhase * 0.62)), 6) * 0.14 * ag * highCalmScale
        : 0;
    const handShake = dg > 0.01 ? Math.sin(tremorPhase * 8.3) * 0.012 * dg * highCalmScale : 0;

    // Natural right-handed carry: +rx tips forward toward +Z, +rz leans outward (-X) clear of capsule
    let px = -0.37;
    let py = 0.88;
    let pz = 0.14;
    let rx = 0.86 + sway * 0.5;
    let ry = 0.06;
    let rz = 0.20 + sway * 0.22;
    if (mood === 'chase') {
      // Menacing forward-cocked ready stance beside right shoulder, clearly angled forward & outward
      px = -0.39;
      py = 0.96;
      pz = 0.16;
      rx = 0.62 + sway * 0.4 + twitch;
      ry = 0.10;
      rz = 0.26 + sway * 0.24;
    } else if (mood === 'search') {
      px = -0.37;
      py = 0.92;
      pz = 0.18;
      rx = 0.72 + sway * 0.35;
      ry = 0.10;
      rz = 0.22 + sway * 0.20;
    } else if (mood === 'idle') {
      px = -0.37;
      py = 0.84;
      pz = 0.08;
      rx = 0.42;
      ry = 0.0;
      rz = 0.18;
    }

    if (isActive && (ag > 0.005 || dg > 0.005)) {
      px += handShake - ag * 0.015 - dg * 0.025;
      py += ag * 0.03 + dg * 0.05 + Math.abs(spasm) * 0.12;
      pz += ag * 0.02 + dg * 0.04;
      rx += ag * 0.06 + dg * 0.10 + agTwitch * 0.55 + spasm * 0.85;
      ry += ag * 0.03 + dg * 0.05;
      rz += ag * 0.07 + dg * 0.12 + spasm * 0.50;
    }
    if (smokeRaiseBlend > 0.001 && usingJoint) {
      const e = smokeRaiseBlend * smokeRaiseBlend * (3 - 2 * smokeRaiseBlend);
      const bob = Math.sin(tremorPhase * 0.45) * 0.015 * e;
      const dragTilt = smokeInhaleAmount * 0.09;
      px = THREE.MathUtils.lerp(px, -0.04, e);
      py = THREE.MathUtils.lerp(py, 1.33, e) + bob + dragTilt * 0.14;
      pz = THREE.MathUtils.lerp(pz, 0.31, e);
      rx = THREE.MathUtils.lerp(rx, 1.34 - dragTilt, e);
      ry = THREE.MathUtils.lerp(ry, -0.14, e);
      rz = THREE.MathUtils.lerp(rz, 0.04, e);
    }
    let dirty = false;
    if (
      Math.abs(pivot.position.x - px) > 1e-4 ||
      Math.abs(pivot.position.y - py) > 1e-4 ||
      Math.abs(pivot.position.z - pz) > 1e-4
    ) {
      pivot.position.set(px, py, pz);
      dirty = true;
    }
    if (
      Math.abs(pivot.rotation.x - rx) > 1e-4 ||
      Math.abs(pivot.rotation.y - ry) > 1e-4 ||
      Math.abs(pivot.rotation.z - rz) > 1e-4
    ) {
      pivot.rotation.set(rx, ry, rz);
      dirty = true;
    }
    if (dirty) pivot.updateMatrix();
  };

  const setPullReach: EnemyWeaponHandle['setPullReach'] = (progress) => {
    const p = THREE.MathUtils.clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    if (p <= 0.001) {
      if (!lastSwingVariant && isSwinging) {
        isSwinging = false;
      }
      return;
    }
    if (!isSwinging || lastSwingVariant !== 'pull') {
      swingStartPos.x = pivot.position.x;
      swingStartPos.y = pivot.position.y;
      swingStartPos.z = pivot.position.z;
      swingStartRot.x = pivot.rotation.x;
      swingStartRot.y = pivot.rotation.y;
      swingStartRot.z = pivot.rotation.z;
      isSwinging = true;
      lastSwingVariant = 'pull';
    }
    const e = p * p * (3 - 2 * p);
    const tug = Math.sin(e * Math.PI) * 0.06;
    pivot.position.set(
      THREE.MathUtils.lerp(swingStartPos.x, -0.41, e),
      THREE.MathUtils.lerp(swingStartPos.y, 0.88, e) + tug * 0.5,
      THREE.MathUtils.lerp(swingStartPos.z, 0.02, e) - tug,
    );
    pivot.rotation.set(
      THREE.MathUtils.lerp(swingStartRot.x, 0.45, e) + tug * 0.8,
      THREE.MathUtils.lerp(swingStartRot.y, 0.06, e),
      THREE.MathUtils.lerp(swingStartRot.z, 0.22, e),
    );
    pivot.updateMatrix();
  };

  const setAttackSwing: EnemyWeaponHandle['setAttackSwing'] = (
    elapsedSec,
    side = 1,
    variant = 'sideswing',
  ) => {
    if (elapsedSec < 0) {
      isSwinging = false;
      lastSwingVariant = null;
      cachedTrackKey = '';
      return;
    }
    const s = side >= 0 ? 1 : -1;
    const key = `${variant}_${s}`;
    if (!isSwinging || lastSwingVariant !== key || elapsedSec < 0.025) {
      if (!isSwinging || lastSwingVariant !== key) {
        swingStartPos.x = pivot.position.x;
        swingStartPos.y = pivot.position.y;
        swingStartPos.z = pivot.position.z;
        swingStartRot.x = pivot.rotation.x;
        swingStartRot.y = pivot.rotation.y;
        swingStartRot.z = pivot.rotation.z;
      }
      isSwinging = true;
      lastSwingVariant = key;
      cachedTrackKey = '';
    }

    if (cachedTrackKey !== key) {
      cachedTrackKey = key;
      cachedTrack = buildSwingTrack(
        variant,
        s,
        swingStartPos.x,
        swingStartPos.y,
        swingStartPos.z,
        swingStartRot.x,
        swingStartRot.y,
        swingStartRot.z,
      );
    }
    evalTrack(cachedTrack, elapsedSec);
  };

  return {
    pivot,
    isSwinging: () => isSwinging,
    setSwingingState: (swinging, variant) => {
      isSwinging = swinging;
      lastSwingVariant = variant;
    },
    updateIdlePosture,
    setPullReach,
    setAttackSwing,
    setUseJoint: (useJoint) => {
      if (usingJoint === useJoint) return;
      usingJoint = useJoint;
      batMesh.visible = !useJoint;
      gripMesh.visible = !useJoint;
      stainMesh.visible = !useJoint;
      bigJoint.group.visible = useJoint;
      if (useJoint) {
        pivot.add(bigJoint.group);
      } else {
        pivot.remove(bigJoint.group);
      }
    },
    getJointTipWorld: (out) => {
      out.copy(bigJoint.tipOffset);
      bigJoint.group.localToWorld(out);
    },
    setSmokePose: (raiseBlend, inhaleAmount) => {
      const prevRaise = smokeRaiseBlend;
      smokeRaiseBlend = THREE.MathUtils.clamp(raiseBlend, 0, 1);
      smokeInhaleAmount = THREE.MathUtils.clamp(inhaleAmount, 0, 1);
      if (usingJoint && !isSwinging && (smokeRaiseBlend > 0.001 || prevRaise > 0.001)) {
        updateIdlePosture('idle', 0, false, 0);
      }
    },
    updateJointVisual: (clockSec) => {
      if (!usingJoint) return;
      const pulse = 0.85 + 0.15 * Math.sin(clockSec * 5.2);
      const flare = smokeInhaleAmount;
      bigJoint.emberMat.emissiveIntensity = 1.7 + pulse * 1.25 + flare * 4.2;
      bigJoint.cherryGlowMat.opacity = Math.min(0.98, 0.48 + pulse * 0.28 + flare * 0.42);
      bigJoint.cherryGlow.scale.setScalar(0.28 + pulse * 0.06 + flare * 0.24);
    },
    dispose: () => {
      batGeom.dispose();
      batMat.dispose();
      gripGeom.dispose();
      gripMat.dispose();
      stainGeom.dispose();
      stainMat.dispose();
      bigJoint.dispose();
    },
  };
}
