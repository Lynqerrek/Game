import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
      assert.equal(ps.canDoorOpen, true, 'Should prompt F · Open');

      // Space should NOT toggle door (door is E / F / Click only)
      rig.tapKey('Space');
      ps = rig.step(2, 1 / 60);
      assert.equal(door.isAnimating, false, 'Space must not trigger door');

      // Press E to open door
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
      assert.equal(ps.canDoorClose, true, 'Should prompt F · Close');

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

  it('shows pickup prompt when aiming at test item on table and accepts F or LMB without removing it yet', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      assert.ok(item, 'Scene must contain test pickup item on table');

      // Stand south of the table and aim down at the item on the tabletop
      const camX = item.centerX;
      const camZ = item.centerZ + 1.15;
      const dx = item.centerX - camX;
      const dy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
      const dz = item.centerZ - camZ;
      const pitch = Math.atan2(dy, Math.hypot(dx, dz));
      rig.teleport(camX, 0, camZ, 0, pitch);

      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canPickup, true, 'Should detect pickup prompt when aiming at test item');

      // Press E, F, and LMB: item remains in place and prompt stays active
      rig.tapKey('KeyE');
      ps = rig.step(2, 1 / 60);
      assert.equal(rig.built.pickups.length, 1);
      assert.equal(ps.canPickup, true, 'Prompt should remain after E while item is not picked up');

      rig.tapKey('KeyF');
      ps = rig.step(2, 1 / 60);
      assert.equal(rig.built.pickups.length, 1);
      assert.equal(ps.canPickup, true, 'Prompt should remain after F while item is not picked up');

      rig.env.canvasElement.emit('pointerdown', { button: 0 });
      ps = rig.step(2, 1 / 60);
      assert.equal(rig.built.pickups.length, 1);
      assert.equal(ps.canPickup, true, 'Prompt should remain after LMB while item is not picked up');

      // Looking away clears canPickup
      rig.teleport(camX, 0, camZ, Math.PI, 0);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canPickup, false, 'Prompt should clear when looking away from test item');
    } finally {
      rig.dispose();
    }
  });
});
