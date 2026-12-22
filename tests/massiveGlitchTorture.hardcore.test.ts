import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai';
import { resolveEnemyAIConfig } from '../src/engine/ai/config';
import { EnemyEscalationSystem, type EscalationTier } from '../src/engine/ai/escalation';
import { computeItemImpactNoise, evaluateSoundHearing } from '../src/engine/ai/sound';
import { detectPlayer } from '../src/engine/ai/vision';
import {
  CONTROLLER_CONSTANTS,
  resetControllerConstants,
} from '../src/engine/controller/constants';
import { isPickupReachable } from '../src/engine/controller/pickupRecovery';
import { buildTableWithTestItem } from '../src/engine/scene/tableMesh';
import type { ColliderBox, PickupItem } from '../src/engine/types';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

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

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function assertAllFiniteModifiers(esc: EnemyEscalationSystem, label: string): void {
  const m = esc.getModifiers();
  const nums = [
    ['level', m.level],
    ['patrolSpeedMult', m.patrolSpeedMult],
    ['searchSpeedMult', m.searchSpeedMult],
    ['chaseSpeedMult', m.chaseSpeedMult],
    ['turnRateMult', m.turnRateMult],
    ['pauseMult', m.pauseMult],
    ['awarenessRateMult', m.awarenessRateMult],
    ['sightRangeMult', m.sightRangeMult],
    ['hearingMult', m.hearingMult],
    ['spotStareMult', m.spotStareMult],
    ['loseSightGraceMult', m.loseSightGraceMult],
    ['searchDurationMult', m.searchDurationMult],
    ['extraSearchSubSpots', m.extraSearchSubSpots],
    ['sweepRateMult', m.sweepRateMult],
    ['patrolErraticAmp', m.patrolErraticAmp],
    ['trapCooldownMult', m.trapCooldownMult],
    ['trapArmMult', m.trapArmMult],
    ['doorDelayMult', m.doorDelayMult],
  ] as const;
  for (const [k, v] of nums) {
    assert.ok(Number.isFinite(v), `${label} non-finite modifier ${k}=${v}`);
    assert.ok(v >= 0, `${label} negative modifier ${k}=${v}`);
  }
  assert.ok(m.level >= 0 && m.level <= 1, `${label} level out of [0,1]: ${m.level}`);
  assert.ok(m.patrolSpeedMult >= 1, `${label} patrolSpeedMult < 1`);
  assert.ok(m.searchSpeedMult >= 1, `${label} searchSpeedMult < 1`);
  assert.ok(m.chaseSpeedMult >= 1, `${label} chaseSpeedMult < 1`);
  assert.ok(m.sightRangeMult >= 1, `${label} sightRangeMult < 1`);
  assert.ok(m.hearingMult >= 1, `${label} hearingMult < 1`);
  assert.ok(m.pauseMult > 0 && m.pauseMult <= 1, `${label} pauseMult out of (0,1]`);
  assert.ok(m.spotStareMult > 0 && m.spotStareMult <= 1, `${label} spotStareMult out of (0,1]`);
  assert.ok(m.doorDelayMult > 0 && m.doorDelayMult <= 1, `${label} doorDelayMult out of (0,1]`);
  assert.ok(m.trapCooldownMult > 0 && m.trapCooldownMult <= 1, `${label} trapCooldownMult out of (0,1]`);
  assert.ok(m.trapArmMult > 0 && m.trapArmMult <= 1, `${label} trapArmMult out of (0,1]`);
}

