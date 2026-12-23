import * as THREE from 'three';
import type { OwlRenderState } from './owlMesh';

export interface JointOwlModelHandle {
  group: THREE.Group;
  update: (state: OwlRenderState) => void;
  dispose: () => void;
}

/**
 * Pure DataTexture seasoned CrunchOs tortilla chip surface matching chipsBagMesh.ts
 * (golden cheddar-orange gradient, toasted crust edge, and paprika cheese-dust speckles).
 * Zero DOM dependency so headless tests stay safe.
 */
function createCrunchOsChipTexture(dark = false): THREE.DataTexture {
  const w = 64;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  let seed = dark ? 9187 : 4201;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const t = (u + v) * 0.5;
      // Exact CrunchOs gradient palette: #ffd452 -> #f59e1d -> #d96912 (darker toasted variant for contrast)
      let r: number;
      let g: number;
      let b: number;
      if (t < 0.5) {
        const k = t * 2;
        r = 255 * (1 - k) + 245 * k;
        g = 212 * (1 - k) + 158 * k;
        b = 82 * (1 - k) + 29 * k;
      } else {
        const k = (t - 0.5) * 2;
        r = 245 * (1 - k) + 217 * k;
        g = 158 * (1 - k) + 105 * k;
        b = 29 * (1 - k) + 18 * k;
      }
      if (dark) {
        r *= 0.78;
        g *= 0.62;
        b *= 0.45;
      }
      // Subtle toasted crispy edge near borders
      const edge = Math.min(u, 1 - u, v, 1 - v);
      if (edge < 0.1) {
        const e = 0.72 + (edge / 0.1) * 0.28;
        r *= e;
        g *= e * 0.92;
        b *= e * 0.78;
      }
      // Paprika & extra-cheesy seasoning speckles
      const n = rand();
      if (n < 0.11) {
        // Chili paprika fleck
        r = r * 0.58 + 204 * 0.42;
        g = g * 0.42 + 62 * 0.58;
        b = b * 0.42 + 12 * 0.58;
      } else if (n < 0.28) {
        // Bright cheddar dust
        r = Math.min(255, r * 1.08 + 12);
        g = Math.min(255, g * 1.06 + 8);
        b = Math.min(255, b * 0.95);
      } else {
        const grit = (n - 0.64) * 22;
        r += grit;
        g += grit * 0.75;
        b += grit * 0.35;
      }
      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Rounded crispy tortilla chip BufferGeometry matching the CrunchOs bag silhouette,
 * with a gentle organic warp curve so every chip catches light nicely from all angles.
 */
function createChipGeometry(thickness = 0.012, curl = 0.018): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.068);
  shape.quadraticCurveTo(0.016, 0.06, 0.064, -0.044);
  shape.quadraticCurveTo(0.066, -0.056, 0.05, -0.056);
  shape.lineTo(-0.05, -0.056);
  shape.quadraticCurveTo(-0.066, -0.056, -0.064, -0.044);
  shape.quadraticCurveTo(-0.016, 0.06, 0, 0.068);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: thickness * 0.25,
    bevelThickness: thickness * 0.25,
    curveSegments: 8,
  });
  geo.center();

  // Gentle tortilla saddle curve for realistic 3D snack crunch silhouette
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const warp = (x * x * 18 - y * y * 10) * curl;
    pos.setZ(i, z + warp);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Simplified Great Horned Owl silhouette built entirely from crispy CrunchOs nacho chips
 * (layered chip barrel torso, fanned chip wings, chip head + ear tufts, chip beak, tail fan,
 * and stubby chip talons). Shown in place of the regular owl while High Mode is active.
 */
