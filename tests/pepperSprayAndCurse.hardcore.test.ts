import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import type { EnemyAIPlayerTarget } from '../src/engine/ai/types';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import { createFullSceneRig } from './helpers/testHarness';

function makePlayer(overrides: Partial<EnemyAIPlayerTarget> = {}): EnemyAIPlayerTarget {
  return {
    posX: 0,
    feetY: 0,
    posZ: 1.8,
    isCrouched: false,
    isHidden: false,
    ...overrides,
  };
}

describe('Pepper Spray (4s stun -> 25s blind, 5 uses) & Cursed Teddy', () => {
  it('spawns pepper spray with 5 uses and cursed teddy on the table', () => {
    const rig = createFullSceneRig();
    try {
      const spray = rig.built.pickups.find((p) => p.id === 'pepper-spray');
      const cursed = rig.built.pickups.find((p) => p.id === 'cursed-teddy');
      assert.ok(spray, 'Expected pepper-spray pickup on table');
      assert.equal(spray.kind, 'pepper_spray');
      assert.equal(spray.usesRemaining, 5);
      assert.equal(spray.maxUses, 5);
      assert.ok(cursed, 'Expected cursed-teddy pickup on table');
      assert.equal(cursed.kind, 'cursed');
    } finally {
      rig.dispose();
    }
  });

  it('stuns Granny for 4 seconds, then blinds her for 25 seconds while keeping hearing active', () => {
    const rig = createFullSceneRig();
    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
      ai.setSpawnPosition(0, 0, 0);

      // Start chase within close range
      let snap = ai.update(1 / 60, makePlayer({ posX: 0, posZ: 1.6 }));
      assert.equal(ai.isStunned(), false);
      assert.equal(ai.isBlinded(), false);

      // Apply pepper spray (4s stun, 25s blind)
      ai.applyPepperSpray(4.0, 25.0);
      assert.equal(ai.isStunned(), true);
      assert.equal(ai.isBlinded(), false);

      const startPos = ai.getPosition();

      // Noise must be ignored while stunned
      const heardWhileStunned = ai.alertToNoise(6, 0, {
        y: 0,
        radius: 30,
        loudness: 1.0,
        kind: 'custom',
      });
      assert.equal(heardWhileStunned, false);

      // Advance 2 seconds: still stunned, frozen in place, cannot attack
      for (let i = 0; i < 120; i++) {
        snap = ai.update(1 / 60, makePlayer({ posX: 0, posZ: 0.6 }));
      }
      assert.equal(snap.isStunned, true);
      assert.equal(snap.isBlinded, false);
      assert.equal(snap.canAttack, false);
      const midPos = ai.getPosition();
      assert.ok(
        Math.hypot(midPos.x - startPos.x, midPos.z - startPos.z) < 0.01,
        'Enemy must remain frozen during pepper spray stun',
      );

      // Advance remaining ~2.1s to cross 4.0s stun -> enters 25s blind phase
      for (let i = 0; i < 130; i++) {
        snap = ai.update(1 / 60, makePlayer({ posX: 0, posZ: 4.5 }));
      }
      assert.equal(snap.isStunned, false);
      assert.equal(snap.isBlinded, true);
      assert.ok(
        (snap.blindRemainingSec ?? 0) > 24.0 && (snap.blindRemainingSec ?? 0) <= 25.0,
        `Expected ~25s blind remaining, got ${snap.blindRemainingSec}`,
      );

      // Hearing still works while blinded
      const heardWhileBlind = ai.alertToNoise(4, 3, {
        y: 0,
        radius: 30,
        loudness: 1.0,
        kind: 'custom',
      });
      assert.equal(heardWhileBlind, true);

      // After 25.5 more seconds, blind clears
      for (let i = 0; i < 1530; i++) {
        snap = ai.update(1 / 60, makePlayer({ posX: -10, posZ: -10 }));
      }
      assert.equal(snap.isStunned, false);
      assert.equal(snap.isBlinded, false);
    } finally {
      rig.dispose();
    }
  });

  it('activates global cursed rage while held and still honors pepper spray blindness', () => {
    const rig = createFullSceneRig();
    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors });
      ai.setSpawnPosition(0, 0, 0);

      // Distant hidden player is not seen normally
      let snap = ai.update(1 / 60, makePlayer({ posX: -12, posZ: -12, isHidden: true }));
      assert.equal(snap.state, 'patrol');
      assert.equal(ai.isCursedRaged(), false);

      // Holding cursed teddy triggers enraged global tracking even when hidden
      ai.setCursedRage(true);
      assert.equal(ai.isCursedRaged(), true);
      for (let i = 0; i < 10; i++) {
        snap = ai.update(1 / 60, makePlayer({ posX: -12, posZ: -12, isHidden: true }));
      }
      assert.equal(snap.isCursedRaged, true);
      assert.equal(snap.state, 'chase');

      // Cursed rage grants immunity to pepper spray while held
      ai.applyPepperSpray(4.0, 25.0);
      for (let i = 0; i < 260; i++) {
        snap = ai.update(1 / 60, makePlayer({ posX: -12, posZ: -12 }));
      }
      assert.equal(snap.isStunned, false);
      assert.equal(snap.isBlinded, false);
      assert.equal(snap.isCursedRaged, true);

      // Dropping cursed teddy clears rage
      ai.setCursedRage(false);
      assert.equal(ai.isCursedRaged(), false);
    } finally {
      rig.dispose();
    }
  });

  it('blocks picking up items through a closed door until the door opens', () => {
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      const item = rig.built.pickups[0];
      // Place item just behind the closed door along its forward normal
      item.centerX = door.centerX - door.fwdX * 0.35;
      item.centerY = 1.05;
      item.centerZ = door.centerZ - door.fwdZ * 0.35;
      item.mesh.position.set(item.centerX, item.centerY, item.centerZ);
      item.mesh.updateMatrixWorld(true);
      item.hitMesh.visible = true;

      // Stand on the opposite side of the closed door looking right at the item
      const camX = door.centerX + door.fwdX * 0.9;
      const camZ = door.centerZ + door.fwdZ * 0.9;
      const yaw = Math.atan2(-(item.centerX - camX), -(item.centerZ - camZ));
      const pitch = Math.atan2(item.centerY - 1.49, Math.hypot(item.centerX - camX, item.centerZ - camZ));
      rig.teleport(camX, 0, camZ, yaw, pitch);
      const closedState = rig.step(3, 1 / 60);
      assert.equal(closedState.canPickup, false, 'Must not be able to pick up items through a closed door');

      // Trying to interact should open the door rather than snatch the item through it
      rig.tapKey('KeyE');
      const afterInteract = rig.step(2, 1 / 60);
      assert.equal(afterInteract.hasHeldItem, false, 'Pressing E on a closed door must not grab the item behind it');
    } finally {
      rig.dispose();
    }
  });

  it('keeps stunned enemy eyes group visible (eyelids shut) and root upright without weird tilting', () => {
    const rig = createFullSceneRig();
    try {
      const mesh = buildEnemyMesh(rig.scene);
      const ai = new SimpleEnemyAI(rig.built.colliders, { doors: rig.built.doors, mesh });
      ai.setSpawnPosition(0, 0, 0);

      ai.update(1 / 60, makePlayer({ posX: 0, posZ: 1.8 }));
      ai.applyPepperSpray(4.0, 25.0);
      mesh.setStunned?.(true, 0.5);
      const snap = ai.update(1 / 60, makePlayer({ posX: 0, posZ: 1.8 }));
      assert.equal(snap.isStunned, true);
      assert.equal(snap.eyeBlink, 1, 'Eyes must be tightly shut while stunned');

      const eyesGroup = mesh.root.getObjectByName('EnemyEyes');
      assert.ok(eyesGroup, 'EnemyEyes group must exist');
      assert.equal(eyesGroup!.visible, true, 'Stunned Granny must keep her eyes visible (with shut lids), not vanish');
      assert.equal(mesh.root.rotation.x, 0, 'Enemy root rotation.x must stay upright when stunned');
      assert.equal(mesh.root.rotation.z, 0, 'Enemy root rotation.z must stay upright when stunned');

      mesh.setStunned?.(false, 0);
      mesh.dispose();
    } finally {
      rig.dispose();
    }
  });
});
