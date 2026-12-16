import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

describe('Hardcore Vault & Ladder Interactions', () => {
  it('vaults over the vault wall from both sides and preserves symmetry after 2π yaw spins', () => {
    const rig = createFullSceneRig();
    try {
      rig.teleport(0, 0, 2.98, 0, -0.15);
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canVault, true, 'Should detect vault wall from south');

      rig.state.yaw = Math.PI * 2;
      rig.step(1, 1 / 60);
      rig.tapKey('Space');

      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isVaulting, true, 'Vault should start');

      rig.tapKey('KeyC');
      rig.keyDown('KeyA');
      for (let i = 0; i < 120; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `vault south->north frame ${i}`);
        if (!ps.isVaulting) break;
      }

      assert.equal(ps.isVaulting, false, 'Vault should complete within 2s');
      assert.ok(rig.state.posZ < 1.9, `Player should land north of vault wall, z=${rig.state.posZ}`);
      assert.equal(rig.state.isCrouchBlocked, false);
      rig.releaseAllKeys();

      rig.teleport(0, 0, 1.48, Math.PI, -0.15);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canVault, true, 'Should detect vault wall from north');

      rig.tapKey('KeyE');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isVaulting, true, 'KeyE should trigger vault');
      for (let i = 0; i < 120; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `vault north->south frame ${i}`);
        if (!ps.isVaulting) break;
      }
      assert.equal(ps.isVaulting, false);
      assert.ok(rig.state.posZ > 2.6, `Player should land south of vault wall, z=${rig.state.posZ}`);

      rig.teleport(0, 0, 2.98, 0, -0.15);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canVault, true);
      rig.tapKey('KeyF');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isVaulting, true, 'KeyF should trigger vault');
      for (let i = 0; i < 120; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isVaulting) break;
      }
      assert.equal(ps.isVaulting, false);
    } finally {
      rig.dispose();
    }
  });

  it('prevents vaulting straight through a low ceiling when crouch-blocked', () => {
    const rig = createFullSceneRig();
    try {
      rig.built.colliders.push({
        minX: -1.5,
        maxX: 1.5,
        minY: 1.05,
        maxY: 1.9,
        minZ: 2.55,
        maxZ: 3.45,
      });
      rig.teleport(0, 0, 3.85, 0, -0.15);
      rig.tapKey('KeyC');
      rig.step(30, 1 / 60);
      rig.keyDown('KeyW');
      rig.step(28, 1 / 60);
      rig.keyUp('KeyW');
      rig.tapKey('KeyC');
      const ps = rig.step(2, 1 / 60);
      assert.equal(ps.isCrouchBlocked, true);

      rig.tapKey('KeyE');
      const after = rig.step(2, 1 / 60);
      assert.equal(
        after.isVaulting,
        false,
        'Must not allow scripted stand-up vault while crouch-blocked under low ceiling',
      );
    } finally {
      rig.dispose();
    }
  });

  it('climbs UP the ladder to 3.36m balcony and climbs back DOWN cleanly', () => {
    const rig = createFullSceneRig();
    try {
      const ladder = rig.built.ladders[0];
      assert.ok(ladder, 'Scene must contain a ladder');

      rig.teleport(ladder.bottomX, ladder.bottomY, ladder.bottomZ, ladder.intoYaw, 0.2);
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canClimb, true, 'Should detect ladder climb up at bottom');

      rig.tapKey('Space');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isClimbing, true);

      for (let i = 0; i < 200; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `ladder up frame ${i}`);
        if (!ps.isClimbing) break;
      }

      assert.equal(ps.isClimbing, false, 'Ladder climb up must finish');
      assert.ok(
        Math.abs(rig.state.feetY - ladder.topY) < 0.05,
        `Expected feetY=${ladder.topY}, got ${rig.state.feetY}`,
      );
      const topPen = maxHorizontalPenetration(
        rig.state.posX,
        rig.state.feetY,
        rig.state.posZ,
        rig.state.currentHeight,
        rig.built.colliders,
      );
      assert.ok(topPen.depth < 0.02, `Penetrated collider after climbing up: ${topPen.depth}`);

      rig.teleport(
        ladder.topX + ladder.outX * 0.35,
        ladder.topY,
        ladder.topZ + ladder.outZ * 0.35,
        ladder.intoYaw + Math.PI,
        -0.6,
      );
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canClimb, true, 'Should detect ladder climb down at top edge');

      rig.tapKey('KeyE');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isClimbing, true);

      for (let i = 0; i < 200; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `ladder down frame ${i}`);
        if (!ps.isClimbing) break;
      }

      assert.equal(ps.isClimbing, false, 'Ladder climb down must finish');
      assert.ok(Math.abs(rig.state.feetY - ladder.bottomY) < 0.05);
      const botPen = maxHorizontalPenetration(
        rig.state.posX,
        rig.state.feetY,
        rig.state.posZ,
        rig.state.currentHeight,
        rig.built.colliders,
      );
      assert.ok(botPen.depth < 0.02, `Penetrated collider after climbing down: ${botPen.depth}`);
    } finally {
      rig.dispose();
    }
  });
});
