import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

describe('Hardcore Doors, Action Look & Input Guardrails', () => {
  it('opens door away from player, soft-pushes out of doorway, and blocks LMB on world actions', () => {
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      assert.equal(door.isOpen, false);

      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canDoorOpen, true, 'Should prompt E / F / Space · Open');

      rig.tapKey('Space');
      for (let i = 0; i < 60; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isDoorAnimating) break;
      }
      assert.equal(door.isOpen, true, 'Space should open door');
      assert.ok(door.doorPivot.rotation.y > 0, 'Door should swing away from south player (+angle)');

      rig.teleport(door.centerX, 0, door.centerZ + 1.1, Math.PI * 0.14, -0.1);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canDoorClose, true, 'Should prompt E / F / Space · Close');
      rig.tapKey('Space');
      for (let i = 0; i < 60; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isDoorAnimating) break;
      }
      assert.equal(door.isOpen, false, 'Space should close door');

      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      ps = rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 60; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isDoorAnimating) break;
      }
      assert.equal(door.isOpen, true, 'KeyE should open door');
      assert.ok(door.doorPivot.rotation.y > 0, 'Door should swing away from south player (+angle)');

      rig.teleport(door.centerX, 0, door.centerZ, Math.PI * 0.25, -0.1);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canDoorClose, true, 'Should prompt E / F / Space · Close');

      rig.tapKey('KeyF');
      for (let i = 0; i < 60; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isDoorAnimating) break;
      }
      assert.equal(door.isOpen, false);
      assert.ok(
        door.pendingCollider !== null ||
          maxHorizontalPenetration(
            rig.state.posX,
            rig.state.feetY,
            rig.state.posZ,
            rig.state.currentHeight,
            [door.closedCollider],
          ).depth < 0.01,
        'Door must activate soft-push pendingCollider when closing on player',
      );

      for (let i = 0; i < 60; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `door soft push ${i}`);
      }
      assert.equal(door.pendingCollider, null, 'Soft push should resolve cleanly');
      assert.equal(door.closedCollider.disabled, false);
      const pen = maxHorizontalPenetration(
        rig.state.posX,
        rig.state.feetY,
        rig.state.posZ,
        rig.state.currentHeight,
        rig.built.colliders,
      );
      assert.ok(pen.depth < 0.015, `Soft push left penetration ${pen.depth}`);

      // Left-click must NOT trigger door, vault, ladder, or hide enter/exit
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canDoorOpen, true);
      rig.env.canvasElement.emit('pointerdown', { button: 0 });
      ps = rig.step(2, 1 / 60);
      assert.equal(door.isAnimating, false);
      assert.equal(door.isOpen, false, 'Left-click must not open door');

      rig.teleport(0, 0, 2.98, 0, -0.15);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canVault, true);
      rig.env.canvasElement.emit('pointerdown', { button: 0 });
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isVaulting, false, 'Left-click must not trigger vault');

      const ladder = rig.built.ladders[0];
      rig.teleport(ladder.bottomX, ladder.bottomY, ladder.bottomZ, ladder.intoYaw, 0.2);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canClimb, true);
      rig.env.canvasElement.emit('pointerdown', { button: 0 });
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isClimbing, false, 'Left-click must not trigger ladder climb');

      const locker = rig.built.lockers[0];
      rig.teleport(
        locker.centerX + locker.outX * 1.4,
        0,
        locker.centerZ + locker.outZ * 1.4,
        locker.intoYaw,
        0,
      );
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, true);
      rig.env.canvasElement.emit('pointerdown', { button: 0 });
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.isLockerAnimating, false);
      assert.equal(ps.isHiding, false, 'Left-click must not enter hiding spot');

      rig.tapKey('KeyE');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true, 'KeyE should enter hiding spot');
      rig.env.canvasElement.emit('pointerdown', { button: 0 });
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.isLockerAnimating, false);
      assert.equal(ps.isHiding, true, 'Left-click must not exit hiding spot');
    } finally {
      rig.dispose();
    }
  });

  it('allows bounded camera look during vault, ladder climb, and hide animations and pulls back to center', () => {
    const rig = createFullSceneRig();
    try {
      rig.teleport(0, 0, 2.98, 0, -0.15);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      let ps = rig.step(10, 1 / 60);
      assert.equal(ps.isVaulting, true);

      const yawBeforeNudge = rig.camera.rotation.y;
      rig.look(-60, 0);
      ps = rig.step(1, 1 / 60);
      const smallNudgeDelta = Math.abs(rig.camera.rotation.y - yawBeforeNudge);
      assert.ok(
        smallNudgeDelta > 0.005 && smallNudgeDelta < 60 * CONTROLLER_CONSTANTS.MOUSE_SENS * 0.4,
        `Expected heavily damped mouse response during vault, got ${smallNudgeDelta}`,
      );

      rig.look(-5000, -5000);
      ps = rig.step(1, 1 / 60);
      const peakVaultYaw = rig.camera.rotation.y;
      const peakVaultPitch = rig.camera.rotation.x;
      assert.ok(
        peakVaultYaw > 0.06 && peakVaultYaw <= CONTROLLER_CONSTANTS.VAULT_LOOK_MAX_YAW + 0.08,
        `Expected tightly bounded vault yaw, got ${peakVaultYaw}`,
      );
      assert.ok(
        peakVaultPitch > 0.02 && peakVaultPitch <= CONTROLLER_CONSTANTS.VAULT_LOOK_MAX_PITCH + 0.12,
        `Expected tightly bounded vault pitch, got ${peakVaultPitch}`,
      );

      for (let i = 0; i < 120; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `vault look frame ${i}`);
        if (!ps.isVaulting) break;
      }
      assert.equal(ps.isVaulting, false);
      assert.ok(
        Math.abs(rig.state.yaw) < 0.02,
        `Expected vault look offset to pull back toward center yaw (0), got ${rig.state.yaw}`,
      );
      assert.ok(
        Math.abs(rig.state.pitch) < 0.02,
        `Expected vault look offset to pull back toward center pitch (0), got ${rig.state.pitch}`,
      );

      const ladder = rig.built.ladders[0];
      rig.teleport(ladder.bottomX, ladder.bottomY, ladder.bottomZ, ladder.intoYaw, 0.2);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      ps = rig.step(25, 1 / 60);
      assert.equal(ps.isClimbing, true);

      rig.look(5000, 5000);
      ps = rig.step(1, 1 / 60);
      const ladderYawDelta = Math.atan2(
        Math.sin(rig.camera.rotation.y - ladder.intoYaw),
        Math.cos(rig.camera.rotation.y - ladder.intoYaw),
      );
      assert.ok(
        ladderYawDelta < -0.06 && Math.abs(ladderYawDelta) <= CONTROLLER_CONSTANTS.LADDER_LOOK_MAX_YAW + 0.08,
        `Expected tightly bounded ladder yaw delta, got ${ladderYawDelta}`,
      );

      for (let i = 0; i < 200; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `ladder look frame ${i}`);
        if (!ps.isClimbing) break;
      }
      assert.equal(ps.isClimbing, false);
      const finalLadderYawDelta = Math.atan2(
        Math.sin(rig.state.yaw - ladder.intoYaw),
        Math.cos(rig.state.yaw - ladder.intoYaw),
      );
      assert.ok(
        Math.abs(finalLadderYawDelta) < 0.02,
        `Expected ladder look offset to pull back toward center, got ${finalLadderYawDelta}`,
      );

      const locker = rig.built.lockers[0];
      rig.teleport(
        locker.centerX + locker.outX * 1.4,
        0,
        locker.centerZ + locker.outZ * 1.4,
        locker.intoYaw,
        0,
      );
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      ps = rig.step(15, 1 / 60);
      assert.equal(ps.isLockerAnimating, true);

      rig.look(-5000, -5000);
      ps = rig.step(1, 1 / 60);
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `locker anim look frame ${i}`);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true);
      assert.ok(
        Math.abs(rig.state.pitch) < 0.02,
        `Expected locker enter pitch offset to pull back toward 0, got ${rig.state.pitch}`,
      );
    } finally {
      rig.dispose();
    }
  });
});
