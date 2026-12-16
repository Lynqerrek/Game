import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import { assertAllFinite, createFullSceneRig } from './helpers/testHarness';

describe('Hardcore Hiding Spots (Lockers, Cabinets, Bed, Chest)', () => {
  it('enters locker, enforces peek clamp & crouch inside, and exits with collider restored', () => {
    const rig = createFullSceneRig();
    try {
      const locker = rig.built.lockers[0];
      rig.teleport(
        locker.centerX + locker.outX * 1.4,
        0,
        locker.centerZ + locker.outZ * 1.4,
        locker.intoYaw,
        0,
      );
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, true, 'Should detect locker');

      rig.tapKey('Space');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `locker enter ${i}`);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true);
      assert.equal(ps.isLockerAnimating, false);
      assert.equal(locker.doorCollider.disabled, true);

      const baseYaw = rig.state.yaw;
      rig.look(10000, -10000);
      ps = rig.step(5, 1 / 60);
      const yawDiff = Math.abs(Math.atan2(Math.sin(rig.state.yaw - baseYaw), Math.cos(rig.state.yaw - baseYaw)));
      assert.ok(yawDiff <= CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW + 0.01);
      assert.ok(rig.state.pitch <= CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH + 0.01);

      rig.tapKey('KeyC');
      ps = rig.step(20, 1 / 60);
      assert.equal(ps.isCrouched, true);

      rig.tapKey('Space');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `locker exit ${i}`);
        if (!ps.isLockerAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isHiding, false);
      assert.equal(locker.doorCollider.disabled, false, 'Door collider must re-enable after locker exit');
    } finally {
      rig.dispose();
    }
  });

  it('enters and exits both single and double cabinets cleanly', () => {
    const rig = createFullSceneRig();
    try {
      assert.equal(rig.built.cabinets.length, 2);
      for (const cab of rig.built.cabinets) {
        rig.teleport(
          cab.centerX + cab.outX * 1.4,
          0,
          cab.centerZ + cab.outZ * 1.4,
          cab.intoYaw,
          -0.4,
        );
        let ps = rig.step(2, 1 / 60);
        assert.equal(ps.canHide, true, `Should detect ${cab.variant} cabinet`);

        rig.tapKey('KeyE');
        for (let i = 0; i < 160; i++) {
          ps = rig.step(1, 1 / 60);
          assertAllFinite(rig, `${cab.variant} cab enter ${i}`);
          if (!ps.isCabinetAnimating) break;
        }
        assert.equal(ps.isHiding, true);
        assert.equal(ps.isCrouched, true);

        rig.look(-8000, 8000);
        rig.step(5, 1 / 60);
        assert.ok(Math.abs(rig.state.pitch) <= CONTROLLER_CONSTANTS.CABINET_PEEK_MAX_PITCH + 0.01);

        rig.tapKey('KeyE');
        let exitedWhileStillLow = false;
        for (let i = 0; i < 160; i++) {
          ps = rig.step(1, 1 / 60);
          assertAllFinite(rig, `${cab.variant} cab exit ${i}`);
          if (i < 25 && ps.isCabinetAnimating) {
            assert.equal(
              ps.isCrouched,
              true,
              `${cab.variant} cab exit frame ${i} should keep crouch posture before standing up`,
            );
            exitedWhileStillLow = true;
          }
          if (!ps.isCabinetAnimating && !ps.isHiding) break;
        }
        assert.equal(exitedWhileStillLow, true);
        assert.equal(ps.isHiding, false);
        assert.equal(ps.isCrouched, false);
        assert.equal(cab.doorCollider.disabled, false);
      }
    } finally {
      rig.dispose();
    }
  });

  it('hides under bed, slides along bed length within bounds, and exits to the entered side', () => {
    const rig = createFullSceneRig();
    try {
      const bed = rig.built.beds[0];
      const startX = bed.centerX + bed.sideX * (bed.halfW + 0.7);
      const startZ = bed.centerZ + bed.sideZ * (bed.halfW + 0.7);
      rig.teleport(startX, 0, startZ, Math.PI * 0.5, -0.45);

      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, true, 'Should detect bed from side');

      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `bed enter ${i}`);
        if (!ps.isBedAnimating) break;
      }
      assert.equal(ps.isBedHiding, true);

      const maxSlide = bed.halfL - CONTROLLER_CONSTANTS.BED_SLIDE_EDGE_MARGIN;
      rig.keyDown('KeyD');
      rig.step(120, 1 / 60);
      rig.keyUp('KeyD');
      const zAfterD = rig.state.posZ - bed.centerZ;
      assert.ok(Math.abs(zAfterD) <= maxSlide + 0.02, `Slid beyond bed edge: ${zAfterD}`);

      rig.keyDown('KeyA');
      rig.step(180, 1 / 60);
      rig.keyUp('KeyA');
      const zAfterA = rig.state.posZ - bed.centerZ;
      assert.ok(Math.abs(zAfterA) <= maxSlide + 0.02, `Slid beyond bed edge: ${zAfterA}`);
      assert.ok(Math.abs(zAfterD - zAfterA) > 0.4, 'A/D sliding under bed did not move player');

      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `bed exit ${i}`);
        if (!ps.isBedAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isBedHiding, false);
      assert.ok(
        rig.state.posX > bed.centerX + bed.halfW,
        `Should exit onto +X side, exited at x=${rig.state.posX}`,
      );
    } finally {
      rig.dispose();
    }
  });

  it('hides in chest from the top without lid peeking and exits hiding spots with W or F', () => {
    const rig = createFullSceneRig();
    try {
      const chest = rig.built.chests[0];
      assert.ok(chest, 'Scene must contain a chest');

      rig.teleport(
        chest.centerX - chest.sideX * (chest.halfW + 0.65),
        0,
        chest.centerZ - chest.sideZ * (chest.halfW + 0.65),
        -Math.PI * 0.5,
        -0.55,
      );
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, false, 'Should NOT detect chest from side');
      rig.tapKey('KeyE');
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.isChestAnimating, false, 'Must NOT enter chest from side');

      rig.teleport(
        chest.centerX - chest.outX * (chest.halfD + 0.72),
        0,
        chest.centerZ - chest.outZ * (chest.halfD + 0.72),
        chest.outYaw,
        -0.55,
      );
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, false, 'Should NOT detect chest from back');

      rig.teleport(
        chest.centerX + chest.outX * chest.frontAnchorDist,
        0,
        chest.centerZ + chest.outZ * chest.frontAnchorDist,
        chest.intoYaw,
        -0.55,
      );
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, true, 'Should detect chest from front');

      rig.tapKey('KeyE');
      let peakCamY = 0;
      let minLidRotX = 0;
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `chest enter ${i}`);
        peakCamY = Math.max(peakCamY, rig.camera.position.y);
        minLidRotX = Math.min(minLidRotX, chest.lidPivot.rotation.x);
        if (!ps.isChestAnimating) break;
      }
      assert.equal(ps.isChestHiding, true, 'Should be hidden inside chest');
      assert.equal(ps.isCrouched, true, 'Should be tucked inside chest');
      assert.equal(chest.lidCollider.disabled, true, 'Lid collider must disable while inside chest');
      assert.ok(peakCamY > chest.boxTopY + 0.55, `Enter must climb over chest top, peakCamY=${peakCamY}`);
      assert.ok(minLidRotX < -1.0, `Lid must swing open during top entry, minRotX=${minLidRotX}`);
      assert.ok(Math.abs(chest.lidPivot.rotation.x) < 0.02, 'Lid must stay closed once tucked inside');

      rig.look(8000, -8000);
      rig.step(5, 1 / 60);
      assert.ok(rig.state.pitch <= CONTROLLER_CONSTANTS.CHEST_PEEK_MAX_PITCH + 0.02);

      rig.tapKey('KeyW');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isChestAnimating, true, 'Pressing W inside chest should trigger exit');
      assert.equal(ps.isHiding, false, 'Exit should begin immediately on W');

      let exitPeakY = 0;
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `chest exit ${i}`);
        exitPeakY = Math.max(exitPeakY, rig.camera.position.y);
        if (!ps.isChestAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isChestHiding, false);
      assert.equal(ps.isHiding, false);
      assert.equal(chest.lidCollider.disabled, false, 'Lid collider must re-enable after exit');
      assert.ok(Math.abs(chest.lidPivot.rotation.x) < 0.01);
      assert.ok(exitPeakY > chest.boxTopY + 0.55, `Exit must climb back out top, exitPeakY=${exitPeakY}`);
      assert.ok(
        rig.state.posZ > chest.centerZ + chest.halfD,
        `Should exit in front of chest, z=${rig.state.posZ}`,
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
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true);
      rig.tapKey('KeyW');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isLockerAnimating, true, 'Pressing W inside locker should trigger exit');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isHiding, false);

      rig.teleport(
        locker.centerX + locker.outX * 1.4,
        0,
        locker.centerZ + locker.outZ * 1.4,
        locker.intoYaw,
        0,
      );
      rig.step(2, 1 / 60);
      rig.tapKey('KeyF');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true, 'KeyF should enter locker');
      rig.tapKey('KeyF');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isLockerAnimating, true, 'KeyF should trigger locker exit');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isHiding, false);

      const ladder = rig.built.ladders[0];
      rig.teleport(ladder.bottomX, ladder.bottomY, ladder.bottomZ, ladder.intoYaw, 0.2);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyF');
      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isClimbing, true, 'KeyF should climb ladder');
      for (let i = 0; i < 200; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isClimbing) break;
      }
      assert.equal(ps.isClimbing, false);
    } finally {
      rig.dispose();
    }
  });

  it('uses KeyR to enter and exit hiding spots without triggering non-hiding actions', () => {
    const rig = createFullSceneRig();
    try {
      const waitFrames = (maxFrames: number, done: (ps: ReturnType<typeof rig.step>) => boolean) => {
        let ps = rig.step(1, 1 / 60);
        for (let i = 0; i < maxFrames && !done(ps); i++) {
          ps = rig.step(1, 1 / 60);
        }
        return ps;
      };

      // KeyR enters & exits locker
      const locker = rig.built.lockers[0];
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      assert.equal(rig.step(2, 1 / 60).canHide, true);
      rig.tapKey('KeyR');
      let ps = waitFrames(150, (s) => !s.isLockerAnimating);
      assert.equal(ps.isHiding, true, 'KeyR should enter locker');
      rig.tapKey('KeyR');
      ps = waitFrames(150, (s) => !s.isLockerAnimating && !s.isHiding);
      assert.equal(ps.isHiding, false, 'KeyR should exit locker');

      // KeyR enters & exits cabinet
      const cab = rig.built.cabinets[0];
      rig.teleport(cab.centerX + cab.outX * 1.4, 0, cab.centerZ + cab.outZ * 1.4, cab.intoYaw, -0.4);
      assert.equal(rig.step(2, 1 / 60).canHide, true);
      rig.tapKey('KeyR');
      ps = waitFrames(160, (s) => !s.isCabinetAnimating);
      assert.equal(ps.isHiding, true, 'KeyR should enter cabinet');
      rig.tapKey('KeyR');
      ps = waitFrames(160, (s) => !s.isCabinetAnimating && !s.isHiding);
      assert.equal(ps.isHiding, false, 'KeyR should exit cabinet');

      // KeyR enters & exits under bed
      const bed = rig.built.beds[0];
      rig.teleport(bed.centerX + bed.sideX * (bed.halfW + 0.7), 0, bed.centerZ, Math.PI * 0.5, -0.45);
      assert.equal(rig.step(2, 1 / 60).canHide, true);
      rig.tapKey('KeyR');
      ps = waitFrames(160, (s) => !s.isBedAnimating);
      assert.equal(ps.isBedHiding, true, 'KeyR should enter under bed');
      rig.tapKey('KeyR');
      ps = waitFrames(160, (s) => !s.isBedAnimating && !s.isHiding);
      assert.equal(ps.isBedHiding, false, 'KeyR should exit under bed');

      // KeyR enters & exits chest
      const chest = rig.built.chests[0];
      rig.teleport(
        chest.centerX + chest.outX * chest.frontAnchorDist,
        0,
        chest.centerZ + chest.outZ * chest.frontAnchorDist,
        chest.intoYaw,
        -0.55,
      );
      assert.equal(rig.step(2, 1 / 60).canHide, true);
      rig.tapKey('KeyR');
      ps = waitFrames(160, (s) => !s.isChestAnimating);
      assert.equal(ps.isChestHiding, true, 'KeyR should enter chest');
      rig.tapKey('KeyR');
      ps = waitFrames(160, (s) => !s.isChestAnimating && !s.isHiding);
      assert.equal(ps.isChestHiding, false, 'KeyR should exit chest');

      // KeyR must NOT trigger pickup, door, vault, or ladder
      const item = rig.built.pickups[0];
      rig.teleport(item.centerX, 0, item.centerZ + 1.15, 0, Math.atan2(item.centerY - 1.49, 1.15));
      assert.equal(rig.step(2, 1 / 60).canPickup, true);
      rig.tapKey('KeyR');
      assert.equal(rig.step(2, 1 / 60).hasHeldItem, false, 'KeyR must not pick up item');

      const door = rig.built.doors[0];
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      assert.equal(rig.step(2, 1 / 60).canDoorOpen, true);
      rig.tapKey('KeyR');
      assert.equal(rig.step(2, 1 / 60).isDoorAnimating, false, 'KeyR must not open door');

      rig.teleport(0, 0, 2.98, 0, -0.15);
      assert.equal(rig.step(2, 1 / 60).canVault, true);
      rig.tapKey('KeyR');
      assert.equal(rig.step(2, 1 / 60).isVaulting, false, 'KeyR must not trigger vault');
    } finally {
      rig.dispose();
    }
  });
});
