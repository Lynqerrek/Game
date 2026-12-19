import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import { createFullSceneRig } from './helpers/testHarness';

describe('Simple Enemy AI', () => {
  it('patrols arena waypoints without escaping bounds, NaNs, or colliding deeply into walls', () => {
    const rig = createFullSceneRig();
    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, { enabled: true });
      const start = ai.getPosition();

      const idlePlayer = { posX: 0, feetY: 0, posZ: 12, isCrouched: true, isHidden: true };
      let maxMoved = 0;

      for (let i = 0; i < 60 * 35; i++) {
        const snap = ai.update(1 / 60, idlePlayer);
        assert.equal(snap.enabled, true);
        assert.equal(snap.state, 'patrol');
        assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.z) && Number.isFinite(snap.yaw));
        assert.ok(snap.x >= -14.2 && snap.x <= 14.2, `X out of bounds: ${snap.x}`);
        assert.ok(snap.z >= -14.2 && snap.z <= 14.2, `Z out of bounds: ${snap.z}`);
        const d = Math.hypot(snap.x - start.x, snap.z - start.z);
        if (d > maxMoved) maxMoved = d;
      }

      assert.ok(maxMoved > 4.0, `Expected AI to patrol widely across arena, max displacement=${maxMoved.toFixed(2)}`);
    } finally {
      rig.dispose();
    }
  });

  it('freezes in place while staying visible when disabled, then resumes on re-enable', () => {
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      mesh,
      waypoints: [
        { x: 0, z: 0 },
        { x: 5, z: 0 },
      ],
    });

    const farHidden = { posX: 0, feetY: 0, posZ: 20, isCrouched: false, isHidden: true };
    assert.equal(ai.isEnabled(), true);
    assert.equal(mesh.root.visible, true);

    ai.update(0.05, farHidden);
    const beforeDisable = ai.getPosition();
    assert.ok(beforeDisable.x > 0.01);

    const toggledOff = ai.toggle();
    assert.equal(toggledOff, false);
    assert.equal(ai.isEnabled(), false);
    assert.equal(ai.getState(), 'disabled');
    // Must stay visible in the world when disabled!
    assert.equal(mesh.root.visible, true);

    // Updating while disabled must freeze position and ignore players
    const rightNext = { posX: beforeDisable.x + 0.5, feetY: 0, posZ: beforeDisable.z, isCrouched: false, isHidden: false };
    const disabledSnap = ai.update(0.05, rightNext);
    assert.equal(disabledSnap.enabled, false);
    assert.equal(disabledSnap.state, 'disabled');
    assert.equal(ai.getPosition().x, beforeDisable.x);
    assert.equal(ai.getPosition().z, beforeDisable.z);
    assert.equal(mesh.root.visible, true);

    // Re-enabling wakes him back up right where he stood
    ai.setEnabled(true);
    assert.equal(ai.isEnabled(), true);
    assert.equal(ai.getState(), 'patrol');
    assert.equal(mesh.root.visible, true);
    assert.equal(ai.getPosition().x, beforeDisable.x);

    ai.update(0.05, farHidden);
    assert.ok(ai.getPosition().x > beforeDisable.x, 'AI should resume moving after re-enable');

    mesh.dispose();
    assert.equal(scene.children.length, 0);
  });

  it('detects standing vs crouched player, respects LOS blocking by walls/closed doors, and ignores hidden players', () => {
    const wall = {
      minX: -2,
      maxX: 2,
      minY: 0,
      maxY: 2.5,
      minZ: 2,
      maxZ: 2.3,
      disabled: false,
    };
    const ai = new SimpleEnemyAI([wall], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
      sightRangeStand: 9.0,
      sightRangeCrouch: 5.0,
    });

    let snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 4.5, isCrouched: false, isHidden: false });
    assert.equal(snap.state, 'patrol', 'Closed door/wall must block sight');

    wall.disabled = true;

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: false });
    assert.equal(snap.state, 'patrol', 'Crouched player beyond crouch range stays unseen');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 2.0, isCrouched: true, isHidden: true });
    assert.equal(snap.state, 'patrol', 'Hidden player must not be detected');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: false, isHidden: false });
    assert.equal(snap.state, 'chase', 'Standing player in open LOS should trigger chase');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: true });
    assert.equal(snap.state, 'search', 'Losing sight should switch AI to search');

    for (let i = 0; i < 60 * 10; i++) {
      snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: true });
      if (snap.state === 'patrol') break;
    }
    assert.equal(snap.state, 'patrol', 'AI must return to patrol after searching last known position');
  });

  it('chases close to the player and holds distance without killing or resetting', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
      chaseStopDistance: 0.95,
    });

    const player = { posX: 0, feetY: 0, posZ: 3.0, isCrouched: false, isHidden: false };
    let snap = ai.update(1 / 60, player);
    for (let i = 0; i < 180; i++) {
      snap = ai.update(1 / 60, player);
    }

    assert.equal(snap.state, 'chase');
    const dist = Math.hypot(player.posX - snap.x, player.posZ - snap.z);
    assert.ok(dist <= 1.05 && dist >= 0.85, `Expected enemy to stop near chaseStopDistance (0.95), got ${dist.toFixed(3)}`);
  });

  it('survives pathological deltas without NaN corruption and updates enemy mesh across all moods', () => {
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const ai = new SimpleEnemyAI([], { enabled: true, mesh });
    const badDeltas = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 10];
    for (const dt of badDeltas) {
      const snap = ai.update(dt, { posX: 0, feetY: 0, posZ: 8, isCrouched: false, isHidden: false });
      assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.y) && Number.isFinite(snap.z) && Number.isFinite(snap.yaw));
    }

    for (const mood of ['idle', 'patrol', 'search', 'chase'] as const) {
      mesh.setPose(1, 0, 2, 0.5, mood);
    }

    const box = new THREE.Box3().setFromObject(mesh.root);
    assert.ok(Math.abs(box.min.y) < 0.01, `Expected bean bottom flush on floor, got min.y=${box.min.y}`);
    assert.ok(box.max.y >= 1.58 && box.max.y <= 1.85, `Expected bean height near/slightly above player (1.58m), got ${box.max.y}`);
    mesh.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        assert.equal(obj.castShadow, false);
        assert.equal(obj.receiveShadow, false);
      }
    });

    mesh.dispose();
  });
});
