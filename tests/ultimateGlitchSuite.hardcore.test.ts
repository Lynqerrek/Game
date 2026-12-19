import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { resolveEnemyAIConfig } from '../src/engine/ai/config';
import { EnemyGazeController } from '../src/engine/ai/gaze';
import { EnemyNavGrid } from '../src/engine/ai/navGrid';
import { computeItemImpactNoise } from '../src/engine/ai/sound';
import { detectPlayer } from '../src/engine/ai/vision';
import { createBedEnterFrames, createBedExitFrames } from '../src/engine/controller/bedFrames';
import { createDoubleEnterFrames, createDoubleExitFrames, createSingleEnterFrames, createSingleExitFrames } from '../src/engine/controller/cabinetFrames';
import { createChestEnterFrames, createChestExitFrames } from '../src/engine/controller/chestFrames';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import { createHermiteCursor, evalHermiteField, prepareHermiteCursor, TimedFrame } from '../src/engine/controller/curves';
import { createLockerEnterFrames, createLockerExitFrames } from '../src/engine/controller/lockerFrames';
import { wrapAngleDiff } from '../src/engine/controller/math';
import { LADDER_DOWN_FRAMES, LADDER_FRAMES } from '../src/engine/controller/ladderFrames';
import type { DropImpactEvent } from '../src/engine/controller/pickupDrop';
import { VAULT_FRAMES } from '../src/engine/controller/vaultFrames';
import type { ColliderBox } from '../src/engine/types';
import {
  clearRegisteredMods,
  composeMods,
  DEFAULT_CONTROLLER_CONSTANTS,
  registerMod,
  resetControllerConstants,
} from '../src/engine/modding';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import { assertAllFinite, createFullSceneRig, maxHorizontalPenetration } from './helpers/testHarness';

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function assertValidFrameTable<T extends TimedFrame>(name: string, frames: ReadonlyArray<T>): void {
  assert.ok(frames.length >= 2, `${name}: needs at least 2 keyframes`);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    assert.ok(Number.isFinite(f.t), `${name}[${i}]: non-finite t`);
    if (i > 0) {
      assert.ok(f.t > frames[i - 1].t, `${name}[${i}]: timestamps must strictly increase (${frames[i - 1].t} -> ${f.t})`);
    }
    for (const [k, val] of Object.entries(f)) {
      if (typeof val === 'number') {
        assert.ok(Number.isFinite(val), `${name}[${i}].${k} is non-finite: ${val}`);
      }
    }
  }
  const cursor = createHermiteCursor();
  const keys = Object.keys(frames[0]).filter((k) => k !== 't' && typeof (frames[0] as Record<string, unknown>)[k] === 'number');
  const endT = frames[frames.length - 1].t;
  for (const t of [-10, 0, endT * 0.25, endT * 0.5, endT * 0.75, endT, endT + 10]) {
    prepareHermiteCursor(frames, t, cursor);
    for (const k of keys) {
      const val = evalHermiteField(
        frames as unknown as ReadonlyArray<TimedFrame & Record<string, number>>,
        cursor,
        k,
      );
      assert.ok(Number.isFinite(val), `${name} eval(${k}, t=${t}) returned ${val}`);
    }
  }
}

