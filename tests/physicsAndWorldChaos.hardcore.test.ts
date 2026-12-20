import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import {
  applyControllerConstants,
  CONTROLLER_CONSTANTS,
  DEFAULT_CONTROLLER_CONSTANTS,
  resetControllerConstants,
} from '../src/engine/controller/constants';
import { createFullSceneRig } from './helpers/testHarness';

describe('Hardcore Multi-AI, Extreme Constants, Hiding Interrupts & Geometry Chaos Suite', () => {
  it('survives 12 simultaneous AIs (solid, ghostWalk, intangible, blind) dogpiling the player across 600 frames', () => {
    const rig = createFullSceneRig();
    const ais = Array.from({ length: 12 }, (_, i) => {
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        id: `crowd-${i}`,
        doors: rig.built.doors,
        traits:
          i % 4 === 0
            ? { blind: true, bloodhound: true, senseRadius: 5 }
            : i % 4 === 1
              ? { ghostWalk: true }
              : i % 4 === 2
                ? { intangible: true }
                : { berserker: true },
      });
      ai.syncPose((i % 3) * 0.25, 0, Math.floor(i / 3) * 0.25, i * 0.5);
      return ai;
    });

    rig.teleport(0.1, 0, 0.1, 0);
    for (let f = 0; f < 600; f++) {
      const dt = f % 20 === 0 ? 1 / 20 : 1 / 60;
      if (f % 40 === 0) rig.keyDown('KeyW');
      if (f % 40 === 20) rig.keyUp('KeyW');
      if (f % 30 === 0) rig.keyDown('KeyA');
      if (f % 30 === 10) rig.keyUp('KeyA');
      if (f % 30 === 20) rig.keyDown('KeyD');
      if (f % 50 === 0) rig.keyDown('KeyC');
      if (f % 50 === 15) rig.keyUp('KeyC');
      rig.step(1, dt);

      const pose = rig.controller.getPlayerPose();
      for (const ai of ais) {
        const snap = ai.update(dt, {
          posX: pose.posX,
          feetY: pose.feetY,
          posZ: pose.posZ,
          isCrouched: pose.isCrouched,
          isHidden: pose.isHidden,
          lookYaw: pose.lookYaw,
        });
        assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.z));
        if (!ai.isIntangible()) {
          rig.controller.resolveExternalCircleCollider(
            snap.x,
            snap.y,
            snap.z,
            ai.getRadius(),
            ai.getHeight(),
          );
        }
      }

      const after = rig.controller.getPlayerPose();
      assert.ok(Number.isFinite(after.posX) && Number.isFinite(after.feetY) && Number.isFinite(after.posZ));
      assert.ok(after.feetY >= -0.2 && after.feetY <= 6.5, `Unexpected feetY=${after.feetY}`);
      assert.ok(Math.abs(after.posX) <= 15.2 && Math.abs(after.posZ) <= 15.2);
    }
    rig.dispose();
  });

  it('mutating extreme CONTROLLER_CONSTANTS stays finite and resetControllerConstants restores exact defaults', () => {
    const rig = createFullSceneRig();
    try {
      applyControllerConstants({
        WALK_SPEED: 14,
        CROUCH_SPEED: 6,
        GRAVITY: 45,
        FOV: 115,
      });
      assert.equal(CONTROLLER_CONSTANTS.WALK_SPEED, 14);
      rig.keyDown('KeyW');
      rig.step(80, 1 / 60);
      const p = rig.controller.getPlayerPose();
      assert.ok(Number.isFinite(p.posX) && Number.isFinite(p.feetY) && Number.isFinite(p.posZ));
      assert.ok(Math.abs(p.posX) <= 15.2 && Math.abs(p.posZ) <= 15.2, 'Perimeter must hold even at high speed');
    } finally {
      resetControllerConstants();
      rig.dispose();
    }
    for (const [k, v] of Object.entries(DEFAULT_CONTROLLER_CONSTANTS)) {
      assert.equal(
        CONTROLLER_CONSTANTS[k as keyof typeof DEFAULT_CONTROLLER_CONSTANTS],
        v,
        `Constant ${k} did not reset cleanly`,
      );
    }
  });

  it('handles rapid door toggling, crouch/squint spam, dynamic collider insertion/removal, and pull-out safety', () => {
    const rig = createFullSceneRig();
    const door = rig.built.doors[0];
    assert.ok(door);

    rig.teleport(door.centerX, 0, door.centerZ + 1.1, Math.PI);
    const tempBoxes = [];
    for (let i = 0; i < 40; i++) {
      const box = {
        minX: -6 + (i % 8) * 0.5,
        maxX: -5.6 + (i % 8) * 0.5,
        minY: 0,
        maxY: 1.5,
        minZ: -6 + Math.floor(i / 8) * 0.5,
        maxZ: -5.6 + Math.floor(i / 8) * 0.5,
      };
      tempBoxes.push(box);
      rig.built.colliders.push(box);
    }

    for (let f = 0; f < 300; f++) {
      if (f % 8 === 0) rig.tapKey('KeyE');
      if (f % 10 === 0) rig.keyDown('KeyC');
      if (f % 10 === 5) rig.keyUp('KeyC');
      if (f % 12 === 0) rig.keyDown('ShiftLeft');
      if (f % 12 === 6) rig.keyUp('ShiftLeft');
      if (f % 24 === 0) rig.keyDown('KeyW');
      if (f % 24 === 12) rig.keyUp('KeyW');
      if (f % 30 === 0) rig.tapKey('KeyQ');
      if (f === 150) {
        assert.equal(rig.controller.beginPullOutFromHiding(0, 0), null);
      }
      rig.step(1, 1 / 60);
      const p = rig.controller.getPlayerPose();
      assert.ok(Number.isFinite(p.posX) && Number.isFinite(p.feetY) && Number.isFinite(p.posZ));
      assert.ok(p.feetY >= -0.2);
    }

    for (const box of tempBoxes) {
      const idx = rig.built.colliders.indexOf(box);
      if (idx >= 0) rig.built.colliders.splice(idx, 1);
    }
    rig.step(20, 1 / 60);
    const finalPose = rig.controller.getPlayerPose();
    assert.ok(Number.isFinite(finalPose.posX) && Number.isFinite(finalPose.posZ));
    rig.dispose();
  });

  it('survives rapid hiding-spot enter, blur, pointerlock loss, and pull-out across the locker without NaN or floor clip', () => {
    const rig = createFullSceneRig();
    const locker = rig.built.lockers[0];
    assert.ok(locker);

    rig.teleport(
      locker.centerX + locker.outX * 0.9,
      locker.floorY,
      locker.centerZ + locker.outZ * 0.9,
      locker.intoYaw,
    );
    rig.step(5, 1 / 60);
    rig.tapKey('KeyE');
    rig.step(12, 1 / 60);
    rig.releaseAllKeys();
    rig.env.documentTarget.exitPointerLock();
    rig.step(15, 1 / 60);
    const pull = rig.controller.beginPullOutFromHiding(
      locker.centerX + locker.outX * 1.4,
      locker.centerZ + locker.outZ * 1.4,
    );
    if (pull) {
      rig.step(40, 1 / 60);
    }
    const pose = rig.controller.getPlayerPose();
    assert.ok(Number.isFinite(pose.posX) && Number.isFinite(pose.feetY) && Number.isFinite(pose.posZ));
    assert.ok(pose.feetY >= -0.1, `Player clipped under floor after locker pull-out: ${pose.feetY}`);
    rig.dispose();
  });
});
