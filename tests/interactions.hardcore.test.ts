import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

describe('Hardcore Interactions (Vault, Ladder, Lockers, Cabinets, Bed, Doors)', () => {
  it('vaults over the vault wall from both sides and preserves symmetry after 2π yaw spins', () => {
    const rig = createFullSceneRig();
    try {
      // South side of vault wall (z = 2.225, maxZ = 2.475)
      rig.teleport(0, 0, 2.98, 0, -0.15);
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canVault, true, 'Should detect vault wall from south');

      // Spin yaw by full +2π before vaulting to test wrapped yaw handling
      rig.state.yaw = Math.PI * 2;
      rig.step(1, 1 / 60);
      rig.tapKey('Space');

      ps = rig.step(1, 1 / 60);
      assert.equal(ps.isVaulting, true, 'Vault should start');

      // Mid-vault: input toggles/movement should be ignored and camera must stay finite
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

      // Now turn 180 degrees (yaw = PI) and vault back north -> south
      rig.teleport(0, 0, 1.48, Math.PI, -0.15);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canVault, true, 'Should detect vault wall from north');

      // KeyE should also trigger vaulting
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

      // KeyF should also trigger vaulting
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

  it('prevents vaulting or standing-interact straight through a low ceiling when crouch-blocked', () => {
    const rig = createFullSceneRig();
    try {
      // Place a low ceiling directly over the south side of the vault wall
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
      rig.step(30, 1 / 60); // crouch down while clear
      rig.keyDown('KeyW');
      rig.step(28, 1 / 60); // walk underneath low ceiling
      rig.keyUp('KeyW');
      rig.tapKey('KeyC'); // try standing -> now crouch-blocked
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

      // Stand at ladder bottom facing into ladder (intoYaw)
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

      // Position near top edge looking down toward ladder rungs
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

      // Extreme mouse look while inside must stay clamped
      const baseYaw = rig.state.yaw;
      rig.look(10000, -10000);
      ps = rig.step(5, 1 / 60);
      const yawDiff = Math.abs(Math.atan2(Math.sin(rig.state.yaw - baseYaw), Math.cos(rig.state.yaw - baseYaw)));
      assert.ok(yawDiff <= CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_YAW + 0.01);
      assert.ok(rig.state.pitch <= CONTROLLER_CONSTANTS.LOCKER_PEEK_MAX_PITCH + 0.01);

      // Can crouch inside locker
      rig.tapKey('KeyC');
      ps = rig.step(20, 1 / 60);
      assert.equal(ps.isCrouched, true);

      // Exit locker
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
            assert.equal(ps.isCrouched, true, `${cab.variant} cab exit frame ${i} should keep crouch posture before standing up`);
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
      // Approach from +side (+X side of bed at x=3.4, z=2.3) facing -X (yaw = +PI/2)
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

      // Slide left and right under bed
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

      // Exit bed -> must emerge on the +X side where player entered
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

  it('hides in chest from the top without lid peeking and exits hiding spots with W', () => {
    const rig = createFullSceneRig();
    try {
      const chest = rig.built.chests[0];
      assert.ok(chest, 'Scene must contain a chest');

      // Side and back approaches must NOT allow entering the chest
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

      // Approach from the front looking down at the chest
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

      // Look around while inside -> stays clamped inside chest
      rig.look(8000, -8000);
      rig.step(5, 1 / 60);
      assert.ok(rig.state.pitch <= CONTROLLER_CONSTANTS.CHEST_PEEK_MAX_PITCH + 0.02);

      // Press W inside chest -> immediately begins exiting (no lid peeking)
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

      // Also verify W exits locker hiding spot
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

      // Verify F enters and exits locker, and climbs ladder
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

  it('opens door away from player and soft-pushes player out when closed inside doorway', () => {
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      assert.equal(door.isOpen, false);

      // Stand south of door facing north (yaw=0)
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canDoorOpen, true, 'Should prompt E / F / Space · Open');

      // Press Space to open door, then close it back with Space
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

      // Press E to open door
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      ps = rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 60; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isDoorAnimating) break;
      }
      assert.equal(door.isOpen, true, 'KeyE should open door');
      assert.ok(door.doorPivot.rotation.y > 0, 'Door should swing away from south player (+angle)');

      // Step directly inside the doorway frame, look at the open door leaf (hinge -X, swung -Z), and press F to close on self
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

      // Run frames so soft-push moves player cleanly out without teleporting or penetrating walls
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

      // Left-click must NOT open door, vault, climb ladder, or enter/exit hiding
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

  it('allows slight bounded camera look during vault, ladder climb, and hide animations and pulls it back toward center', () => {
    const rig = createFullSceneRig();
    try {
      // 1) Vault look: mouse sensitivity is heavily weighted, bounded, and pulled back toward center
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

      // 2) Ladder look: extreme mouse delta stays bounded near LADDER_LOOK_MAX_* and pulls back toward center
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

      // 3) Locker enter animation look: bounded near HIDE_ANIM_LOOK_MAX_* and pulled back cleanly before hidden state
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

  it('picks up test item with E, F, or Space (not LMB) and holds it in Granny-style camera viewmodel', () => {
    const aimAtItem = (rig: ReturnType<typeof createFullSceneRig>) => {
      const item = rig.built.pickups[0];
      assert.ok(item, 'Scene must contain test pickup item on table');
      const camX = item.centerX;
      const camZ = item.centerZ + 1.15;
      const dx = item.centerX - camX;
      const dy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      const dz = item.centerZ - camZ;
      const pitch = Math.atan2(dy, Math.hypot(dx, dz));
      rig.teleport(camX, 0, camZ, 0, pitch);
      return item;
    };

    // Verify LMB click never triggers item pickup (neither unlocked nor pointer-locked)
    {
      const rig = createFullSceneRig();
      try {
        aimAtItem(rig);
        let ps = rig.step(2, 1 / 60);
        assert.equal(ps.canPickup, true);
        rig.env.canvasElement.emit('pointerdown', { button: 0, pointerId: 1 });
        rig.env.windowTarget.emit('pointerup', { button: 0, pointerId: 1 });
        ps = rig.step(2, 1 / 60);
        assert.equal(ps.hasHeldItem, false, 'LMB must not pick up item');
      } finally {
        rig.dispose();
      }
    }

    for (const trigger of ['KeyE', 'KeyF', 'Space'] as const) {
      const rig = createFullSceneRig();
      try {
        const item = aimAtItem(rig);
        let ps = rig.step(2, 1 / 60);
        assert.equal(ps.canPickup, true, `Should detect pickup prompt before ${trigger}`);
        assert.equal(ps.hasHeldItem, false);

        rig.tapKey(trigger);

        ps = rig.step(1, 1 / 60);
        assert.equal(ps.hasHeldItem, true, `${trigger} should pick up item`);
        assert.equal(ps.canPickup, false, 'Pickup prompt should clear once item is held');
        assert.equal(item.isHeld, true);
        assert.equal(item.hitMesh.visible, false);

        // Item mesh must move into the dedicated viewmodel scene under viewModelCamera (never clips into world walls)
        const pivot = item.mesh.parent;
        assert.ok(
          pivot && pivot.parent === rig.viewModelCamera,
          'Held item must attach to dedicated viewModelCamera pivot',
        );
        let ancestor: THREE.Object3D | null = item.mesh;
        while (ancestor?.parent) ancestor = ancestor.parent;
        assert.equal(ancestor, rig.viewModelScene, 'Held item must belong to separate viewModelScene pass');
        assert.equal(rig.controller.isViewModelVisible(), true);

        // Step through pickup raise-in animation + walking bob and verify valid Granny-style pose & sway
        rig.keyDown('KeyW');
        let minWalkX = Infinity;
        let maxWalkX = -Infinity;
        for (let i = 0; i < 40; i++) {
          ps = rig.step(1, 1 / 60);
          if (i >= 18) {
            minWalkX = Math.min(minWalkX, pivot.position.x);
            maxWalkX = Math.max(maxWalkX, pivot.position.x);
          }
        }
        rig.keyUp('KeyW');
        assertAllFinite(rig, `held walking (${trigger})`);
        assert.equal(pivot.visible, true);
        assert.ok(pivot.position.x > 0.12, `Held item should be positioned to the right, got x=${pivot.position.x}`);
        assert.ok(pivot.position.y < -0.08, `Held item should be in lower hand view, got y=${pivot.position.y}`);
        assert.ok(pivot.position.z < -0.2, `Held item should sit in front of camera, got z=${pivot.position.z}`);
        assert.ok(maxWalkX - minWalkX > 0.015, `Expected noticeable walk swing arc, got span=${maxWalkX - minWalkX}`);

        // Settle to idle, then test FOV / zoom invariance (RMB squint & crouch)
        rig.step(30, 1 / 60);
        const idleFov = rig.camera.fov;
        const vmBaseX = pivot.position.x;
        const vmBaseY = pivot.position.y;
        rig.env.canvasElement.emit('pointerdown', { button: 2 });
        rig.step(30, 1 / 60);
        assert.ok(rig.camera.zoom > 1.2, 'World camera should zoom when squinting');
        assert.equal(rig.viewModelCamera.fov, CONTROLLER_CONSTANTS.VIEWMODEL_FOV);
        assert.equal(rig.viewModelCamera.zoom, 1, 'Viewmodel camera zoom must remain invariant');
        assert.ok(Math.abs(pivot.position.x - vmBaseX) < 0.015);
        assert.ok(Math.abs(pivot.position.y - vmBaseY) < 0.015);
        rig.env.windowTarget.emit('pointerup', { button: 2 });
        rig.step(30, 1 / 60);
        assert.ok(Math.abs(rig.camera.fov - idleFov) < 0.5);

        // Settle to idle, then test camera-look inertia lag
        const restX = pivot.position.x;
        const restY = pivot.position.y;
        rig.look(120, -90); // turn right + look up -> item should lag left (-x) and down (-y)
        rig.step(2, 1 / 60);
        assert.ok(pivot.position.x < restX - 0.008, `Expected look-right lag left, restX=${restX}, x=${pivot.position.x}`);
        assert.ok(pivot.position.y < restY - 0.006, `Expected look-up lag down, restY=${restY}, y=${pivot.position.y}`);
        rig.step(40, 1 / 60);
        assert.ok(Math.abs(pivot.position.x - restX) < 0.012, 'Look sway X should settle smoothly back near rest');

        // Concealing inside locker tucks and hides the held item, then restores it cleanly on exit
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
        rig.tapKey('KeyE');
        for (let i = 0; i < 150; i++) {
          ps = rig.step(1, 1 / 60);
          assertAllFinite(rig, `held locker enter ${i}`);
          if (!ps.isLockerAnimating) break;
        }
        assert.equal(ps.isHiding, true);
        assert.equal(ps.hasHeldItem, true);
        assert.equal(pivot.visible, false, 'Held item should tuck away while hiding in locker');

        rig.tapKey('KeyE');
        for (let i = 0; i < 150; i++) {
          ps = rig.step(1, 1 / 60);
          if (!ps.isLockerAnimating && !ps.isHiding) break;
        }
        ps = rig.step(30, 1 / 60);
        assert.equal(ps.isHiding, false);
        assert.equal(pivot.visible, true, 'Held item should reappear after exiting hiding spot');
      } finally {
        rig.dispose();
      }
    }
  });

  it('drops held item with Q safely onto surfaces without clipping through walls and allows re-pickup', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      assert.ok(item);

      const pickUpCurrentItem = () => {
        const camX = item.centerX;
        const onTable =
          item.centerY > 0.5 &&
          item.centerX > -3.7 &&
          item.centerX < -1.5 &&
          item.centerZ > 4.4 &&
          item.centerZ < 6.0;
        const camZ = onTable ? Math.max(item.centerZ + 0.85, 6.26) : item.centerZ + 0.85;
        const dz = camZ - item.centerZ;
        const dy = item.centerY - rig.state.currentEyeHeight;
        const pitch = Math.atan2(dy, dz);
        rig.teleport(camX, 0, camZ, 0, pitch);
        const ps = rig.step(2, 1 / 60);
        assert.equal(ps.canPickup, true, `Should detect item at (${item.centerX}, ${item.centerY}, ${item.centerZ})`);
        rig.tapKey('KeyE');
        const after = rig.step(2, 1 / 60);
        assert.equal(after.hasHeldItem, true);
      };

      // 1) Pick up from table, throw in open space -> arcs forward (> 1.2m), settles on floor, and can be picked back up
      pickUpCurrentItem();
      rig.teleport(0, 0, 7.5, 0, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      let ps = rig.step(1, 1 / 60);
      assert.equal(ps.hasHeldItem, false);
      assert.equal(item.isHeld, false);
      assert.equal(item.mesh.parent, rig.scene, 'Thrown item must return to world scene');

      let firstTouchFrame = -1;
      let prevYAfterTouch = Infinity;
      let bouncedUpAfterTouch = false;
      let snappedFlatOnFirstTouch = false;
      for (let i = 0; i < 90; i++) {
        ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `throw open frame ${i}`);
        if (firstTouchFrame === -1 && item.centerY <= 0.14) {
          firstTouchFrame = i;
          snappedFlatOnFirstTouch =
            Math.abs(item.mesh.rotation.x) < 0.02 && Math.abs(item.mesh.rotation.z) < 0.02;
          prevYAfterTouch = item.centerY;
        } else if (firstTouchFrame !== -1) {
          if (item.centerY > prevYAfterTouch + 0.002) {
            bouncedUpAfterTouch = true;
          }
          prevYAfterTouch = item.centerY;
        }
        if (!rig.controller.isItemDropping()) break;
      }
      assert.ok(
        firstTouchFrame > 0 && firstTouchFrame <= 28,
        `Drop should fall crisply without floating (first touch frame=${firstTouchFrame})`,
      );
      assert.equal(
        snappedFlatOnFirstTouch,
        false,
        'Item must NOT instantaneously snap flat on first surface touch',
      );
      assert.equal(bouncedUpAfterTouch, false, 'Item must NOT bounce back upward off the floor');
      assert.equal(rig.controller.isItemDropping(), false, 'Thrown item must settle on floor');
      assert.ok(7.5 - item.centerZ > 1.0, `Expected throw distance > 1.0m, got ${7.5 - item.centerZ}`);
      assert.ok(Math.abs(item.centerY - 0.04) < 0.01, `Expected floor rest y=0.04, got ${item.centerY}`);
      assert.equal(item.hitMesh.visible, true);

      // Walk/look at thrown brick on the floor and pick it back up cleanly
      rig.teleport(item.centerX, 0, item.centerZ + 0.85, 0, Math.atan2(item.centerY - 1.4, 0.85));
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canPickup, true, 'Should detect thrown item at its new floor position');
      rig.tapKey('KeyE');
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.hasHeldItem, true, 'Should pick up thrown item again');

      // 1b) Throw item onto the vault wall and verify Pickup takes priority over Vault (never gets trapped)
      rig.teleport(0, 0, 3.15, 0, -0.2);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 90; i++) {
        rig.step(1, 1 / 60);
        if (!rig.controller.isItemDropping()) break;
      }
      const vaultAimDx = item.centerX;
      const vaultAimDy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      const vaultAimDz = item.centerZ - 2.98;
      rig.teleport(0, 0, 2.98, Math.atan2(-vaultAimDx, -vaultAimDz), Math.atan2(vaultAimDy, Math.hypot(vaultAimDx, vaultAimDz)));
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canPickup, true, 'Pickup must take priority when aiming at item near/on vault wall');
      assert.equal(ps.canVault, false, 'Vault prompt must not shadow pickup');
      rig.tapKey('Space');
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.hasHeldItem, true, 'Space should pick up item instead of vaulting when aiming at item');
      assert.equal(ps.isVaulting, false);

      // 2) Throw directly into wall (metric wall at z = 11.4): must NOT clip through OR bounce far backward off wall
      const wallCollider = rig.built.colliders.find(
        (b) => b.minX < 0 && b.maxX > 0 && b.minZ < 11.4 && b.maxZ > 11.4 && b.maxY >= 2.0,
      )!;
      assert.ok(wallCollider);
      const itemR = item.radius ?? 0.135;
      rig.teleport(0, 0, wallCollider.minZ - 0.9, Math.PI, -0.05);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 60; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `wall throw frame ${i}`);
        if (!rig.controller.isItemDropping()) break;
      }
      assert.ok(
        item.centerZ <= wallCollider.minZ - itemR + 0.005,
        `Thrown item penetrated or crossed wall! minZ=${wallCollider.minZ}, item.centerZ=${item.centerZ}`,
      );
      assert.ok(
        item.centerZ >= wallCollider.minZ - itemR - 0.05,
        `Thrown item bounced off wall instead of dropping straight down! minZ=${wallCollider.minZ}, item.centerZ=${item.centerZ}`,
      );
      assert.ok(Math.abs(item.centerY - 0.04) < 0.01);

      // Nose-to-wall drop as well
      pickUpCurrentItem();
      rig.teleport(0, 0, wallCollider.minZ - CONTROLLER_CONSTANTS.RADIUS - 0.05, Math.PI, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 60; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `wall drop frame ${i}`);
        if (!rig.controller.isItemDropping()) break;
      }
      assert.ok(
        item.centerZ <= wallCollider.minZ - itemR + 0.005,
        `Dropped item penetrated or crossed wall! minZ=${wallCollider.minZ}, item.centerZ=${item.centerZ}`,
      );
      assert.ok(Math.abs(item.centerY - 0.04) < 0.01);

      // 3) Standing at table edge vs crouched under table
      pickUpCurrentItem();
      rig.teleport(-2.6, 0, 5.2 + 0.68 + 0.36, 0, -0.45); // standing south of table (-2.6, 5.2, halfD=0.68)
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 60; i++) {
        rig.step(1, 1 / 60);
        if (!rig.controller.isItemDropping()) break;
      }
      assert.ok(
        Math.abs(item.centerY - 0.80) < 0.015,
        `Standing drop facing table should land on tabletop (0.80), got ${item.centerY}`,
      );

      // Pick back up, crouch under table, and drop -> must land on floor (0.04), not pop onto tabletop
      pickUpCurrentItem();
      rig.teleport(-2.6, 0, 6.45, 0, 0);
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60);
      rig.keyDown('KeyW');
      rig.step(40, 1 / 60);
      rig.keyUp('KeyW');
      rig.step(2, 1 / 60);
      assert.ok(rig.state.posZ < 5.88 && rig.state.posZ > 4.52, 'Player should be crouched under table');
      rig.tapKey('KeyQ');
      for (let i = 0; i < 60; i++) {
        rig.step(1, 1 / 60);
        if (!rig.controller.isItemDropping()) break;
      }
      assert.ok(
        Math.abs(item.centerY - 0.04) < 0.015,
        `Crouched drop under table should land on floor (0.04), got ${item.centerY}`,
      );

      // 4) Pick up while crouched under table, exit table, stand up, and verify Q does NOT drop inside locker
      pickUpCurrentItem();
      rig.keyDown('KeyS');
      rig.step(45, 1 / 60);
      rig.keyUp('KeyS');
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60);
      assert.equal(rig.state.wantCrouch, false);

      const locker = rig.built.lockers[0];
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 150; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true);
      rig.tapKey('KeyQ');
      ps = rig.step(4, 1 / 60);
      assert.equal(ps.hasHeldItem, true, 'Must not drop item while hiding inside locker');
    } finally {
      rig.dispose();
    }
  });

  it('enforces precise item-only hitboxes on hiding spots and prevents off-edge floating', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      assert.ok(item);
      const itemR = item.radius ?? 0.135;

      const pickUpItem = () => {
        const onTable =
          item.centerY > 0.5 &&
          item.centerX > -3.7 &&
          item.centerX < -1.5 &&
          item.centerZ > 4.4 &&
          item.centerZ < 6.0;
        const camX = item.centerX;
        const camZ = onTable ? Math.max(item.centerZ + 0.85, 6.26) : item.centerZ + 0.85;
        const dy = item.centerY - rig.state.currentEyeHeight;
        rig.teleport(camX, 0, camZ, 0, Math.atan2(dy, camZ - item.centerZ));
        const ps = rig.step(2, 1 / 60);
        assert.equal(ps.canPickup, true);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      };

      const settleDrop = () => {
        rig.tapKey('KeyQ');
        for (let i = 0; i < 90; i++) {
          rig.step(1, 1 / 60);
          assertAllFinite(rig, `precision drop frame ${i}`);
          if (!rig.controller.isItemDropping()) break;
        }
        assert.equal(rig.controller.isItemDropping(), false);
      };

      // 1) Throwing directly at the open gap under the bed MUST NOT let the item go under the bed
      const bed = rig.built.beds[0];
      pickUpItem();
      rig.teleport(bed.centerX + bed.halfW + 0.9, 0, bed.centerZ, Math.PI * 0.5, -0.45);
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60); // crouch so throw aims directly into under-bed opening (y < 0.44)
      settleDrop();
      assert.ok(
        item.centerX >= bed.centerX + bed.halfW + itemR - 0.015,
        `Item must not go under bed! bed maxX=${bed.centerX + bed.halfW}, item.centerX=${item.centerX}`,
      );
      assert.ok(Math.abs(item.centerY - 0.04) < 0.015);

      // Stand up and verify player can STILL hide under the bed cleanly (item-only collider didn't block player)
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60);
      rig.teleport(bed.centerX + bed.halfW + 0.7, 0, bed.centerZ, Math.PI * 0.5, -0.45);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        const ps = rig.step(1, 1 / 60);
        if (!ps.isBedAnimating) break;
      }
      assert.equal(rig.step(1, 1 / 60).isBedHiding, true, 'Player must still hide under bed normally');
      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        const ps = rig.step(1, 1 / 60);
        if (!ps.isBedAnimating && !ps.isHiding) break;
      }

      // 2) Throwing ONTO the bed lands accurately on mattress/blanket (~0.71-0.77), NOT floating at headboard (1.12)
      const aimAtFloorItem = () => {
        const camX = Math.max(item.centerX, bed.centerX + bed.halfW + 0.72);
        const camZ = item.centerZ + 0.65;
        const dx = item.centerX - camX;
        const dz = item.centerZ - camZ;
        const dy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
        rig.teleport(camX, 0, camZ, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      };
      aimAtFloorItem();
      rig.teleport(bed.centerX + bed.halfW + 0.55, 0, bed.centerZ, Math.PI * 0.5, -0.35);
      rig.step(2, 1 / 60);
      settleDrop();
      assert.ok(
        Math.abs(item.centerX - bed.centerX) < bed.halfW,
        `Item should land on bed, x=${item.centerX}`,
      );
      assert.ok(
        item.centerY > 0.72 && item.centerY < 0.80,
        `Item on bed should rest at mattress/blanket height (~0.75-0.77), not float at 1.12! got y=${item.centerY}`,
      );

      // 3) Throwing onto cabinet countertop lands cleanly on top (0.945 + 0.04 = 0.985) and never enters cabinet
      const pickFromBed = () => {
        const camX = bed.centerX + bed.halfW + 0.75;
        const camZ = item.centerZ;
        const dx = item.centerX - camX;
        const dz = item.centerZ - camZ;
        const dy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
        rig.teleport(camX, 0, camZ, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      };
      pickFromBed();
      const cab = rig.built.cabinets[0];
      rig.teleport(cab.centerX, 0, cab.centerZ + 0.95, cab.intoYaw, -0.45);
      rig.step(2, 1 / 60);
      settleDrop();
      assert.ok(
        Math.abs(item.centerY - 0.985) < 0.02,
        `Item on cabinet countertop should rest at ~0.985, got y=${item.centerY}`,
      );

      // 4) Dropping right off the edge of the table MUST fall to floor (0.04), NEVER hover in mid-air off the edge
      {
        const camX = item.centerX;
        const camZ = cab.centerZ + 0.95;
        const dx = item.centerX - camX;
        const dz = item.centerZ - camZ;
        const dy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
        rig.teleport(camX, 0, camZ, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      }

      // Stand south of table so item crosses tabletop height (0.80) at z ≈ 5.95 (0.07m outside table edge 5.88): must fall to floor (0.04), NEVER float off edge!
      rig.teleport(-2.6, 0, 6.60, 0, -0.72);
      rig.step(2, 1 / 60);
      settleDrop();
      assert.ok(
        item.centerZ > 5.88,
        `Item should drop outside table south edge (5.88), got z=${item.centerZ}`,
      );
      assert.ok(
        Math.abs(item.centerY - 0.04) < 0.015,
        `Item whose center is off table edge (z=${item.centerZ}) must fall to floor (0.04), never float! got y=${item.centerY}`,
      );
    } finally {
      rig.dispose();
    }
  });

  it('produces varied non-repetitive Granny-style drops and recovers soft-locked items automatically', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      assert.ok(item);

      const pickUpItem = () => {
        const onTable =
          item.centerY > 0.5 &&
          item.centerX > -3.7 &&
          item.centerX < -1.5 &&
          item.centerZ > 4.4 &&
          item.centerZ < 6.0;
        const camX = item.centerX;
        const camZ = onTable ? Math.max(item.centerZ + 0.85, 6.26) : item.centerZ + 0.85;
        const dy = item.centerY - rig.state.currentEyeHeight;
        rig.teleport(camX, 0, camZ, 0, Math.atan2(dy, camZ - item.centerZ));
        const ps = rig.step(2, 1 / 60);
        assert.equal(ps.canPickup, true, `Should be able to aim at recovered item at (${item.centerX}, ${item.centerY}, ${item.centerZ})`);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      };

      // 1) Repeated drops from the exact same spot produce varied landing poses & yaw orientations
      const landings: Array<{ x: number; z: number; yaw: number }> = [];
      for (let trial = 0; trial < 4; trial++) {
        pickUpItem();
        rig.teleport(0, 0, 7.5, 0, -0.08);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyQ');
        for (let f = 0; f < 90; f++) {
          rig.step(1, 1 / 60);
          assertAllFinite(rig, `varied drop trial ${trial} frame ${f}`);
          if (!rig.controller.isItemDropping()) break;
        }
        assert.equal(rig.controller.isItemDropping(), false);
        landings.push({ x: item.centerX, z: item.centerZ, yaw: item.mesh.rotation.y });
      }
      const maxYawDelta = Math.max(
        ...landings.map((l) => Math.abs(l.yaw - landings[0].yaw)),
      );
      const maxZDelta = Math.max(
        ...landings.map((l) => Math.abs(l.z - landings[0].z)),
      );
      assert.ok(
        maxYawDelta > 0.08 || maxZDelta > 0.03,
        `Consecutive throws from same pose should vary naturally (maxYawDelta=${maxYawDelta}, maxZDelta=${maxZDelta})`,
      );

      // Walk slightly to record a grounded safeAnchor
      rig.teleport(-1.2, 0, 3.6, 0, 0);
      rig.step(4, 1 / 60);
      const beforeRecoveries = rig.controller.getItemRecoveryCount();

      // 2a) Soft-lock recovery: item placed/landed atop 2.08m locker roof -> recovered cleanly near safeAnchor
      const locker = rig.built.lockers[0];
      item.centerX = locker.centerX;
      item.centerY = 2.12;
      item.centerZ = locker.centerZ;
      item.mesh.position.set(item.centerX, item.centerY, item.centerZ);
      item.mesh.updateMatrixWorld(true);
      rig.step(2, 1 / 60);
      assert.equal(
        rig.controller.getItemRecoveryCount(),
        beforeRecoveries + 1,
        'Item atop 2.08m locker roof must trigger soft-lock recovery',
      );
      assert.ok(
        Math.hypot(item.centerX - (-1.2), item.centerZ - 3.6) < 1.2 &&
          Math.abs(item.centerY - 0.04) < 0.015,
        `Recovered item should land safely near player safeAnchor, got (${item.centerX}, ${item.centerY}, ${item.centerZ})`,
      );
      pickUpItem();

      // 2b) Soft-lock recovery: item dropped/placed atop 1.68m crouch-arch roof center
      rig.tapKey('KeyQ');
      for (let f = 0; f < 90; f++) {
        rig.step(1, 1 / 60);
        if (!rig.controller.isItemDropping()) break;
      }
      const rCount2 = rig.controller.getItemRecoveryCount();
      item.centerX = -5.5;
      item.centerY = 1.72;
      item.centerZ = -7.5;
      item.mesh.position.set(item.centerX, item.centerY, item.centerZ);
      item.mesh.updateMatrixWorld(true);
      rig.step(2, 1 / 60);
      assert.equal(
        rig.controller.getItemRecoveryCount(),
        rCount2 + 1,
        'Item atop 1.68m arch roof center must trigger soft-lock recovery',
      );

      // 2c) Soft-lock recovery: item clipped out of bounds / void
      const rCount3 = rig.controller.getItemRecoveryCount();
      item.centerX = 24;
      item.centerY = -4;
      item.centerZ = -20;
      item.mesh.position.set(item.centerX, item.centerY, item.centerZ);
      rig.step(2, 1 / 60);
      assert.equal(
        rig.controller.getItemRecoveryCount(),
        rCount3 + 1,
        'Out-of-bounds item must trigger soft-lock recovery',
      );

      // 2d) Soft-lock recovery: closing a door onto a resting item pinched inside the doorway
      const door = rig.built.doors[0];
      assert.ok(door);
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE'); // open door
      for (let f = 0; f < 50; f++) rig.step(1, 1 / 60);
      assert.equal(door.closedCollider.disabled, true);

      const rCount4 = rig.controller.getItemRecoveryCount();
      item.centerX = (door.closedCollider.minX + door.closedCollider.maxX) * 0.5;
      item.centerY = 0.04;
      item.centerZ = (door.closedCollider.minZ + door.closedCollider.maxZ) * 0.5;
      item.mesh.position.set(item.centerX, item.centerY, item.centerZ);
      item.mesh.updateMatrixWorld(true);
      rig.step(2, 1 / 60);
      assert.equal(rig.controller.getItemRecoveryCount(), rCount4, 'Item inside open doorway is reachable');

      rig.teleport(door.centerX, 0, door.centerZ + 1.1, Math.PI * 0.14, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE'); // close door over resting item
      for (let f = 0; f < 50; f++) rig.step(1, 1 / 60);
      assert.equal(door.closedCollider.disabled, false);
      assert.equal(
        rig.controller.getItemRecoveryCount(),
        rCount4 + 1,
        'Closing door onto resting item must recover it instead of trapping it inside door collider',
      );
      {
        const dx = item.centerX - rig.state.posX;
        const dz = item.centerZ - rig.state.posZ;
        const dy = item.centerY - rig.state.currentEyeHeight;
        rig.teleport(
          rig.state.posX,
          rig.state.feetY,
          rig.state.posZ,
          Math.atan2(-dx, -dz),
          Math.atan2(dy, Math.hypot(dx, dz)),
        );
        const psPick = rig.step(2, 1 / 60);
        assert.equal(psPick.canPickup, true);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      }
    } finally {
      rig.dispose();
    }
  });

  it('never clips into or falls through block edges when items are thrown directly at edges', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      assert.ok(item);
      const itemR = item.radius ?? 0.135;

      // Initial pickup from table
      rig.teleport(
        item.centerX,
        0,
        item.centerZ + 1.15,
        0,
        Math.atan2(item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT, 1.15),
      );
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);

      const itemBoxes = rig.built.colliders.filter(
        (b) => !b.disabled && b.collisionMask !== 'player',
      );

      const pickUpFromAnySpot = () => {
        if (item.isHeld) return;
        const offsets: Array<[number, number, number]> = [
          [0, 0, 0.85],
          [0, 0, -0.85],
          [0.85, 0, 0],
          [-0.85, 0, 0],
          [0, 3.36, 0.85],
          [0, 3.36, -0.85],
          [0.85, 3.36, 0],
          [-0.85, 3.36, 0],
        ];
        for (const [ox, gy, oz] of offsets) {
          const px = item.centerX + ox;
          const pz = item.centerZ + oz;
          const dx = item.centerX - px;
          const dz = item.centerZ - pz;
          const dy = item.centerY - (gy + CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT);
          const yaw = Math.atan2(-dx, -dz);
          const pitch = Math.atan2(dy, Math.hypot(dx, dz));
          rig.teleport(px, gy, pz, yaw, pitch);
          const ps = rig.step(2, 1 / 60);
          if (ps.canPickup) {
            rig.tapKey('KeyE');
            if (rig.step(2, 1 / 60).hasHeldItem) return;
          }
        }
        assert.fail(`Could not pick up settled item at (${item.centerX}, ${item.centerY}, ${item.centerZ})`);
      };

      const edgeThrows: Array<{ name: string; x: number; y: number; z: number; yaw: number; pitch: number; dt: number }> = [
        { name: 'vault-edge', x: 0, y: 0, z: 3.2, yaw: 0, pitch: -0.1, dt: 1 / 60 },
        { name: 'vault-corner', x: 1.05, y: 0, z: 2.85, yaw: 0.45, pitch: -0.25, dt: 1 / 30 },
        { name: 'table-edge-z', x: -2.6, y: 0, z: 6.55, yaw: 0, pitch: -0.7, dt: 1 / 60 },
        { name: 'table-edge-x', x: -1.0, y: 0, z: 5.2, yaw: Math.PI * 0.5, pitch: -0.85, dt: 1 / 60 },
        { name: 'step-edge-x', x: 5.45, y: 0, z: 0.2, yaw: -Math.PI * 0.5, pitch: -0.85, dt: 1 / 60 },
        { name: 'chest-edge', x: 2.6, y: 0, z: 6.2, yaw: 0, pitch: -0.35, dt: 1 / 60 },
        { name: 'balcony-edge', x: 10.85, y: 3.36, z: -1.6, yaw: Math.PI * 0.5, pitch: -0.5, dt: 1 / 60 },
      ];

      for (const t of edgeThrows) {
        pickUpFromAnySpot();
        rig.teleport(t.x, t.y, t.z, t.yaw, t.pitch);
        rig.step(1, t.dt);
        rig.tapKey('KeyQ');

        for (let f = 0; f < 90; f++) {
          rig.step(1, t.dt);
          assertAllFinite(rig, `${t.name} frame ${f}`);
          const halfW = item.halfWidth ?? 0.11;
          const halfH = item.halfHeight ?? 0.04;
          const halfD = item.halfDepth ?? 0.055;
          const cosP = Math.abs(Math.cos(item.mesh.rotation.x));
          const sinP = Math.abs(Math.sin(item.mesh.rotation.x));
          const cosR = Math.abs(Math.cos(item.mesh.rotation.z));
          const sinR = Math.abs(Math.sin(item.mesh.rotation.z));
          const effHalfH = sinR * cosP * halfW + cosR * cosP * halfH + sinP * halfD;

          for (const b of itemBoxes) {
            if (item.centerY - effHalfH < b.maxY - 0.008 && item.centerY + effHalfH > b.minY + 0.008) {
              const cx = Math.max(b.minX, Math.min(b.maxX, item.centerX));
              const cz = Math.max(b.minZ, Math.min(b.maxZ, item.centerZ));
              const dXZ = Math.hypot(item.centerX - cx, item.centerZ - cz);
              assert.ok(
                dXZ >= itemR - 0.01,
                `${t.name} frame ${f}: item clipped into block edge (dXZ=${dXZ.toFixed(4)} < ${(itemR - 0.01).toFixed(3)})`,
              );
            }
          }
          if (!rig.controller.isItemDropping()) break;
        }
        assert.equal(rig.controller.isItemDropping(), false, `${t.name} should settle cleanly`);
      }
    } finally {
      rig.dispose();
    }
  });
});


