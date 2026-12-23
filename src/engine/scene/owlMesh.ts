import * as THREE from 'three';

export type OwlAnimationPhase = 'perched' | 'taking_off' | 'flying' | 'landing' | 'vanished';

export interface OwlRenderState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  headYawOffset: number;
  headPitch: number;
  headRoll: number;
  wingSpread: number; // 0 = folded tightly on perch, 1 = fully outstretched in flight
  wingFlapAngle: number; // radians: +up, -down
  wingWristFold: number; // 0..1 outer wing bend during upstroke
  tailPitch: number; // radians
  tailFan: number; // 0..1 spread
  legTuck: number; // 0 = talons standing flush at y=0, 1 = tucked in flight
  blink: number; // 0 = wide open, 1 = closed
  eyeGlow: number; // 0..1 extra intensity when staring directly at player
  breath: number; // subtle chest heave
  vanishProgress: number; // 0 = solid, 1 = completely dissolved into black fog
  phase: OwlAnimationPhase;
  visible: boolean;
}

export interface OwlMeshHandle {
  root: THREE.Group;
  update: (state: OwlRenderState, dt: number) => void;
  triggerBlackFogBurst: (x: number, y: number, z: number) => void;
  resetBurst: () => void;
  setCulled: (culled: boolean) => void;
  dispose: () => void;
}

interface SmokeWisp {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  swirlAngle: number;
  swirlSpeed: number;
  startScale: number;
  endScale: number;
  peakOpacity: number;
  age: number;
  life: number;
  active: boolean;
}

const SMOKE_COUNT = 34;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Pure DataTexture procedural barred-feather owl plumage map (no DOM dependency,
 * safe in both browser and headless Node tests).
 */
