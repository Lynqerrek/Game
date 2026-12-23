import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { CONTROLLER_CONSTANTS } from '../src/engine/controller/constants';
import { assertAllFinite, createFullSceneRig } from './helpers/testHarness';

describe('Hardcore Pickup, ViewModel, Throwing & Soft-Lock Recovery', () => {
  it('picks up test item with E, F, or Space (not LMB) and holds it in classic camera viewmodel', () => {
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

        const pivot = item.mesh.parent;
        assert.ok(
          pivot && pivot.parent === rig.viewModelCamera,
          'Held item must attach to dedicated viewModelCamera pivot',
        );
        let ancestor: THREE.Object3D | null = item.mesh;
        while (ancestor?.parent) ancestor = ancestor.parent;
        assert.equal(ancestor, rig.viewModelScene, 'Held item must belong to separate viewModelScene pass');
        assert.equal(rig.controller.isViewModelVisible(), true);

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

        rig.step(30, 1 / 60);
        const idleFov = rig.camera.fov;
        const vmBaseX = pivot.position.x;
        const vmBaseY = pivot.position.y;
        rig.env.documentTarget.emit('mousedown', { button: 2, target: rig.env.canvasElement });
        rig.step(30, 1 / 60);
        assert.ok(rig.camera.zoom > 1.2, 'World camera should zoom when squinting');
        assert.equal(rig.viewModelCamera.fov, CONTROLLER_CONSTANTS.VIEWMODEL_FOV);
        assert.equal(rig.viewModelCamera.zoom, 1, 'Viewmodel camera zoom must remain invariant');
        assert.ok(Math.abs(pivot.position.x - vmBaseX) < 0.015);
        assert.ok(Math.abs(pivot.position.y - vmBaseY) < 0.015);
        rig.env.windowTarget.emit('mouseup', { button: 2 });
        rig.step(30, 1 / 60);
        assert.ok(Math.abs(rig.camera.fov - idleFov) < 0.5);

        const restX = pivot.position.x;
        const restY = pivot.position.y;
        rig.look(120, -90);
        rig.step(2, 1 / 60);
        assert.ok(pivot.position.x < restX - 0.008, `Expected look-right lag left, restX=${restX}, x=${pivot.position.x}`);
        assert.ok(pivot.position.y < restY - 0.006, `Expected look-up lag down, restY=${restY}, y=${pivot.position.y}`);
        rig.step(40, 1 / 60);
        assert.ok(Math.abs(pivot.position.x - restX) < 0.012, 'Look sway X should settle smoothly back near rest');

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
        const onMetricNorth =
          item.centerY < 0.5 &&
          Math.abs(item.centerX) < 1.5 &&
          item.centerZ > 10.6 &&
          item.centerZ < 11.3;
        const camZ = onMetricNorth
          ? item.centerZ - 0.85
          : onTable
            ? Math.max(item.centerZ + 0.85, 6.26)
            : item.centerZ + 0.85;
        const dz = Math.abs(camZ - item.centerZ);
        const yaw = onMetricNorth ? Math.PI : 0;
        const dy = item.centerY - rig.state.currentEyeHeight;
        const pitch = Math.atan2(dy, dz);
        rig.teleport(camX, 0, camZ, yaw, pitch);
        const ps = rig.step(2, 1 / 60);
        assert.equal(ps.canPickup, true, `Should detect item at (${item.centerX}, ${item.centerY}, ${item.centerZ})`);
        rig.tapKey('KeyE');
        const after = rig.step(2, 1 / 60);
        assert.equal(after.hasHeldItem, true);
      };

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
          if (item.centerY > prevYAfterTouch + 0.02) {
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

      rig.teleport(item.centerX, 0, item.centerZ + 0.85, 0, Math.atan2(item.centerY - 1.4, 0.85));
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.canPickup, true, 'Should detect thrown item at its new floor position');
      rig.tapKey('KeyE');
      ps = rig.step(2, 1 / 60);
      assert.equal(ps.hasHeldItem, true, 'Should pick up thrown item again');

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

      pickUpCurrentItem();
      rig.teleport(-2.6, 0, 5.2 + 0.68 + 0.36, 0, -0.45);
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

      const bed = rig.built.beds[0];
      pickUpItem();
      rig.teleport(bed.centerX + bed.halfW + 0.9, 0, bed.centerZ, Math.PI * 0.5, -0.45);
      rig.tapKey('KeyC');
      rig.step(25, 1 / 60);
      settleDrop();
      assert.ok(
        item.centerX >= bed.centerX + bed.halfW + itemR - 0.015,
        `Item must not go under bed! bed maxX=${bed.centerX + bed.halfW}, item.centerX=${item.centerX}`,
      );
      assert.ok(Math.abs(item.centerY - 0.04) < 0.015);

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
      const cabDoor = rig.built.doors.find((d) => d.isCabinetDoor);
      assert.ok(cabDoor, 'Expected openable cabinet door');
      rig.teleport(cabDoor.centerX, 0, cabDoor.centerZ + 0.65, 0, -0.45);
      rig.step(2, 1 / 60);
      settleDrop();
      assert.ok(
        Math.abs(item.centerY - 0.975) < 0.025,
        `Item on cabinet countertop should rest at ~0.975, got y=${item.centerY}`,
      );

      {
        const camX = item.centerX;
        const camZ = cabDoor.centerZ + 0.65;
        const dx = item.centerX - camX;
        const dz = item.centerZ - camZ;
        const dy = item.centerY - CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
        rig.teleport(camX, 0, camZ, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
        rig.step(2, 1 / 60);
        rig.tapKey('KeyE');
        assert.equal(rig.step(2, 1 / 60).hasHeldItem, true);
      }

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

  it('produces varied non-repetitive drops and recovers soft-locked items automatically', () => {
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
      const maxYawDelta = Math.max(...landings.map((l) => Math.abs(l.yaw - landings[0].yaw)));
      const maxZDelta = Math.max(...landings.map((l) => Math.abs(l.z - landings[0].z)));
      assert.ok(
        maxYawDelta > 0.08 || maxZDelta > 0.03,
        `Consecutive throws from same pose should vary naturally (maxYawDelta=${maxYawDelta}, maxZDelta=${maxZDelta})`,
      );

      rig.teleport(-1.2, 0, 3.6, 0, 0);
      rig.step(4, 1 / 60);
      const beforeRecoveries = rig.controller.getItemRecoveryCount();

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
        Math.hypot(item.centerX - -1.2, item.centerZ - 3.6) < 1.2 &&
          Math.abs(item.centerY - 0.04) < 0.015,
        `Recovered item should land safely near player safeAnchor, got (${item.centerX}, ${item.centerY}, ${item.centerZ})`,
      );
      pickUpItem();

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

      const door = rig.built.doors[0];
      assert.ok(door);
      rig.teleport(door.centerX, 0, door.centerZ + 1.1, 0, -0.1);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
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
      rig.tapKey('KeyE');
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

  it('renders 2D glimmer strictly under item silhouette without changing item color', () => {
    const rig = createFullSceneRig();
    try {
      const item = rig.built.pickups[0];
      assert.ok(item.glow, 'Pickup item should attach a glow handle');

      const visibleItemMeshes: THREE.Mesh[] = [];
      const glimmerSprites: THREE.Sprite[] = [];
      item.mesh.traverse((child) => {
        if (child instanceof THREE.Mesh && child !== item.hitMesh) {
          visibleItemMeshes.push(child);
        } else if (child instanceof THREE.Sprite && child.userData.isGlimmer) {
          glimmerSprites.push(child);
        }
      });
      assert.equal(visibleItemMeshes.length, 1, 'Item should keep its single solid body mesh');
      assert.equal(glimmerSprites.length, 1, 'Item should carry one 2D glimmer sprite');

      const bodyMesh = visibleItemMeshes[0];
      const bodyMat = bodyMesh.material as THREE.MeshStandardMaterial;
      const sprite = glimmerSprites[0];
      const spriteMat = sprite.material as THREE.SpriteMaterial;

      // Item color must remain completely unchanged (no emissive or color tinting)
      assert.equal(bodyMat.emissive.getHex(), 0x000000, 'Item emissive must stay untouched');
      assert.equal(bodyMat.emissiveIntensity, 1, 'Item emissiveIntensity must remain at untouched default');

      // Stencil masking ensures the 2D sprite renders strictly behind the item pixels
      assert.equal(bodyMat.stencilWrite, true);
      assert.equal(bodyMat.stencilFunc, THREE.AlwaysStencilFunc);
      assert.equal(bodyMat.stencilZPass, THREE.ReplaceStencilOp);
      assert.equal(spriteMat.stencilWrite, true);
      assert.equal(spriteMat.stencilWriteMask, 0x00);
      assert.equal(spriteMat.stencilFunc, THREE.NotEqualStencilFunc);
      assert.equal(spriteMat.stencilRef, bodyMat.stencilRef);
      assert.equal(spriteMat.depthTest, true);
      assert.equal(spriteMat.depthWrite, false);
      assert.ok(
        sprite.renderOrder > bodyMesh.renderOrder,
        `Glimmer sprite (renderOrder=${sprite.renderOrder}) must draw after item stencil stamp (${bodyMesh.renderOrder})`,
      );

      // Resting untargeted in world: 2D sprite pulses cleanly in opacity & scale
      rig.teleport(0, 0, 8, Math.PI, 0);
      rig.step(5, 1 / 60);
      const opacities: number[] = [];
      const scales: number[] = [];
      for (let i = 0; i < 60; i++) {
        rig.step(3, 1 / 60);
        opacities.push(spriteMat.opacity);
        scales.push(sprite.scale.x);
      }
      const minIdle = Math.min(...opacities);
      const maxIdle = Math.max(...opacities);
      const scaleSpan = Math.max(...scales) - Math.min(...scales);
      assert.equal(sprite.visible, true);
      assert.ok(minIdle > 0.18, `Idle 2D glimmer should stay visible, min=${minIdle}`);
      assert.ok(maxIdle - minIdle > 0.1, `Idle 2D glimmer should pulse opacity, span=${maxIdle - minIdle}`);
      assert.ok(scaleSpan > 0.02, `Idle 2D glimmer should pulse scale, span=${scaleSpan}`);

      // Aim directly at item -> 2D glimmer brightens
      const dy = item.centerY - rig.state.currentEyeHeight;
      rig.teleport(item.centerX, 0, item.centerZ + 1.15, 0, Math.atan2(dy, 1.15));
      const psTarget = rig.step(35, 1 / 60);
      assert.equal(psTarget.canPickup, true);
      assert.ok(
        spriteMat.opacity > maxIdle + 0.08,
        `Targeted 2D glimmer should brighten (opacity=${spriteMat.opacity}, maxIdle=${maxIdle})`,
      );

      // Pick up item -> 2D glimmer hides immediately while held in hand viewmodel
      rig.tapKey('KeyE');
      const psHeld = rig.step(20, 1 / 60);
      assert.equal(psHeld.hasHeldItem, true);
      assert.equal(sprite.visible, false, 'Held item must hide 2D glimmer');
      assert.equal(spriteMat.opacity, 0, 'Held item glimmer opacity must be 0');
      assert.equal(bodyMat.emissive.getHex(), 0x000000, 'Held item color must stay unchanged');

      // Drop back into world -> 2D glimmer resumes
      rig.tapKey('KeyQ');
      rig.step(25, 1 / 60);
      assert.equal(sprite.visible, true, 'Dropped item 2D glimmer must reappear');
      assert.ok(spriteMat.opacity > 0.3, 'Dropped item glimmer opacity must resume');
    } finally {
      rig.dispose();
    }
  });
});
