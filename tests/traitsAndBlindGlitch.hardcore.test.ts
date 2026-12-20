import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { resolveEnemyCollisions } from '../src/engine/ai/collision';
import { AI_PRESETS, type EnemyAIPresetId } from '../src/engine/ai/traits';
import { detectPlayer } from '../src/engine/ai/vision';
import type { EnemyVisionResult } from '../src/engine/ai/types';
import { buildMovementTestScene } from '../src/engine/scene/SceneBuilder';
import type { ColliderBox } from '../src/engine/types';
import { installMockDomEnv } from './helpers/testHarness';

function makeBuiltScene() {
  const env = installMockDomEnv();
  const scene = new THREE.Scene();
  const mockRenderer = {
    capabilities: { getMaxAnisotropy: () => 4 },
  } as unknown as THREE.WebGLRenderer;
  const built = buildMovementTestScene(scene, mockRenderer);
  return {
    built,
    dispose: () => {
      built.dispose();
      env.restore();
    },
  };
}

function assertFiniteSnap(snap: ReturnType<SimpleEnemyAI['update']>, label: string): void {
  for (const [k, v] of Object.entries({
    x: snap.x,
    y: snap.y,
    z: snap.z,
    yaw: snap.yaw,
    gazeYaw: snap.gazeYaw,
    eyeYawOffset: snap.eyeYawOffset,
    eyePitch: snap.eyePitch,
    eyeBlink: snap.eyeBlink,
    eyeFocus: snap.eyeFocus,
    distanceToPlayer: snap.distanceToPlayer,
  })) {
    assert.ok(Number.isFinite(v), `${label}: ${k} must be finite, got ${String(v)}`);
  }
  assert.ok(
    snap.state === 'disabled' || snap.state === 'patrol' || snap.state === 'search' || snap.state === 'chase',
    `${label}: unexpected state "${String(snap.state)}"`,
  );
  assert.ok(snap.x >= -16 && snap.x <= 16, `${label}: x escaped arena (${snap.x})`);
  assert.ok(snap.z >= -16 && snap.z <= 16, `${label}: z escaped arena (${snap.z})`);
}