function makePlumageTexture(
  baseRgb: [number, number, number],
  stripeRgb: [number, number, number],
  accentRgb: [number, number, number],
  seed: number,
  verticalBars: boolean,
): THREE.DataTexture {
  const w = 128;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  const rand = seededRand(seed);

  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const noise = (rand() - 0.5) * 0.16;
      const scallopRow = Math.floor(v * 14);
      const stagger = (scallopRow % 2) * 0.5;
      const cellU = ((u * 8 + stagger) % 1) - 0.5;
      const cellV = (v * 14) % 1;
      const scallopEdge = 1 - Math.min(1, Math.hypot(cellU * 1.8, cellV * 1.15));
      const barWave = verticalBars
        ? Math.sin(u * Math.PI * 16 + Math.sin(v * Math.PI * 8) * 1.2)
        : Math.sin(v * Math.PI * 22 + Math.sin(u * Math.PI * 10) * 1.1);
      const barMix = barWave > 0.25 ? Math.min(1, (barWave - 0.25) * 1.4) : 0;
      const accentMix = scallopEdge > 0.55 ? (scallopEdge - 0.55) * 1.3 : 0;

      const idx = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let col = baseRgb[c] * (1 - barMix * 0.58) + stripeRgb[c] * (barMix * 0.58);
        col = col * (1 - accentMix * 0.35) + accentRgb[c] * (accentMix * 0.35);
        col = col * (1 + noise);
        data[idx + c] = Math.max(0, Math.min(255, Math.round(col)));
      }
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeBlackSmokeTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  const rand = seededRand(5519);

  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const jitter = (rand() - 0.5) * 0.08;
      const alpha = r < 1 ? Math.pow(Math.max(0, 1 - r + jitter), 1.45) : 0;
      const shade = 4 + Math.round((1 - Math.min(1, r)) * 12);
      const idx = (y * size + x) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade + 3;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function buildOwlMesh(scene: THREE.Scene): OwlMeshHandle {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const root = new THREE.Group();
  root.name = 'WatcherOwl';
  scene.add(root);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const backTex = track(
    makePlumageTexture([72, 56, 44], [34, 26, 20], [134, 114, 92], 1903, false),
  );
  const bellyTex = track(
    makePlumageTexture([166, 150, 128], [78, 62, 48], [212, 200, 182], 2711, true),
  );

  const matBack = track(
    new THREE.MeshStandardMaterial({
      map: backTex,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const matWingDark = track(
    new THREE.MeshStandardMaterial({
      map: backTex,
      color: 0xd0c2b4,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const matBelly = track(
    new THREE.MeshStandardMaterial({
      map: bellyTex,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const matFaceDisc = track(
    new THREE.MeshStandardMaterial({
      color: 0xd7cbb8,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );
  const matBrowRing = track(
    new THREE.MeshStandardMaterial({
      color: 0x261d17,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const matBeak = track(
    new THREE.MeshStandardMaterial({
      color: 0x1a181b,
      roughness: 0.36,
      metalness: 0.18,
    }),
  );
  const matTalon = track(
    new THREE.MeshStandardMaterial({
      color: 0x2b241f,
      roughness: 0.42,
      metalness: 0.2,
    }),
  );
  const matEyeSocket = track(
    new THREE.MeshStandardMaterial({
      color: 0x0b0908,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );
  const matEye = track(
    new THREE.MeshStandardMaterial({
      color: 0xffc63d,
      emissive: 0xff9a18,
      emissiveIntensity: 1.55,
      roughness: 0.12,
      metalness: 0.08,
    }),
  );
  const matPupil = track(
    new THREE.MeshStandardMaterial({
      color: 0x050404,
      roughness: 0.08,
      metalness: 0.12,
    }),
  );
  const matEyelid = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b2e24,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const eyeColorTmp = new THREE.Color();
  const eyeAmber = new THREE.Color(0xff9a18);
  const eyeHot = new THREE.Color(0xff521c);

  // --- Primary silhouette: Sculpted feathered torso (LatheGeometry) ---
  const torsoPts = [
    new THREE.Vector2(0.01, -0.17),
    new THREE.Vector2(0.075, -0.145),
    new THREE.Vector2(0.12, -0.08),
    new THREE.Vector2(0.146, 0.0),
    new THREE.Vector2(0.142, 0.08),
    new THREE.Vector2(0.124, 0.145),
    new THREE.Vector2(0.095, 0.185),
    new THREE.Vector2(0.01, 0.2),
  ];
  const torsoGeo = track(new THREE.LatheGeometry(torsoPts, 16));
  torsoGeo.scale(0.96, 1.0, 0.88);
  const torso = new THREE.Mesh(torsoGeo, matBack);
  torso.position.set(0, 0.255, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const chestGeo = track(new THREE.SphereGeometry(0.115, 14, 12));
  chestGeo.scale(0.92, 1.24, 0.56);
  const chest = new THREE.Mesh(chestGeo, matBelly);
  chest.position.set(0, 0.255, 0.076);
  chest.castShadow = false;
  chest.receiveShadow = true;
  bodyPivot.add(chest);

  // --- Articulated head group ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.435, 0.012);
  bodyPivot.add(headPivot);

  const craniumGeo = track(new THREE.SphereGeometry(0.116, 16, 14));
  craniumGeo.scale(1.12, 0.96, 0.98);
  const cranium = new THREE.Mesh(craniumGeo, matBack);
  cranium.castShadow = true;
  cranium.receiveShadow = true;
  headPivot.add(cranium);

  const ruffGeo = track(new THREE.TorusGeometry(0.088, 0.016, 8, 20));
  ruffGeo.scale(1.18, 0.92, 0.65);
  const ruff = new THREE.Mesh(ruffGeo, matBrowRing);
  ruff.position.set(0, 0.004, 0.088);
  headPivot.add(ruff);

  const discGeo = track(new THREE.SphereGeometry(0.09, 14, 12));
  discGeo.scale(1.14, 0.9, 0.36);
  const faceDisc = new THREE.Mesh(discGeo, matFaceDisc);
  faceDisc.position.set(0, 0.002, 0.082);
  headPivot.add(faceDisc);

  const tuftGeo = track(new THREE.ConeGeometry(0.028, 0.11, 6));
  tuftGeo.scale(0.65, 1.0, 1.25);
  const tuftL = new THREE.Mesh(tuftGeo, matBrowRing);
  tuftL.position.set(0.092, 0.105, -0.008);
  tuftL.rotation.set(-0.28, 0, -0.62);
  tuftL.castShadow = true;
  headPivot.add(tuftL);

  const tuftR = new THREE.Mesh(tuftGeo, matBrowRing);
  tuftR.position.set(-0.092, 0.105, -0.008);
  tuftR.rotation.set(-0.28, 0, 0.62);
  tuftR.castShadow = true;
  headPivot.add(tuftR);

  const browGeo = track(new THREE.BoxGeometry(0.068, 0.016, 0.024));
  const browL = new THREE.Mesh(browGeo, matBrowRing);
  browL.position.set(0.044, 0.042, 0.112);
  browL.rotation.set(0.08, -0.18, -0.28);
  headPivot.add(browL);

  const browR = new THREE.Mesh(browGeo, matBrowRing);
  browR.position.set(-0.044, 0.042, 0.112);
  browR.rotation.set(0.08, 0.18, 0.28);
  headPivot.add(browR);

  const socketGeo = track(new THREE.SphereGeometry(0.032, 12, 10));
  const eyeGeo = track(new THREE.SphereGeometry(0.025, 12, 10));
  const pupilGeo = track(new THREE.SphereGeometry(0.012, 10, 8));
  const lidGeo = track(new THREE.SphereGeometry(0.0285, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55));

  const eyelidMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const ex = side * 0.048;
    const socket = new THREE.Mesh(socketGeo, matEyeSocket);
    socket.scale.set(1.0, 0.96, 0.55);
    socket.position.set(ex, 0.014, 0.098);
    headPivot.add(socket);

    const eye = new THREE.Mesh(eyeGeo, matEye);
    eye.position.set(ex, 0.014, 0.104);
    headPivot.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, matPupil);
    pupil.scale.set(1.0, 1.0, 0.45);
    pupil.position.set(ex, 0.014, 0.125);
    headPivot.add(pupil);

    const lid = new THREE.Mesh(lidGeo, matEyelid);
    lid.position.set(ex, 0.014, 0.104);
    lid.rotation.x = -Math.PI * 0.48;
    headPivot.add(lid);
    eyelidMeshes.push(lid);
  }

  const beakGeo = track(new THREE.ConeGeometry(0.022, 0.068, 7));
  beakGeo.scale(0.8, 1.0, 1.15);
  const beak = new THREE.Mesh(beakGeo, matBeak);
  beak.position.set(0, -0.026, 0.124);
  beak.rotation.x = Math.PI * 0.72;
  headPivot.add(beak);

  // --- Articulated Wings ---
  interface WingRig {
    shoulder: THREE.Group;
    elbow: THREE.Group;
    side: 1 | -1;
  }

  const innerWingShape = new THREE.Shape();
  innerWingShape.moveTo(0, 0.075);
  innerWingShape.lineTo(0.28, 0.068);
  innerWingShape.lineTo(0.29, -0.145);
  innerWingShape.quadraticCurveTo(0.14, -0.195, 0, -0.16);
  innerWingShape.closePath();
  const innerWingGeo = track(
    new THREE.ExtrudeGeometry(innerWingShape, { depth: 0.026, bevelEnabled: false }),
  );
  innerWingGeo.rotateX(-Math.PI * 0.5);
  innerWingGeo.translate(0, 0.013, 0);

  const outerWingShape = new THREE.Shape();
  outerWingShape.moveTo(0, 0.068);
  outerWingShape.lineTo(0.28, 0.024);
  outerWingShape.quadraticCurveTo(0.39, -0.015, 0.41, -0.075);
  outerWingShape.lineTo(0.29, -0.155);
  outerWingShape.quadraticCurveTo(0.14, -0.175, 0, -0.145);
  outerWingShape.closePath();
  const outerWingGeo = track(
    new THREE.ExtrudeGeometry(outerWingShape, { depth: 0.018, bevelEnabled: false }),
  );
  outerWingGeo.rotateX(-Math.PI * 0.5);
  outerWingGeo.translate(0, 0.009, 0);

  const tipFeatherGeo = track(new THREE.BoxGeometry(0.17, 0.009, 0.036));
  tipFeatherGeo.translate(0.085, 0, 0);

  const buildWing = (side: 1 | -1): WingRig => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.128, 0.34, 0.0);
    bodyPivot.add(shoulder);

    const innerMesh = new THREE.Mesh(innerWingGeo, matWingDark);
    if (side === -1) innerMesh.scale.x = -1;
    innerMesh.castShadow = true;
    shoulder.add(innerMesh);

    const elbow = new THREE.Group();
    elbow.position.set(side * 0.275, 0, 0.0);
    shoulder.add(elbow);

    const outerMesh = new THREE.Mesh(outerWingGeo, matWingDark);
    if (side === -1) outerMesh.scale.x = -1;
    outerMesh.castShadow = true;
    elbow.add(outerMesh);

    for (let f = 0; f < 4; f++) {
      const feather = new THREE.Mesh(tipFeatherGeo, f % 2 === 0 ? matBrowRing : matWingDark);
      feather.position.set(side * 0.29, -0.001 + f * 0.001, -0.08 + f * 0.032);
      feather.rotation.y = side * (-0.36 + f * 0.24);
      if (side === -1) feather.scale.x = -1;
      elbow.add(feather);
    }

    return { shoulder, elbow, side };
  };

  const wingL = buildWing(1);
  const wingR = buildWing(-1);

  // --- Articulated Tail Fan ---
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.14, -0.095);
  bodyPivot.add(tailPivot);

  const tailFeatherGeo = track(new THREE.BoxGeometry(0.046, 0.011, 0.22));
  tailFeatherGeo.translate(0, 0, -0.105);
  const tailFeathers: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(tailFeatherGeo, i % 2 === 0 ? matBack : matBrowRing);
    f.position.set(0, i === 2 ? 0.008 : Math.abs(i - 2) * -0.003, 0);
    f.castShadow = true;
    tailPivot.add(f);
    tailFeathers.push(f);
  }

  // --- Feathered Legs & Talons ---
  const legsGroup = new THREE.Group();
  bodyPivot.add(legsGroup);

  const thighGeo = track(new THREE.ConeGeometry(0.042, 0.11, 8));
  const tarsusGeo = track(new THREE.CylinderGeometry(0.013, 0.012, 0.08, 7));
  const toeGeo = track(new THREE.BoxGeometry(0.013, 0.013, 0.072));
  const clawGeo = track(new THREE.ConeGeometry(0.007, 0.028, 5));

  const buildLeg = (side: 1 | -1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.062, 0.11, 0.012);

    const thigh = new THREE.Mesh(thighGeo, matBelly);
    thigh.position.set(0, -0.015, 0);
    thigh.rotation.x = Math.PI;
    leg.add(thigh);

    const tarsus = new THREE.Mesh(tarsusGeo, matTalon);
    tarsus.position.set(0, -0.068, 0.004);
    leg.add(tarsus);

    for (const toeYaw of [-0.42, 0, 0.42]) {
      const toePivot = new THREE.Group();
      toePivot.position.set(0, -0.103, 0.012);
      toePivot.rotation.y = toeYaw;
      const toe = new THREE.Mesh(toeGeo, matTalon);
      toe.position.set(0, 0, 0.026);
      toePivot.add(toe);
      const claw = new THREE.Mesh(clawGeo, matBeak);
      claw.position.set(0, -0.003, 0.066);
      claw.rotation.x = Math.PI * 0.62;
      toePivot.add(claw);
      leg.add(toePivot);
    }
    const rearToe = new THREE.Mesh(toeGeo, matTalon);
    rearToe.scale.set(0.9, 0.9, 0.72);
    rearToe.position.set(0, -0.103, -0.018);
    leg.add(rearToe);

    legsGroup.add(leg);
    return leg;
  };
  const legL = buildLeg(1);
  const legR = buildLeg(-1);

  // --- Pooled Swirling Black Fog Burst (when the owl vanishes upon being shot) ---
  const smokeGroup = new THREE.Group();
  smokeGroup.name = 'OwlBlackFogBurst';
  scene.add(smokeGroup);

  const smokeTex = track(makeBlackSmokeTexture());
  const wisps: SmokeWisp[] = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const mat = track(
      new THREE.SpriteMaterial({
        map: smokeTex,
        color: i % 3 === 0 ? 0x090b10 : 0x030406,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.userData.noShadow = true;
    smokeGroup.add(sprite);
    wisps.push({
      sprite,
      mat,
      vx: 0,
      vy: 0,
      vz: 0,
      swirlAngle: (i / SMOKE_COUNT) * Math.PI * 2,
      swirlSpeed: 1.6 + (i % 4) * 0.55,
      startScale: 0.4,
      endScale: 2.2,
      peakOpacity: 0.85,
      age: 0,
      life: 2.8,
      active: false,
    });
  }

  let burstActive = false;
  let lastEyeGlow = -1;

  const triggerBlackFogBurst = (x: number, y: number, z: number): void => {
    burstActive = true;
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      const ang = (i / wisps.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const isCore = i < 10;
      const spd = isCore ? 0.35 + Math.random() * 0.65 : 0.9 + Math.random() * 1.9;
      w.sprite.position.set(
        x + (Math.random() - 0.5) * 0.28,
        y + (Math.random() - 0.5) * 0.28,
        z + (Math.random() - 0.5) * 0.28,
      );
      w.vx = Math.cos(ang) * spd;
      w.vy = isCore ? 0.2 + Math.random() * 0.55 : -0.35 + Math.random() * 1.45;
      w.vz = Math.sin(ang) * spd;
      w.swirlAngle = ang;
      w.swirlSpeed = (i % 2 === 0 ? 1 : -1) * (1.2 + Math.random() * 1.8);
      w.startScale = isCore ? 0.55 : 0.32 + Math.random() * 0.24;
      w.endScale = isCore ? 2.4 + Math.random() * 0.9 : 1.7 + Math.random() * 1.1;
      w.peakOpacity = isCore ? 0.94 : 0.68 + Math.random() * 0.2;
      w.age = 0;
      w.life = isCore ? 2.4 + Math.random() * 1.1 : 1.8 + Math.random() * 1.4;
      w.active = true;
      w.sprite.scale.set(w.startScale, w.startScale, 1);
      w.mat.opacity = 0;
      w.sprite.visible = true;
    }
  };

  const resetBurst = (): void => {
    burstActive = false;
    for (let i = 0; i < wisps.length; i++) {
      wisps[i].active = false;
      wisps[i].mat.opacity = 0;
      wisps[i].sprite.visible = false;
    }
  };

  const applyWingPose = (rig: WingRig, spread: number, flapAngle: number, wristFold: number) => {
    const s = rig.side;
    const foldYaw = s * -1.16;
    const openYaw = 0;
    const foldRoll = s * -1.36;
    const openRoll = s * flapAngle;
    const foldPitch = -0.22;
    const openPitch = 0.14;

    rig.shoulder.position.set(
      s * (0.118 + spread * 0.015),
      0.345 + spread * 0.01,
      -0.02 + spread * 0.04,
    );
    rig.shoulder.rotation.set(
      foldPitch + (openPitch - foldPitch) * spread,
      foldYaw + (openYaw - foldYaw) * spread,
      foldRoll + (openRoll - foldRoll) * spread,
    );

    const elbowFoldRoll = s * -0.18;
    const elbowOpenRoll = s * (-wristFold * 0.58 + 0.05);
    const elbowFoldYaw = s * 0.25;
    const elbowOpenYaw = s * (-wristFold * 0.16);
    rig.elbow.rotation.set(
      0,
      elbowFoldYaw + (elbowOpenYaw - elbowFoldYaw) * spread,
      elbowFoldRoll + (elbowOpenRoll - elbowFoldRoll) * spread,
    );
  };

  const update = (state: OwlRenderState, dt: number): void => {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    root.visible = state.visible;
    if (state.visible) {
      root.position.set(state.x, state.y, state.z);
      root.rotation.set(0, state.yaw, 0);

      // Smooth shrink-dissolve into black fog when shot
      const dissolveScale = Math.max(0.01, 1 - state.vanishProgress * state.vanishProgress);
      root.scale.set(dissolveScale, dissolveScale, dissolveScale);

      const breathScaleY = 1 + state.breath * 0.032;
      const breathScaleXZ = 1 + state.breath * 0.018;
      torso.scale.set(0.96 * breathScaleXZ, breathScaleY, 0.88 * breathScaleXZ);

      bodyPivot.position.y = state.legTuck * 0.09 + state.breath * 0.008;
      bodyPivot.rotation.set(state.pitch, 0, state.roll);
      headPivot.rotation.set(state.headPitch, state.headYawOffset, state.headRoll);

      applyWingPose(wingL, state.wingSpread, state.wingFlapAngle, state.wingWristFold);
      applyWingPose(wingR, state.wingSpread, state.wingFlapAngle, state.wingWristFold);

      tailPivot.rotation.x = state.tailPitch;
      const spreadMax = 0.08 + state.tailFan * 0.58;
      for (let i = 0; i < tailFeathers.length; i++) {
        const norm = (i - 2) / 2;
        tailFeathers[i].rotation.y = norm * spreadMax;
      }

      const legPitch = state.legTuck * 1.18;
      legL.rotation.x = legPitch;
      legR.rotation.x = legPitch;
      legL.position.y = 0.11 + state.legTuck * 0.04;
      legR.position.y = 0.11 + state.legTuck * 0.04;

      const lidAngle = -Math.PI * 0.48 + state.blink * (Math.PI * 0.56);
      for (let i = 0; i < eyelidMeshes.length; i++) {
        eyelidMeshes[i].rotation.x = lidAngle;
      }

      if (Math.abs(state.eyeGlow - lastEyeGlow) > 0.01) {
        lastEyeGlow = state.eyeGlow;
        eyeColorTmp.copy(eyeAmber).lerp(eyeHot, state.eyeGlow * 0.55);
        matEye.emissive.copy(eyeColorTmp);
        matEye.emissiveIntensity = 1.25 + state.eyeGlow * 1.45;
      }
    }

    // Update billowing black fog dissolve cloud
    if (burstActive && safeDt > 0) {
      let anyAlive = false;
      const drag = Math.exp(-safeDt * 1.75);
      for (let i = 0; i < wisps.length; i++) {
        const w = wisps[i];
        if (!w.active) continue;
        w.age += safeDt;
        if (w.age >= w.life) {
          w.active = false;
          w.mat.opacity = 0;
          w.sprite.visible = false;
          continue;
        }
        anyAlive = true;
        const t = w.age / w.life;
        w.swirlAngle += w.swirlSpeed * safeDt;
        w.vx = w.vx * drag + Math.cos(w.swirlAngle) * 0.35 * safeDt;
        w.vz = w.vz * drag + Math.sin(w.swirlAngle) * 0.35 * safeDt;
        w.vy = w.vy * drag + 0.12 * safeDt;

        w.sprite.position.x += w.vx * safeDt;
        w.sprite.position.y += w.vy * safeDt;
        w.sprite.position.z += w.vz * safeDt;

        const scale = w.startScale + (w.endScale - w.startScale) * (1 - Math.pow(1 - t, 2.2));
        w.sprite.scale.set(scale, scale, 1);

        const fadeIn = Math.min(1, t / 0.1);
        const fadeOut = Math.pow(1 - t, 1.35);
        w.mat.opacity = w.peakOpacity * fadeIn * fadeOut;
      }
      if (!anyAlive) burstActive = false;
    }
  };

  const setCulled = (culled: boolean): void => {
    root.visible = !culled;
  };

  const dispose = (): void => {
    for (let i = 0; i < disposables.length; i++) {
      disposables[i].dispose();
    }
    root.removeFromParent();
    smokeGroup.removeFromParent();
  };

  return {
    root,
    update,
    triggerBlackFogBurst,
    resetBurst,
    setCulled,
    dispose,
  };
}
