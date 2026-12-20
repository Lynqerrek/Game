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

  it('uses faster, anxiety-filled hiding animations and tense breathing when actively chased', () => {
    const rig = createFullSceneRig();
    const origRandom = Math.random;
    try {
      const withFixedRandom = <T>(fn: () => T): T => {
        Math.random = () => 0.5;
        try {
          return fn();
        } finally {
          Math.random = origRandom;
        }
      };

      const runSpot = (
        label: string,
        setup: () => void,
        isAnimating: (ps: ReturnType<typeof rig.step>) => boolean,
        isHidden: (ps: ReturnType<typeof rig.step>) => boolean,
        checkClosed: () => void,
        chased: boolean,
        dropChaseMidEnter = false,
      ) => {
        return withFixedRandom(() => {
          setup();
          rig.controller.setChased(chased);
          let ps = rig.step(2, 1 / 60);
          assert.equal(ps.canHide, true, `${label}: should detect spot`);
          rig.tapKey('KeyE');

          let frames = 0;
          let prevRoll = rig.camera.rotation.z;
          let maxRollDelta = 0;
          let fovSum = 0;
          for (let i = 0; i < 180; i++) {
            if (dropChaseMidEnter && i === 6) {
              rig.controller.setChased(false);
            }
            ps = rig.step(1, 1 / 60);
            assertAllFinite(rig, `${label} chased=${chased} frame ${i}`);
            frames++;
            const dRoll = Math.abs(rig.camera.rotation.z - prevRoll);
            if (i > 1) maxRollDelta = Math.max(maxRollDelta, dRoll);
            prevRoll = rig.camera.rotation.z;
            fovSum += rig.camera.fov;
            if (!isAnimating(ps)) break;
          }
          const avgFov = fovSum / frames;
          assert.equal(isHidden(ps), true, `${label}: should finish hidden (chased=${chased})`);
          checkClosed();
          const px = rig.state.posX;
          const pz = rig.state.posZ;

          // Exit cleanly so next spot starts fresh
          rig.controller.setChased(chased);
          rig.tapKey('KeyE');
          let exitFrames = 0;
          for (let i = 0; i < 180; i++) {
            ps = rig.step(1, 1 / 60);
            assertAllFinite(rig, `${label} exit chased=${chased} frame ${i}`);
            exitFrames++;
            if (!isAnimating(ps) && !ps.isHiding) break;
          }
          assert.equal(ps.isHiding, false, `${label}: should finish exited`);
          checkClosed();
          rig.controller.setChased(false);
          return { frames, exitFrames, maxRollDelta, avgFov, px, pz };
        });
      };

      const locker = rig.built.lockers[0];
      const cab = rig.built.cabinets[0];
      const bed = rig.built.beds[0];
      const chest = rig.built.chests[0];

      const spots = [
        {
          label: 'locker',
          setup: () =>
            rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0),
          isAnimating: (ps: ReturnType<typeof rig.step>) => ps.isLockerAnimating,
          isHidden: (ps: ReturnType<typeof rig.step>) => ps.isHiding,
          checkClosed: () => assert.ok(Math.abs(locker.doorPivot.rotation.y) < 1e-4),
        },
        {
          label: 'cabinet',
          setup: () =>
            rig.teleport(cab.centerX + cab.outX * 1.4, 0, cab.centerZ + cab.outZ * 1.4, cab.intoYaw, -0.4),
          isAnimating: (ps: ReturnType<typeof rig.step>) => ps.isCabinetAnimating,
          isHidden: (ps: ReturnType<typeof rig.step>) => ps.isHiding,
          checkClosed: () => assert.ok(Math.abs(cab.leftDoorPivot.rotation.y) < 1e-4),
        },
        {
          label: 'bed',
          setup: () =>
            rig.teleport(bed.centerX + bed.sideX * (bed.halfW + 0.7), 0, bed.centerZ, Math.PI * 0.5, -0.45),
          isAnimating: (ps: ReturnType<typeof rig.step>) => ps.isBedAnimating,
          isHidden: (ps: ReturnType<typeof rig.step>) => ps.isBedHiding,
          checkClosed: () => {},
        },
        {
          label: 'chest',
          setup: () =>
            rig.teleport(
              chest.centerX + chest.outX * chest.frontAnchorDist,
              0,
              chest.centerZ + chest.outZ * chest.frontAnchorDist,
              chest.intoYaw,
              -0.55,
            ),
          isAnimating: (ps: ReturnType<typeof rig.step>) => ps.isChestAnimating,
          isHidden: (ps: ReturnType<typeof rig.step>) => ps.isChestHiding,
          checkClosed: () => assert.ok(Math.abs(chest.lidPivot.rotation.x) < 1e-4),
        },
      ];

      for (const spot of spots) {
        const calm = runSpot(spot.label, spot.setup, spot.isAnimating, spot.isHidden, spot.checkClosed, false);
        // Drop chase mid-enter to ensure panicked animation stays committed through completion
        const panic = runSpot(spot.label, spot.setup, spot.isAnimating, spot.isHidden, spot.checkClosed, true, true);
        assert.ok(
          panic.frames < calm.frames * 0.78,
          `${spot.label}: chased enter (${panic.frames}f) must be much faster than calm (${calm.frames}f)`,
        );
        assert.ok(
          panic.exitFrames < calm.exitFrames * 0.88,
          `${spot.label}: chased exit (${panic.exitFrames}f) must be faster than calm (${calm.exitFrames}f)`,
        );
        assert.ok(
          panic.maxRollDelta > calm.maxRollDelta * 1.25,
          `${spot.label}: chased enter must show stronger anxious tremor (panic=${panic.maxRollDelta.toFixed(4)}, calm=${calm.maxRollDelta.toFixed(4)})`,
        );
        assert.ok(
          panic.avgFov > calm.avgFov + 1.0,
          `${spot.label}: chased enter must include adrenaline FOV rush (panic=${panic.avgFov.toFixed(2)}, calm=${calm.avgFov.toFixed(2)})`,
        );
        assert.ok(
          Math.hypot(panic.px - calm.px, panic.pz - calm.pz) < 1e-3,
          `${spot.label}: panicked entry must settle at exact same resting anchor`,
        );
      }

      // Verify faster stressed hidden breathing inside locker while actively chased
      withFixedRandom(() => {
        rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
        rig.controller.setChased(false);
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        for (let i = 0; i < 150 && rig.step(1, 1 / 60).isLockerAnimating; i++) {
          // settle calm
        }
        const calmStart = rig.state.idleBreathPhase;
        rig.step(60, 1 / 60);
        const calmBreathDelta = rig.state.idleBreathPhase - calmStart;

        rig.controller.setChased(true);
        rig.step(15, 1 / 60); // ramp panicLevel up
        const chasedStart = rig.state.idleBreathPhase;
        rig.step(60, 1 / 60);
        const chasedBreathDelta = rig.state.idleBreathPhase - chasedStart;
        assert.ok(
          chasedBreathDelta > calmBreathDelta * 1.8,
          `Hidden breathing must be much faster while chased (chased=${chasedBreathDelta.toFixed(3)}, calm=${calmBreathDelta.toFixed(3)})`,
        );
        rig.controller.setChased(false);
      });
    } finally {
      Math.random = origRandom;
      rig.dispose();
    }
  });

  it('blocks exiting into walls and flips bed exits to the open opposite side', () => {
    const rig = createFullSceneRig();
    try {
      const waitFrames = (maxFrames: number, done: (ps: ReturnType<typeof rig.step>) => boolean) => {
        let ps = rig.step(1, 1 / 60);
        for (let i = 0; i < maxFrames && !done(ps); i++) {
          ps = rig.step(1, 1 / 60);
        }
        return ps;
      };
      const makeWallAt = (x: number, y: number, z: number) => ({
        minX: x - 0.5,
        maxX: x + 0.5,
        minY: y,
        maxY: y + 2.5,
        minZ: z - 0.5,
        maxZ: z + 0.5,
      });

      // 1. Bed: entered side blocked + real wing wall on opposite side -> stays hidden;
      //    after sliding past the wing wall, exits cleanly onto the clear opposite side
      const bed = rig.built.beds[0];
      const plusSideX = bed.centerX + bed.sideX * bed.frontOffset;

      rig.teleport(
        bed.centerX + bed.sideX * (bed.halfW + 0.7),
        0,
        bed.centerZ + bed.sideZ * (bed.halfW + 0.7),
        Math.PI * 0.5,
        -0.45,
      );
      assert.equal(rig.step(2, 1 / 60).canHide, true);
      rig.tapKey('KeyE');
      let ps = waitFrames(160, (s) => !s.isBedAnimating);
      assert.equal(ps.isBedHiding, true);

      // Block the entire +X side of the bed; at z=2.3 the -X side is blocked by the real wing wall
      const blockPlus = {
        minX: plusSideX - 0.5,
        maxX: plusSideX + 0.5,
        minY: bed.floorY,
        maxY: bed.floorY + 2.5,
        minZ: bed.centerZ - bed.halfL - 0.5,
        maxZ: bed.centerZ + bed.halfL + 0.5,
      };
      rig.built.colliders.push(blockPlus);
      rig.tapKey('KeyE');
      ps = rig.step(5, 1 / 60);
      assert.equal(ps.isBedHiding, true, 'Bed must refuse exit when both sides are blocked');
      assert.equal(ps.isBedAnimating, false);

      // Slide past the flanking wing wall toward +Z where the -X side is open
      rig.keyDown('KeyA');
      rig.step(90, 1 / 60);
      rig.keyUp('KeyA');
      rig.tapKey('KeyE');
      ps = waitFrames(160, (s) => !s.isBedAnimating && !s.isHiding);
      if (ps.isBedHiding) {
        // In case KeyA slid toward -Z instead of +Z depending on facing yaw, slide the other way
        rig.keyDown('KeyD');
        rig.step(180, 1 / 60);
        rig.keyUp('KeyD');
        rig.tapKey('KeyE');
        ps = waitFrames(160, (s) => !s.isBedAnimating && !s.isHiding);
      }
      assert.equal(ps.isBedHiding, false, 'Bed should exit onto clear opposite side');
      assert.ok(
        rig.state.posX < bed.centerX - bed.halfW,
        `Should flip to clear -X side, exited at x=${rig.state.posX}`,
      );
      rig.built.colliders.splice(rig.built.colliders.indexOf(blockPlus), 1);

      // 2. Locker: blocked front exit -> stays hidden until cleared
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
      ps = waitFrames(150, (s) => !s.isLockerAnimating);
      assert.equal(ps.isHiding, true);
      const lockerFrontX = locker.centerX + locker.outX * locker.frontAnchorDist;
      const lockerFrontZ = locker.centerZ + locker.outZ * locker.frontAnchorDist;
      const lockerBlock = makeWallAt(lockerFrontX, 0, lockerFrontZ);
      rig.built.colliders.push(lockerBlock);
      rig.tapKey('KeyE');
      ps = rig.step(5, 1 / 60);
      assert.equal(ps.isHiding, true, 'Locker must refuse exit when front is blocked');
      rig.built.colliders.splice(rig.built.colliders.indexOf(lockerBlock), 1);
      rig.tapKey('KeyE');
      ps = waitFrames(150, (s) => !s.isLockerAnimating && !s.isHiding);
      assert.equal(ps.isHiding, false);

      // 3. Cabinet: blocked front exit -> stays hidden until cleared
      const cab = rig.built.cabinets[0];
      rig.teleport(cab.centerX + cab.outX * 1.4, 0, cab.centerZ + cab.outZ * 1.4, cab.intoYaw, -0.4);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      ps = waitFrames(160, (s) => !s.isCabinetAnimating);
      assert.equal(ps.isHiding, true);
      const cabFrontX = cab.centerX + cab.outX * cab.frontAnchorDist;
      const cabFrontZ = cab.centerZ + cab.outZ * cab.frontAnchorDist;
      const cabBlock = makeWallAt(cabFrontX, 0, cabFrontZ);
      rig.built.colliders.push(cabBlock);
      rig.tapKey('KeyE');
      ps = rig.step(5, 1 / 60);
      assert.equal(ps.isHiding, true, 'Cabinet must refuse exit when front is blocked');
      rig.built.colliders.splice(rig.built.colliders.indexOf(cabBlock), 1);
      rig.tapKey('KeyE');
      ps = waitFrames(160, (s) => !s.isCabinetAnimating && !s.isHiding);
      assert.equal(ps.isHiding, false);

      // 4. Chest: blocked front exit -> stays hidden until cleared
      const chest = rig.built.chests[0];
      rig.teleport(
        chest.centerX + chest.outX * chest.frontAnchorDist,
        0,
        chest.centerZ + chest.outZ * chest.frontAnchorDist,
        chest.intoYaw,
        -0.55,
      );
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      ps = waitFrames(160, (s) => !s.isChestAnimating);
      assert.equal(ps.isChestHiding, true);
      const chestFrontX = chest.centerX + chest.outX * chest.frontAnchorDist;
      const chestFrontZ = chest.centerZ + chest.outZ * chest.frontAnchorDist;
      const chestBlock = makeWallAt(chestFrontX, chest.floorY, chestFrontZ);
      rig.built.colliders.push(chestBlock);
      rig.tapKey('KeyE');
      ps = rig.step(5, 1 / 60);
      assert.equal(ps.isChestHiding, true, 'Chest must refuse exit when front is blocked');
      rig.built.colliders.splice(rig.built.colliders.indexOf(chestBlock), 1);
      rig.tapKey('KeyE');
      ps = waitFrames(160, (s) => !s.isChestAnimating && !s.isHiding);
      assert.equal(ps.isChestHiding, false);
    } finally {
      rig.dispose();
    }
  });
});