describe('Massive Hardcore Glitch Torture Suite', () => {
  describe('1. Escalation System Anti-Spam, Scaling & Pathological Guards', () => {
    it('prevents multi-bounce item drop spam from rocketing to Deranged', () => {
      const esc = new EnemyEscalationSystem();
      // Simulate 20 rapid bounces in 0.6s (same item clattering violently)
      for (let i = 0; i < 20; i++) {
        esc.onNoise(1.3);
        esc.update(0.03, true);
      }
      assert.ok(
        esc.getLevel() < 0.25,
        `Rapid bounce spam should stay Calm (<0.25), got ${esc.getLevel().toFixed(3)}`,
      );
      assert.equal(esc.getTier(), 'calm');
      assert.equal(esc.isCoolingDown(), false);
    });

    it('applies burst fatigue and high-tier resistance to repeated spaced noises', () => {
      const esc = new EnemyEscalationSystem();
      let prevDelta = Infinity;
      const deltas: number[] = [];
      for (let i = 0; i < 12; i++) {
        const before = esc.getLevel();
        esc.onNoise(1.0);
        const delta = esc.getLevel() - before;
        deltas.push(delta);
        if (i < 5) {
          assert.ok(
            delta <= prevDelta + 1e-6,
            `Noise burst fatigue should not increase delta: i=${i} prev=${prevDelta} cur=${delta}`,
          );
        }
        prevDelta = delta;
        // Space 1.5s apart (past 1.2s bounce cooldown, still within burst fatigue)
        for (let f = 0; f < 90; f++) esc.update(1 / 60, true);
      }
      assert.ok(
        esc.getLevel() < 0.80,
        `12 spaced drops alone must not hit Deranged (>=0.80), got ${esc.getLevel().toFixed(3)}`,
      );
      assert.ok(deltas[0] > deltas[deltas.length - 1], 'First drop should add strictly more heat than 12th');
    });

    it('applies cooldowns to creaks, spot locks, and witnessed hides to prevent corner-flicker farming', () => {
      const esc = new EnemyEscalationSystem();
      esc.onCreak();
      const afterFirstCreak = esc.getLevel();
      for (let i = 0; i < 10; i++) {
        esc.onCreak();
        esc.update(0.1, false);
      }
      assert.equal(esc.getLevel(), afterFirstCreak, 'Repeated creaks within 2s must not stack heat');

      const beforeSpot = esc.getLevel();
      esc.onSpotLock();
      const afterFirstSpot = esc.getLevel();
      assert.ok(afterFirstSpot > beforeSpot);
      for (let i = 0; i < 10; i++) {
        esc.onSpotLock();
        esc.update(0.2, false);
      }
      assert.equal(esc.getLevel(), afterFirstSpot, 'Corner flicker spot locks within 4s must not farm heat');

      const beforeHide = esc.getLevel();
      esc.onWitnessHide();
      const afterFirstHide = esc.getLevel();
      assert.ok(afterFirstHide > beforeHide);
      esc.onWitnessHide();
      assert.equal(esc.getLevel(), afterFirstHide, 'Back-to-back witnessed hides within 3s must not double-stack');
    });

    it('lets bear traps, witnessed hides, and sustained chases reliably climb through every tier', () => {
      const esc = new EnemyEscalationSystem();
      const seenTiers = new Set<EscalationTier>();
      seenTiers.add(esc.getTier());

      // Sustained sight ramps at 2%/s below 55% and 3%/s at/above 55% (~42.5s to max)
      esc.onSight(1.0);
      assert.ok(Math.abs(esc.getLevel() - 0.02) < 1e-9, `Expected 2%/s below 55%, got ${esc.getLevel()}`);
      esc.addHeat(0.55 - esc.getLevel());
      esc.onSight(1.0);
      assert.ok(Math.abs(esc.getLevel() - 0.58) < 1e-9, `Expected 3%/s at/above 55%, got ${esc.getLevel()}`);
      esc.reset();

      for (let i = 0; i < 2600; i++) {
        esc.onSight(1 / 60);
        esc.update(1 / 60, false);
        seenTiers.add(esc.getTier());
      }
      assert.ok(seenTiers.has('calm'));
      assert.ok(seenTiers.has('suspicious'));
      assert.ok(seenTiers.has('hunting'));
      assert.ok(seenTiers.has('paranoid'));
      assert.equal(esc.getLevel(), 1);

      // Trap snap alone produces a moderate jump
      esc.reset();
      esc.onTrapSnap();
      assert.ok(esc.getLevel() >= 0.17 && esc.getLevel() <= 0.19);
    });

    it('enforces exact tier boundaries and strictly monotonic danger scaling across [0, 1]', () => {
      const esc = new EnemyEscalationSystem();
      let prev = esc.getModifiers();
      for (let step = 0; step <= 100; step++) {
        esc.reset();
        esc.addHeat(step / 100);
        const cur = esc.getModifiers();
        assertAllFiniteModifiers(esc, `step=${step}`);

        const expectedTier: EscalationTier =
          cur.level < 0.25
            ? 'calm'
            : cur.level < 0.55
              ? 'suspicious'
              : cur.level < 0.8
                ? 'hunting'
                : 'paranoid';
        assert.equal(cur.tier, expectedTier);

        if (step > 0) {
          assert.ok(cur.patrolSpeedMult >= prev.patrolSpeedMult - 1e-9);
          assert.ok(cur.searchSpeedMult >= prev.searchSpeedMult - 1e-9);
          assert.ok(cur.chaseSpeedMult >= prev.chaseSpeedMult - 1e-9);
          assert.ok(cur.turnRateMult >= prev.turnRateMult - 1e-9);
          assert.ok(cur.awarenessRateMult >= prev.awarenessRateMult - 1e-9);
          assert.ok(cur.sightRangeMult >= prev.sightRangeMult - 1e-9);
          assert.ok(cur.hearingMult >= prev.hearingMult - 1e-9);
          assert.ok(cur.searchDurationMult >= prev.searchDurationMult - 1e-9);
          assert.ok(cur.sweepRateMult >= prev.sweepRateMult - 1e-9);
          assert.ok(cur.pauseMult <= prev.pauseMult + 1e-9);
          assert.ok(cur.spotStareMult <= prev.spotStareMult + 1e-9);
          assert.ok(cur.doorDelayMult <= prev.doorDelayMult + 1e-9);
          assert.ok(cur.trapCooldownMult <= prev.trapCooldownMult + 1e-9);
          assert.ok(cur.trapArmMult <= prev.trapArmMult + 1e-9);
        }
        prev = cur;
      }

      // Verify Deranged chase speed exceeds player walk speed (2.13 m/s) while Calm stays below
      esc.reset();
      const calmChase = 2.03 * esc.getModifiers().chaseSpeedMult;
      esc.addHeat(1.0);
      const derangedChase = 2.03 * esc.getModifiers().chaseSpeedMult;
      assert.ok(calmChase < CONTROLLER_CONSTANTS.WALK_SPEED);
      assert.ok(derangedChase > CONTROLLER_CONSTANTS.WALK_SPEED);
    });

    it('holds heat longer and cools slower at higher tiers', () => {
      const calmEsc = new EnemyEscalationSystem();
      calmEsc.addHeat(0.2);
      const derangedEsc = new EnemyEscalationSystem();
      derangedEsc.addHeat(0.95);

      assert.ok(derangedEsc.getQuietHoldSec() > calmEsc.getQuietHoldSec());

      // Wait 20s so Calm (0.2 -> 5.5s hold + 13.3s decay) bleeds completely to 0
      for (let i = 0; i < 60 * 20; i++) {
        calmEsc.update(1 / 60, true);
        derangedEsc.update(1 / 60, true);
      }
      assert.equal(calmEsc.getLevel(), 0, 'Calm heat should have bled completely to 0');
      assert.ok(derangedEsc.getLevel() > 0.85, 'Deranged heat should still cling strongly');
      assert.equal(derangedEsc.isCoolingDown(), true);

      // Non-quiet state pauses cooling immediately
      const snapLevel = derangedEsc.getLevel();
      for (let i = 0; i < 60 * 5; i++) derangedEsc.update(1 / 60, false);
      assert.equal(derangedEsc.getLevel(), snapLevel);
      assert.equal(derangedEsc.isCoolingDown(), false);
    });

    it('survives pathological values (NaN, Infinity, negatives) and resets cleanly', () => {
      const esc = new EnemyEscalationSystem();
      esc.addHeat(Number.NaN);
      esc.addHeat(-10);
      esc.addHeat(0);
      esc.onSight(Number.NaN);
      esc.onSight(-5);
      esc.onNoise(Number.NaN);
      esc.onNoise(-5);
      esc.onNoise(999);
      esc.onCreak();
      esc.onTrapSnap();
      esc.update(Number.NaN, true);
      esc.update(-1, true);
      esc.update(0, true);
      assertAllFiniteModifiers(esc, 'pathological');

      // Reset must clear heat AND cooldown timers
      esc.reset();
      assert.equal(esc.getLevel(), 0);
      assert.equal(esc.getTier(), 'calm');
      assert.equal(esc.isCoolingDown(), false);
      esc.onNoise(1.0);
      assert.ok(esc.getLevel() > 0.05, 'First noise after reset must not be blocked by stale cooldown');
    });

    it('scales live SimpleEnemyAI chase speed, sight/hearing honesty, and reset cleanly', () => {
      const rig = createFullSceneRig();
      try {
        const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
        ai.setSpawnPosition(0, 0, 0);
        ai.forceState('chase');

        const calmPos = ai.getPosition();
        ai.update(1 / 60, makePlayerTarget({ posX: 0, feetY: 0, posZ: 10 }));
        const calmDist = Math.hypot(ai.getPosition().x - calmPos.x, ai.getPosition().z - calmPos.z);

        // Drive escalation to max Deranged
        const esc = (ai as unknown as { escalation: EnemyEscalationSystem }).escalation;
        esc.addHeat(1.0);
        ai.setSpawnPosition(0, 0, 0);
        ai.forceState('chase');
        const derangedSnap = ai.update(1 / 60, makePlayerTarget({ posX: 0, feetY: 0, posZ: 10 }));
        const derangedDist = Math.hypot(ai.getPosition().x, ai.getPosition().z);

        assert.equal(derangedSnap.escalationTier, 'paranoid');
        assert.ok(
          derangedDist > calmDist,
          `Deranged chase step (${derangedDist.toFixed(4)}) should exceed Calm (${calmDist.toFixed(4)})`,
        );

        // Snapshot contract invariants
        assert.ok(Number.isFinite(derangedSnap.escalationLevel ?? 0));
        assert.ok((derangedSnap.escalationQuietProgress ?? -1) >= 0 && (derangedSnap.escalationQuietProgress ?? 2) <= 1);
        assert.ok((derangedSnap.escalationQuietRemainingSec ?? -1) >= 0);

        // Reset clears escalation completely
        ai.resetToSpawn(true);
        const resetSnap = ai.update(1 / 60, makePlayerTarget({ posX: -12, feetY: 0, posZ: -12 }));
        assert.equal(resetSnap.escalationLevel, 0);
        assert.equal(resetSnap.escalationTier, 'calm');
      } finally {
        rig.dispose();
      }
    });

    it('keeps escalation strictly bounded during 1,200 frames of AI toggle/ghost/noise/trap chaos', () => {
      const rig = createFullSceneRig();
      try {
        const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
        const rng = makeRng(0xbadc0de);
        for (let i = 0; i < 1200; i++) {
          if (i % 130 === 0) ai.toggle();
          if (i % 95 === 0) ai.toggleGhostMode();
          if (i % 35 === 0) {
            ai.alertToNoise((rng() - 0.5) * 24, (rng() - 0.5) * 24, {
              loudness: rng() * 1.5,
              radius: 25,
              kind: i % 70 === 0 ? 'custom' : 'item_drop',
            });
          }
          const snap = ai.update(1 / 60, makePlayerTarget({
            posX: (rng() - 0.5) * 14,
            feetY: 0,
            posZ: (rng() - 0.5) * 14,
            isHidden: rng() < 0.15,
            isCrouched: rng() < 0.4,
          }));
          assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.y) && Number.isFinite(snap.z));
          assert.ok(Number.isFinite(snap.yaw) && Number.isFinite(snap.gazeYaw));
          const lvl = snap.escalationLevel ?? 0;
          assert.ok(Number.isFinite(lvl) && lvl >= 0 && lvl <= 1, `Bad escalation level: ${lvl}`);
        }
      } finally {
        rig.dispose();
      }
    });
  });

  describe('2. Pickup Range, Table Reachability & Item Glitch Torture', () => {
    it('keeps the test brick on top of the table for 600 frames without falling to the floor fallback', () => {
      const rig = createFullSceneRig();
      try {
        const brick = rig.built.pickups[0];
        assert.ok(brick, 'Expected test brick pickup');
        const initialY = brick.centerY;
        assert.ok(initialY > 0.75, `Brick should spawn on table (>0.75m), got ${initialY}`);

        rig.step(600, 1 / 60);

        assert.ok(
          Math.abs(brick.centerY - initialY) < 0.02,
          `Brick unexpectedly moved/recovered to floor! startY=${initialY} nowY=${brick.centerY}`,
        );
        assert.equal(brick.centerX, brick.spawnX);
        assert.equal(brick.centerZ, brick.spawnZ);
      } finally {
        rig.dispose();
      }
    });

    it('keeps table pickup reachable across all 4 axis-aligned table rotations under shortened PICKUP_RAY_RANGE', () => {
      for (const deg of [0, 90, 180, 270]) {
        const scene = new THREE.Scene();
        const colliders: ColliderBox[] = [];
        const pickups: PickupItem[] = [];
        const disposed: Array<() => void> = [];
        const track = <T extends { dispose: () => void }>(res: T): T => {
          disposed.push(() => res.dispose());
          return res;
        };
        const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
        const materials = { hit: hitMat } as unknown as Parameters<typeof buildTableWithTestItem>[0]['materials'];
        buildTableWithTestItem({
          scene,
          track,
          materials,
          colliders,
          pickups,
          cx: 0,
          cz: 0,
          rotY: THREE.MathUtils.degToRad(deg),
        });
        const item = pickups[0];
        const scratch: ColliderBox[] = [];
        const reachable = isPickupReachable(
          item.centerX,
          item.centerY,
          item.centerZ,
          item.halfHeight ?? 0.04,
          item.radius ?? 0.135,
          colliders,
          scratch,
        );
        for (const fn of disposed) fn();
        assert.equal(
          reachable,
          true,
          `Table brick must be reachable at rotation ${deg}° with PICKUP_RAY_RANGE=${CONTROLLER_CONSTANTS.PICKUP_RAY_RANGE}`,
        );
      }
    });

    it('enforces shortened pickup reach strictly (cannot grab from >1.65m away)', () => {
      const rig = createFullSceneRig();
      try {
        const brick = rig.built.pickups[0];
        const targetVec = new THREE.Vector3(brick.centerX, brick.centerY, brick.centerZ);

        // Stand far from brick (2.0m away horizontally) looking straight at it
        rig.teleport(brick.centerX, 0, brick.centerZ + 2.0, 0, 0);
        const dxFar = brick.centerX - rig.camera.position.x;
        const dyFar = brick.centerY - rig.camera.position.y;
        const dzFar = brick.centerZ - rig.camera.position.z;
        rig.state.yaw = Math.atan2(-dxFar, -dzFar);
        rig.state.pitch = Math.atan2(dyFar, Math.hypot(dxFar, dzFar));
        const farState = rig.step(4, 1 / 60);
        assert.equal(farState.canPickup, false, 'Must NOT allow grabbing brick from 2.0m away');

        // Step right up to table edge (~1.05m horizontal) looking straight at brick
        rig.teleport(brick.centerX, 0, brick.centerZ + 1.05, 0, 0);
        rig.camera.lookAt(targetVec);
        const dxNear = brick.centerX - rig.camera.position.x;
        const dyNear = brick.centerY - rig.camera.position.y;
        const dzNear = brick.centerZ - rig.camera.position.z;
        rig.state.yaw = Math.atan2(-dxNear, -dzNear);
        rig.state.pitch = Math.atan2(dyNear, Math.hypot(dxNear, dzNear));
        const nearState = rig.step(4, 1 / 60);
        assert.equal(nearState.canPickup, true, 'Must allow grabbing brick when standing right against table');
      } finally {
        rig.dispose();
      }
    });

    it('rejects pathological and unreachable coordinates in isPickupReachable', () => {
      const rig = createFullSceneRig();
      try {
        const scratch: ColliderBox[] = [];
        assert.equal(isPickupReachable(Number.NaN, 0.8, 0, 0.04, 0.13, rig.built.colliders, scratch), false);
        assert.equal(isPickupReachable(0, Number.POSITIVE_INFINITY, 0, 0.04, 0.13, rig.built.colliders, scratch), false);
        assert.equal(isPickupReachable(999, 0.8, 0, 0.04, 0.13, rig.built.colliders, scratch), false);
        assert.equal(isPickupReachable(0, -1, 0, 0.04, 0.13, rig.built.colliders, scratch), false);
        assert.equal(isPickupReachable(0, 99, 0, 0.04, 0.13, rig.built.colliders, scratch), false);
        // Embedded deep inside outer wall
        assert.equal(isPickupReachable(14.6, 1.0, 0, 0.04, 0.13, rig.built.colliders, scratch), false);
      } finally {
        rig.dispose();
      }
    });

    it('survives 40 pickup/drop cycles including wall corners, crouching, and pathological deltas', () => {
      const rig = createFullSceneRig();
      try {
        const brick = rig.built.pickups[0];
        const pickupHandler = (
          rig.controller as unknown as {
            systems: {
              pickup: {
                tryInteract: (c: THREE.PerspectiveCamera, r: THREE.Raycaster, p: PickupItem[]) => boolean;
                tryDrop: (s: unknown, col: ColliderBox[]) => boolean;
                updateWorldDrops: (dt: number, col: ColliderBox[]) => void;
                immobilizeItemInTrap: (item: PickupItem, x: number, y: number, z: number) => void;
                heldPivot: THREE.Group;
              };
            };
          }
        ).systems.pickup;

        const spots: Array<[number, number, number, number]> = [
          [13.6, 0, 13.6, Math.PI * 0.75],
          [-13.6, 0, -13.6, -Math.PI * 0.25],
          [0, 3.36, 0, 0],
          [brick.spawnX ?? 0, 0, (brick.spawnZ ?? 0) + 1.0, 0],
        ];

        for (let i = 0; i < 40; i++) {
          const [sx, sy, sz, syaw] = spots[i % spots.length];
          rig.teleport(sx, sy, sz, syaw, -0.35);
          if (i % 2 === 0) rig.tapKey('KeyC');
          rig.step(2, 1 / 60);

          // Force aim cleanly onto brick if unheld
          if (!brick.isHeld) {
            rig.state.posX = brick.centerX;
            rig.state.posZ = brick.centerZ + 0.9;
            rig.state.feetY = Math.max(0, brick.centerY - 0.8);
            rig.state.yaw = 0;
            rig.state.pitch = -0.5;
            rig.step(2, 1 / 60);
            const rc = new THREE.Raycaster();
            pickupHandler.tryInteract(rig.camera, rc, rig.built.pickups);
          }

          if (brick.isHeld) {
            assert.equal(pickupHandler.heldPivot.children.length, 1);
            pickupHandler.tryDrop(rig.state, rig.built.colliders);
            assert.equal(pickupHandler.heldPivot.children.length, 0);
          }

          // Mix pathological drop step deltas
          if (i % 7 === 0) pickupHandler.updateWorldDrops(Number.NaN, rig.built.colliders);
          if (i % 9 === 0) pickupHandler.updateWorldDrops(-0.5, rig.built.colliders);
          if (i % 11 === 0) pickupHandler.updateWorldDrops(10.0, rig.built.colliders);
          rig.step(12, 1 / 60);

          assert.ok(Number.isFinite(brick.centerX) && Number.isFinite(brick.centerY) && Number.isFinite(brick.centerZ));
          assert.ok(brick.centerY >= 0, `Brick clipped underground: y=${brick.centerY}`);
          assert.ok(Math.abs(brick.centerX) <= 15 && Math.abs(brick.centerZ) <= 15);
        }

        // Trap immobilization test
        pickupHandler.immobilizeItemInTrap(brick, 0, 0, 2);
        assert.ok(Number.isFinite(brick.centerY) && brick.centerY >= 0.02);
        assert.equal(brick.hitMesh.visible, true);
      } finally {
        rig.dispose();
      }
    });
  });

  describe('3. Sound, Vision & Door Edge-Case Torture', () => {
    it('keeps evaluateSoundHearing finite under extreme hearingScale, NaN inputs, and wall occlusion', () => {
      const rig = createFullSceneRig();
      try {
        const cfg = resolveEnemyAIConfig();
        const buf: ColliderBox[] = [];
        const baseEvent = { x: 4, y: 0, z: 4, radius: 12, loudness: 0.8, kind: 'item_drop' as const };

        for (const scale of [0, 0.5, 1, 1.4, 100, Number.NaN, -5]) {
          const res = evaluateSoundHearing(0, 0, 0, baseEvent, rig.built.colliders, buf, cfg, scale);
          assert.ok(Number.isFinite(res.distance));
          assert.ok(Number.isFinite(res.effectiveRadius));
          if (!Number.isFinite(scale) || scale <= 0) {
            assert.equal(res.heard, false);
          }
        }

        const impactZero = computeItemImpactNoise(Number.NaN, 'surface');
        assert.ok(Number.isFinite(impactZero.radius) && Number.isFinite(impactZero.loudness));
        const impactHigh = computeItemImpactNoise(999, 'wall');
        assert.ok(Number.isFinite(impactHigh.radius) && Number.isFinite(impactHigh.loudness));
      } finally {
        rig.dispose();
      }
    });

    it('keeps detectPlayer honest under max Deranged sightRangeScale and pathological inputs', () => {
      const rig = createFullSceneRig();
      try {
        const cfg = resolveEnemyAIConfig();
        const buf: ColliderBox[] = [];
        const out = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity };

        // Never sees hidden player even with absurd scale
        detectPlayer(
          0, 0, 0, 0,
          makePlayerTarget({ posX: 0, feetY: 0, posZ: 1, isHidden: true }),
          rig.built.colliders, buf, cfg, out, 0, 0, false, false, false, true, true, 99,
        );
        assert.equal(out.visible, false);

        // NaN inputs fail safely
        detectPlayer(
          Number.NaN, 0, 0, 0,
          makePlayerTarget({ posX: 0, feetY: 0, posZ: 1 }),
          rig.built.colliders, buf, cfg, out, Number.NaN, Number.NaN, false, false, false, false, false, Number.NaN,
        );
        assert.equal(out.visible, false);

        // Solid wall collider blocks sight even at 1.2x Deranged scale
        const wall: ColliderBox = { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: 1.9, maxZ: 2.1 };
        detectPlayer(
          0, 0, 0, 0,
          makePlayerTarget({ posX: 0, feetY: 0, posZ: 5 }),
          [wall], buf, cfg, out, 0, 0, false, false, false, true, true, 1.2,
        );
        assert.equal(out.visible, false, 'Wall must block LOS even at max Deranged sight scale');
      } finally {
        rig.dispose();
      }
    });

    it('survives rapid door toggling while AI tries to open and walk through the doorway', () => {
      const rig = createFullSceneRig();
      try {
        const door = rig.built.doors[0];
        assert.ok(door, 'Expected at least one door in scene');
        const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
        ai.setSpawnPosition(door.centerX, door.centerZ - 1.5, 0);
        ai.forceState('chase');

        for (let i = 0; i < 360; i++) {
          if (i % 12 === 0) {
            door.isOpen = !door.isOpen;
            door.closedCollider.disabled = door.isOpen;
            door.openPosCollider.disabled = !door.isOpen;
          }
          const snap = ai.update(1 / 60, makePlayerTarget({
            posX: door.centerX,
            feetY: 0,
            posZ: door.centerZ + 2.5,
          }));
          assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.y) && Number.isFinite(snap.z));
          assert.ok(Math.abs(snap.x) <= 15 && Math.abs(snap.z) <= 15);
        }
      } finally {
        rig.dispose();
      }
    });
  });

  describe('4. Action-Spam, Camera Clamp & Dispose Idempotency Torture', () => {
    it('survives simultaneous action-key spam, max mouse look deltas, blur, and crouch-squint under table', () => {
      const rig = createFullSceneRig();
      try {
        resetControllerConstants();
        const rng = makeRng(0x1337c0de);
        const actions = ['KeyE', 'KeyF', 'KeyR', 'KeyC', 'KeyQ', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];

        for (let i = 0; i < 1500; i++) {
          if (i % 3 === 0) {
            const k = actions[Math.floor(rng() * actions.length)];
            if (rng() < 0.5) rig.keyDown(k, rng() < 0.2);
            else rig.keyUp(k);
          }
          if (i % 7 === 0) {
            // Extreme mouse look spikes
            rig.look((rng() - 0.5) * 2000, (rng() - 0.5) * 2000);
          }
          if (i % 113 === 0) {
            rig.releaseAllKeys();
          }
          const pub = rig.step(1, 1 / 60);
          assertAllFinite(rig, `frame=${i}`);
          assert.ok(rig.state.currentFov >= 15 && rig.state.currentFov <= 120, `FOV exploded: ${rig.state.currentFov}`);
          assert.ok(Math.abs(rig.state.pitch) <= CONTROLLER_CONSTANTS.MAX_PITCH + 0.01, `Pitch escaped clamp: ${rig.state.pitch}`);
          assert.ok(rig.state.feetY >= -0.05 && rig.state.feetY <= 6.5, `Height escaped bounds: ${rig.state.feetY}`);
          assert.ok(Math.abs(rig.state.posX) <= 14.8 && Math.abs(rig.state.posZ) <= 14.8, `XZ escaped arena`);

          if (
            !pub.isHiding &&
            !pub.isVaulting &&
            !pub.isClimbing
          ) {
            const pen = maxHorizontalPenetration(
              rig.state.posX,
              rig.state.feetY,
              rig.state.posZ,
              rig.state.currentHeight,
              rig.built.colliders,
            );
            assert.ok(pen.depth < 0.14, `Deep wall clip depth=${pen.depth.toFixed(3)} at frame ${i}`);
          }
        }
      } finally {
        rig.dispose();
      }
    });

    it('keeps controller.dispose() idempotent without throwing', () => {
      const rig = createFullSceneRig();
      rig.controller.dispose();
      assert.doesNotThrow(() => rig.controller.dispose());
      rig.built.dispose();
      rig.env.restore();
    });
  });
});
