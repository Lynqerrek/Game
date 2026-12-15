import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('Hardcore Fall Stun, Extreme Delta Guards & Chaos Fuzzing', () => {
  it('triggers hard-landing stun from 3.36m balcony drop, preserves facing yaw, and locks controls during stun', () => {
    const rig = createFullSceneRig();
    try {
      const facingYaw = 1.234;
      rig.teleport(9.6, 3.36, -3.5, facingYaw, 0.35);
      rig.state.isGrounded = false;
      rig.state.fallPeakY = 3.36;

      let sawFallingPosture = false;
      let sawStun = false;
      let stunFrames = 0;

      for (let i = 0; i < 260; i++) {
        const ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `fall stun frame ${i}`);

        if (ps.isFalling) sawFallingPosture = true;
        if (ps.isHardLanding) {
          if (!sawStun) {
            sawStun = true;
            // Try moving, looking, crouching, interacting while stunned
            rig.keyDown('KeyW');
            rig.look(400, 400);
            rig.tapKey('KeyC');
            rig.tapKey('Space');
          }
          stunFrames++;
          assert.ok(
            Math.abs(rig.state.yaw - facingYaw) < 1e-4,
            `Stun altered facing yaw from ${facingYaw} to ${rig.state.yaw}`,
          );
          assert.equal(rig.state.velX, 0, 'Horizontal velocity must stay 0 during stun');
          assert.equal(rig.state.velZ, 0, 'Horizontal velocity must stay 0 during stun');
        } else if (sawStun) {
          break;
        }
      }

      assert.equal(sawFallingPosture, true, 'Big drop must trigger falling posture icon state');
      assert.equal(sawStun, true, '3.36m drop must trigger hard landing stun');
      assert.ok(stunFrames > 40, `Expected substantial stun duration, got ${stunFrames} frames`);
      assert.equal(rig.state.feetY, 0);
      assert.equal(rig.state.isGrounded, true);
    } finally {
      rig.dispose();
    }
  });

  it('does NOT trigger stun on drops strictly below STUN_MIN_HEIGHT (1.45m)', () => {
    const rig = createFullSceneRig();
    try {
      rig.teleport(0, 1.1, 7.0, 0, 0);
      rig.state.isGrounded = false;
      rig.state.fallPeakY = 1.1;

      let stunned = false;
      for (let i = 0; i < 90; i++) {
        const ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `short drop frame ${i}`);
        if (ps.isHardLanding) stunned = true;
      }
      assert.equal(stunned, false, '1.1m drop must not trigger hard-landing stun');
      assert.equal(rig.state.feetY, 0);
      assert.equal(rig.state.isGrounded, true);
    } finally {
      rig.dispose();
    }
  });

  it('limps only after falling and hard landing and ends within 10 seconds max without drifting facing yaw', () => {
    const rig = createFullSceneRig();
    try {
      // 1) Normal walking before any hard landing has symmetric bob and zero limpYaw
      rig.teleport(-1.5, 0, 10.5, 0, 0);
      rig.keyDown('KeyW');
      let baselineMinRoll = 0;
      let baselineMaxRoll = 0;
      for (let i = 0; i < 90; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `normal walk frame ${i}`);
        baselineMinRoll = Math.min(baselineMinRoll, rig.state.bobRoll);
        baselineMaxRoll = Math.max(baselineMaxRoll, rig.state.bobRoll);
        assert.equal(rig.state.limpYaw, 0, 'Normal walking must not produce limp yaw');
      }
      rig.keyUp('KeyW');
      assert.ok(
        Math.abs(Math.abs(baselineMinRoll) - Math.abs(baselineMaxRoll)) < 0.0025,
        `Normal walk roll should be symmetric (min=${baselineMinRoll}, max=${baselineMaxRoll})`,
      );

      // 2) Fall from high balcony -> hard landing triggers limp <= 10s max
      rig.teleport(-1.5, 3.8, 10.5, 0, 0);
      rig.state.isGrounded = false;
      rig.state.fallPeakY = 3.8;
      for (let i = 0; i < 240; i++) {
        const ps = rig.step(1, 1 / 60);
        if (!ps.isHardLanding && rig.state.isGrounded && i > 40) break;
      }
      assert.ok(rig.state.limpTimer > 0, 'Hard landing must start limping timer');
      assert.ok(
        rig.state.limpTimer <= CONTROLLER_CONSTANTS.LIMP_MAX_DURATION,
        `Limp duration must not exceed 10s, got ${rig.state.limpTimer}`,
      );

      // Walk while injured -> strong asymmetric limp gait without drifting state.yaw
      let minRoll = 0;
      let maxRoll = 0;
      let minVert = 0;
      let maxLimpYaw = 0;
      rig.keyDown('KeyW');
      for (let i = 0; i < 110; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `injured limp frame ${i}`);
        minRoll = Math.min(minRoll, rig.state.bobRoll);
        maxRoll = Math.max(maxRoll, rig.state.bobRoll);
        minVert = Math.min(minVert, rig.state.bobOffset);
        maxLimpYaw = Math.max(maxLimpYaw, Math.abs(rig.state.limpYaw));
      }
      assert.equal(rig.state.yaw, 0, 'Limping camera yaw hitch must not drift player facing yaw');
      assert.ok(maxLimpYaw > 0.005, `Expected transient limp yaw hitch, got ${maxLimpYaw}`);
      assert.ok(minVert < -0.02, `Expected heavy downward limp dip, got ${minVert}`);
      const strongRoll = Math.max(Math.abs(minRoll), Math.abs(maxRoll));
      const weakRoll = Math.min(Math.abs(minRoll), Math.abs(maxRoll));
      assert.ok(
        strongRoll > weakRoll * 1.8,
        `Expected strongly asymmetric limp roll (minRoll=${minRoll}, maxRoll=${maxRoll})`,
      );

      // 3) Advance up to 10 seconds total -> limping must end completely
      rig.keyUp('KeyW');
      for (let i = 0; i < 540; i++) {
        rig.step(1, 1 / 60);
      }
      assert.equal(rig.state.limpTimer, 0, 'Limping must end within 10s max');
      assert.ok(Math.abs(rig.state.limpYaw) < 1e-4, `limpYaw should settle to 0, got ${rig.state.limpYaw}`);

      // Walking after 10s recovery returns to normal symmetric bob
      rig.teleport(-1.5, 0, 10.5, 0, 0);
      rig.keyDown('KeyW');
      let recoveredMinRoll = 0;
      let recoveredMaxRoll = 0;
      for (let i = 0; i < 90; i++) {
        rig.step(1, 1 / 60);
        recoveredMinRoll = Math.min(recoveredMinRoll, rig.state.bobRoll);
        recoveredMaxRoll = Math.max(recoveredMaxRoll, rig.state.bobRoll);
        assert.ok(Math.abs(rig.state.limpYaw) < 1e-4, 'Recovered walking must not limp yaw');
      }
      rig.keyUp('KeyW');
      assert.ok(
        Math.abs(Math.abs(recoveredMinRoll) - Math.abs(recoveredMaxRoll)) < 0.0025,
        `Recovered walk roll should return symmetric (min=${recoveredMinRoll}, max=${recoveredMaxRoll})`,
      );
    } finally {
      rig.dispose();
    }
  });

  it('survives pathological frame deltas (0, negative, NaN, Infinity, 10s spike) with zero NaN corruption', () => {
    const rig = createFullSceneRig();
    try {
      rig.keyDown('KeyW');
      rig.look(25, -10);

      const badDeltas = [0, -0.016, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 10.0, 0.016];
      for (const dt of badDeltas) {
        const prevX = rig.state.posX;
        const prevZ = rig.state.posZ;
        rig.step(1, dt);
        assertAllFinite(rig, `bad dt=${String(dt)}`);
        if (dt <= 0 || !Number.isFinite(dt)) {
          // Non-positive or non-finite dt must not move player backwards or explode
          assert.ok(
            Math.hypot(rig.state.posX - prevX, rig.state.posZ - prevZ) < 1e-6,
            `Invalid dt=${dt} displaced player unexpectedly`,
          );
        }
      }

      // Also test negative dt mid-animation (e.g., during vault)
      rig.teleport(0, 0, 2.98, 0, 0);
      rig.step(2, 1 / 60);
      rig.tapKey('Space');
      rig.step(5, 1 / 60);
      rig.step(1, -0.5);
      rig.step(1, Number.NaN);
      assertAllFinite(rig, 'bad dt mid-vault');
    } finally {
      rig.dispose();
    }
  });

  it('5,000-frame deterministic chaos fuzzer across full arena never escapes bounds, NaNs, or clips deeply', () => {
    const rig = createFullSceneRig();
    try {
      const rng = createRng(0xdeadbeef);
      const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];

      // Visit hot zones throughout fuzzing so we stress doors, stairs, vault, beds, lockers, arch
      const hotspots: Array<[number, number, number]> = [
        [0, 0, 8],       // spawn -> vault wall
        [0, 0, -2.5],    // door area
        [-5.5, 0, -5.8], // crouch arch
        [-3.2, 0, 3.6],  // locker & cabinets
        [3.4, 0, 3.6],   // bed
        [2.6, 0, 6.4],   // chest
        [10.8, 3.36, -1.6], // upper balcony + ladder + big drop
      ];

      for (let frame = 0; frame < 5000; frame++) {
        if (frame > 0 && frame % 850 === 0) {
          const spot = hotspots[(frame / 850) % hotspots.length | 0];
          // Only reposition when not mid-scripted-animation
          if (
            !rig.lastPublicState.isVaulting &&
            !rig.lastPublicState.isClimbing &&
            !rig.lastPublicState.isHiding &&
            !rig.lastPublicState.isLockerAnimating &&
            !rig.lastPublicState.isCabinetAnimating &&
            !rig.lastPublicState.isBedAnimating &&
            !rig.lastPublicState.isChestAnimating &&
            !rig.lastPublicState.isHardLanding
          ) {
            rig.releaseAllKeys();
            rig.teleport(spot[0], spot[1], spot[2], (rng() - 0.5) * Math.PI * 2, 0);
          }
        }

        // Random WASD key flips
        if (rng() < 0.14) {
          const k = moveKeys[(rng() * moveKeys.length) | 0];
          if (rng() < 0.6) rig.keyDown(k);
          else rig.keyUp(k);
        }

        // Random mouse look jerks
        if (rng() < 0.35) {
          rig.look((rng() - 0.5) * 90, (rng() - 0.5) * 50);
        }

        // Random crouch & interact spam
        if (rng() < 0.05) rig.tapKey('KeyC');
        if (rng() < 0.08) rig.tapKey(rng() < 0.5 ? 'KeyF' : 'Space');

        // Variable jittery frame delta (60Hz -> 20Hz spikes)
        const dt = 0.008 + rng() * 0.042;
        const ps = rig.step(1, dt);
        rig.lastPublicState = ps;

        assertAllFinite(rig, `chaos frame ${frame}`);

        // Arena perimeter is [-14.75, 14.75] inside walls
        assert.ok(
          rig.state.posX >= -14.8 && rig.state.posX <= 14.8,
          `Out of X arena bounds at frame ${frame}: ${rig.state.posX}`,
        );
        assert.ok(
          rig.state.posZ >= -14.8 && rig.state.posZ <= 14.8,
          `Out of Z arena bounds at frame ${frame}: ${rig.state.posZ}`,
        );
        assert.ok(
          rig.state.feetY >= -1e-4 && rig.state.feetY <= 6.0,
          `Invalid feetY at frame ${frame}: ${rig.state.feetY}`,
        );
        assert.ok(
          rig.camera.fov >= 45 && rig.camera.fov <= 85,
          `Camera FOV drifted out of sanity range: ${rig.camera.fov}`,
        );

        // When free-roaming, check horizontal collision penetration invariant
        const inScripted =
          ps.isVaulting ||
          ps.isClimbing ||
          ps.isHiding ||
          ps.isLockerAnimating ||
          ps.isCabinetAnimating ||
          ps.isBedAnimating ||
          ps.isChestAnimating;
        if (!inScripted) {
          const pen = maxHorizontalPenetration(
            rig.state.posX,
            rig.state.feetY,
            rig.state.posZ,
            rig.state.currentHeight,
            rig.built.colliders,
          );
          assert.ok(
            pen.depth < 0.06,
            `Deep collider penetration (${pen.depth.toFixed(4)}m) at frame ${frame}, pos=(${rig.state.posX.toFixed(2)}, ${rig.state.feetY.toFixed(2)}, ${rig.state.posZ.toFixed(2)})`,
          );
        }
      }

      // Sanity check constants unchanged
      assert.equal(CONTROLLER_CONSTANTS.WALK_SPEED, 2.13);
      assert.equal(CONTROLLER_CONSTANTS.CROUCH_SPEED, 1.09);
    } finally {
      rig.dispose();
    }
  });
});
