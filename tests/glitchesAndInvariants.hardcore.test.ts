import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildHidingCabinet } from '../src/engine/scene/cabinetMesh';
import { buildHidingLocker } from '../src/engine/scene/lockerMesh';
import { createSharedSceneMaterials, ResourceTracker } from '../src/engine/scene/meshHelpers';
import { ColliderBox, HidingCabinet, HidingLocker } from '../src/engine/types';
import {
  assertAllFinite,
  createFullSceneRig,
  maxHorizontalPenetration,
} from './helpers/testHarness';

describe('Hardcore Glitches, Stress Chaos & Cross-FPS Invariants', () => {
  it('clears all keys, pointer drag, and squint states on blur, visibilitychange, pointercancel, and dispose', () => {
    const rig = createFullSceneRig();
    try {
      // Hold multiple movement keys and RMB squint, then fire blur
      rig.keyDown('KeyW');
      rig.keyDown('KeyD');
      rig.env.canvasElement.emit('pointerdown', { button: 2 });
      rig.step(20, 1 / 60);
      assert.equal(rig.state.velZ !== 0 || rig.state.velX !== 0, true);
      assert.equal(rig.lastPublicState.isSquinting || rig.camera.zoom > 1.05, true);

      rig.env.windowTarget.emit('blur');
      const afterBlur = rig.step(40, 1 / 60);
      assert.ok(Math.abs(rig.state.velX) < 0.01 && Math.abs(rig.state.velZ) < 0.01, 'Movement must stop after blur');
      assert.equal(afterBlur.isSquinting, false, 'RMB squint must clear after blur');

      // Hold keys + unlocked pointer drag + RMB, then hide tab (visibilitychange)
      rig.env.documentTarget.pointerLockElement = null;
      rig.env.documentTarget.emit('pointerlockchange');
      rig.keyDown('KeyA');
      rig.env.canvasElement.emit('pointerdown', { button: 0, pointerId: 7, clientX: 100, clientY: 100 });
      rig.env.canvasElement.emit('pointerdown', { button: 2 });
      rig.step(10, 1 / 60);

      (rig.env.documentTarget as unknown as { visibilityState: string }).visibilityState = 'hidden';
      rig.env.documentTarget.emit('visibilitychange');
      rig.step(40, 1 / 60);
      assert.ok(Math.abs(rig.state.velX) < 0.01, 'Visibility hidden must clear stuck movement keys');
      const yawBefore = rig.state.yaw;
      rig.env.windowTarget.emit('pointermove', { pointerId: 7, clientX: 300, clientY: 200 });
      rig.step(1, 1 / 60);
      assert.equal(rig.state.yaw, yawBefore, 'Visibility hidden must abort active pointer drag');

      // pointercancel must end active left-button drag cleanly without locking pointer
      rig.env.canvasElement.emit('pointerdown', { button: 0, pointerId: 9, clientX: 50, clientY: 50 });
      rig.env.windowTarget.emit('pointercancel', { button: 0, pointerId: 9 });
      const yawBeforeCancelMove = rig.state.yaw;
      rig.env.windowTarget.emit('pointermove', { pointerId: 9, clientX: 250, clientY: 50 });
      rig.step(1, 1 / 60);
      assert.equal(rig.state.yaw, yawBeforeCancelMove, 'pointercancel must release drag tracking');
    } finally {
      rig.dispose();
    }
  });

  it('ignores NaN, Infinity, and garbage mouse look deltas across every controller mode', () => {
    const rig = createFullSceneRig();
    try {
      const poisonLook = () => {
        rig.look(Number.NaN, Number.POSITIVE_INFINITY);
        rig.look(Number.NEGATIVE_INFINITY, Number.NaN);
        rig.look(1e9, -1e9);
      };

      // Free look & squint
      rig.teleport(0, 0, 7.0, 0, 0);
      poisonLook();
      rig.step(5, 1 / 60);
      assertAllFinite(rig, 'poison look idle');

      rig.env.canvasElement.emit('pointerdown', { button: 2 });
      poisonLook();
      rig.step(5, 1 / 60);
      assertAllFinite(rig, 'poison look squint');
      rig.env.windowTarget.emit('pointerup', { button: 2 });

      // Vault animation look
      rig.teleport(0, 0, 2.98, 0, -0.15);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      rig.step(4, 1 / 60);
      poisonLook();
      for (let i = 0; i < 90; i++) {
        const ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `poison look vault ${i}`);
        if (!ps.isVaulting) break;
      }

      // Locker hide look (both animating & hidden)
      const locker = rig.built.lockers[0];
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      poisonLook();
      for (let i = 0; i < 150; i++) {
        const ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `poison look locker anim ${i}`);
        if (!ps.isLockerAnimating) break;
      }
      poisonLook();
      rig.step(5, 1 / 60);
      assertAllFinite(rig, 'poison look locker hidden');
      rig.tapKey('KeyE');
      for (let i = 0; i < 150; i++) {
        const ps = rig.step(1, 1 / 60);
        assertAllFinite(rig, `poison look locker exit ${i}`);
        if (!ps.isLockerAnimating && !ps.isHiding) break;
      }
    } finally {
      rig.dispose();
    }
  });

  it('survives rapid action-spam chaos across every station without NaNs or stuck colliders', () => {
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      const locker = rig.built.lockers[0];
      const chest = rig.built.chests[0];
      const cab = rig.built.cabinets[0];
      const bed = rig.built.beds[0];
      const ladder = rig.built.ladders[0];

      const spots: Array<{ x: number; y: number; z: number; yaw: number; pitch: number }> = [
        { x: 0, y: 0, z: 2.98, yaw: 0, pitch: -0.15 },
        { x: locker.centerX + locker.outX * 1.4, y: 0, z: locker.centerZ + locker.outZ * 1.4, yaw: locker.intoYaw, pitch: 0 },
        { x: cab.centerX + cab.outX * 1.4, y: 0, z: cab.centerZ + cab.outZ * 1.4, yaw: cab.intoYaw, pitch: -0.4 },
        { x: chest.centerX + chest.outX * chest.frontAnchorDist, y: 0, z: chest.centerZ + chest.outZ * chest.frontAnchorDist, yaw: chest.intoYaw, pitch: -0.55 },
        { x: bed.centerX + bed.sideX * (bed.halfW + 0.7), y: 0, z: bed.centerZ, yaw: Math.PI * 0.5, pitch: -0.45 },
        { x: ladder.bottomX, y: ladder.bottomY, z: ladder.bottomZ, yaw: ladder.intoYaw, pitch: 0.2 },
        { x: door.centerX, y: 0, z: door.centerZ + 1.1, yaw: 0, pitch: -0.1 },
      ];

      const spamKeys = ['KeyE', 'KeyF', 'Space', 'KeyC', 'KeyW', 'KeyQ', 'KeyA', 'KeyD'];
      for (let sIdx = 0; sIdx < spots.length; sIdx++) {
        const s = spots[sIdx];
        rig.teleport(s.x, s.y, s.z, s.yaw, s.pitch);
        rig.step(2, 1 / 60);

        for (let f = 0; f < 95; f++) {
          if (f % 3 === 0) rig.tapKey(spamKeys[(f + sIdx) % spamKeys.length]);
          if (f % 7 === 0) rig.look(180 * ((f % 2 === 0) ? 1 : -1), -90);
          rig.step(1, 1 / 60);
          assertAllFinite(rig, `chaos spot ${sIdx} frame ${f}`);
        }

        // Release chaos and wait for any active transition to finish or exit hiding spot
        rig.releaseAllKeys();
        for (let f = 0; f < 160; f++) {
          const ps = rig.step(1, 1 / 60);
          if (ps.isHiding) rig.tapKey('KeyW');
          if (!ps.isVaulting && !ps.isClimbing && !ps.isHiding && !ps.isLockerAnimating && !ps.isCabinetAnimating && !ps.isBedAnimating && !ps.isChestAnimating) {
            break;
          }
        }
      }

      // Let settling complete cleanly
      const settled = rig.step(60, 1 / 60);
      assert.equal(settled.isVaulting, false);
      assert.equal(settled.isClimbing, false);
      assert.equal(settled.isHiding, false);
      assert.equal(settled.isHardLanding, false);
      assert.equal(locker.doorCollider.disabled, false);
      assert.equal(cab.doorCollider.disabled, false);
      assert.equal(chest.lidCollider.disabled, false);
    } finally {
      rig.dispose();
    }
  });

  it('maintains cross-framerate parity across 24Hz, 60Hz, and 144Hz timesteps', () => {
    const runProfile = (hz: number) => {
      const dt = 1 / hz;
      const rig = createFullSceneRig();
      try {
        // 1) Straight sprint-free walk for 1.0s
        rig.teleport(0, 0, 8.0, 0, 0);
        rig.keyDown('KeyW');
        const walkFrames = Math.round(hz * 1.0);
        rig.step(walkFrames, dt);
        rig.keyUp('KeyW');
        const walkDist = 8.0 - rig.state.posZ;
        rig.step(Math.round(hz * 0.4), dt);

        // 2) Vault over vault wall
        rig.teleport(0, 0, 2.98, 0, -0.15);
        rig.step(2, dt);
        rig.tapKey('KeyE');
        let ps = rig.step(1, dt);
        for (let i = 0; i < hz * 3; i++) {
          ps = rig.step(1, dt);
          if (!ps.isVaulting) break;
        }
        assert.equal(ps.isVaulting, false, `${hz}Hz vault must finish`);
        const vaultEndZ = rig.state.posZ;

        // 3) Throw test brick in open arena
        const item = rig.built.pickups[0];
        rig.teleport(item.centerX, 0, item.centerZ + 1.0, 0, Math.atan2(item.centerY - 1.49, 1.0));
        rig.step(2, dt);
        rig.tapKey('KeyE');
        rig.step(2, dt);
        rig.teleport(0, 0, 7.5, 0, -0.1);
        rig.step(2, dt);
        rig.tapKey('KeyQ');
        for (let i = 0; i < hz * 2; i++) {
          rig.step(1, dt);
          if (!rig.controller.isItemDropping()) break;
        }
        assert.equal(rig.controller.isItemDropping(), false, `${hz}Hz throw must settle`);
        assert.ok(Math.abs(item.centerY - 0.04) < 0.015, `${hz}Hz throw must rest on floor`);

        return { walkDist, vaultEndZ, itemDist: 7.5 - item.centerZ };
      } finally {
        rig.dispose();
      }
    };

    const r24 = runProfile(24);
    const r60 = runProfile(60);
    const r144 = runProfile(144);

    assert.ok(Math.abs(r24.walkDist - r60.walkDist) < 0.25, `24Hz vs 60Hz walk divergence: ${r24.walkDist} vs ${r60.walkDist}`);
    assert.ok(Math.abs(r144.walkDist - r60.walkDist) < 0.15, `144Hz vs 60Hz walk divergence: ${r144.walkDist} vs ${r60.walkDist}`);
    assert.ok(Math.abs(r24.vaultEndZ - r60.vaultEndZ) < 0.12 && Math.abs(r144.vaultEndZ - r60.vaultEndZ) < 0.08);
    assert.ok(r24.itemDist > 1.0 && r60.itemDist > 1.0 && r144.itemDist > 1.0);
  });

  it('supports hiding inside elevated floorY lockers and cabinets without dropping to y=0 on exit', () => {
    const rig = createFullSceneRig();
    const disposables: Array<{ dispose: () => void }> = [];
    const track: ResourceTracker = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };
    const matMockRenderer = createSharedSceneMaterials(track);

    try {
      const elevatedY = 3.36;
      const platform: ColliderBox = {
        minX: -4,
        maxX: 4,
        minY: elevatedY - 0.2,
        maxY: elevatedY,
        minZ: -14,
        maxZ: -8,
      };
      rig.built.colliders.push(platform);

      const elevLockers: HidingLocker[] = [];
      const elevCabinets: HidingCabinet[] = [];
      const baseCollidersLen = rig.built.colliders.length;

      buildHidingLocker({
        scene: rig.scene,
        track,
        materials: matMockRenderer,
        colliders: rig.built.colliders,
        lockers: elevLockers,
        cx: -1.5,
        cz: -11.5,
        rotY: 0,
      });
      const el = elevLockers[0];
      el.floorY += elevatedY;
      el.doorPivot.parent!.position.y += elevatedY;
      el.doorPivot.parent!.updateMatrix();
      el.doorPivot.parent!.updateMatrixWorld(true);
      rig.built.lockers.push(el);

      buildHidingCabinet({
        scene: rig.scene,
        track,
        materials: matMockRenderer,
        colliders: rig.built.colliders,
        cabinets: elevCabinets,
        cx: 1.5,
        cz: -11.5,
        rotY: 0,
        variant: 'single',
      });
      const ec = elevCabinets[0];
      ec.floorY += elevatedY;
      ec.leftDoorPivot.parent!.position.y += elevatedY;
      ec.leftDoorPivot.parent!.updateMatrix();
      ec.leftDoorPivot.parent!.updateMatrixWorld(true);
      rig.built.cabinets.push(ec);

      for (let i = baseCollidersLen; i < rig.built.colliders.length; i++) {
        rig.built.colliders[i].minY += elevatedY;
        rig.built.colliders[i].maxY += elevatedY;
      }

      // Elevated locker enter -> exit must remain on elevatedY = 3.36
      rig.teleport(el.centerX + el.outX * 1.4, elevatedY, el.centerZ + el.outZ * 1.4, el.intoYaw, 0);
      let ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, true, 'Should detect elevated locker');
      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating) break;
      }
      assert.equal(ps.isHiding, true);
      assert.ok(rig.state.feetY > 3.3 && rig.state.feetY < 3.5, `Inside elevated locker feetY=${rig.state.feetY}`);

      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isLockerAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isHiding, false);
      assert.ok(
        Math.abs(rig.state.feetY - elevatedY) < 0.05,
        `Exiting elevated locker must land on elevatedY (${elevatedY}), NOT y=0! got feetY=${rig.state.feetY}`,
      );

      // Elevated cabinet enter -> exit must remain on elevatedY = 3.36
      rig.teleport(ec.centerX + ec.outX * 1.4, elevatedY, ec.centerZ + ec.outZ * 1.4, ec.intoYaw, -0.4);
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canHide, true, 'Should detect elevated cabinet');
      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isCabinetAnimating) break;
      }
      assert.equal(ps.isHiding, true);
      rig.tapKey('KeyE');
      for (let i = 0; i < 160; i++) {
        ps = rig.step(1, 1 / 60);
        if (!ps.isCabinetAnimating && !ps.isHiding) break;
      }
      assert.equal(ps.isHiding, false);
      assert.ok(
        Math.abs(rig.state.feetY - elevatedY) < 0.05,
        `Exiting elevated cabinet must land on elevatedY (${elevatedY}), NOT y=0! got feetY=${rig.state.feetY}`,
      );
    } finally {
      for (const d of disposables) d.dispose();
      rig.dispose();
    }
  });

  it('prevents clipping when throwing into swinging doors or crouched tight corners', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      const door = rig.built.doors[0];

      // Pick up brick from table
      rig.teleport(
        item.centerX,
        0,
        item.centerZ + 1.15,
        0,
        Math.atan2(item.centerY - 1.49, 1.15),
      );
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);

      // Stand south of closed door and throw straight into door
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.05);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 80; i++) {
        rig.step(1, 1 / 60);
        if (!rig.controller.isItemDropping()) break;
      }
      assert.ok(
        item.centerZ > door.closedCollider.maxZ + 0.08,
        `Brick must bounce/stop on south side of closed door, z=${item.centerZ}`,
      );
      assert.ok(Math.abs(item.centerY - 0.04) < 0.015);

      // Pick back up, crouch tight against an interior corner (arena back wall z=14, x=-14), and throw at corner
      rig.teleport(item.centerX, 0, item.centerZ + 0.85, 0, Math.atan2(item.centerY - 1.49, 0.85));
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);

      rig.teleport(-13.3, 0, 13.3, Math.PI * 0.75, -0.25);
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60);
      rig.tapKey('KeyQ');
      for (let i = 0; i < 80; i++) {
        rig.step(1, 1 / 60);
        assertAllFinite(rig, `corner throw ${i}`);
        if (!rig.controller.isItemDropping()) break;
      }
      assert.equal(rig.controller.isItemDropping(), false);
      assert.ok(
        item.centerX > -14.65 && item.centerZ < 14.65 && item.centerY >= 0.02,
        `Corner throw must remain inside bounds and above floor, got (${item.centerX}, ${item.centerY}, ${item.centerZ})`,
      );
      const cornerPen = maxHorizontalPenetration(
        rig.state.posX,
        rig.state.feetY,
        rig.state.posZ,
        rig.state.currentHeight,
        rig.built.colliders,
      );
      assert.ok(cornerPen.depth < 0.02);
    } finally {
      rig.dispose();
    }
  });
});