describe('Ultimate Glitch & Invariant Suite', () => {
  // ---------------------------------------------------------------------------
  // 1. Keyframe curves & math angle helpers
  // ---------------------------------------------------------------------------
  it('validates every Hermite keyframe curve table and wrapAngleDiff across extreme inputs', () => {
    assertValidFrameTable('lockerEnter', createLockerEnterFrames());
    assertValidFrameTable('lockerExit', createLockerExitFrames());
    assertValidFrameTable('cabinetSingleEnter', createSingleEnterFrames());
    assertValidFrameTable('cabinetSingleExit', createSingleExitFrames());
    assertValidFrameTable('cabinetDoubleEnter', createDoubleEnterFrames());
    assertValidFrameTable('cabinetDoubleExit', createDoubleExitFrames());
    assertValidFrameTable('bedEnter', createBedEnterFrames());
    assertValidFrameTable('bedExit', createBedExitFrames());
    assertValidFrameTable('chestEnter', createChestEnterFrames());
    assertValidFrameTable('chestExit', createChestExitFrames());
    assertValidFrameTable('vault', VAULT_FRAMES);
    assertValidFrameTable('ladderUp', LADDER_FRAMES);
    assertValidFrameTable('ladderDown', LADDER_DOWN_FRAMES);

    const angles = [0, Math.PI, -Math.PI, Math.PI * 2, -Math.PI * 2, 1000 * Math.PI, -999.3 * Math.PI];
    for (const a of angles) {
      for (const b of angles) {
        const d = wrapAngleDiff(a, b);
        assert.ok(Number.isFinite(d), `wrapAngleDiff(${a}, ${b}) non-finite`);
        assert.ok(d >= -Math.PI - 1e-9 && d <= Math.PI + 1e-9, `wrapAngleDiff(${a}, ${b}) out of [-PI, PI]: ${d}`);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Panicked hiding edge cases: held items, calm reset, toggle spam, bad dt, bed slide, live AI integration
  // ---------------------------------------------------------------------------
  it('handles panicked hiding with held item, calm reset after panic exit, rapid chase flipping, bad dt, and live AI', () => {
    const rig = createFullSceneRig();
    try {
      const locker = rig.built.lockers[0];
      const bed = rig.built.beds[0];
      const cab = rig.built.cabinets[0];
      const chest = rig.built.chests[0];
      const item = rig.built.pickups[0];

      // Pick up item first
      rig.teleport(item.centerX, 0, item.centerZ + 1.15, 0, Math.atan2(item.centerY - 1.49, 1.15));
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);

      // Panicked enter locker while holding item + hostile dt + rapid chase flipping
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      rig.controller.setChased(true);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 140; i++) {
        rig.controller.setChased(i % 2 === 0);
        if (i === 5) rig.step(1, 0);
        if (i === 6) rig.step(1, -0.2);
        if (i === 7) rig.step(1, Number.NaN);
        const ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `panic locker held frame ${i}`);
        assert.ok(
          Math.abs(locker.doorPivot.rotation.y) <= (108 * Math.PI) / 180 + 1e-4,
          `Locker door angle over-rotated: ${locker.doorPivot.rotation.y}`,
        );
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(rig.lastPublicState.isHiding, true);
      assert.equal(rig.lastPublicState.hasHeldItem, true);
      assert.equal(rig.controller.isViewModelVisible(), false, 'Held item must hide while inside locker');
      assert.ok(Math.abs(locker.doorPivot.rotation.y) < 1e-4);

      // Stay safe inside until panic breath decays completely
      rig.controller.setChased(false);
      const calmDecayStart = rig.state.idleBreathPhase;
      rig.step(600, 1 / 60); // 10 seconds safe
      assert.ok(rig.state.idleBreathPhase > calmDecayStart);
      assertAllFinite(rig, 'after calm decay');

      // Calm exit -> held item reappears intact
      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        if (!rig.step(1, 1 / 60).isLockerAnimating) break;
      }
      rig.step(25, 1 / 60);
      assert.equal(rig.lastPublicState.isHiding, false);
      assert.equal(rig.controller.isViewModelVisible(), true, 'Held item must reappear after panicked hide');
      assert.equal(locker.doorCollider.disabled, false);

      // Verify calm re-entry does NOT leak leftover panic (timing matches calm, zero stale panic)
      const origRand = Math.random;
      Math.random = () => 0.5;
      try {
        rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
        rig.controller.setChased(false);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        let calmFrames = 0;
        for (let i = 0; i < 180; i++) {
          calmFrames++;
          if (!rig.step(1, 1 / 60).isLockerAnimating) break;
        }
        assert.ok(calmFrames >= 65, `Expected calm locker entry duration (>=65f), got ${calmFrames}f`);
        rig.tapKey('KeyE');
        for (let i = 0; i < 180 && rig.step(1, 1 / 60).isLockerAnimating; i++) {}
      } finally {
        Math.random = origRand;
      }

      // Panicked enter under bed + slide left/right within bounds + RMB squint inside + exit
      rig.teleport(bed.centerX + bed.sideX * (bed.halfW + 0.7), 0, bed.centerZ, Math.PI * 0.5, -0.45);
      rig.controller.setChased(true);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 160 && rig.step(1, 1 / 60).isBedAnimating; i++) {}
      assert.equal(rig.lastPublicState.isBedHiding, true);
      rig.env.canvasElement.emit('pointerdown', { button: 2 });
      rig.keyDown('KeyD');
      rig.step(60, 1 / 60);
      rig.keyUp('KeyD');
      rig.keyDown('KeyA');
      rig.step(60, 1 / 60);
      rig.keyUp('KeyA');
      rig.step(40, 1 / 60); // idle stressed breath while squinted
      assertAllFinite(rig, 'panic bed slide + squint');
      assert.ok(Math.abs(rig.state.posZ - bed.centerZ) <= bed.halfL - CONTROLLER_CONSTANTS.BED_SLIDE_EDGE_MARGIN + 0.02);
      rig.env.windowTarget.emit('pointerup', { button: 2 });
      rig.tapKey('KeyE');
      for (let i = 0; i < 160 && rig.step(1, 1 / 60).isBedAnimating; i++) {}
      assert.equal(rig.lastPublicState.isBedHiding, false);
      rig.step(30, 1 / 60);
      assert.ok(Math.abs(rig.camera.zoom - 1) < 0.05, 'Squint zoom must restore after exiting bed');

      // 5 consecutive panicked hide cycles on cabinet & chest verifying zero anchor drift & closed doors/lids
      const baseCabCheck = () => {
        assert.equal(cab.doorCollider.disabled, false);
        assert.ok(Math.abs(cab.leftDoorPivot.rotation.y) < 1e-4);
      };
      const baseChestCheck = () => {
        assert.equal(chest.lidCollider.disabled, false);
        assert.ok(Math.abs(chest.lidPivot.rotation.x) < 1e-4);
      };
      for (let c = 0; c < 5; c++) {
        rig.controller.setChased(c % 2 === 0);
        rig.teleport(cab.centerX + cab.outX * 1.4, 0, cab.centerZ + cab.outZ * 1.4, cab.intoYaw, -0.4);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        for (let i = 0; i < 160 && rig.step(1, 1 / 60).isCabinetAnimating; i++) {}
        assert.equal(rig.lastPublicState.isHiding, true);
        rig.tapKey('KeyE');
        for (let i = 0; i < 160 && rig.step(1, 1 / 60).isCabinetAnimating; i++) {}
        assert.equal(rig.lastPublicState.isHiding, false);
        baseCabCheck();

        rig.teleport(chest.centerX + chest.outX * chest.frontAnchorDist, 0, chest.centerZ + chest.outZ * chest.frontAnchorDist, chest.intoYaw, -0.55);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        for (let i = 0; i < 160 && rig.step(1, 1 / 60).isChestAnimating; i++) {}
        assert.equal(rig.lastPublicState.isChestHiding, true);
        rig.tapKey('KeyE');
        for (let i = 0; i < 160 && rig.step(1, 1 / 60).isChestAnimating; i++) {}
        assert.equal(rig.lastPublicState.isChestHiding, false);
        baseChestCheck();
      }

      // Live AI integration: AI spots player -> chased -> dives into locker -> AI drops to search
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: locker.centerX + locker.outX * 4.5, z: locker.centerZ + locker.outZ * 4.5, pause: 5 },
          { x: locker.centerX + locker.outX * 2.0, z: locker.centerZ + locker.outZ * 2.0, pause: 5 },
        ],
      });
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      rig.step(2, 1 / 60);
      let snap = ai.update(1 / 60, rig.controller.getPlayerPose());
      for (let i = 0; i < 40 && snap.state !== 'chase'; i++) {
        snap = ai.update(1 / 60, rig.controller.getPlayerPose());
      }
      assert.equal(snap.state, 'chase');
      rig.controller.setChased(true);
      rig.tapKey('Space');
      for (let i = 0; i < 140; i++) {
        const ps = rig.step(1, 1 / 60);
        snap = ai.update(1 / 60, rig.controller.getPlayerPose());
        rig.controller.setChased(snap.enabled && !snap.ghostMode && snap.state === 'chase');
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(rig.lastPublicState.isHiding, true);
      for (let i = 0; i < 240 && snap.state === 'chase'; i++) {
        snap = ai.update(1 / 60, rig.controller.getPlayerPose());
      }
      assert.notEqual(snap.state, 'chase', 'AI must drop chase once player stays sealed inside locker');
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Double-dispose & zombie listener safety
  // ---------------------------------------------------------------------------
  it('survives double dispose and ignores all DOM/input events fired after dispose', () => {
    const rig = createFullSceneRig();
    const enemyMesh = buildEnemyMesh(rig.scene, { fovHalfAngleRad: 1.08, sightRange: 12.2 });

    rig.controller.dispose();
    rig.controller.dispose();
    enemyMesh.dispose();
    enemyMesh.dispose();
    rig.built.dispose();
    rig.built.dispose();

    const prevX = rig.state.posX;
    const prevYaw = rig.state.yaw;
    assert.doesNotThrow(() => {
      rig.keyDown('KeyW');
      rig.keyDown('KeyE');
      rig.keyDown('KeyC');
      rig.keyDown('KeyQ');
      rig.look(300, -150);
      rig.env.canvasElement.emit('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
      rig.env.canvasElement.emit('pointerdown', { button: 2 });
      rig.env.windowTarget.emit('pointermove', { pointerId: 1, clientX: 200, clientY: 100 });
      rig.env.windowTarget.emit('pointerup', { button: 0, pointerId: 1 });
      rig.env.windowTarget.emit('pointerup', { button: 2 });
      rig.env.windowTarget.emit('blur');
      rig.env.documentTarget.emit('visibilitychange');
      rig.env.documentTarget.emit('pointerlockchange');
    });
    assert.equal(rig.state.posX, prevX);
    assert.equal(rig.state.yaw, prevYaw);
    rig.env.restore();
  });

  // ---------------------------------------------------------------------------
  // 4. Doors: bidirectional swing away, rapid spam, AI passing through doorway
  // ---------------------------------------------------------------------------
  it('swings doors away from both sides, survives 20 toggle cycles, and lets AI walk through', () => {
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];

      // South side open -> positive swing
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 60 && rig.step(1, 1 / 60).isDoorAnimating; i++) {}
      const southAngle = door.doorPivot.rotation.y;
      assert.ok(southAngle > 0.5, `South open should swing +Y, got ${southAngle}`);

      // Close
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, Math.PI * 0.14, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 60 && rig.step(1, 1 / 60).isDoorAnimating; i++) {}
      assert.equal(door.isOpen, false);
      assert.ok(Math.abs(door.doorPivot.rotation.y) < 1e-3);

      // North side open -> opposite swing direction
      rig.teleport(door.centerX, 0, door.centerZ - 1.1, Math.PI, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 60 && rig.step(1, 1 / 60).isDoorAnimating; i++) {}
      const northAngle = door.doorPivot.rotation.y;
      assert.ok(northAngle < -0.5, `North open should swing -Y away from player, got ${northAngle}`);
      assert.ok(Math.sign(southAngle) !== Math.sign(northAngle));

      // Rapid open/close spam (20 taps interleaved with animation)
      for (let c = 0; c < 20; c++) {
        rig.tapKey('KeyE');
        rig.step(6, 1 / 60);
        assertAllFinite(rig, `door spam ${c}`);
        assert.ok(Math.abs(door.doorPivot.rotation.y) <= Math.PI * 0.7);
      }
      for (let i = 0; i < 80; i++) rig.step(1, 1 / 60);
      assert.equal(door.isAnimating, false);
      assert.equal(door.closedCollider.disabled, door.isOpen, 'closedCollider must match !isOpen after spam');

      // Ensure door is closed, then send AI across doorway
      if (door.isOpen) {
        rig.teleport(door.centerX, 0, door.centerZ - 1.1, Math.PI - Math.PI * 0.14, -0.1);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        for (let i = 0; i < 80 && rig.step(1, 1 / 60).isDoorAnimating; i++) {}
      }
      assert.equal(door.isOpen, false);

      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: door.centerX, z: door.centerZ + 3.0, pause: 0.1 },
          { x: door.centerX, z: door.centerZ - 3.0, pause: 0.1 },
        ],
      });
      const hidden = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
      let crossedNorth = false;
      for (let i = 0; i < 420; i++) {
        const s = ai.update(1 / 60, hidden);
        assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));
        if (s.z < door.centerZ - 1.0) {
          crossedNorth = true;
          break;
        }
      }
      assert.equal(crossedNorth, true, 'AI must open and cross straight through closed doorway');
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Input glitches: repeat suppression, opposing keys, mid-action blur, pointerlock loss, wrong pointerId
  // ---------------------------------------------------------------------------
  it('suppresses key repeat spam, cancels opposing keys, and survives blur & pointerlock loss mid-action', () => {
    const rig = createFullSceneRig();
    try {
      // Held repeat on KeyC must not rapidly flip crouch
      rig.teleport(-1.5, 0, 10.0, 0, 0);
      rig.keyDown('KeyC', false);
      rig.keyDown('KeyC', true);
      rig.keyDown('KeyC', true);
      rig.keyDown('KeyC', true);
      rig.keyUp('KeyC');
      rig.step(20, 1 / 60);
      assert.equal(rig.state.wantCrouch, true, 'Repeat KeyC events must not toggle crouch back off');
      rig.tapKey('KeyC');
      rig.step(20, 1 / 60);
      assert.equal(rig.state.wantCrouch, false);

      // Simultaneous opposing movement keys cancel cleanly
      rig.keyDown('KeyW');
      rig.keyDown('KeyS');
      rig.keyDown('KeyA');
      rig.keyDown('KeyD');
      rig.step(30, 1 / 60);
      assertAllFinite(rig, 'opposing keys');
      assert.ok(Math.hypot(rig.state.velX, rig.state.velZ) < 0.05, 'Opposing WASD must cancel velocity');
      rig.releaseAllKeys();

      // Unlocked pointer drag must ignore mismatched pointerId
      rig.env.documentTarget.pointerLockElement = null;
      rig.env.documentTarget.emit('pointerlockchange');
      const yaw0 = rig.state.yaw;
      rig.env.canvasElement.emit('pointerdown', { button: 0, pointerId: 11, clientX: 100, clientY: 100 });
      rig.env.windowTarget.emit('pointermove', { pointerId: 99, clientX: 500, clientY: 100 });
      rig.step(1, 1 / 60);
      assert.equal(rig.state.yaw, yaw0, 'Wrong pointerId must not rotate camera');
      rig.env.windowTarget.emit('pointerup', { button: 0, pointerId: 11 });

      // Blur + pointerlock loss mid-vault must finish vault without soft-locking controls
      rig.env.documentTarget.pointerLockElement = rig.env.canvasElement;
      rig.env.documentTarget.emit('pointerlockchange');
      rig.teleport(0, 0, 2.98, 0, -0.15);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      assert.equal(rig.step(5, 1 / 60).isVaulting, true);
      rig.env.windowTarget.emit('blur');
      rig.env.documentTarget.exitPointerLock();
      for (let i = 0; i < 120 && rig.step(1, 1 / 60).isVaulting; i++) {}
      assert.equal(rig.lastPublicState.isVaulting, false, 'Vault must finish cleanly after blur & unlock');
      rig.keyDown('KeyW');
      const beforeZ = rig.state.posZ;
      rig.step(20, 1 / 60);
      assert.ok(Math.abs(rig.state.posZ - beforeZ) > 0.1, 'Movement must work normally after mid-vault blur');
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 6. External circle collider pushout (Enemy <-> Player)
  // ---------------------------------------------------------------------------
  it('safely handles resolveExternalCircleCollider across overlap, elevation, hiding, vaulting, corners, and NaN', () => {
    const rig = createFullSceneRig();
    try {
      // Exact overlap (distSq === 0) pushes cleanly without NaN
      rig.teleport(0, 0, 7.0, 0, 0);
      rig.controller.resolveExternalCircleCollider(0, 0, 7.0, 0.35, 1.8);
      assertAllFinite(rig, 'exact overlap pushout');
      assert.ok(Math.hypot(rig.state.posX - 0, rig.state.posZ - 7.0) >= CONTROLLER_CONSTANTS.RADIUS + 0.34);

      // Different elevation (balcony y=3.36 vs ground y=0) must NOT push
      rig.teleport(0, 0, 7.0, 0, 0);
      rig.controller.resolveExternalCircleCollider(0, 3.36, 7.0, 0.4, 1.8);
      assert.equal(rig.state.posX, 0);
      assert.equal(rig.state.posZ, 7.0);

      // Non-finite enemy coordinates must NOT corrupt player state
      rig.controller.resolveExternalCircleCollider(Number.NaN, 0, Number.POSITIVE_INFINITY, 0.4, 1.8);
      rig.controller.resolveExternalCircleCollider(0, Number.NaN, 7.0, Number.NaN, 1.8);
      assertAllFinite(rig, 'NaN external collider');

      // Tight corner squeeze: enemy pushes player directly into arena wall corner (-14.7, +14.7)
      rig.teleport(-14.2, 0, 14.2, 0, 0);
      for (let i = 0; i < 30; i++) {
        rig.controller.resolveExternalCircleCollider(-13.85, 0, 13.85, 0.4, 1.8);
        assertAllFinite(rig, `corner squeeze ${i}`);
        const pen = maxHorizontalPenetration(rig.state.posX, rig.state.feetY, rig.state.posZ, rig.state.currentHeight, rig.built.colliders);
        assert.ok(pen.depth < 0.02, `Enemy push clipped player into wall corner: ${pen.depth}`);
      }

      // Must NOT push while vaulting or hiding inside locker
      rig.teleport(0, 0, 2.98, 0, -0.15);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      rig.step(8, 1 / 60);
      const vx = rig.state.posX;
      const vz = rig.state.posZ;
      rig.controller.resolveExternalCircleCollider(vx, 0, vz, 0.5, 2.0);
      assert.equal(rig.state.posX, vx);
      assert.equal(rig.state.posZ, vz);
      for (let i = 0; i < 120 && rig.step(1, 1 / 60).isVaulting; i++) {}

      const locker = rig.built.lockers[0];
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 150 && rig.step(1, 1 / 60).isLockerAnimating; i++) {}
      const hx = rig.state.posX;
      const hz = rig.state.posZ;
      rig.controller.resolveExternalCircleCollider(hx, 0, hz, 0.5, 2.0);
      assert.equal(rig.state.posX, hx);
      assert.equal(rig.state.posZ, hz);
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 7. Pickup/Drop extremes: empty Q, vertical pitch, balcony fall, stairs, NaN recovery, impact queue drain
  // ---------------------------------------------------------------------------
  it('survives pickup/drop extremes: empty Q, vertical pitches, balcony drop, stairs, NaN recovery, and drain semantics', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      const impacts: DropImpactEvent[] = [];

      // Empty-hand Q spam
      for (let i = 0; i < 10; i++) {
        rig.tapKey('KeyQ');
        rig.step(1, 1 / 60);
      }
      assert.equal(rig.lastPublicState.hasHeldItem, false);
      assert.equal(rig.controller.drainItemImpactEvents(impacts), 0);

      const pickItem = () => {
        rig.teleport(item.centerX, 0, item.centerZ + 1.0, 0, Math.atan2(item.centerY - 1.49, 1.0));
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      };

      // Straight down and straight up throws
      for (const pitch of [-Math.PI * 0.495, Math.PI * 0.495]) {
        pickItem();
        rig.teleport(0, 0, 7.5, 0, pitch);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyQ');
        for (let i = 0; i < 120; i++) {
          rig.step(1, 1 / 60);
          assertAllFinite(rig, `extreme pitch=${pitch} frame ${i}`);
          if (!rig.controller.isItemDropping()) break;
        }
        assert.equal(rig.controller.isItemDropping(), false);
        assert.ok(Number.isFinite(item.centerX) && Number.isFinite(item.centerY) && Number.isFinite(item.centerZ));
        assert.ok(item.centerY >= 0.02 && item.centerY <= 2.5);
        const count = rig.controller.drainItemImpactEvents(impacts);
        assert.ok(count >= 1, `Expected impact event on pitch=${pitch}`);
        for (const ev of impacts) {
          assert.ok(Number.isFinite(ev.x) && Number.isFinite(ev.y) && Number.isFinite(ev.z) && Number.isFinite(ev.speed));
        }
        impacts.length = 0;
        assert.equal(rig.controller.drainItemImpactEvents(impacts), 0, 'Second drain must return 0');
      }

      // Drop off 3.36m balcony edge -> falls all the way to ground y~0.04, emits impact only near floor
      pickItem();
      rig.teleport(9.6, 3.36, -3.5, Math.PI * 0.5, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      let impactWhileHigh = false;
      let totalImpacts = 0;
      for (let i = 0; i < 150; i++) {
        rig.step(1, 1 / 60);
        const c = rig.controller.drainItemImpactEvents(impacts);
        if (c > 0) {
          totalImpacts += c;
          for (const ev of impacts) {
            if (ev.y > 0.6 && ev.y < 3.0) impactWhileHigh = true;
          }
          impacts.length = 0;
        }
        if (!rig.controller.isItemDropping()) break;
      }
      assert.equal(impactWhileHigh, false, 'Item must not emit phantom mid-air impact events');
      assert.ok(totalImpacts >= 1);
      assert.ok(
        item.centerY >= 0.03 && item.centerY <= 0.12,
        `Expected balcony throw to reach ground floor (0.04 flat / 0.11 on edge), got ${item.centerY}`,
      );

      // Drop onto 3-step stairs (centered x=7.5, treads from z=3.6 -> 0.6)
      rig.teleport(item.centerX, 0, item.centerZ + 0.85, 0, Math.atan2(item.centerY - 1.49, 0.85));
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      rig.step(2, 1 / 60);
      rig.teleport(7.5, 0, 3.85, 0, -0.5);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 100 && rig.controller.isItemDropping(); i++) rig.step(1, 1 / 60);
      assert.ok(item.centerY >= 0.03 && item.centerY <= 0.82, `Item on stairs invalid y=${item.centerY}`);
      assert.ok(Number.isFinite(item.centerY));

      // NaN corruption on resting item triggers automatic safeAnchor recovery
      rig.teleport(0, 0, 7.5, 0, 0);
      rig.step(4, 1 / 60);
      const rBefore = rig.controller.getItemRecoveryCount();
      item.centerX = Number.NaN;
      item.centerY = Number.NaN;
      item.centerZ = Number.POSITIVE_INFINITY;
      rig.step(2, 1 / 60);
      assert.ok(rig.controller.getItemRecoveryCount() >= rBefore + 1, 'NaN item must auto-recover');
      assert.ok(
        Number.isFinite(item.centerX) && Number.isFinite(item.centerY) && Number.isFinite(item.centerZ),
        'Recovered item coordinates must all be finite',
      );
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 8. Chained fall stuns, stun+squint cleanup, extreme yaw wrapping, arena perimeter seal
  // ---------------------------------------------------------------------------
  it('survives chained hard landings, stun+squint cleanup, extreme yaw wraps, and perimeter wall seal', () => {
    const rig = createFullSceneRig();
    try {
      // Chained 3.36m balcony drops while holding RMB squint + WASD + crouch
      for (let drop = 0; drop < 2; drop++) {
        rig.teleport(9.6, 3.36, -3.5, 0.5, 0.2);
        rig.state.isGrounded = false;
        rig.state.fallPeakY = 3.36;
        rig.env.canvasElement.emit('pointerdown', { button: 2 });
        rig.keyDown('KeyW');
        let stunned = false;
        for (let i = 0; i < 240; i++) {
          const ps = rig.step(1, 1 / 60);
          assertAllFinite(rig, `chained drop ${drop} frame ${i}`);
          if (ps.isHardLanding) stunned = true;
          else if (stunned) break;
        }
        assert.equal(stunned, true, `Drop ${drop} must stun`);
        assert.ok(rig.state.limpTimer <= CONTROLLER_CONSTANTS.LIMP_MAX_DURATION);
        rig.env.windowTarget.emit('pointerup', { button: 2 });
        rig.releaseAllKeys();
      }
      rig.step(30, 1 / 60);
      assert.equal(rig.lastPublicState.isSquinting, false);
      assert.equal(rig.lastPublicState.isHardLanding, false);

      // Extreme yaw wrapping (±1000 * PI) must remain finite and move smoothly
      for (const yaw of [1000 * Math.PI, -1000 * Math.PI]) {
        rig.teleport(0, 0, 7.5, yaw, 0);
        rig.keyDown('KeyW');
        rig.step(20, 1 / 60);
        rig.keyUp('KeyW');
        assertAllFinite(rig, `extreme yaw=${yaw}`);
      }

      // Arena perimeter seal: all 4 cardinal walls + 4 corners at standing & crouched height
      const dirs: Array<[number, number, number]> = [
        [0, 0, 0],            // -Z
        [0, 0, Math.PI],      // +Z
        [0, 0, Math.PI * 0.5],// -X
        [0, 0, -Math.PI * 0.5], // +X
        [0, 0, Math.PI * 0.25],
        [0, 0, -Math.PI * 0.25],
        [0, 0, Math.PI * 0.75],
        [0, 0, -Math.PI * 0.75],
      ];
      for (const crouched of [false, true]) {
        for (const [, , yaw] of dirs) {
          rig.teleport(0, 0, 7.0, yaw, 0);
          rig.state.wantCrouch = crouched;
          rig.step(15, 1 / 60);
          rig.keyDown('KeyW');
          rig.step(500, 1 / 30); // push hard into boundary
          rig.keyUp('KeyW');
          assert.ok(
            Math.abs(rig.state.posX) <= 14.8 && Math.abs(rig.state.posZ) <= 14.8,
            `Breached perimeter (crouched=${crouched}, yaw=${yaw.toFixed(2)}): (${rig.state.posX.toFixed(2)}, ${rig.state.posZ.toFixed(2)})`,
          );
        }
      }
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 9. AI, Gaze, Vision, Sound & NavGrid hostile/edge-case fuzzing
  // ---------------------------------------------------------------------------
  it('hardens AI, gaze, vision, sound, and navgrid against NaN, Infinity, toggles, dead-center overlap, and impossible paths', () => {
    const rig = createFullSceneRig();
    try {
      const cfg = resolveEnemyAIConfig();
      const nav = new EnemyNavGrid(rig.built.colliders, cfg, undefined, rig.built.doors);
      nav.ensureBaked();

      // Out-of-bounds path query clamps safely inside arena (never NaN, never outside bounds)
      const outPath: Array<{ x: number; z: number }> = [];
      const oobFound = nav.findPath(0, 0, 500, -500, 0, outPath);
      if (oobFound) {
        assert.ok(outPath.length > 0);
        for (const wp of outPath) {
          assert.ok(Number.isFinite(wp.x) && Number.isFinite(wp.z));
          assert.ok(Math.abs(wp.x) <= 14.8 && Math.abs(wp.z) <= 14.8, `OOB fallback escaped arena: (${wp.x}, ${wp.z})`);
        }
      }
      outPath.length = 0;
      assert.equal(nav.findPath(Number.NaN, 0, 0, 0, 0, outPath), false);
      assert.equal(nav.findPath(0, 0, Number.POSITIVE_INFINITY, 0, 0, outPath), false);
      assert.equal(nav.findPath(0, 0, 0, 0, Number.NaN, outPath), false);
      assert.equal(nav.isWorldWalkable(Number.NaN, 0), false);
      assert.equal(nav.isWorldWalkable(999, 999), false);

      // Vision edge cases: dead-on-top, closed door blocks, open door clears
      const door = rig.built.doors[0];
      const vOut = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity };
      const visionBuf: ColliderBox[] = [];
      assert.doesNotThrow(() => {
        detectPlayer(
          0,
          0,
          0,
          0,
          { posX: 0, feetY: 0, posZ: 0, isCrouched: false, isHidden: false },
          rig.built.colliders,
          visionBuf,
          cfg,
          vOut,
          0,
          0,
        );
      });
      assert.equal(
        detectPlayer(
          door.centerX,
          0,
          door.centerZ + 2.5,
          Math.PI,
          { posX: door.centerX, feetY: 0, posZ: door.centerZ - 2.5, isCrouched: false, isHidden: false },
          rig.built.colliders,
          visionBuf,
          cfg,
          vOut,
          0,
          0,
        ).visible,
        false,
        'Closed door must block enemy sight',
      );
      door.isOpen = true;
      door.closedCollider.disabled = true;
      assert.equal(
        detectPlayer(
          door.centerX,
          0,
          door.centerZ + 2.5,
          Math.PI,
          { posX: door.centerX, feetY: 0, posZ: door.centerZ - 2.5, isCrouched: false, isHidden: false },
          rig.built.colliders,
          visionBuf,
          cfg,
          vOut,
          0,
          0,
        ).visible,
        true,
        'Open door must allow enemy sight',
      );
      door.isOpen = false;
      door.closedCollider.disabled = false;

      // Sound computation monotonicity & finite safety
      const s0 = computeItemImpactNoise(0, 'surface');
      const sNeg = computeItemImpactNoise(-5, 'surface');
      const sNaN = computeItemImpactNoise(Number.NaN, 'surface');
      const sInf = computeItemImpactNoise(Number.POSITIVE_INFINITY, 'wall');
      const sLow = computeItemImpactNoise(1.0, 'surface');
      const sHigh = computeItemImpactNoise(12.0, 'surface');
      for (const s of [s0, sNeg, sNaN, sInf, sLow, sHigh]) {
        assert.ok(Number.isFinite(s.radius) && s.radius >= 0);
        assert.ok(Number.isFinite(s.loudness) && s.loudness >= 0 && s.loudness <= 1.5);
      }
      assert.ok(sHigh.radius >= sLow.radius && sHigh.loudness >= sLow.loudness);

      // Gaze controller rapid target reversals & bad dt
      const gaze = new EnemyGazeController();
      const gazeOut = { eyeYawOffset: 0, eyePitch: 0, gazeYaw: 0, eyeBlink: 0, eyeFocus: 0 };
      for (let i = 0; i < 60; i++) {
        const res = gaze.update(
          {
            dt: i === 10 ? 0 : i === 11 ? -1 : i === 12 ? Number.NaN : 1 / 60,
            elapsed: i / 60,
            state: i % 2 === 0 ? 'chase' : 'search',
            prevState: i % 2 === 0 ? 'search' : 'patrol',
            bodyX: 0,
            bodyY: 0,
            bodyZ: 0,
            bodyYaw: (i % 2 === 0 ? 1 : -1) * 0.5,
            eyeHeight: cfg.eyeHeight,
            maxEyeYawRad: cfg.maxEyeYawRad,
            isPaused: false,
            isSearchArrived: i % 4 === 0,
            visionVisible: i % 3 === 0,
            visionDistance: 4,
            targetX: i % 2 === 0 ? 5 : -5,
            targetY: i % 4 === 0 ? 3.36 : 0.4,
            targetZ: 4,
            hasTarget: true,
            hasCornerLookAhead: i % 6 === 0,
            cornerX: 2,
            cornerZ: 2,
            sightRangeStand: cfg.sightRangeStand,
            leftBlocked: i % 5 === 0,
            rightBlocked: i % 7 === 0,
          },
          gazeOut,
        );
        assert.ok(Number.isFinite(res.gazeYaw) && Number.isFinite(res.eyePitch) && Number.isFinite(res.eyeBlink));
      }

      // SimpleEnemyAI hostile inputs, NaN alerts, rapid enable/ghost toggles during chase
      const ai = new SimpleEnemyAI(rig.built.colliders, { enabled: true, doors: rig.built.doors });
      assert.doesNotThrow(() => {
        ai.alertToNoise(Number.NaN, 0, { y: Number.NaN, radius: Number.POSITIVE_INFINITY, loudness: 99 });
        ai.alertToNoise(0, Number.NEGATIVE_INFINITY, { radius: -10, loudness: -5 });
        ai.alertToNoise(0, 0, { radius: 0, loudness: 0 });
      });

      const rng = createRng(0xcafebabe);
      for (let i = 0; i < 400; i++) {
        if (i % 45 === 0) ai.setEnabled(i % 90 === 0);
        if (i % 33 === 0) ai.setGhostMode(i % 66 === 0);
        const dt = i === 10 ? Number.NaN : i === 11 ? -5 : i === 12 ? Number.POSITIVE_INFINITY : 1 / 60;
        const player =
          i === 20
            ? { posX: Number.NaN, feetY: Number.NaN, posZ: 0, isCrouched: false, isHidden: false }
            : i === 21
              ? { posX: 0, feetY: -100, posZ: 0, isCrouched: false, isHidden: false }
              : { posX: (rng() - 0.5) * 18, feetY: rng() > 0.7 ? 3.36 : 0, posZ: (rng() - 0.5) * 18, isCrouched: rng() > 0.5, isHidden: rng() > 0.8 };
        const s = ai.update(dt, player);
        assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z), `AI non-finite pos at ${i}`);
        assert.ok(Number.isFinite(s.yaw) && Number.isFinite(s.gazeYaw) && Number.isFinite(s.eyePitch), `AI non-finite angle at ${i}`);
        if (!ai.isEnabled() || ai.isGhostMode()) {
          assert.equal(s.canAttack, false, 'Disabled/Ghost AI must never report canAttack');
        }
      }
    } finally {
      rig.dispose();
    }
  });

  // ---------------------------------------------------------------------------
  // 10. Modding cleanup & resting prop invariants
  // ---------------------------------------------------------------------------
  it('restores modding constants cleanly after duplicate registration/clearing and starts all hiding props sealed', () => {
    clearRegisteredMods();
    clearRegisteredMods();
    const u1 = registerMod({ id: 'dup', config: { constants: { WALK_SPEED: 3.3 } } });
    const u2 = registerMod({ id: 'dup', config: { constants: { WALK_SPEED: 5.5 } } });
    const composed = composeMods();
    assert.ok(composed.config.constants.WALK_SPEED > 0);
    u1();
    u2();
    clearRegisteredMods();
    resetControllerConstants();
    assert.equal(CONTROLLER_CONSTANTS.WALK_SPEED, DEFAULT_CONTROLLER_CONSTANTS.WALK_SPEED);

    const rig = createFullSceneRig();
    try {
      for (const l of rig.built.lockers) {
        assert.equal(l.doorCollider.disabled, false);
        assert.equal(l.doorPivot.rotation.y, 0);
      }
      for (const c of rig.built.cabinets) {
        assert.equal(c.doorCollider.disabled, false);
        assert.equal(c.leftDoorPivot.rotation.y, 0);
        if (c.rightDoorPivot) assert.equal(c.rightDoorPivot.rotation.y, 0);
      }
      for (const ch of rig.built.chests) {
        assert.equal(ch.lidCollider.disabled, false);
        assert.equal(ch.lidPivot.rotation.x, 0);
      }
      for (const d of rig.built.doors) {
        assert.equal(d.isOpen, false);
        assert.equal(d.closedCollider.disabled, false);
        assert.equal(d.pendingCollider, null);
      }
    } finally {
      rig.dispose();
    }
  });
});
