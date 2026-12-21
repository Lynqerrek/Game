import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { resolveEnemyAIConfig } from '../src/engine/ai/config';
import { tryOpenDoorAhead } from '../src/engine/ai/doorHandler';
import { EnemyGazeController, type GazeResult, type GazeUpdateInput } from '../src/engine/ai/gaze';
import { detectPlayer } from '../src/engine/ai/vision';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import type { ColliderBox } from '../src/engine/types';
import { createFullSceneRig } from './helpers/testHarness';

function findNamed(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (!found && o.name === name) found = o;
  });
  return found;
}

function makeGazeInput(overrides: Partial<GazeUpdateInput> = {}): GazeUpdateInput {
  return {
    dt: 1 / 60,
    elapsed: 0,
    state: 'patrol',
    prevState: 'patrol',
    bodyX: 0,
    bodyY: 0,
    bodyZ: 0,
    bodyYaw: 0,
    eyeHeight: 1.48,
    maxEyeYawRad: 0.78,
    isPaused: false,
    isSearchArrived: false,
    visionVisible: false,
    visionDistance: Infinity,
    targetX: 0,
    targetY: 1.4,
    targetZ: 5,
    hasTarget: false,
    hasCornerLookAhead: false,
    cornerX: 0,
    cornerZ: 0,
    sightRangeStand: 12.2,
    leftBlocked: false,
    rightBlocked: false,
    awareness: 0,
    peripheralVisible: false,
    hasLeadTarget: false,
    leadX: 0,
    leadZ: 0,
    ...overrides,
  };
}

function makeGazeOut(): GazeResult {
  return {
    eyeYawOffset: 0,
    eyePitch: 0,
    gazeYaw: 0,
    eyeBlink: 0,
    eyeFocus: 0,
    eyeAwareness: 0,
    eyeSpotShock: 0,
    eyeTired: 0,
  };
}

function withMockedRandom(value: number | (() => number), fn: () => void): void {
  const orig = Math.random;
  Math.random = typeof value === 'function' ? value : () => value;
  try {
    fn();
  } finally {
    Math.random = orig;
  }
}