describe('Hardcore AI Traits, Blind Attack & Edge-Case Glitch Suite', () => {
  it('runs all 24 AI presets through patrol, noise, close contact, crouch, hide, and extreme dt spikes without NaN or escape', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const presetIds = Object.keys(AI_PRESETS) as EnemyAIPresetId[];
      assert.ok(presetIds.length >= 20, 'Expected at least 20 AI presets');

      const dtSeq = [1 / 60, 0, -0.5, 0.05, 5.0, Number.NaN, Number.POSITIVE_INFINITY, 1 / 30];

      for (const presetId of presetIds) {
        const preset = AI_PRESETS[presetId];
        const ai = new SimpleEnemyAI(built.colliders, {
          id: `test-${presetId}`,
          doors: built.doors,
          traits: { ...preset.traits },
          enabled: true,
          ghostMode: false,
        });

        for (let i = 0; i < 60; i++) {
          const dt = dtSeq[i % dtSeq.length];
          if (i === 10) ai.alertToNoise(2, 2, { radius: 30, loudness: 1.5, kind: 'footstep' });
          if (i === 35) ai.alertToNoise(Number.NaN, Number.POSITIVE_INFINITY, { radius: -5, loudness: Number.NaN });
          const snap = ai.update(dt, {
            posX: i < 25 ? 0 : i < 45 ? ai.getPosition().x + 0.3 : 10,
            feetY: 0,
            posZ: i < 25 ? 8 : i < 45 ? ai.getPosition().z : -10,
            isCrouched: i % 3 === 0,
            isHidden: i >= 45 && i < 55,
            lookYaw: i * 0.2,
          });
          assertFiniteSnap(snap, `preset:${presetId}#${i}`);
        }
      }
    } finally {
      dispose();
    }
  });

  it('blind AI keeps eyeBlink=1, ignores visual sight without senseRadius, yet hears noises and canAttack when close', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const blindAI = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        traits: { blind: true },
        canAttackDistance: 1.0,
      });
      blindAI.syncPose(0, 0, 0, 0);

      let snap = blindAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 4, isCrouched: false, isHidden: false });
      assert.equal(snap.eyeBlink, 1);
      assert.equal(snap.state, 'patrol');
      assert.equal(blindAI.getConfig().sightRangeStand, 0);

      const heard = blindAI.alertToNoise(0, 0.5, { radius: 20, loudness: 1.0, kind: 'footstep' });
      assert.equal(heard, true);
      snap = blindAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.4, isCrouched: false, isHidden: false });
      assert.equal(snap.state, 'search');
      assert.equal(snap.canAttack, true, 'Blind AI must be able to attack when within range during search');
      assert.ok(snap.traits?.includes('blind'));

      snap = blindAI.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.1, isCrouched: true, isHidden: true });
      assert.equal(snap.canAttack, false);
    } finally {
      dispose();
    }
  });

  it('blind + bloodhound/senseRadius still detects player inside senseRange even with sightRange=0', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const ai = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        traits: { blind: true, bloodhound: true, senseRadius: 4.5 },
        canAttackDistance: 1.0,
      });
      ai.syncPose(0, 0, 0, 0);

      const out: EnemyVisionResult = {
        visible: false,
        pointX: 0,
        pointY: 0,
        pointZ: 0,
        distance: Infinity,
      };
      const res = detectPlayer(
        0,
        0,
        0,
        Math.PI, // facing AWAY from player
        { posX: 0, feetY: 0, posZ: 2.5, isCrouched: false, isHidden: false },
        built.colliders,
        [],
        ai.getConfig(),
        out,
        0,
        1, // fully blinked
        false,
        false,
        true, // senseOnly
      );
      assert.equal(res.visible, true, 'senseOnly detection must bypass FOV cone and eye blink when inside senseRange');

      let sawOrHunted = false;
      let attacked = false;
      for (let i = 0; i < 40; i++) {
        const snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.5, isCrouched: false, isHidden: false });
        assertFiniteSnap(snap, `blind+bloodhound#${i}`);
        if (snap.state === 'chase' || snap.state === 'search') sawOrHunted = true;
        if (snap.canAttack) attacked = true;
      }
      assert.equal(sawOrHunted, true);
      assert.equal(attacked, true);
    } finally {
      dispose();
    }
  });

  it('stalkerFreeze does not freeze before spotting player and unfreezes when player moves', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const ai = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        sightRangeStand: 14,
        traits: { stalkerFreeze: true },
      });
      ai.syncPose(0, 0, 0, 0);

      const before = ai.getPosition();
      for (let i = 0; i < 30; i++) {
        ai.update(1 / 30, { posX: 12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true });
      }
      const after = ai.getPosition();
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) > 0.05, 'Should patrol before seeing player');

      ai.syncPose(0, 0, 0, 0);
      ai.forceState('chase');
      let frozenSnap = ai.update(1 / 30, { posX: 0, feetY: 0, posZ: 5, isCrouched: false, isHidden: false });
      for (let i = 0; i < 15; i++) {
        frozenSnap = ai.update(1 / 30, { posX: 0, feetY: 0, posZ: 5, isCrouched: false, isHidden: false });
      }
      const fx = frozenSnap.x;
      const fz = frozenSnap.z;
      for (let i = 0; i < 20; i++) {
        frozenSnap = ai.update(1 / 30, { posX: 0, feetY: 0, posZ: 5, isCrouched: false, isHidden: false });
      }
      assert.ok(Math.hypot(frozenSnap.x - fx, frozenSnap.z - fz) < 0.15, 'Should hold position when player stands still');

      let movedSnap = frozenSnap;
      for (let i = 0; i < 25; i++) {
        movedSnap = ai.update(1 / 30, {
          posX: Math.sin(i * 0.5) * 4,
          feetY: 0,
          posZ: 5 + Math.cos(i * 0.5) * 1.5,
          isCrouched: false,
          isHidden: false,
        });
        assertFiniteSnap(movedSnap, `stalkerFreeze-move#${i}`);
      }
      assert.ok(Math.hypot(movedSnap.x - fx, movedSnap.z - fz) > 0.05, 'Should unfreeze when player moves');
    } finally {
      dispose();
    }
  });

  it('ghostWalk and intangible return isIntangible()=true and ghostWalk phases through closed doors', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const door = built.doors[0];
      assert.ok(door, 'Expected at least one door in test scene');
      const doorBox = door.closedCollider;

      const ghostAI = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        traits: { ghostWalk: true },
      });
      const intangAI = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        traits: { intangible: true },
      });
      assert.equal(ghostAI.isIntangible(), true);
      assert.equal(intangAI.isIntangible(), true);

      const cx = (doorBox.minX + doorBox.maxX) * 0.5;
      const cz = (doorBox.minZ + doorBox.maxZ) * 0.5;
      const ignoreSet = new Set<ColliderBox>([doorBox]);

      const ignoredPos = { x: cx, y: 0, z: cz };
      resolveEnemyCollisions(ignoredPos, built.colliders, [], ghostAI.getConfig(), ignoreSet);

      const blockedPos = { x: cx, y: 0, z: cz };
      resolveEnemyCollisions(blockedPos, built.colliders, [], ghostAI.getConfig());

      assert.ok(Math.hypot(ignoredPos.x - cx, ignoredPos.z - cz) < 0.01, 'ghostWalk ignoreSet must let AI occupy closed door');
      assert.ok(Math.hypot(blockedPos.x - cx, blockedPos.z - cz) > 0.05, 'Normal collision must push out of closed door');
    } finally {
      dispose();
    }
  });

  it('mirrorGaze does not hijack active chase yaw and Ghost Mode / Disabled block attacks across all traits', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const mirror = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        traits: { mirrorGaze: true },
      });
      mirror.syncPose(0, 0, 0, 0);
      mirror.forceState('chase');
      const snap = mirror.update(1 / 30, {
        posX: 0,
        feetY: 0,
        posZ: 4,
        isCrouched: false,
        isHidden: false,
        lookYaw: 2.34,
      });
      assert.ok(Math.abs(snap.yaw - 2.34) > 0.5, 'mirrorGaze must not overwrite yaw during active chase');

      for (const traits of [{ blind: true }, { bloodhound: true, blind: true }, { berserker: true }]) {
        const ghost = new SimpleEnemyAI(built.colliders, {
          doors: built.doors,
          traits,
          ghostMode: true,
          enabled: true,
        });
        ghost.syncPose(0, 0, 0, 0);
        assert.equal(
          ghost.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.2, isCrouched: false, isHidden: false }).canAttack,
          false,
        );

        const off = new SimpleEnemyAI(built.colliders, {
          doors: built.doors,
          traits,
          enabled: false,
        });
        off.syncPose(0, 0, 0, 0);
        assert.equal(
          off.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.2, isCrouched: false, isHidden: false }).canAttack,
          false,
        );
      }
    } finally {
      dispose();
    }
  });

  it('survives bizarrely stacked contradictory traits and pathological numeric modifiers without NaN', () => {
    const { built, dispose } = makeBuiltScene();
    try {
      const chaos = new SimpleEnemyAI(built.colliders, {
        doors: built.doors,
        traits: {
          blind: true,
          motionBlind: true,
          farSightOnly: true,
          stalkerFreeze: true,
          ghostWalk: true,
          bloodhound: true,
          mirrorGaze: true,
          stalkFromBehind: true,
          senseRadius: 6,
          speedMultiplier: Number.NaN,
          sightMultiplier: -3,
          hearingMultiplier: Number.POSITIVE_INFINITY,
          scale: 0,
        },
      });
      chaos.syncPose(0, 0, 0, 0);
      for (let i = 0; i < 80; i++) {
        if (i % 15 === 0) chaos.alertToNoise(i % 2 === 0 ? -4 : 4, -2, { radius: 18, loudness: 1 });
        const snap = chaos.update(1 / 30, {
          posX: Math.cos(i * 0.15) * 3,
          feetY: 0,
          posZ: Math.sin(i * 0.15) * 3,
          isCrouched: i % 2 === 0,
          isHidden: false,
          lookYaw: i * 0.4,
        });
        assertFiniteSnap(snap, `chaos-stacked#${i}`);
      }
    } finally {
      dispose();
    }
  });
});
