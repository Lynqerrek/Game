import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { DEFAULT_OWL_PERCHES, OwlController } from '../src/engine/ai/OwlController';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import type { EnemyAIPlayerTarget } from '../src/engine/ai/types';
import { DEFAULT_LIGHTING_CONFIG } from '../src/engine/config';
import { buildOwlMesh } from '../src/engine/scene/owlMesh';
import { createRisingBlackFog } from '../src/engine/scene/risingBlackFog';
import { createFullSceneRig } from './helpers/testHarness';

function makePlayer(overrides: Partial<EnemyAIPlayerTarget> = {}): EnemyAIPlayerTarget {
  return {
    posX: 0,
    feetY: 0,
    posZ: 8,
    isCrouched: false,
    isHidden: false,
    ...overrides,
  };
}

describe('Watcher Owl (flight, landing, head-tracking, black fog vanish, non-raged omni-track)', () => {
  it('spawns perched on a valid elevated surface with zero NaN mesh transforms', () => {
    const rig = createFullSceneRig();
    const owlMesh = buildOwlMesh(rig.scene);
    const owl = new OwlController(DEFAULT_OWL_PERCHES);
    try {
      assert.equal(owl.getPhase(), 'perched');
      assert.equal(owl.isVanished(), false);
      const pos = owl.getPosition();
      const firstPerch = DEFAULT_OWL_PERCHES[0];
      assert.equal(pos.x, firstPerch.x);
      assert.equal(pos.y, firstPerch.y);
      assert.equal(pos.z, firstPerch.z);

      // Every perch must sit cleanly atop a real solid collider in the arena
      for (const perch of DEFAULT_OWL_PERCHES) {
        const supported = rig.built.colliders.some(
          (b) =>
            !b.disabled &&
            perch.x >= b.minX - 0.05 &&
            perch.x <= b.maxX + 0.05 &&
            perch.z >= b.minZ - 0.05 &&
            perch.z <= b.maxZ + 0.05 &&
            Math.abs(b.maxY - perch.y) <= 0.04,
        );
        assert.ok(
          supported,
          `Owl perch "${perch.id}" at (${perch.x}, ${perch.y}, ${perch.z}) is not flush on any collider top`,
        );
      }

      owlMesh.update(owl.getState(), 1 / 60);
      owlMesh.root.updateMatrixWorld(true);
      assert.ok(Number.isFinite(owlMesh.root.position.y));
      assert.ok(owlMesh.root.children.length > 0);

      // Guaranteed mathematical left/right wing symmetry (both folded & outstretched!)
      for (const spread of [0, 1]) {
        owlMesh.update(
          {
            ...owl.getState(),
            x: 0,
            y: 0,
            z: 0,
            yaw: 0,
            pitch: 0,
            roll: 0,
            wingSpread: spread,
            wingFlapAngle: 0,
            wingWristFold: 0,
            wingPuff: 0,
          },
          1 / 60,
        );
        owlMesh.root.updateMatrixWorld(true);
        const leftBox = new THREE.Box3().setFromObject(owlMesh.wingLeftRoot);
        const rightBox = new THREE.Box3().setFromObject(owlMesh.wingRightRoot);
        const leftSpan = leftBox.max.x - leftBox.min.x;
        const rightSpan = rightBox.max.x - rightBox.min.x;
        assert.ok(
          Math.abs(leftSpan - rightSpan) < 1e-4,
          `Wing lengths mismatch (spread=${spread}): left=${leftSpan.toFixed(5)} right=${rightSpan.toFixed(5)}`,
        );
        assert.ok(
          Math.abs(leftBox.max.x + rightBox.min.x) < 1e-4,
          `Wing tips not mirrored across X=0 (spread=${spread}): leftMax=${leftBox.max.x.toFixed(5)} rightMin=${rightBox.min.x.toFixed(5)}`,
        );
      }
    } finally {
      owlMesh.dispose();
      rig.dispose();
    }
  });

  it('smoothly turns head to watch the moving player while perched', () => {
    const owl = new OwlController(DEFAULT_OWL_PERCHES);
    const startPerch = owl.getCurrentPerch();

    // Player stands to the right of the owl
    let state = owl.getState();
    for (let i = 0; i < 60; i++) {
      state = owl.update(1 / 60, {
        x: startPerch.x + 5,
        y: 1.4,
        z: startPerch.z + 4,
      });
    }
    const rightHeadYaw = state.headYawOffset;

    // Player moves to the left of the owl
    for (let i = 0; i < 60; i++) {
      state = owl.update(1 / 60, {
        x: startPerch.x - 5,
        y: 1.4,
        z: startPerch.z + 4,
      });
    }
    const leftHeadYaw = state.headYawOffset;

    assert.notEqual(
      Math.sign(rightHeadYaw),
      Math.sign(leftHeadYaw),
      `Expected owl head yaw to swing from right (${rightHeadYaw.toFixed(3)}) to left (${leftHeadYaw.toFixed(3)})`,
    );
    assert.ok(state.headPitch > 0, 'Expected owl to tilt head downward toward lower player');
    assert.ok(state.eyeFocus > 0.3, 'Expected owl eyes to focus while watching player');
  });

  it('mostly stays perched when player is near, occasionally relocates closer when far, and flees loud sounds', () => {
    const rig = createFullSceneRig();
    const owl = new OwlController(DEFAULT_OWL_PERCHES, rig.built.colliders);
    try {
      const startPerch = owl.getCurrentPerch();
      // Nearby player (5m): stays perched calmly for 25 seconds
      for (let i = 0; i < 25 * 60; i++) {
        owl.update(1 / 60, { x: startPerch.x, y: 1.4, z: startPerch.z + 5 });
      }
      assert.equal(owl.getPhase(), 'perched', 'Owl should mostly stay where it is when player is nearby');
      assert.equal(owl.getCurrentPerch().id, startPerch.id);

      // Soft sound only makes it alert without flying away
      const scaredSoft = owl.notifyNoise(startPerch.x + 2, 1.0, startPerch.z + 2, 0.25, 10);
      assert.equal(scaredSoft, false);
      assert.equal(owl.getPhase(), 'alert');
      for (let i = 0; i < 4 * 60; i++) {
        owl.update(1 / 60, { x: startPerch.x, y: 1.4, z: startPerch.z + 5 });
      }
      assert.equal(owl.getPhase(), 'perched');

      // Loud sound scares it into startled -> taking_off -> flees far away from sound
      const noisePos = { x: startPerch.x, y: 1.0, z: startPerch.z + 1.5 };
      const scaredLoud = owl.notifyNoise(noisePos.x, noisePos.y, noisePos.z, 0.95, 18);
      assert.equal(scaredLoud, true);
      assert.equal(owl.getPhase(), 'startled');

      let tookOff = false;
      for (let i = 0; i < 480; i++) {
        const s = owl.update(1 / 60, { x: noisePos.x, y: 1.4, z: noisePos.z });
        if (s.phase === 'taking_off' || s.phase === 'flying') tookOff = true;
        if (s.phase === 'perched' && tookOff) break;
      }
      assert.equal(tookOff, true, 'Loud sound must make owl take off');
      assert.notEqual(owl.getCurrentPerch().id, startPerch.id, 'Scared owl should move to a different perch');
      const endPerch = owl.getCurrentPerch();
      const startDist = Math.hypot(startPerch.x - noisePos.x, startPerch.z - noisePos.z);
      const endDist = Math.hypot(endPerch.x - noisePos.x, endPerch.z - noisePos.z);
      assert.ok(endDist > startDist, `Expected owl to flee farther from loud sound (${startDist.toFixed(1)} -> ${endDist.toFixed(1)})`);

      // When player stays very far away (> 9.5m) for a long stretch, owl eventually repositions nearer
      const farPlayer = { x: -endPerch.x, y: 1.4, z: -endPerch.z };
      const distBefore = Math.hypot(endPerch.x - farPlayer.x, endPerch.z - farPlayer.z);
      if (distBefore > 9.5) {
        let relocated = false;
        for (let i = 0; i < 32 * 60; i++) {
          const s = owl.update(1 / 60, farPlayer);
          if (s.phase === 'taking_off' || s.phase === 'flying') relocated = true;
          if (s.phase === 'perched' && relocated) break;
        }
        assert.equal(relocated, true, 'Owl should eventually reposition when player stays far away');
        const newPerch = owl.getCurrentPerch();
        const distAfter = Math.hypot(newPerch.x - farPlayer.x, newPerch.z - farPlayer.z);
        assert.ok(distAfter < distBefore, `Expected repositioned perch closer to player (${distBefore.toFixed(1)} -> ${distAfter.toFixed(1)})`);
      }
    } finally {
      rig.dispose();
    }
  });

  it('takes off, flies along a collision-free elevated arc, and lands cleanly on another perch', () => {
    const rig = createFullSceneRig();
    const owl = new OwlController(DEFAULT_OWL_PERCHES, rig.built.colliders);
    try {
      const initialPerch = owl.getCurrentPerch();
      const seenPhases = new Set<string>([owl.getPhase()]);
      let maxY = owl.getPosition().y;

      // Test every perch-to-perch flight path against all solid colliders
      for (let fromIdx = 0; fromIdx < DEFAULT_OWL_PERCHES.length; fromIdx++) {
        const destIdx = (fromIdx + 3) % DEFAULT_OWL_PERCHES.length;
        owl.triggerFlightTo(destIdx);
        for (let i = 0; i < 420; i++) {
          const s = owl.update(1 / 60, { x: 0, y: 1.4, z: 6 });
          if (fromIdx === 0) {
            seenPhases.add(s.phase);
            if (s.y > maxY) maxY = s.y;
          }
          assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z));
          if (s.phase === 'flying') {
            // Verify owl center stays strictly outside every solid block collider
            for (const b of rig.built.colliders) {
              if (b.disabled || b.maxY <= 0.05) continue;
              const inside =
                s.x > b.minX - 0.05 &&
                s.x < b.maxX + 0.05 &&
                s.z > b.minZ - 0.05 &&
                s.z < b.maxZ + 0.05 &&
                s.y + 0.14 > b.minY + 0.02 &&
                s.y + 0.14 < b.maxY - 0.02;
              assert.equal(
                inside,
                false,
                `Owl clipped into collider [${b.minX.toFixed(2)}..${b.maxX.toFixed(2)}, ${b.minY.toFixed(2)}..${b.maxY.toFixed(2)}, ${b.minZ.toFixed(2)}..${b.maxZ.toFixed(2)}] at (${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)}) during flight to ${DEFAULT_OWL_PERCHES[destIdx].id}`,
              );
            }
          }
          if (s.phase === 'perched' && i > 60) break;
        }
      }

      assert.ok(seenPhases.has('taking_off'), 'Expected taking_off phase');
      assert.ok(seenPhases.has('flying'), 'Expected flying phase');
      assert.ok(seenPhases.has('landing'), 'Expected landing phase');
      assert.equal(owl.getPhase(), 'perched', 'Expected owl to land back into perched phase');
      assert.notEqual(owl.getCurrentPerch().id, initialPerch.id, 'Expected owl to move to a new perch');
      assert.ok(maxY > initialPerch.y + 0.5, `Expected flight arc above perch height, got maxY=${maxY}`);
    } finally {
      rig.dispose();
    }
  });

  it('vanishes into black fog when shot instead of dying/falling to the floor', () => {
    const rig = createFullSceneRig();
    const owlMesh = buildOwlMesh(rig.scene);
    const owl = new OwlController(DEFAULT_OWL_PERCHES);
    try {
      const startY = owl.getPosition().y;
      const target = owl.getHitCenter();
      const origin = new THREE.Vector3(target.x, 1.4, target.z + 5.0);
      const dir = new THREE.Vector3(target.x - origin.x, target.y - origin.y, target.z - origin.z).normalize();
      const hit = owl.testRayHit(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, 11.0);
      assert.ok(hit, 'Expected unobstructed shotgun ray to hit owl');

      const miss = owl.testRayHit(origin.x, origin.y, origin.z, 0, 1, 0, 11.0);
      assert.equal(miss, null, 'Expected off-target ray to miss owl');

      const vanished = owl.vanishIntoBlackFog();
      assert.equal(vanished, true);
      assert.equal(owl.isVanished(), true);
      assert.equal(owl.getPhase(), 'vanished');
      assert.equal(owl.vanishIntoBlackFog(), false, 'Second vanish call should be a no-op');
      assert.equal(owl.testRayHit(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, 11.0), null);

      owlMesh.triggerBlackFogBurst(hit.x, hit.y, hit.z);
      for (let i = 0; i < 40; i++) {
        owlMesh.update(owl.update(1 / 60, { x: 0, y: 1.4, z: 8 }), 1 / 60);
      }

      assert.equal(owl.getState().visible, false, 'Vanished owl should disappear completely');
      assert.ok(owl.getPosition().y >= startY, 'Vanished owl must not drop to the floor like a corpse');
      assert.equal(owlMesh.root.visible, false, 'Owl mesh root should hide after dissolving into black fog');
    } finally {
      owlMesh.dispose();
      rig.dispose();
    }
  });

  it('tracks the player omnisciently without rage and remains stunnable and blindable', () => {
    const rig = createFullSceneRig();
    const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
    try {
      ai.setSpawnPosition(-10, -10, 0);
      ai.setOmniTrack(true);
      assert.equal(ai.isOmniTracking(), true);

      // Even far behind walls and hiding, AI knows where the player is without being enraged
      const hiddenPlayer = makePlayer({ posX: 12, posZ: 12, isHidden: true });
      let snap = ai.update(1 / 60, hiddenPlayer);
      assert.equal(snap.isOmniTracking, true);
      assert.equal(snap.isCursedRaged, false, 'Omni-tracking after owl vanish must NOT enrage the AI');
      assert.equal(snap.state, 'chase', 'AI must track and chase the player even behind walls/hidden');

      for (let i = 0; i < 60; i++) {
        snap = ai.update(1 / 60, hiddenPlayer);
      }
      assert.equal(snap.state, 'chase', 'AI must never lose track of the player while omni-tracking');
      assert.equal(snap.isCursedRaged, false);

      // Stun and blind must still work normally
      ai.applyPepperSpray(1.0, 2.0);
      const posAtStun = { x: snap.x, z: snap.z };

      snap = ai.update(1 / 60, hiddenPlayer);
      assert.equal(snap.isStunned, true, 'AI must be stunnable while omni-tracking');
      assert.equal(snap.isCursedRaged, false);

      // Advance while stunned — AI should stay frozen in place
      for (let i = 0; i < 20; i++) {
        snap = ai.update(1 / 60, hiddenPlayer);
      }
      assert.equal(snap.isStunned, true);
      assert.ok(
        Math.hypot(snap.x - posAtStun.x, snap.z - posAtStun.z) < 0.05,
        'Stunned omni-tracking AI must remain frozen',
      );

      // Advance past stun duration into blind duration
      for (let i = 0; i < 60; i++) {
        snap = ai.update(1 / 60, hiddenPlayer);
      }
      assert.equal(snap.isStunned, false);
      assert.equal(snap.isBlinded, true, 'AI must be blindable after stun expires');

      // Advance past blind duration — AI resumes omniscient tracking
      for (let i = 0; i < 160; i++) {
        snap = ai.update(1 / 60, hiddenPlayer);
      }
      assert.equal(snap.isBlinded, false);
      assert.equal(snap.isOmniTracking, true);
      assert.equal(snap.state, 'chase', 'AI should resume chasing player after stun and blind wear off');
    } finally {
      rig.dispose();
    }
  });

  it('uses only real scene FogExp2 (no rising block meshes), visible by default and thicker after start()', () => {
    const rig = createFullSceneRig();
    rig.scene.fog = new THREE.FogExp2(DEFAULT_LIGHTING_CONFIG.fogColor, DEFAULT_LIGHTING_CONFIG.fogDensity);
    rig.scene.background = new THREE.Color(DEFAULT_LIGHTING_CONFIG.backgroundColor);
    const fog = createRisingBlackFog(rig.scene, DEFAULT_LIGHTING_CONFIG);
    try {
      assert.equal(fog.isActive(), false);
      assert.equal(fog.group.children.length, 0, 'Must not add flat/block rising fog meshes');
      assert.equal(fog.getProgress(), 0);

      const initialDensity = (rig.scene.fog as THREE.FogExp2).density;
      assert.ok(initialDensity > 0.04, `Expected visible baseline real fog, got ${initialDensity}`);
      assert.ok(initialDensity < 0.1, `Expected baseline fog to be weaker than post-owl fog, got ${initialDensity}`);
      const initialColorLum =
        (rig.scene.fog as THREE.FogExp2).color.r +
        (rig.scene.fog as THREE.FogExp2).color.g +
        (rig.scene.fog as THREE.FogExp2).color.b;

      fog.start();
      assert.equal(fog.isActive(), true);

      // Step ~4 seconds (dt clamped to 0.05s)
      for (let i = 0; i < 80; i++) {
        fog.update(0.05);
      }
      const midProgress = fog.getProgress();
      const midDensity = (rig.scene.fog as THREE.FogExp2).density;

      assert.ok(midProgress > 0.05 && midProgress < 0.9, `Expected mid thickening progress, got ${midProgress}`);
      assert.ok(midDensity > initialDensity, 'Expected real scene fog density to increase over 4s');

      // Step another ~7 seconds to reach full envelopment
      for (let i = 0; i < 140; i++) {
        fog.update(0.05);
      }
      const finalDensity = (rig.scene.fog as THREE.FogExp2).density;
      const finalColorLum =
        (rig.scene.fog as THREE.FogExp2).color.r +
        (rig.scene.fog as THREE.FogExp2).color.g +
        (rig.scene.fog as THREE.FogExp2).color.b;
      assert.ok(fog.getProgress() > 0.99, `Expected fog progress to reach ~1, got ${fog.getProgress()}`);
      assert.ok(finalDensity > midDensity, 'Expected real scene fog density to keep thickening');
      assert.ok(finalColorLum < initialColorLum, 'Expected fog color to darken after shooting owl');

      fog.reset();
      assert.equal(fog.isActive(), false);
      assert.equal(fog.getProgress(), 0);
      assert.equal((rig.scene.fog as THREE.FogExp2).density, initialDensity);
    } finally {
      fog.dispose();
      rig.dispose();
    }
  });
});