describe('Hardcore Eye System & Dynamic FOV Suite', () => {
  it('wraps eyelids snugly around the whole eye with crease seam, wet sclera catchlight, round pupil, and clean dispose', () => {
    const scene = new THREE.Scene();
    const handle = buildEnemyMesh(scene, { fovHalfAngleRad: 1.08, sightRange: 12.2 });
    try {
      const eyesGroup = findNamed(handle.root, 'EnemyEyes') as THREE.Group;
      const eyeMount0 = eyesGroup.children[0] as THREE.Group;
      const socketRim = eyeMount0.children[0] as THREE.Mesh;
      const socketVoid = eyeMount0.children[1] as THREE.Mesh;
      const pivot0 = eyeMount0.children[2] as THREE.Group;
      const eyelidFrame = eyeMount0.children[3] as THREE.Group;
      const upperLidPivot = eyelidFrame.children[0] as THREE.Group;
      const lowerLidPivot = eyelidFrame.children[1] as THREE.Group;
      const upperLidMesh = upperLidPivot.children[0] as THREE.Mesh;
      const lidSeamMesh = upperLidPivot.children[1] as THREE.Mesh;
      const lowerLidMesh = lowerLidPivot.children[0] as THREE.Mesh;
      const pupilGroup = pivot0.children[0] as THREE.Group;

      const rimRadius = (socketRim.geometry as THREE.SphereGeometry).parameters.radius;
      const upperRadius = (upperLidMesh.geometry as THREE.SphereGeometry).parameters.radius;
      const lowerRadius = (lowerLidMesh.geometry as THREE.SphereGeometry).parameters.radius;
      assert.ok(upperRadius > rimRadius && upperRadius - rimRadius <= 0.003, 'Upper lid must wrap tightly around socket rim');
      assert.ok(lowerRadius > rimRadius && lowerRadius - rimRadius <= 0.003, 'Lower lid must wrap tightly around socket rim');
      assert.ok(
        eyelidFrame.scale.x > socketRim.scale.x && eyelidFrame.scale.y > socketRim.scale.y,
        'Eyelid frame must sit slightly outside socket rim',
      );
      assert.ok(lidSeamMesh && lidSeamMesh.geometry instanceof THREE.TorusGeometry, 'Eyelid crease seam torus must exist');

      // Wet sclera catchlight sits on socketVoid (independent of rotating pupil pivot)
      assert.ok(socketVoid.children.length >= 1, 'Wet sclera catchlight must be attached to socketVoid');
      assert.ok(Math.abs(pupilGroup.position.z - 0.0405) < 0.002, 'Pupil layers should stay flattened near eyeball surface');

      // Threshold check for hiding pupil under shut eyelids
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0.75, 0);
      assert.equal(pivot0.visible, true, 'Pupil stays visible before lid fully seals');
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0.85, 0);
      assert.equal(pivot0.visible, false, 'Pupil hides behind closed lid at blink >= 0.82');
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0.95, 0);
      assert.ok(upperLidPivot.rotation.x > 0.05, 'Upper lid rotates down past midline at peak blink');
      assert.ok(lowerLidPivot.rotation.x < -0.02, 'Lower lid rotates up past midline at peak blink');
      assert.ok(Math.abs(pupilGroup.scale.x - pupilGroup.scale.y) < 1e-6, 'Pupil stays strictly circular');

      assert.ok(scene.children.includes(handle.root));
    } finally {
      handle.dispose();
    }
    assert.ok(!scene.children.includes(handle.root), 'dispose() must remove enemy root from scene');
  });

  it('cross-fades iris color smoothly white -> warm amber -> deep red while preserving instant snap on zero-awareness mood switches', () => {
    const scene = new THREE.Scene();
    const handle = buildEnemyMesh(scene);
    try {
      const eyesGroup = findNamed(handle.root, 'EnemyEyes') as THREE.Group;
      const orb = ((eyesGroup.children[0].children[2] as THREE.Group).children[0] as THREE.Group)
        .children[1] as THREE.Mesh;
      const orbMat = orb.material as THREE.MeshBasicMaterial;
      const fovMat = (findNamed(handle.root, 'EnemyFovCone') as THREE.Mesh).material as THREE.ShaderMaterial;

      // Resting patrol: pure white
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0, 0);
      assert.equal(orbMat.color.getHex(), 0xffffff);
      const patrolFovR = fovMat.uniforms.uColor.value.r as number;
      const patrolFovB = fovMat.uniforms.uColor.value.b as number;

      // Suspicious patrol: smooth warm amber intermediate tint + warming FOV tint
      for (let i = 0; i < 30; i++) {
        handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0.3, 0.65);
      }
      assert.ok(
        orbMat.color.r > orbMat.color.g && orbMat.color.g > orbMat.color.b && orbMat.color.b < 0.7,
        `Expected warm amber iris during suspicion, got (${orbMat.color.r.toFixed(2)}, ${orbMat.color.g.toFixed(2)}, ${orbMat.color.b.toFixed(2)})`,
      );
      const suspFovR = fovMat.uniforms.uColor.value.r as number;
      const suspFovB = fovMat.uniforms.uColor.value.b as number;
      assert.ok(suspFovB < patrolFovB || suspFovR !== patrolFovR, 'FOV cone tint should shift toward amber during suspicion');

      // Entering chase with spotShock > 0 cross-fades gradually instead of snapping in 1 frame
      handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.6, 1.0, 1.0);
      const after1FrameG = orbMat.color.g;
      assert.ok(after1FrameG > 0.25, `Expected gradual cross-fade on frame 1 of chase shock, got g=${after1FrameG.toFixed(3)}`);
      for (let i = 0; i < 35; i++) {
        handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.8, 1.0, Math.max(0, 1 - i * 0.05));
      }
      assert.ok(
        orbMat.color.r > 0.72 && orbMat.color.g < 0.08 && orbMat.color.b < 0.08,
        `Should converge to deep red (linear ~0.79, 0.01, 0.01) during chase, got (${orbMat.color.r.toFixed(3)}, ${orbMat.color.g.toFixed(3)}, ${orbMat.color.b.toFixed(3)})`,
      );

      // Direct mood flip with zero awareness & zero shock snaps cleanly
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0, 0, 0);
      assert.equal(orbMat.color.getHex(), 0xffffff);
      handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0, 0, 0);
      assert.equal(orbMat.color.getHex(), 0xe61919);
    } finally {
      handle.dispose();
    }
  });

  it('drives asymmetric brow/squint, spot-shock wide eyes, fatigue droop, micro-tremor, pinpoint attack contraction, halo pulse, and two-eye vergence', () => {
    const scene = new THREE.Scene();
    const handle = buildEnemyMesh(scene);
    try {
      const eyesGroup = findNamed(handle.root, 'EnemyEyes') as THREE.Group;
      const eye0 = eyesGroup.children[0] as THREE.Group;
      const eye1 = eyesGroup.children[1] as THREE.Group;
      const pivot0 = eye0.children[2] as THREE.Group;
      const pivot1 = eye1.children[2] as THREE.Group;
      const pupil0 = pivot0.children[0] as THREE.Group;
      const haloMat = (pupil0.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const upper0 = (eye0.children[3] as THREE.Group).children[0] as THREE.Group;
      const lower0 = (eye0.children[3] as THREE.Group).children[1] as THREE.Group;
      const upper1 = (eye1.children[3] as THREE.Group).children[0] as THREE.Group;

      // Asymmetric brow/squint when suspicious in patrol
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0.2, 0.7, 0, 0, 0, false);
      assert.ok(Math.abs(upper0.rotation.x - upper1.rotation.x) > 0.02, 'Suspicious upper lids should tilt asymmetrically');
      assert.ok(upper0.rotation.z * upper1.rotation.z < 0, 'Suspicious brow roll should oppose left vs right');

      // Symmetry restored in chase
      handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.5, 1.0, 0, 0, 0, false);
      assert.equal(upper0.rotation.z, 0);
      assert.equal(upper1.rotation.z, 0);

      // Resting vs spot-shock wide eyes vs fatigue droop
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0, 0, 0, 0, 0, false);
      const restUpper = upper0.rotation.x;
      const restLower = lower0.rotation.x;

      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0, 0, 1.0, 0, 0, false);
      assert.ok(upper0.rotation.x < restUpper - 0.1, 'Spot shock must open upper eyelid wider');
      assert.ok(lower0.rotation.x > restLower + 0.08, 'Spot shock must open lower eyelid wider');

      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0, 0, 0, 0, 1.0, false);
      assert.ok(upper0.rotation.x > restUpper + 0.15, 'Fatigue must droop upper eyelid downward');
      assert.ok(lower0.rotation.x < restLower - 0.05, 'Fatigue must soften lower eyelid slightly');

      // Micro-tremor: calm patrol has zero offset, search oscillates
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0, 0, 0, 0, 0, false);
      assert.equal(pupil0.position.x, 0);
      assert.equal(pupil0.position.y, 0);
      let sawTremor = false;
      for (let i = 0; i < 6; i++) {
        handle.setPose(0, 0, 0, 0, 'search', 0, 0, 0, 0.5, 0.3, 0, 0, 0, false);
        if (Math.abs(pupil0.position.x) > 1e-4 || Math.abs(pupil0.position.y) > 1e-4) {
          sawTremor = true;
        }
      }
      assert.equal(sawTremor, true, 'Search mode should show subtle pupil micro-tremor');

      // Pinpoint attack contraction & halo pulse flare
      handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.6, 1, 0, 0.5, 0, false);
      const normalChaseScale = pupil0.scale.x;
      let minHalo = Infinity;
      let maxHalo = -Infinity;
      for (let i = 0; i < 12; i++) {
        handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.6, 1, 0, 0.5, 0, true);
        minHalo = Math.min(minHalo, haloMat.opacity);
        maxHalo = Math.max(maxHalo, haloMat.opacity);
      }
      assert.ok(pupil0.scale.x < normalChaseScale - 0.1, 'canAttack must tighten pupil toward a pinpoint');
      assert.equal(pupil0.scale.x, pupil0.scale.y, 'Pinpoint pupil stays round');
      assert.ok(maxHalo > minHalo + 0.01, 'canAttack must pulse the pupil halo opacity');

      // Two-eye inward vergence at close range
      handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.6, 1, 0, 0, 0, false);
      const baseLeftYaw = pivot0.rotation.y;
      const baseRightYaw = pivot1.rotation.y;
      handle.setPose(0, 0, 0, 0, 'chase', 0, 0, 0, 0.6, 1, 0, 1.0, 0, false);
      assert.ok(pivot0.rotation.y > baseLeftYaw + 0.05, 'Left eye must turn inward (+Y) under vergence');
      assert.ok(pivot1.rotation.y < baseRightYaw - 0.05, 'Right eye must turn inward (-Y) under vergence');
    } finally {
      handle.dispose();
    }
  });

  it('enforces post-blink refocus delay in both gaze controller and live AI without blinding active chases', () => {
    // 1. Unit test on EnemyGazeController (deterministic random avoids 18% patrol double-blink)
    const gaze = new EnemyGazeController();
    gaze.reset();
    const out = makeGazeOut();
    gaze.triggerBlink();
    assert.equal(gaze.isRefocusingAfterBlink(), false);

    let enteredRefocus = false;
    let refocusFrames = 0;
    let peakBlink = 0;
    withMockedRandom(0.5, () => {
      for (let i = 0; i < 40; i++) {
        gaze.update(makeGazeInput({ elapsed: i / 60 }), out);
        peakBlink = Math.max(peakBlink, out.eyeBlink);
        if (gaze.isRefocusingAfterBlink()) {
          enteredRefocus = true;
          refocusFrames++;
        }
      }
    });
    assert.equal(peakBlink, 1, 'Blink should reach full closure');
    assert.equal(enteredRefocus, true, 'Must enter brief post-blink refocus delay right after reopening');
    assert.ok(refocusFrames >= 5 && refocusFrames <= 10, `Expected ~0.11s refocus window (6-7 frames), got ${refocusFrames}`);
    assert.equal(gaze.isRefocusingAfterBlink(), false, 'Refocus window must clear cleanly');

    // 2. Live AI: blink & post-blink refocus delay miss new acquisition, then spot once clear
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    const internalGaze = (ai as unknown as { gaze: EnemyGazeController }).gaze;
    const player = { posX: 0, feetY: 0, posZ: 4.0, isCrouched: false, isHidden: false };

    const hidden = { posX: -20, feetY: 0, posZ: -20, isCrouched: true, isHidden: true };
    internalGaze.triggerBlink();
    // Advance while hidden until blink seals shut (> 0.8), then step player into view
    while (internalGaze.getEyeBlink() <= 0.8) {
      ai.update(1 / 60, hidden);
    }
    let sawRefocusBlocked = false;
    let becameChase = false;
    for (let i = 0; i < 30; i++) {
      const s = ai.update(1 / 60, player);
      if (internalGaze.isRefocusingAfterBlink()) {
        assert.equal(s.state, 'patrol', 'Post-blink refocus must briefly prevent instant lock-on');
        sawRefocusBlocked = true;
      }
      if (s.state === 'chase') {
        becameChase = true;
        break;
      }
    }
    assert.equal(sawRefocusBlocked, true, 'Should observe live post-blink refocus blocking frame');
    assert.equal(becameChase, true, 'AI must detect player right after refocus clears');

    // 3. During active chase, triggering blink never drops chase
    internalGaze.triggerBlink();
    for (let i = 0; i < 20; i++) {
      const s = ai.update(1 / 60, player);
      assert.equal(s.state, 'chase', 'Active chase must never be blinded by blink');
    }
  });

  it('scales partial exposure accurately and slows suspicion buildup behind partial cover', () => {
    const cfg = resolveEnemyAIConfig();
    const out = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity, exposureFraction: 0 };
    const buf: ColliderBox[] = [];

    // Standing in the open -> full exposure (1.0)
    const standPlayer = { posX: 0, feetY: 0, posZ: 8.5, isCrouched: false, isHidden: false };
    detectPlayer(0, 0, 0, 0, standPlayer, [], buf, cfg, out, 0, 0);
    assert.equal(out.visible, true);
    assert.equal(out.exposureFraction, 1);

    // Partial side wall blocking center/left rays but exposing right shoulder
    const halfCover: ColliderBox[] = [
      { minX: -1.5, maxX: 0.04, minY: 0, maxY: 2.2, minZ: 4.0, maxZ: 4.2 },
    ];
    detectPlayer(0, 0, 0, 0, standPlayer, halfCover, buf, cfg, out, 0, 0);
    assert.equal(out.visible, true);
    assert.ok(
      (out.exposureFraction ?? 0) > 0 && (out.exposureFraction ?? 1) < 1,
      `Expected partial standing exposure (0 < f < 1), got ${out.exposureFraction}`,
    );

    // Low cover placed right in front of crouched player blocking torso ray (y~0.49m) while clearing eye ray (y~0.66m) -> 0.5
    const lowBlock: ColliderBox[] = [
      { minX: -1, maxX: 1, minY: 0, maxY: 0.56, minZ: 5.6, maxZ: 5.8 },
    ];
    const crouchPlayer = { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: false };
    detectPlayer(0, 0, 0, 0, crouchPlayer, [], buf, cfg, out, 0, 0);
    assert.equal(out.exposureFraction, 1);
    detectPlayer(0, 0, 0, 0, crouchPlayer, lowBlock, buf, cfg, out, 0, 0);
    assert.equal(out.visible, true);
    assert.equal(out.exposureFraction, 0.5);

    // Live AI suspicion buildup comparison at peripheral edge: partial cover < open
    const makeAI = (colliders: ColliderBox[]) =>
      new SimpleEnemyAI(colliders, {
        enabled: true,
        waypoints: [
          { x: 0, z: 0, pause: 30 },
          { x: 0, z: 0, pause: 30 },
        ],
      });
    const openAI = makeAI([]);
    // Place player at peripheral edge (~0.95 rad off forward) so buildup is gradual
    const edgePlayer = { posX: 7.2, feetY: 0, posZ: 5.2, isCrouched: false, isHidden: false };
    const coverEdge: ColliderBox[] = [
      { minX: 3.1, maxX: 3.60, minY: 0, maxY: 2.2, minZ: 2.55, maxZ: 2.75 },
    ];
    const coverAI = makeAI(coverEdge);
    const resCheck = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity, exposureFraction: 0 };
    detectPlayer(0, 0, 0, Math.atan2(0, 1), edgePlayer, coverEdge, buf, cfg, resCheck, 0, 0);
    assert.ok(resCheck.visible && (resCheck.exposureFraction ?? 1) < 1, 'Setup must expose partial shoulder/head');

    let openAware = 0;
    let coverAware = 0;
    for (let i = 0; i < 8; i++) {
      openAware = openAI.update(1 / 60, edgePlayer).eyeAwareness ?? 0;
      coverAware = coverAI.update(1 / 60, edgePlayer).eyeAwareness ?? 0;
    }
    assert.ok(
      coverAware > 0 && openAware > coverAware,
      `Partial exposure must build awareness slower than full exposure (open=${openAware.toFixed(3)}, cover=${coverAware.toFixed(3)})`,
    );
  });

  it('contrasts dead-still crouching against moving players and accelerates detection on eye contact within 10m', () => {
    const createFixedAI = () =>
      new SimpleEnemyAI([], {
        enabled: true,
        waypoints: [
          { x: 0, z: 0, pause: 30 },
          { x: 0, z: 0, pause: 30 },
        ],
      });

    // Motion-vs-stillness contrast (crouched dead-still vs crouched moving at peripheral edge)
    const stillAI = createFixedAI();
    const moveAI = createFixedAI();
    const baseZ = 3.8;
    const baseX = 4.6; // ~0.88 rad off +Z, dist ~5.96m (outside crouched fovea instant lock)
    let stillAware = 0;
    let moveAware = 0;
    for (let i = 0; i < 12; i++) {
      stillAware = stillAI.update(1 / 60, { posX: baseX, feetY: 0, posZ: baseZ, isCrouched: true, isHidden: false }).eyeAwareness ?? 0;
      // Strafe laterally gently inside peripheral edge
      const mx = baseX + Math.sin(i * 0.25) * 0.08;
      const mz = baseZ + i * 0.03;
      moveAware = moveAI.update(1 / 60, { posX: mx, feetY: 0, posZ: mz, isCrouched: true, isHidden: false }).eyeAwareness ?? 0;
    }
    assert.ok(
      moveAware > stillAware,
      `Moving crouch should build awareness faster than dead-still crouch (move=${moveAware.toFixed(3)}, still=${stillAware.toFixed(3)})`,
    );

    // Eye-contact reaction (looking directly back at AI vs looking away)
    const lookAwayAI = createFixedAI();
    const stareBackAI = createFixedAI();
    const px = 6.2;
    const pz = 4.5;
    const toEnemyYaw = Math.atan2(-px, -pz);
    let awayAware = 0;
    let stareAware = 0;
    for (let i = 0; i < 10; i++) {
      awayAware =
        lookAwayAI.update(1 / 60, {
          posX: px,
          feetY: 0,
          posZ: pz,
          isCrouched: false,
          isHidden: false,
          lookYaw: toEnemyYaw + Math.PI,
        }).eyeAwareness ?? 0;
      stareAware =
        stareBackAI.update(1 / 60, {
          posX: px,
          feetY: 0,
          posZ: pz,
          isCrouched: false,
          isHidden: false,
          lookYaw: toEnemyYaw,
        }).eyeAwareness ?? 0;
    }
    assert.ok(
      stareAware > awayAware * 1.25,
      `Direct eye contact should accelerate suspicion (stare=${stareAware.toFixed(3)}, away=${awayAware.toFixed(3)})`,
    );

    // Beyond 16m, eye-contact boost must NOT apply
    const farAwayAI = createFixedAI();
    const farStareAI = createFixedAI();
    const fpx = 13.4;
    const fpz = 10.6; // dist ~17.1m > 16m
    const farToEnemy = Math.atan2(-fpx, -fpz);
    let farAway = 0;
    let farStare = 0;
    for (let i = 0; i < 8; i++) {
      farAway =
        farAwayAI.update(1 / 60, {
          posX: fpx,
          feetY: 0,
          posZ: fpz,
          isCrouched: false,
          isHidden: false,
          lookYaw: farToEnemy + Math.PI,
        }).eyeAwareness ?? 0;
      farStare =
        farStareAI.update(1 / 60, {
          posX: fpx,
          feetY: 0,
          posZ: fpz,
          isCrouched: false,
          isHidden: false,
          lookYaw: farToEnemy,
        }).eyeAwareness ?? 0;
    }
    assert.ok(
      Math.abs(farStare - farAway) < 1e-6,
      `Eye-contact boost must stop past 10m (stare=${farStare.toFixed(4)}, away=${farAway.toFixed(4)})`,
    );
  });

  it('pauses briefly to lock eyes onto a spotted player before chasing (shorter pause at close range)', () => {
    const createAI = () =>
      new SimpleEnemyAI([], {
        enabled: true,
        waypoints: [
          { x: 0, z: 0, pause: 30 },
          { x: 0, z: 0, pause: 30 },
        ],
      });

    // Mid-range spot (3.5m): ~0.42s stare pause holding x/z frozen while turning toward target
    const midAI = createAI();
    const midPlayer = { posX: 0.9, feetY: 0, posZ: 3.4, isCrouched: false, isHidden: false };
    const first = midAI.update(1 / 60, midPlayer);
    assert.equal(first.state, 'chase');
    assert.equal(first.isSpotStaring, true);
    const startYaw = first.yaw;

    let movedAtFrame = -1;
    let yawChangedWhileFrozen = false;
    for (let i = 1; i <= 45; i++) {
      const s = midAI.update(1 / 60, midPlayer);
      const disp = Math.hypot(s.x, s.z);
      if (disp > 0.01 && movedAtFrame === -1) {
        movedAtFrame = i;
      }
      if (disp < 0.001 && Math.abs(s.yaw - startYaw) > 0.02) {
        yawChangedWhileFrozen = true;
      }
    }
    assert.equal(yawChangedWhileFrozen, true, 'AI must turn eyes/body toward player while feet are frozen during stare');
    assert.ok(movedAtFrame >= 22 && movedAtFrame <= 30, `Expected ~0.42s stare pause (~25 frames), moved at frame ${movedAtFrame}`);

    // Close-range spot (1.1m <= 1.3m): shorter ~0.16s stare pause
    const closeAI = createAI();
    const closePlayer = { posX: 0, feetY: 0, posZ: 1.1, isCrouched: false, isHidden: false };
    let closeMovedAt = -1;
    for (let i = 0; i <= 25; i++) {
      const s = closeAI.update(1 / 60, closePlayer);
      if (Math.hypot(s.x, s.z) > 0.01 && closeMovedAt === -1) {
        closeMovedAt = i;
      }
    }
    assert.ok(closeMovedAt > 0 && closeMovedAt < movedAtFrame - 10, `Close-range stare pause (${closeMovedAt}) must be strictly shorter than mid-range (${movedAtFrame})`);
  });

  it('predicts exit direction after losing sight behind a wall and peeks sightline-aware through doors', () => {
    // 1. Last-movement lead prediction on EnemyGazeController
    const gaze = new EnemyGazeController();
    gaze.reset();
    const out = makeGazeOut();
    gaze.update(
      makeGazeInput({
        state: 'chase',
        prevState: 'chase',
        visionVisible: true,
        hasTarget: true,
        targetX: 0,
        targetZ: 5,
      }),
      out,
    );
    // Player slips behind wall moving right (+X)
    for (let i = 0; i < 18; i++) {
      gaze.update(
        makeGazeInput({
          state: 'chase',
          prevState: 'chase',
          visionVisible: false,
          hasTarget: true,
          targetX: 0,
          targetZ: 5,
          hasLeadTarget: true,
          leadX: 2.2,
          leadZ: 5,
        }),
        out,
      );
    }
    assert.ok(out.eyeYawOffset > 0.15, `Eyes should track past cover toward exit lead (+X), got yawOffset=${out.eyeYawOffset.toFixed(3)}`);

    // 2. Live AI lead prediction when player sprints right behind a wall
    const wall: ColliderBox[] = [{ minX: 0.4, maxX: 4.5, minY: 0, maxY: 2.5, minZ: 4.0, maxZ: 4.3 }];
    const leadAI = new SimpleEnemyAI(wall, {
      enabled: true,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    // Establish visible chase and run continuously rightward behind the wall (~3.6 m/s)
    let px = 0.0;
    for (let i = 0; i < 6; i++) {
      leadAI.update(1 / 60, { posX: px, feetY: 0, posZ: 5.0, isCrouched: false, isHidden: false });
      px += 0.06;
    }
    let maxLeadYaw = -Infinity;
    for (let i = 0; i < 20; i++) {
      const s = leadAI.update(1 / 60, { posX: px, feetY: 0, posZ: 5.0, isCrouched: false, isHidden: false });
      px += 0.06;
      maxLeadYaw = Math.max(maxLeadYaw, s.gazeYaw);
    }
    assert.ok(maxLeadYaw > 0.12, `Live AI should lead gaze right past the cover edge, got maxLeadYaw=${maxLeadYaw.toFixed(3)}`);

    // 3. Sightline-aware door peeking shifts away from door hinge toward room interior
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      const peek = { x: 0, z: 0 };
      const approachX = door.centerX + door.fwdX * 1.1;
      const approachZ = door.centerZ + door.fwdZ * 1.1;
      const opened = tryOpenDoorAhead(
        approachX,
        approachZ,
        Math.atan2(-door.fwdX, -door.fwdZ),
        [door],
        2.0,
        peek,
      );
      assert.equal(opened, true);
      // Peek point must be on the far side of the door from approach
      const peekSide = (peek.x - door.centerX) * door.fwdX + (peek.z - door.centerZ) * door.fwdZ;
      assert.ok(peekSide < -1.5, `Peek point must aim ~2.1m into the room beyond door, got side=${peekSide.toFixed(2)}`);
      // Peek point must be offset AWAY from the hinge (doorPivot.position)
      const hingeVecX = door.centerX - door.doorPivot.position.x;
      const hingeVecZ = door.centerZ - door.doorPivot.position.z;
      const lateralDot = (peek.x - door.centerX) * hingeVecX + (peek.z - door.centerZ) * hingeVecZ;
      assert.ok(lateralDot > 0.05, `Peek point must shift away from swinging hinge side, got dot=${lateralDot.toFixed(3)}`);
    } finally {
      rig.dispose();
    }
  });

  it('tilts eyes downward on item-drop noises and honors sector memory, stare lock, double-blinks, saccade blinks, and spot shock', () => {
    // 1. Look-at-item glance downward in live AI
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    assert.equal(
      ai.alertToNoise(0, 3.0, { y: 0, loudness: 1.0, radius: 20, kind: 'item_drop' }),
      true,
    );
    let maxPitch = 0;
    for (let i = 0; i < 18; i++) {
      maxPitch = Math.max(maxPitch, ai.update(1 / 60, { posX: -20, feetY: 0, posZ: -20, isCrouched: true, isHidden: true }).eyePitch);
    }
    assert.ok(maxPitch > 0.25, `Item drop glance must tilt eyes downward toward the floor item, got maxPitch=${maxPitch.toFixed(3)}`);

    // 2. Unit tests on EnemyGazeController internals via public API
    const gaze = new EnemyGazeController();
    const out = makeGazeOut();

    // triggerItemGlance pitches down for floor items and up for overhead items
    gaze.reset();
    gaze.triggerItemGlance(0, 0.1, 3.0, 0, 0, 0, 1.48, 0.5);
    for (let i = 0; i < 12; i++) gaze.update(makeGazeInput(), out);
    assert.ok(out.eyePitch > 0.2, 'Floor item glance should pitch downward (+X)');

    gaze.reset();
    gaze.triggerItemGlance(0, 3.4, 3.0, 0, 0, 0, 1.48, 0.5);
    for (let i = 0; i < 12; i++) gaze.update(makeGazeInput(), out);
    assert.ok(out.eyePitch < -0.2, 'Overhead item glance should pitch upward (-X)');

    // 5-sector attention memory prefers stale opposite side
    gaze.reset();
    withMockedRandom(0.5, () => {
      // Stare right (+yaw) while walking corner look-ahead for 3 seconds so right sectors become fresh (age=0) while left ages
      for (let i = 0; i < 180; i++) {
        gaze.update(makeGazeInput({ isPaused: false, hasCornerLookAhead: true, cornerX: 5, cornerZ: 2 }), out);
      }
      // Enter search arrived -> first scan should swing over to the stale LEFT side (negative yaw)
      gaze.update(makeGazeInput({ state: 'search', prevState: 'patrol', isSearchArrived: true }), out);
      let minYaw = Infinity;
      for (let i = 0; i < 35; i++) {
        gaze.update(makeGazeInput({ state: 'search', prevState: 'search', isSearchArrived: true }), out);
        minYaw = Math.min(minYaw, out.eyeYawOffset);
      }
      assert.ok(minYaw < -0.2, `Sector memory should steer scan toward stale left side first, got minYaw=${minYaw.toFixed(3)}`);
    });

    // Unblinking predatory stare lock when visionVisible or awareness >= 0.45
    gaze.reset();
    withMockedRandom(0.99, () => {
      let blinked = false;
      for (let i = 0; i < 600; i++) {
        gaze.update(makeGazeInput({ awareness: 0.55 }), out);
        if (out.eyeBlink > 0) blinked = true;
      }
      assert.equal(blinked, false, 'High awareness (>= 0.45) must suppress random blinks');
    });

    // Double-blink fires on patrol when random < 0.18
    gaze.reset();
    withMockedRandom(0.05, () => {
      gaze.triggerBlink();
      let blinkEpisodes = 0;
      let wasClosed = false;
      for (let i = 0; i < 40; i++) {
        gaze.update(makeGazeInput({ state: 'patrol', prevState: 'patrol' }), out);
        const closed = out.eyeBlink > 0.5;
        if (closed && !wasClosed) blinkEpisodes++;
        wasClosed = closed;
      }
      assert.ok(blinkEpisodes >= 2, `Expected natural double-blink on patrol (2 episodes), got ${blinkEpisodes}`);
    });

    // Spot shock cancels active blink, clears tiredness, and decays smoothly
    gaze.reset();
    gaze.triggerLookBackAt(-4, -4, 0, 0);
    assert.ok(gaze.getTiredness() > 0.5, 'Look-back should elevate tiredness');
    gaze.triggerBlink();
    gaze.update(makeGazeInput(), out);
    assert.ok(out.eyeBlink > 0);
    gaze.triggerSpotShock();
    assert.equal(gaze.getSpotShock(), 1);
    assert.equal(gaze.getTiredness(), 0);
    assert.equal(gaze.getEyeBlink(), 0, 'Spot shock must snap eyes wide open');
    gaze.update(makeGazeInput(), out);
    assert.ok(gaze.getSpotShock() < 1 && gaze.getSpotShock() > 0.85);
  });

  it('keeps the 128-segment ray-clipped FOV cone glued to walls every frame with zero stale lag and pitch scale.z compensation', () => {
    const scene = new THREE.Scene();
    const sightRange = 12.2;
    const halfAngle = 1.08;
    const mesh = buildEnemyMesh(scene, { fovHalfAngleRad: halfAngle, sightRange });
    try {
      const fovCone = findNamed(mesh.root, 'EnemyFovCone') as THREE.Mesh;
      const posAttr = fovCone.geometry.getAttribute('position') as THREE.BufferAttribute;
      const hitAttr = fovCone.geometry.getAttribute('aHit') as THREE.BufferAttribute;
      assert.equal(posAttr.count, 9 * 129, 'FOV mesh must use 128 segments (129 radial columns x 9 rings)');
      assert.ok(hitAttr && hitAttr.count === 9 * 129, 'FOV mesh must expose per-vertex aHit attribute');

      // 1. Static wall clipping + aHit masking (outer arc suppressed on wall hits, kept on open rays)
      const rays = new Float32Array(129).fill(sightRange);
      rays[64] = 4.0;
      mesh.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0);
      mesh.setFovRays(rays);
      assert.equal(hitAttr.getX(8 * 129 + 64), 1, 'Clipped center ray must mark aHit=1');
      assert.equal(hitAttr.getX(8 * 129 + 0), 0, 'Open edge ray must mark aHit=0');
      assert.ok(Math.abs(posAttr.getZ(8 * 129 + 64) - 4.0) < 1e-4, 'Center outer vertex must clip to 4.0m');

      // 2. Vertical pitch scale.z compensation keeps wall-clipped hits glued to exact world plane
      for (const pitch of [0.32, -0.32]) {
        mesh.setPose(0, 0, 0, 0, 'patrol', 0, pitch, 0, 0);
        mesh.setFovRays(rays);
        mesh.root.updateMatrixWorld(true);
        const worldHit = new THREE.Vector3(
          posAttr.getX(8 * 129 + 64),
          posAttr.getY(8 * 129 + 64),
          posAttr.getZ(8 * 129 + 64),
        );
        fovCone.localToWorld(worldHit);
        assert.ok(
          Math.abs(worldHit.z - 4.0) < 0.01,
          `Clipped wall hit must stay glued at world z=4.0m under pitch=${pitch}, got ${worldHit.z.toFixed(4)}`,
        );
      }

      // 3. Per-frame sync test with real SimpleEnemyAI walking & turning near a solid wall (zero stale-frame lag)
      const wallZ = 4.0;
      const wall: ColliderBox[] = [{ minX: -12, maxX: 12, minY: 0, maxY: 3.0, minZ: wallZ, maxZ: wallZ + 0.3 }];
      const ai = new SimpleEnemyAI(wall, {
        enabled: true,
        mesh,
        waypoints: [
          { x: -2.0, z: 1.5, pause: 0.2 },
          { x: 2.0, z: 1.5, pause: 0.2 },
        ],
      });

      const v = new THREE.Vector3();
      let checkedHits = 0;
      for (let frame = 0; frame < 60; frame++) {
        // Sweep enemy facing & trigger peripheral sight so yaw + eyeYawOffset move dynamically
        const pX = Math.sin(frame * 0.1) * 3.0;
        ai.update(1 / 60, { posX: pX, feetY: 0, posZ: 2.8, isCrouched: false, isHidden: false });
        mesh.root.updateMatrixWorld(true);
        for (let si = 0; si < 129; si++) {
          const vIdx = 8 * 129 + si;
          if (hitAttr.getX(vIdx) > 0.5) {
            v.set(posAttr.getX(vIdx), posAttr.getY(vIdx), posAttr.getZ(vIdx));
            fovCone.localToWorld(v);
            assert.ok(
              Math.abs(v.z - wallZ) < 0.03,
              `Frame ${frame} ray ${si} drifted off wall plane z=${wallZ}: worldZ=${v.z.toFixed(4)}`,
            );
            checkedHits++;
          }
        }
      }
      assert.ok(checkedHits > 100, `Expected many wall-clipped ray checks, got ${checkedHits}`);

      // 4. NaN / Infinity / out-of-range resilience
      const badRays = new Float32Array(129);
      badRays[0] = Number.NaN;
      badRays[1] = Number.POSITIVE_INFINITY;
      badRays[2] = Number.NEGATIVE_INFINITY;
      badRays[3] = -99;
      badRays[4] = 9999;
      mesh.setFovRays(badRays);
      for (let i = 0; i < posAttr.count; i++) {
        assert.ok(
          Number.isFinite(posAttr.getX(i)) &&
            Number.isFinite(posAttr.getY(i)) &&
            Number.isFinite(posAttr.getZ(i)) &&
            Number.isFinite(hitAttr.getX(i)),
          `Non-finite vertex detected at index ${i}`,
        );
      }
    } finally {
      mesh.dispose();
    }

    // 5. Closed door clips FOV cone rays; opening door restores open-range rays
    const rig = createFullSceneRig();
    const doorScene = new THREE.Scene();
    const doorMesh = buildEnemyMesh(doorScene, { fovHalfAngleRad: 1.08, sightRange: 12.2 });
    try {
      const door = rig.built.doors[0];
      const fovCone = findNamed(doorMesh.root, 'EnemyFovCone') as THREE.Mesh;
      const hitAttr = fovCone.geometry.getAttribute('aHit') as THREE.BufferAttribute;
      const posAttr = fovCone.geometry.getAttribute('position') as THREE.BufferAttribute;
      const ex = door.centerX + door.fwdX * 3.0;
      const ez = door.centerZ + door.fwdZ * 3.0;
      const doorAI = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        mesh: doorMesh,
        doors: [door],
        waypoints: [
          { x: ex, z: ez, pause: 30 },
          { x: door.centerX - door.fwdX * 2.0, z: door.centerZ - door.fwdZ * 2.0, pause: 30 },
        ],
      });
      doorAI.update(1 / 60, { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true });
      const closedCenterDist = Math.hypot(posAttr.getX(8 * 129 + 64), posAttr.getZ(8 * 129 + 64));
      assert.equal(hitAttr.getX(8 * 129 + 64), 1, 'Closed door must clip center ray');
      assert.ok(closedCenterDist < 4.0, `Expected closed door clip < 4m, got ${closedCenterDist.toFixed(2)}m`);

      // Open the door and confirm rays extend cleanly past the doorway
      door.closedCollider.disabled = true;
      door.isOpen = true;
      doorAI.update(1 / 60, { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true });
      const openCenterDist = Math.hypot(posAttr.getX(8 * 129 + 64), posAttr.getZ(8 * 129 + 64));
      assert.ok(
        openCenterDist > closedCenterDist + 1.0,
        `Opening door must extend center FOV ray (closed=${closedCenterDist.toFixed(2)}, open=${openCenterDist.toFixed(2)})`,
      );
    } finally {
      doorMesh.dispose();
      rig.dispose();
    }
  });

  it('respects partial exposure at close/foveal range and never leaks unseen player distance, attack proximity, or behind-wall velocity into visuals', () => {
    const cfg = resolveEnemyAIConfig();
    const visOut = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity, exposureFraction: 0 };
    const buf: ColliderBox[] = [];

    // 1. Close-range (4m <= 5.5m) straight ahead standing player with partial cover (only shoulder visible)
    const closeCover: ColliderBox[] = [
      { minX: -1.5, maxX: 0.04, minY: 0, maxY: 2.2, minZ: 2.0, maxZ: 2.2 },
    ];
    const closeStand = { posX: 0, feetY: 0, posZ: 4.0, isCrouched: false, isHidden: false };
    detectPlayer(0, 0, 0, 0, closeStand, closeCover, buf, cfg, visOut, 0, 0);
    assert.ok(visOut.visible && (visOut.exposureFraction ?? 1) < 1, 'Close stand must have partial exposure');

    const closeStandAI = new SimpleEnemyAI(closeCover, {
      enabled: true,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    const firstClose = closeStandAI.update(1 / 60, closeStand);
    assert.equal(firstClose.state, 'patrol', 'Close partial exposure must NOT instant-lock into chase');
    assert.ok((firstClose.eyeAwareness ?? 0) > 0 && (firstClose.eyeAwareness ?? 1) < 1, 'Awareness should build gradually on partial peek');

    // Close-range (3m <= 3.6m) crouched player with only eye exposed (torso ray at z=2.4 is 0.584m, eye ray is 0.728m)
    const crouchCover: ColliderBox[] = [
      { minX: -1, maxX: 1, minY: 0, maxY: 0.64, minZ: 2.2, maxZ: 2.4 },
    ];
    const closeCrouch = { posX: 0, feetY: 0, posZ: 3.0, isCrouched: true, isHidden: false };
    detectPlayer(0, 0, 0, 0, closeCrouch, crouchCover, buf, cfg, visOut, 0, 0);
    assert.equal(visOut.visible, true);
    assert.equal(visOut.exposureFraction, 0.5);

    const closeCrouchAI = new SimpleEnemyAI(crouchCover, {
      enabled: true,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    const firstCrouch = closeCrouchAI.update(1 / 60, closeCrouch);
    assert.equal(firstCrouch.state, 'patrol', 'Close crouched partial exposure must NOT instant-lock into chase');
    assert.ok((firstCrouch.eyeAwareness ?? 0) > 0 && (firstCrouch.eyeAwareness ?? 1) < 1);

    // 2. Visual system must never leak unseen proximity into eyeConvergence or eyeCanAttack
    const calls: Array<{ conv: number; canAtk: boolean }> = [];
    const spyMesh = {
      root: new THREE.Group(),
      setPose: (
        _x: number,
        _y: number,
        _z: number,
        _yaw: number,
        _mood: 'idle' | 'patrol' | 'search' | 'chase',
        _eyeYaw?: number,
        _eyePitch?: number,
        _eyeBlink?: number,
        _eyeFocus?: number,
        _eyeAwareness?: number,
        _eyeSpotShock?: number,
        eyeConvergence = 0,
        _eyeTired?: number,
        eyeCanAttack = false,
      ) => {
        calls.push({ conv: eyeConvergence, canAtk: eyeCanAttack });
      },
      setFovRays: () => {},
      setVisible: () => {},
      setFovVisible: () => {},
      dispose: () => {},
    };

    const thinWall: ColliderBox[] = [
      { minX: -4, maxX: 4, minY: 0, maxY: 2.5, minZ: 0.35, maxZ: 0.45 },
    ];
    const leakAI = new SimpleEnemyAI(thinWall, {
      enabled: true,
      mesh: spyMesh,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });

    // Player silently standing 0.55m away on the other side of a solid wall
    calls.length = 0;
    leakAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.55, isCrouched: false, isHidden: false });
    assert.equal(calls.at(-1)?.conv, 0, 'Unseen player behind wall must not cause eye convergence');
    assert.equal(calls.at(-1)?.canAtk, false, 'Unseen player behind wall must not trigger pinpoint attack visual');

    // Player silently standing 0.55m behind the enemy's back
    calls.length = 0;
    leakAI.update(1 / 60, { posX: 0, feetY: 0, posZ: -0.55, isCrouched: false, isHidden: false });
    assert.equal(calls.at(-1)?.conv, 0, 'Unseen player behind back must not cause eye convergence');
    assert.equal(calls.at(-1)?.canAtk, false, 'Unseen player behind back must not trigger pinpoint attack visual');

    // Enter visible chase at close range, then duck behind wall / enable ghostMode
    const openLeakAI = new SimpleEnemyAI([], {
      enabled: true,
      mesh: spyMesh,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    calls.length = 0;
    const snapSeen = openLeakAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.65, isCrouched: false, isHidden: false });
    assert.equal(snapSeen.state, 'chase');
    assert.ok((calls.at(-1)?.conv ?? 0) > 0.9, 'Visibly locked close player should converge eyes');
    assert.equal(calls.at(-1)?.canAtk, true, 'Visibly locked player in attack range should show pinpoint attack visual');

    // Ghost mode immediately clears visual convergence and attack flare
    calls.length = 0;
    openLeakAI.setGhostMode(true);
    assert.equal(calls.at(-1)?.conv, 0, 'Ghost mode must clear eye convergence immediately');
    assert.equal(calls.at(-1)?.canAtk, false, 'Ghost mode must clear pinpoint attack flare immediately');

    // Hidden player during chase grace window clears visual convergence and attack flare
    openLeakAI.setGhostMode(false);
    openLeakAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.65, isCrouched: false, isHidden: false });
    calls.length = 0;
    openLeakAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.65, isCrouched: false, isHidden: true });
    assert.equal(calls.at(-1)?.conv, 0, 'Hidden player must clear eye convergence');
    assert.equal(calls.at(-1)?.canAtk, false, 'Hidden player must clear pinpoint attack flare');

    // 3. Lead prediction must not sample unseen behind-the-wall movement on the frame LOS breaks
    const coverWall: ColliderBox[] = [
      { minX: 0.35, maxX: 4.5, minY: 0, maxY: 2.5, minZ: 4.0, maxZ: 4.3 },
    ];
    const velAI = new SimpleEnemyAI(coverWall, {
      enabled: true,
      waypoints: [
        { x: 0, z: 0, pause: 30 },
        { x: 0, z: 0, pause: 30 },
      ],
    });
    // Player stands completely still in view (0, 5.0)
    velAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 5.0, isCrouched: false, isHidden: false });
    velAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 5.0, isCrouched: false, isHidden: false });
    // Now player shifts behind the wall to (1.5, 5.0) while invisible -> lead timer must stay 0
    velAI.update(1 / 60, { posX: 1.5, feetY: 0, posZ: 5.0, isCrouched: false, isHidden: false });
    const leadTimer = (velAI as unknown as { lastSeenLeadTimer: number }).lastSeenLeadTimer;
    assert.equal(leadTimer, 0, 'Behind-wall jump after standing still must never trigger lead prediction');
  });
});
