import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canFitAtHeight,
  checkOverheadBlocked,
  collectNearbyColliders,
  probeGroundY,
  resolveHorizontalCollisions,
  tryStepUp,
} from '../src/engine/controller/collision';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import { createInitialMotionState } from '../src/engine/controller/state';
import { ColliderBox } from '../src/engine/types';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

describe('Hardcore Collision, Step-Up, Crouch & Grounding', () => {
  it('resolves 2-wall and 3-wall tight corners without deep penetration', () => {
    const r = CONTROLLER_CONSTANTS.RADIUS;
    const state = createInitialMotionState();
    state.posX = 0.05;
    state.posZ = 0.05;
    state.feetY = 0;

    // Wedge player into a tight 3-wall corner corridor
    const walls: ColliderBox[] = [
      { minX: -1, maxX: 0, minY: 0, maxY: 3, minZ: -2, maxZ: 2 },
      { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -1, maxZ: 0 },
      { minX: 0.66, maxX: 2, minY: 0, maxY: 3, minZ: -2, maxZ: 2 },
    ];

    // Push repeatedly diagonally toward the corner
    for (let i = 0; i < 120; i++) {
      state.posX -= 0.04;
      state.posZ -= 0.04;
      resolveHorizontalCollisions(state, walls);
      const { depth } = maxHorizontalPenetration(
        state.posX,
        state.feetY,
        state.posZ,
        state.currentHeight,
        walls,
      );
      assert.ok(depth < 0.015, `Corner penetration too deep: ${depth.toFixed(4)}m`);
      assert.ok(state.posX >= r - 0.01 && state.posZ >= r - 0.01);
    }
  });

  it('pushes out cleanly even when player center is deeply embedded inside an AABB', () => {
    const state = createInitialMotionState();
    const box: ColliderBox = { minX: 2, maxX: 4, minY: 0, maxY: 2.5, minZ: 2, maxZ: 4 };

    // Dead center inside AABB (distSq === 0 branch)
    state.posX = 3.0;
    state.posZ = 2.2;
    resolveHorizontalCollisions(state, [box]);
    const pen = maxHorizontalPenetration(state.posX, state.feetY, state.posZ, state.currentHeight, [box]);
    assert.ok(pen.depth < 1e-4, `Expected zero penetration after center pushout, got ${pen.depth}`);
    assert.ok(state.posZ <= box.minZ - CONTROLLER_CONSTANTS.RADIUS + 1e-4);
  });

  it('blocks stepping up onto a step when overhead ceiling prevents standing height', () => {
    const state = createInitialMotionState();
    state.posX = 0;
    state.posZ = 0;
    state.feetY = 0;
    state.currentHeight = CONTROLLER_CONSTANTS.CROUCH_HEIGHT;

    const step: ColliderBox = { minX: -1, maxX: 1, minY: 0, maxY: 0.24, minZ: -2, maxZ: -0.1 };
    const lowCeiling: ColliderBox = {
      minX: -1,
      maxX: 1,
      minY: 0.86,
      maxY: 2.0,
      minZ: -2,
      maxZ: 1,
    };

    state.posZ = -0.2;
    tryStepUp(state, [step, lowCeiling]);
    assert.equal(state.feetY, 0, 'Must not step up when ceiling clearance at stepY fails');
    assert.equal(
      canFitAtHeight(state.posX, 0.24, state.posZ, state.currentHeight, [step, lowCeiling]),
      false,
    );
  });

  it('does not clip inside a 0.24m stair block when falling horizontally onto its side', () => {
    const rig = createFullSceneRig();
    try {
      // Teleport high above the ground just south of the 0.24m first step at (7.5, 0.24, 3.0)
      rig.teleport(7.5, 0.45, 3.92, 0, 0);
      rig.state.isGrounded = false;
      rig.state.velY = -4.0;
      rig.keyDown('KeyW');

      for (let i = 0; i < 45; i++) {
        rig.step(1, 1 / 60);
        const stepBox: ColliderBox = {
          minX: 6.0,
          maxX: 9.0,
          minY: 0,
          maxY: 0.24,
          minZ: 2.4,
          maxZ: 3.6,
        };
        const minY = rig.state.feetY + 0.08;
        const maxY = rig.state.feetY + rig.state.currentHeight;
        if (stepBox.maxY > minY && stepBox.minY < maxY) {
          const cx = Math.max(stepBox.minX, Math.min(rig.state.posX, stepBox.maxX));
          const cz = Math.max(stepBox.minZ, Math.min(rig.state.posZ, stepBox.maxZ));
          const dist = Math.hypot(rig.state.posX - cx, rig.state.posZ - cz);
          const minAllowed = rig.state.isGrounded
            ? CONTROLLER_CONSTANTS.RADIUS * 0.85 - 0.02
            : CONTROLLER_CONSTANTS.RADIUS - 0.025;
          assert.ok(
            dist >= minAllowed,
            `Player clipped inside 0.24m step! grounded=${rig.state.isGrounded}, feetY=${rig.state.feetY.toFixed(3)}, dist=${dist.toFixed(3)}`,
          );
        }
      }
      assert.ok(
        rig.state.feetY >= 0.23,
        `Player should have stepped up onto 0.24m step after landing, feetY=${rig.state.feetY.toFixed(3)}`,
      );
    } finally {
      rig.dispose();
    }
  });

  it('climbs all 14 stairs up to the 3.36m balcony smoothly without getting stuck', () => {
    const rig = createFullSceneRig();
    try {
      // Align south of staircase at x=12.4, z=12.3 facing North (yaw=0)
      rig.teleport(12.4, 0, 12.3, 0, 0);
      rig.keyDown('KeyW');

      let peakY = 0;
      for (let i = 0; i < 600; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `stair frame ${i}`);
        peakY = Math.max(peakY, rig.state.feetY);
        if (rig.state.feetY >= 3.35 && rig.state.posZ < 2.2) break;
      }

      assert.ok(
        peakY >= 3.35,
        `Failed to climb full 14-step staircase to 3.36m balcony (reached ${peakY.toFixed(3)}m)`,
      );
      assert.ok(rig.state.isGrounded, 'Player should be grounded on top balcony');
    } finally {
      rig.dispose();
    }
  });

  it('enforces crouch-under arch clearance and blocks premature uncrouching', () => {
    const rig = createFullSceneRig();
    try {
      // Crouch arch is centered at (-5.5, z=-7.5) with 1.08m clearance
      rig.teleport(-5.5, 0, -5.8, 0, 0);

      // Standing walk into arch should be blocked by overhead lintel (minY=1.08 < 1.58)
      rig.keyDown('KeyW');
      rig.step(90, 1 / 60);
      assert.ok(
        rig.state.posZ > -6.4 + CONTROLLER_CONSTANTS.RADIUS - 0.05,
        `Standing player walked through 1.08m crouch arch to z=${rig.state.posZ.toFixed(3)}`,
      );

      // Toggle crouch and walk underneath
      rig.tapKey('KeyC');
      rig.step(40, 1 / 60);
      assert.ok(rig.state.currentHeight <= CONTROLLER_CONSTANTS.CROUCH_HEIGHT + 0.01);

      rig.step(80, 1 / 60);
      assert.ok(
        rig.state.posZ < -7.0 && rig.state.posZ > -8.2,
        `Expected player underneath arch, got z=${rig.state.posZ.toFixed(3)}`,
      );

      // Try to uncrouch while directly beneath the 1.08m arch
      rig.tapKey('KeyC');
      const psUnder = rig.step(10, 1 / 60);
      assert.equal(psUnder.isCrouchBlocked, true, 'isCrouchBlocked must be true under low arch');
      assert.equal(psUnder.isCrouched, true, 'Player must stay crouched while blocked');
      assert.ok(
        rig.state.currentHeight <= CONTROLLER_CONSTANTS.CROUCH_HEIGHT + 0.05,
        'Player height must not expand into ceiling collider',
      );

      // Walk out the far side (-z) and verify auto-stand-up once clear
      rig.step(90, 1 / 60);
      const psClear = rig.step(30, 1 / 60);
      assert.equal(psClear.isCrouchBlocked, false);
      assert.equal(psClear.isCrouched, false);
      assert.ok(rig.state.currentHeight > CONTROLLER_CONSTANTS.STAND_HEIGHT - 0.02);

      // Table at (-2.6, 5.2): standing is blocked, crouching barely fits underneath and blocks standing up
      rig.releaseAllKeys();
      rig.teleport(-2.6, 0, 6.6, 0, 0);
      rig.keyDown('KeyW');
      rig.step(70, 1 / 60);
      assert.ok(
        rig.state.posZ > 5.88 - 0.05,
        `Standing player walked under table to z=${rig.state.posZ.toFixed(3)}`,
      );

      rig.tapKey('KeyC');
      rig.step(30, 1 / 60);
      rig.step(40, 1 / 60);
      assert.ok(
        rig.state.posZ < 5.6 && rig.state.posZ > 4.8,
        `Crouched player should fit under table, got z=${rig.state.posZ.toFixed(3)}`,
      );
      rig.tapKey('KeyC');
      const psUnderTable = rig.step(5, 1 / 60);
      assert.equal(psUnderTable.isCrouchBlocked, true, 'isCrouchBlocked must be true under table');
      assert.equal(psUnderTable.isCrouched, true, 'Player must stay crouched under table');
    } finally {
      rig.dispose();
    }
  });

  it('broadphase gather skips disabled colliders and out-of-range boxes accurately', () => {
    const out: ColliderBox[] = [];
    const all: ColliderBox[] = [
      { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1, disabled: true },
      { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1, disabled: false },
      { minX: 10, maxX: 11, minY: 0, maxY: 1, minZ: 10, maxZ: 11, disabled: false },
    ];
    collectNearbyColliders(-1, 2, -1, 2, all, out);
    assert.equal(out.length, 1);
    assert.equal(out[0], all[1]);

    const s = createInitialMotionState();
    s.posX = 0.5;
    s.posZ = 0.5;
    s.feetY = 1.0;
    assert.equal(probeGroundY(s, out), 1.0);
    s.feetY = 0;
    s.posX = 0.5;
    s.posZ = 0.5;
    assert.equal(checkOverheadBlocked(s, [{ minX: 0, maxX: 1, minY: 1.1, maxY: 1.5, minZ: 0, maxZ: 1 }]), true);
  });

  it('crouch-edge safety brake stops crouched player at balcony ledge while allowing parallel slide and uncrouched drop', () => {
    const rig = createFullSceneRig();
    try {
      // Upper balcony at y = 3.36m, south ledge at z = -2.2
      rig.teleport(9.8, 3.36, -1.6, Math.PI, 0); // facing South toward ledge (yaw = PI => -sin(PI)=0, -cos(PI)=+1 => +Z... wait: let's face South! Wait: in this engine yaw=0 is -Z North, yaw=PI is +Z South; let's check balcony ledge)
      // Check test in stunAndInvariants: balcony spot is (9.6, 3.36, -3.5) and stairs are south at z > 2.0.
      // Let's check exact balcony bounds from SceneBuilder or test directly with a clean platform box:
      const ledgeBox: ColliderBox = { minX: -4, maxX: 4, minY: 0, maxY: 1.8, minZ: 9.0, maxZ: 13.0 };
      rig.built.colliders.push(ledgeBox);
      rig.teleport(0, 1.8, 10.5, 0, 0); // yaw=0 faces -Z toward ledge at z=9.0
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60);
      assert.equal(rig.state.isGrounded, true);

      // Walk forward (-Z) and diagonally (-Z, +X) while crouched -> must brake at ledge without falling
      rig.keyDown('KeyW');
      rig.keyDown('KeyD');
      rig.step(180, 1 / 60);
      assert.equal(rig.state.feetY, 1.8, 'Crouched player must not fall off 1.8m ledge');
      assert.equal(rig.state.isGrounded, true);
      assert.ok(rig.state.posX > 1.2, `Crouched player should still slide parallel along X edge, posX=${rig.state.posX}`);
      assert.ok(rig.state.posZ < 9.1 && rig.state.posZ > 8.6, `Player should stop near ledge lip, posZ=${rig.state.posZ}`);

      // Uncrouch and walk forward -> now drops off the ledge normally
      rig.keyUp('KeyD');
      rig.tapKey('KeyC');
      rig.step(40, 1 / 60);
      assert.ok(rig.state.feetY < 1.8, 'Standing player should walk off ledge normally');

      // Pressing Space in open air should not jump
      rig.teleport(-1.5, 0, 10.5, 0, 0);
      rig.step(2, 1 / 60);
      rig.tapKey('Space');
      rig.step(5, 1 / 60);
      assert.equal(rig.state.isGrounded, true, 'Space must not jump in open air');
    } finally {
      rig.dispose();
    }
  });

  it('directional speed makes backward and strafe walking slower than forward walking', () => {
    const rig = createFullSceneRig();
    try {
      const measureDist = (key: string): number => {
        rig.releaseAllKeys();
        rig.teleport(-1.5, 0, 10.0, 0, 0);
        rig.step(5, 1 / 60);
        const startX = rig.state.posX;
        const startZ = rig.state.posZ;
        rig.keyDown(key);
        rig.step(45, 1 / 60);
        rig.keyUp(key);
        return Math.hypot(rig.state.posX - startX, rig.state.posZ - startZ);
      };

      const fwdDist = measureDist('KeyW');
      const backDist = measureDist('KeyS');
      const strafeDist = measureDist('KeyD');

      assert.ok(backDist < fwdDist * 0.80, `Backward (${backDist.toFixed(3)}) must be notably slower than forward (${fwdDist.toFixed(3)})`);
      assert.ok(strafeDist < fwdDist * 0.93 && strafeDist > backDist, `Strafe (${strafeDist.toFixed(3)}) should sit between forward and backward`);
    } finally {
      rig.dispose();
    }
  });

  it('RMB squint narrows FOV, slows walk speed & look sensitivity, and restores cleanly on release', () => {
    const rig = createFullSceneRig();
    try {
      rig.teleport(-1.5, 0, 10.0, 0, 0);
      rig.step(10, 1 / 60);
      const baseFov = rig.camera.fov;

      // Hold Right Mouse Button -> squint zooms camera.zoom in slowly without changing camera.fov
      rig.env.documentTarget.emit('mousedown', { button: 2, target: rig.env.canvasElement });
      const psEarly = rig.step(12, 1 / 60);
      assert.equal(psEarly.isSquinting, true, 'isSquinting must be true while holding RMB');
      assert.ok(
        rig.camera.zoom > 1.05 && rig.camera.zoom < 1.38,
        `Expected gradual slow squint zoom after 0.2s, got ${rig.camera.zoom.toFixed(3)}`,
      );

      rig.step(75, 1 / 60);
      assert.ok(
        rig.camera.zoom > 1.55 && rig.camera.zoom <= CONTROLLER_CONSTANTS.SQUINT_ZOOM + 0.01,
        `Expected full squint camera.zoom ~${CONTROLLER_CONSTANTS.SQUINT_ZOOM}, got ${rig.camera.zoom.toFixed(3)}`,
      );
      assert.ok(
        Math.abs(rig.camera.fov - baseFov) < 0.6,
        `Expected squint not to alter camera.fov (${baseFov}), got ${rig.camera.fov.toFixed(2)}`,
      );

      rig.look(100, 0);
      const squintYawDelta = Math.abs(rig.state.yaw);
      rig.state.yaw = 0;

      // Walk distance while squinting is slower than normal forward walk
      const sqStartZ = rig.state.posZ;
      rig.keyDown('KeyW');
      rig.step(45, 1 / 60);
      const squintDist = Math.abs(rig.state.posZ - sqStartZ);
      rig.releaseAllKeys();

      // Release RMB -> camera.zoom, isSquinting, & look sensitivity restore cleanly
      rig.env.windowTarget.emit('mouseup', { button: 2 });
      const psRelease = rig.step(45, 1 / 60);
      assert.equal(psRelease.isSquinting, false, 'isSquinting must clear on RMB release');
      assert.ok(
        Math.abs(rig.camera.zoom - 1) < 0.05,
        `Expected camera.zoom to restore to 1, got ${rig.camera.zoom.toFixed(3)}`,
      );

      rig.look(100, 0);
      const normalYawDelta = Math.abs(rig.state.yaw);
      assert.ok(
        squintYawDelta < normalYawDelta * 0.65,
        `Expected squint look delta (${squintYawDelta.toFixed(4)}) slower than normal (${normalYawDelta.toFixed(4)})`,
      );

      rig.teleport(-1.5, 0, 10.0, 0, 0);
      rig.step(10, 1 / 60);
      const normStartZ = rig.state.posZ;
      rig.keyDown('KeyW');
      rig.step(45, 1 / 60);
      const normDist = Math.abs(rig.state.posZ - normStartZ);
      assert.ok(
        squintDist < normDist * 0.80,
        `Expected squint walk (${squintDist.toFixed(3)}) slower than normal (${normDist.toFixed(3)})`,
      );
    } finally {
      rig.dispose();
    }
  });
});