export function createJointOwlModel(): JointOwlModelHandle {
  const group = new THREE.Group();
  group.name = 'CrunchOsWatcherOwl';

  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  const chipTex = createCrunchOsChipTexture(false);
  const darkChipTex = createCrunchOsChipTexture(true);

  const chipMat = new THREE.MeshStandardMaterial({
    map: chipTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const darkChipMat = new THREE.MeshStandardMaterial({
    map: darkChipTex,
    roughness: 0.82,
    metalness: 0.04,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: 0xb8380b,
    roughness: 0.65,
    metalness: 0.06,
  });
  const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffe4e4 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x160a08 });

  const chipGeo = createChipGeometry(0.011, 0.22);
  const flatChipGeo = createChipGeometry(0.007, 0.28);
  const eyeGeo = new THREE.SphereGeometry(0.021, 10, 8);
  const pupilGeo = new THREE.SphereGeometry(0.011, 8, 6);

  const addChip = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.rotation.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // --- Torso: plump stack of overlapping CrunchOs tortilla chips ---
  // Front & back hero belly chips
  addChip(bodyPivot, chipGeo, chipMat, 0, 0.265, 0.056, -0.08, 0, Math.PI, 2.25, 2.55, 2.4);
  addChip(bodyPivot, chipGeo, darkChipMat, 0, 0.265, -0.054, 0.08, Math.PI, Math.PI, 2.25, 2.5, 2.4);
  // Lower chest belly chip overlapping like ruffled feathers
  addChip(bodyPivot, chipGeo, chipMat, 0, 0.205, 0.082, -0.18, 0, Math.PI, 1.72, 1.65, 1.9);
  addChip(bodyPivot, chipGeo, darkChipMat, 0, 0.315, 0.08, 0.08, 0, 0.05, 1.6, 1.2, 1.8);
  // Flank side chips for rounded volume from every angle
  addChip(bodyPivot, chipGeo, darkChipMat, 0.095, 0.265, 0.0, 0, Math.PI * 0.5, Math.PI, 1.95, 2.2, 1.9);
  addChip(bodyPivot, chipGeo, darkChipMat, -0.095, 0.265, 0.0, 0, -Math.PI * 0.5, Math.PI, 1.95, 2.2, 1.9);
  // Top shoulder collar chip cap
  addChip(bodyPivot, chipGeo, chipMat, 0, 0.39, 0.0, Math.PI * 0.48, 0, 0, 1.8, 1.6, 2.0);

  // --- Head: layered CrunchOs head + ear tuft chips + beak chip + goofy eyes ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.452, 0.014);
  bodyPivot.add(headPivot);

  // Face disc chip & back head chip
  addChip(headPivot, chipGeo, chipMat, 0, 0.008, 0.044, -0.06, 0, Math.PI, 1.95, 1.55, 2.2);
  addChip(headPivot, chipGeo, darkChipMat, 0, 0.008, -0.042, 0.06, Math.PI, Math.PI, 1.95, 1.5, 2.2);
  // Top crown chip
  addChip(headPivot, flatChipGeo, darkChipMat, 0, 0.068, 0.0, Math.PI * 0.46, 0, Math.PI, 1.6, 1.35, 1.8);

  // Pointy ear tuft chips (plumicorns) sticking up cleanly
  const tuftPivots: THREE.Group[] = [];
  for (const s of [-1, 1] as const) {
    const tp = new THREE.Group();
    tp.position.set(s * 0.072, 0.074, 0.012);
    addChip(tp, flatChipGeo, darkChipMat, 0, 0.048, 0, -0.15, s * 0.18, s * -0.34, 0.68, 1.15, 1.2);
    headPivot.add(tp);
    tuftPivots.push(tp);
  }

  // Slightly walleyed blazed owl eyes sitting cleanly on the front chip face
  for (const s of [-1, 1] as const) {
    const eye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
    eye.position.set(s * 0.045, 0.018, 0.092);
    eye.scale.set(1, 0.94, 0.62);
    headPivot.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    // Slight comedic divergent offset on left eye (matches the AI!)
    pupil.position.set(s * 0.045 + (s === 1 ? 0.009 : -0.003), 0.018 + (s === 1 ? 0.006 : -0.002), 0.104);
    pupil.scale.set(1, 1, 0.5);
    headPivot.add(pupil);
  }

  // Spicy red-orange chip beak angled down-forward
  addChip(headPivot, chipGeo, beakMat, 0, -0.022, 0.104, 0.42, 0, Math.PI, 0.48, 0.62, 1.25);

  // --- Articulated Wings: overlapping fan of crispy CrunchOs chips ---
  const buildChipWing = (side: 1 | -1): THREE.Group => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.118, 0.358, -0.008);
    bodyPivot.add(shoulder);

    const specs: ReadonlyArray<{
      x: number;
      y: number;
      z: number;
      rz: number;
      ry: number;
      sx: number;
      sy: number;
      dark: boolean;
    }> = [
      { x: side * 0.13, y: 0.012, z: 0.014, rz: side * -Math.PI * 0.48, ry: 0, sx: 1.55, sy: 1.75, dark: false },
      { x: side * 0.23, y: 0.004, z: -0.022, rz: side * -Math.PI * 0.56, ry: side * 0.12, sx: 1.4, sy: 1.85, dark: true },
      { x: side * 0.31, y: -0.004, z: -0.056, rz: side * -Math.PI * 0.64, ry: side * 0.2, sx: 1.18, sy: 1.65, dark: false },
      { x: side * 0.16, y: 0.022, z: 0.026, rz: side * -Math.PI * 0.44, ry: 0, sx: 1.1, sy: 1.15, dark: true },
    ];
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      addChip(
        shoulder,
        flatChipGeo,
        sp.dark ? darkChipMat : chipMat,
        sp.x,
        sp.y,
        sp.z,
        Math.PI * 0.48,
        sp.ry,
        sp.rz,
        sp.sx,
        sp.sy,
        1.1,
      );
    }
    return shoulder;
  };

  const wingL = buildChipWing(1);
  const wingR = buildChipWing(-1);

  // --- Fan Tail: 3 crispy CrunchOs chips splayed behind ---
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.15, -0.078);
  bodyPivot.add(tailPivot);

  addChip(tailPivot, flatChipGeo, chipMat, 0, -0.012, -0.075, -Math.PI * 0.42, 0, Math.PI, 1.2, 1.65, 1.2);
  addChip(tailPivot, flatChipGeo, darkChipMat, 0.048, -0.016, -0.068, -Math.PI * 0.4, -0.34, Math.PI, 1.0, 1.42, 1.15);
  addChip(tailPivot, flatChipGeo, darkChipMat, -0.048, -0.016, -0.068, -Math.PI * 0.4, 0.34, Math.PI, 1.0, 1.42, 1.15);

  // --- Stubby Chip Legs & Talons (planted around y = 0 when perched) ---
  const buildLeg = (side: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.062, 0.106, 0.012);
    addChip(leg, chipGeo, darkChipMat, 0, -0.045, 0, 0, 0, Math.PI, 0.62, 0.85, 1.6);
    // Splayed mini claw chips
    addChip(leg, flatChipGeo, beakMat, -0.016, -0.095, 0.022, Math.PI * 0.48, 0.25, 0, 0.42, 0.56, 1.2);
    addChip(leg, flatChipGeo, beakMat, 0.016, -0.095, 0.022, Math.PI * 0.48, -0.25, 0, 0.42, 0.56, 1.2);
    bodyPivot.add(leg);
    return leg;
  };
  const legL = buildLeg(1);
  const legR = buildLeg(-1);

  const update = (state: OwlRenderState): void => {
    const puffScale = 1 + state.wingPuff * 0.08;
    const breathY = 1 + state.breath * 0.03;
    const breathXZ = (1 + state.breath * 0.02) * puffScale;
    bodyPivot.scale.set(breathXZ, breathY, breathXZ);
    bodyPivot.position.set(0, state.legTuck * 0.08 + state.breath * 0.006 + state.headBobY * 0.4, 0);
    bodyPivot.rotation.set(state.pitch, 0, state.roll);

    headPivot.position.set(state.headBobX, 0.452 + state.headBobY, 0.014);
    headPivot.rotation.set(state.headPitch, state.headYawOffset, state.headRoll);

    const tuftPitch = -0.14 + (1 - state.tuftAlert) * -0.5;
    for (let i = 0; i < tuftPivots.length; i++) {
      tuftPivots[i].rotation.x = tuftPitch;
    }

    const effSpread = Math.min(1, state.wingSpread + state.wingPuff * 0.22);
    const foldRoll = -1.28 + state.wingPuff * 0.38;
    const foldYaw = -0.95 + state.wingPuff * 0.25;
    const openYaw = 0.04;

    wingL.rotation.set(
      state.wingTwist * effSpread,
      foldYaw + (openYaw - foldYaw) * effSpread,
      foldRoll + (state.wingFlapAngle - foldRoll) * effSpread,
    );
    wingR.rotation.set(
      state.wingTwist * effSpread,
      -(foldYaw + (openYaw - foldYaw) * effSpread),
      -(foldRoll + (state.wingFlapAngle - foldRoll) * effSpread),
    );

    tailPivot.rotation.x = state.tailPitch;
    const legPitch = state.legTuck * 1.15;
    legL.rotation.x = legPitch;
    legR.rotation.x = legPitch;
  };

  const dispose = (): void => {
    chipGeo.dispose();
    flatChipGeo.dispose();
    eyeGeo.dispose();
    pupilGeo.dispose();
    chipMat.dispose();
    darkChipMat.dispose();
    beakMat.dispose();
    eyeWhiteMat.dispose();
    pupilMat.dispose();
    chipTex.dispose();
    darkChipTex.dispose();
    group.removeFromParent();
  };

  return { group, update, dispose };
}
