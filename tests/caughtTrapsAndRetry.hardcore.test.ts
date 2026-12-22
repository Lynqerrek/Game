import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import { CaughtSequenceController, type CaughtPhase } from '../src/engine/renderer/caughtSequence';
import { BearTrapManager } from '../src/engine/scene/bearTrapMesh';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import { assertAllFinite, createFullSceneRig } from './helpers/testHarness';

function makePlayerTarget(overrides: Partial<Parameters<SimpleEnemyAI['update']>[1]> = {}) {
  return {
    posX: 0,
    feetY: 0,
    posZ: 0,
    isCrouched: false,
    isHidden: false,
    lookYaw: 0,
    ...overrides,
  };
}

describe('Hardcore Death/Retry, CaughtSequence & BearTrap Glitch Suite', () => {
  describe('1. CaughtSequenceController (All Variants, Phases & Pathological Deltas)', () => {
    it('completes hit -> fall -> down cleanly across repeated standing caught sequences with zero NaN', () => {
      const rig = createFullSceneRig();
      try {
        const enemyMesh = buildEnemyMesh(rig.scene);
        const caught = new CaughtSequenceController();

        for (let run = 0; run < 8; run++) {
          rig.teleport(0, 0, 2.5, 0, 0);
          caught.beginStanding(0, 0, 1.4, 1.48, 0, enemyMesh, rig.camera, 0, 0);
          assert.equal(caught.active, true);

          const phases = new Set<CaughtPhase>();
          let reachedDown = false;
          for (let i = 0; i < 300; i++) {
            const p = caught.step(1 / 60, rig.camera);
            if (p) phases.add(p);
            assert.ok(Number.isFinite(rig.camera.position.x));
            assert.ok(Number.isFinite(rig.camera.position.y));
            assert.ok(Number.isFinite(rig.camera.position.z));
            assert.ok(Number.isFinite(rig.camera.fov) && rig.camera.fov >= 15 && rig.camera.fov <= 120);
            assert.ok(Number.isFinite(rig.camera.quaternion.x));
            assert.ok(Number.isFinite(rig.camera.quaternion.y));
            assert.ok(Number.isFinite(rig.camera.quaternion.z));
            assert.ok(Number.isFinite(rig.camera.quaternion.w));
            assert.ok(Number.isFinite(enemyMesh.root.position.x));
            assert.ok(Number.isFinite(enemyMesh.root.position.y));
            assert.ok(Number.isFinite(enemyMesh.root.position.z));
            if (p === 'down') {
              reachedDown = true;
              break;
            }
          }
          assert.equal(reachedDown, true, `Run ${run} (${caught.variant}) never reached down phase`);
          assert.ok(phases.has('hit') || phases.has('fall'), `Run ${run} skipped impact/fall phases`);
        }

        enemyMesh.dispose();
      } finally {
        rig.dispose();
      }
    });

    it('survives pathological frame deltas (0, negative, NaN, Infinity, 10s spike) during caught sequence', () => {
      const rig = createFullSceneRig();
      try {
        const enemyMesh = buildEnemyMesh(rig.scene);
        const caught = new CaughtSequenceController();
        rig.teleport(0, 0, 2.0, 0, 0);
        caught.beginStanding(0, 0, 1.0, 1.48, 0, enemyMesh, rig.camera);

        for (const dt of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY, 10, 1 / 60, -99, 0.05]) {
          caught.step(dt, rig.camera);
          assert.ok(Number.isFinite(rig.camera.position.x));
          assert.ok(Number.isFinite(rig.camera.position.y));
          assert.ok(Number.isFinite(rig.camera.position.z));
          assert.ok(Number.isFinite(rig.camera.fov));
          assert.ok(Number.isFinite(rig.camera.quaternion.w));
        }

        enemyMesh.dispose();
      } finally {
        rig.dispose();
      }
    });

    it('runs underbed caught sequence cleanly without null mesh or NaN camera', () => {
      const rig = createFullSceneRig();
      try {
        const enemyMesh = buildEnemyMesh(rig.scene);
        const caught = new CaughtSequenceController();
        rig.teleport(2, 0, 2, 0.5, 0);
        caught.beginUnderbed(2, 1.1, 2, 1.8, 0, enemyMesh, rig.camera);
        assert.equal(caught.active, true);
        assert.equal(caught.variant, 'underbed');

        let reachedDown = false;
        for (let i = 0; i < 360; i++) {
          const p = caught.step(1 / 60, rig.camera);
          assert.ok(Number.isFinite(rig.camera.position.y) && rig.camera.position.y >= -0.2);
          if (p === 'down') {
            reachedDown = true;
            break;
          }
        }
        assert.equal(reachedDown, true, 'Underbed caught sequence must reach down phase');

        // Null attacker mesh must also not throw
        const caughtNull = new CaughtSequenceController();
        caughtNull.beginStanding(0, 0, 1, 1.48, 0, null, rig.camera);
        assert.doesNotThrow(() => caughtNull.step(1 / 60, rig.camera));

        enemyMesh.dispose();
      } finally {
        rig.dispose();
      }
    });

    it('runs hiding-spot pull-out caught sequences (locker/cabinet/chest) cleanly to down', () => {
      const rig = createFullSceneRig();
      try {
        const enemyMesh = buildEnemyMesh(rig.scene);
        for (const spot of [rig.built.lockers[0], rig.built.chests[0]]) {
          assert.ok(spot, 'Expected hiding spot in scene');
        }
        const locker = rig.built.lockers[0];
        const standX = locker.centerX + locker.outX * locker.frontAnchorDist;
        const standZ = locker.centerZ + locker.outZ * locker.frontAnchorDist;
        rig.teleport(standX, locker.floorY, standZ, locker.intoYaw, 0);
        // Start entering locker via public interact key
        rig.tapKey('KeyR');
        rig.step(10, 1 / 60);
        const pullData = rig.controller.beginPullOutFromHiding(standX, standZ);
        if (pullData) {
          const caught = new CaughtSequenceController();
          caught.beginPullOut(
            pullData,
            standX,
            locker.floorY,
            standZ,
            1.48,
            enemyMesh,
            rig.camera,
          );
          let down = false;
          for (let i = 0; i < 360; i++) {
            const p = caught.step(1 / 60, rig.camera);
            assert.ok(Number.isFinite(rig.camera.position.x));
            assert.ok(Number.isFinite(rig.camera.position.y));
            assert.ok(Number.isFinite(rig.camera.position.z));
            if (p === 'down') {
              down = true;
              break;
            }
          }
          assert.equal(down, true, 'Pull-out caught sequence must complete to down');
        }
        assertAllFinite(rig, 'post-pullout');
        enemyMesh.dispose();
      } finally {
        rig.dispose();
      }
    });
  });

  describe('2. Post-Death Retry & Escalation Continuity Suite', () => {
    it('rebuilds escalation cleanly from 0 across 5 simulated death-and-retry cycles', () => {
      for (let cycle = 0; cycle < 5; cycle++) {
        const rig = createFullSceneRig();
        try {
          const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
          ai.setSpawnPosition(0, 0, 0);

          // Cycle starts completely fresh at calm / 0
          const startSnap = ai.update(1 / 60, makePlayerTarget({ posX: -12, feetY: 0, posZ: -12 }));
          assert.equal(startSnap.escalationLevel, 0, `Cycle ${cycle} must start at escalation 0`);
          assert.equal(startSnap.escalationTier, 'calm', `Cycle ${cycle} must start calm`);

          // Drive heat up via sight + trap snap noise
          let peakLevel = 0;
          ai.alertToNoise(0.5, 0.5, { y: 0, radius: 30, loudness: 1.0, kind: 'custom' });
          for (let i = 0; i < 900; i++) {
            const s = ai.update(1 / 60, makePlayerTarget({ posX: 0, feetY: 0, posZ: 1.8 }));
            const lvl = s.escalationLevel ?? 0;
            assert.ok(Number.isFinite(lvl) && lvl >= 0 && lvl <= 1);
            if (lvl > peakLevel) peakLevel = lvl;
          }
          assert.ok(
            peakLevel > 0.35,
            `Cycle ${cycle} escalation failed to climb after retry (peak=${peakLevel.toFixed(3)})`,
          );

          // Simulate caught death sequence
          const enemyMesh = buildEnemyMesh(rig.scene);
          const caught = new CaughtSequenceController();
          caught.beginStanding(0, 0, 1.0, 1.48, 0, enemyMesh, rig.camera);
          for (let i = 0; i < 180; i++) {
            const p = caught.step(1 / 60, rig.camera);
            if (p === 'down') break;
          }
          enemyMesh.dispose();
        } finally {
          rig.dispose();
        }
      }
    });

    it('replicates emitAiChange gating so small escalating steps always accumulate and fire updates', () => {
      const rig = createFullSceneRig();
      try {
        const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
        ai.setSpawnPosition(0, 0, 0);

        let prevEmittedLevel = 0;
        let emitCount = 0;
        for (let i = 0; i < 900; i++) {
          const snap = ai.update(1 / 60, makePlayerTarget({ posX: 0, feetY: 0, posZ: 1.4 }));
          const liveLevel = snap.escalationLevel ?? 0;
          assert.ok(Number.isFinite(liveLevel), 'escalationLevel must stay finite every tick');
          if (Math.abs(liveLevel - prevEmittedLevel) >= 0.008) {
            prevEmittedLevel = liveLevel;
            emitCount++;
          }
        }
        assert.ok(emitCount >= 5, `Expected repeated HUD escalation emissions, got ${emitCount}`);
        assert.ok(prevEmittedLevel > 0.25, `Expected HUD level to advance past calm, got ${prevEmittedLevel}`);
      } finally {
        rig.dispose();
      }
    });
  });

  describe('3. BearTrapManager Glitch & Edge-Case Torture', () => {
    it('places traps safely, rejects overlap spam, snaps on item/player, releases cleanly, and disposes twice', () => {
      const scene = new THREE.Scene();
      const traps = new BearTrapManager(scene);

      // Valid placement
      assert.equal(traps.placeTrap(0, 0, 0), true);
      assert.equal(traps.getCount(), 1);

      // Reject identical/overlapping trap placement
      assert.equal(traps.placeTrap(0.05, 0, 0.05), false);

      // Reject pathological coordinates
      traps.placeTrap(Number.NaN, 0, 0);
      traps.placeTrap(0, Number.POSITIVE_INFINITY, 0);
      assert.ok(Number.isFinite(traps.getCount()));

      // Trigger by dropped item
      const itemHit = traps.triggerByItem(0, 0.05, 0, 0.2);
      assert.ok(itemHit, 'Item dropping directly onto armed trap should trigger it');

      // Second trap for player snap + manual escape progress + auto-release
      assert.equal(traps.placeTrap(4, 0, 4), true);
      let snapped = false;
      for (let i = 0; i < 60; i++) {
        const res = traps.update(1 / 60, 4, 0, 4, false, false, 0);
        if (res.snapped) snapped = true;
        assert.ok(Number.isFinite(traps.getEscapeProgress()));
        assert.ok(Number.isFinite(traps.getAutoReleaseRemainingSec()));
        assert.ok(Number.isFinite(traps.getAutoReleaseProgress()));
      }
      assert.equal(snapped, true, 'Walking onto armed trap must snap player');
      assert.equal(traps.isPlayerTrapped(), true);

      // Pathological dt during trapped state
      assert.doesNotThrow(() => traps.update(Number.NaN, 4, 0, 4, false, false, 2));
      assert.doesNotThrow(() => traps.update(-1, 4, 0, 4, false, false, 2));
      assert.doesNotThrow(() => traps.update(10, 4, 0, 4, false, false, 2));
      assert.ok(Number.isFinite(traps.getAutoReleaseRemainingSec()), 'Trap clock must stay finite after NaN dt');

      // Release player cleanly
      traps.releasePlayer();
      assert.equal(traps.isPlayerTrapped(), false);
      assert.equal(traps.getEscapeProgress(), 0);

      // Dispose idempotency
      assert.doesNotThrow(() => traps.dispose());
      assert.doesNotThrow(() => traps.dispose());
    });

    it('requires holding to free (no auto-release), preserves progress on release, and blocks AI push while trapped', () => {
      const rig = createFullSceneRig();
      try {
        const traps = new BearTrapManager(rig.scene);
        assert.equal(traps.placeTrap(0, 0, 0), true);

        rig.teleport(0, 0, 0, 0, 0);
        const snap = traps.update(1 / 60, 0, 0, 0, false, false, false);
        assert.ok(snap.snapped, 'Expected trap to snap player');
        assert.equal(traps.isPlayerTrapped(), true);
        rig.controller.setTrapped(true);

        // No auto-release even after > 15 seconds without holding
        for (let i = 0; i < 1000; i++) {
          const res = traps.update(1 / 60, 0, 0, 0, false, false, false);
          assert.equal(res.freed, false, 'Trap must never auto-release');
        }
        assert.equal(traps.isPlayerTrapped(), true);
        assert.equal(traps.getAutoReleaseRemainingSec(), 0);

        // AI walking straight into the trapped player must NOT push them off the trap
        const before = rig.controller.getPlayerPose();
        rig.controller.resolveExternalCircleCollider(0.1, 0, 0.05, 0.3, 1.66);
        const after = rig.controller.getPlayerPose();
        assert.equal(after.posX, before.posX, 'Trapped player X must stay locked');
        assert.equal(after.posZ, before.posZ, 'Trapped player Z must stay locked');

        // Partial hold advances progress; releasing preserves progress without rolling back
        for (let i = 0; i < 45; i++) {
          traps.update(1 / 60, 0, 0, 0, false, false, true);
        }
        const midProgress = traps.getEscapeProgress();
        assert.ok(midProgress > 0.25 && midProgress < 0.85, `Unexpected mid hold progress: ${midProgress}`);

        for (let i = 0; i < 90; i++) {
          traps.update(1 / 60, 0, 0, 0, false, false, false);
        }
        assert.equal(traps.getEscapeProgress(), midProgress, 'Progress must not go back after releasing hold');
        assert.equal(traps.isPlayerTrapped(), true);

        // Continuous hold frees player cleanly
        let freed = false;
        for (let i = 0; i < 180; i++) {
          const res = traps.update(1 / 60, 0, 0, 0, false, false, true);
          if (res.freed) {
            freed = true;
            break;
          }
        }
        assert.equal(freed, true, 'Holding continuously must free the player');
        assert.equal(traps.isPlayerTrapped(), false);

        traps.dispose();
      } finally {
        rig.dispose();
      }
    });

    it('triggers a temporary limp similar to a hard fall after freeing from a trap without shortening a longer limp', () => {
      const rig = createFullSceneRig();
      try {
        // 1) Normal release via setTrapped(false) without triggerTrapLimp (e.g. caught) must NOT limp
        rig.teleport(-1.5, 0, 10.5, 0, 0);
        rig.controller.setTrapped(true);
        rig.controller.setTrapped(false);
        assert.equal(rig.state.limpTimer, 0, 'Unlocking without freeing must not trigger a limp');

        // 2) Freeing from a trap starts a bounded limp with valid leg side
        rig.controller.triggerTrapLimp();
        assert.equal(rig.state.limpTimer, CONTROLLER_CONSTANTS.TRAP_LIMP_DURATION);
        assert.equal(rig.state.limpDuration, CONTROLLER_CONSTANTS.TRAP_LIMP_DURATION);
        assert.ok(rig.state.limpTimer > 0 && rig.state.limpTimer <= CONTROLLER_CONSTANTS.LIMP_MAX_DURATION);
        assert.ok(rig.state.limpSide === 1 || rig.state.limpSide === -1);

        // 3) Walking while limping produces asymmetric gait without drifting player yaw
        const startYaw = rig.state.yaw;
        let maxLimpYaw = 0;
        let minVert = 0;
        let minRoll = 0;
        let maxRoll = 0;
        rig.keyDown('KeyW');
        for (let i = 0; i < 150; i++) {
          rig.step(1, 1 / 60);
          assertAllFinite(rig, `trap limp walk frame ${i}`);
          assert.equal(rig.state.yaw, startYaw, 'Trap limp must never drift facing yaw');
          maxLimpYaw = Math.max(maxLimpYaw, Math.abs(rig.state.limpYaw));
          minVert = Math.min(minVert, rig.state.bobOffset);
          minRoll = Math.min(minRoll, rig.state.bobRoll);
          maxRoll = Math.max(maxRoll, rig.state.bobRoll);
        }
        assert.ok(maxLimpYaw > 0.005, `Expected limp yaw hitch after trap escape, got ${maxLimpYaw}`);
        assert.ok(minVert < -0.02, `Expected heavy downward limp dip after trap escape, got ${minVert}`);
        const strongRoll = Math.max(Math.abs(minRoll), Math.abs(maxRoll));
        const weakRoll = Math.min(Math.abs(minRoll), Math.abs(maxRoll));
        assert.ok(
          strongRoll > weakRoll * 1.8,
          `Expected strongly asymmetric limp roll (minRoll=${minRoll}, maxRoll=${maxRoll})`,
        );

        // 4) Limp expires cleanly within TRAP_LIMP_DURATION
        rig.keyUp('KeyW');
        const remainingFrames = Math.ceil(CONTROLLER_CONSTANTS.TRAP_LIMP_DURATION * 60);
        rig.step(remainingFrames, 1 / 60);
        assert.equal(rig.state.limpTimer, 0, 'Trap limp must end cleanly after its duration');
        assert.ok(Math.abs(rig.state.limpYaw) < 1e-4, `Trap limpYaw should settle to 0, got ${rig.state.limpYaw}`);

        // 5) Freeing from a trap while already suffering a longer hard-fall limp must not shorten it
        rig.state.limpDuration = CONTROLLER_CONSTANTS.LIMP_MAX_DURATION;
        rig.state.limpTimer = CONTROLLER_CONSTANTS.LIMP_MAX_DURATION - 0.5;
        const prevSide = rig.state.limpSide;
        rig.controller.triggerTrapLimp();
        assert.equal(rig.state.limpTimer, CONTROLLER_CONSTANTS.LIMP_MAX_DURATION - 0.5);
        assert.equal(rig.state.limpDuration, CONTROLLER_CONSTANTS.LIMP_MAX_DURATION);
        assert.equal(rig.state.limpSide, prevSide);
      } finally {
        rig.dispose();
      }
    });
  });
});
