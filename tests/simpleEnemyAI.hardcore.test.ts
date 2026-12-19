import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { computeItemImpactNoise } from '../src/engine/ai/sound';
import { DropImpactEvent, stepWorldDrops } from '../src/engine/controller/pickupDrop';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import { createFullSceneRig } from './helpers/testHarness';

describe('Simple Enemy AI', () => {
  it('patrols arena waypoints without escaping bounds, NaNs, or colliding deeply into walls', () => {
    const rig = createFullSceneRig();
    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, { enabled: true });
      const start = ai.getPosition();

      const idlePlayer = { posX: 0, feetY: 0, posZ: 12, isCrouched: true, isHidden: true };
      let maxMoved = 0;

      for (let i = 0; i < 60 * 35; i++) {
        const snap = ai.update(1 / 60, idlePlayer);
        assert.equal(snap.enabled, true);
        assert.equal(snap.state, 'patrol');
        assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.z) && Number.isFinite(snap.yaw));
        assert.ok(snap.x >= -14.2 && snap.x <= 14.2, `X out of bounds: ${snap.x}`);
        assert.ok(snap.z >= -14.2 && snap.z <= 14.2, `Z out of bounds: ${snap.z}`);
        const d = Math.hypot(snap.x - start.x, snap.z - start.z);
        if (d > maxMoved) maxMoved = d;
      }

      assert.ok(maxMoved > 4.0, `Expected AI to patrol widely across arena, max displacement=${maxMoved.toFixed(2)}`);
    } finally {
      rig.dispose();
    }
  });

  it('freezes in place while staying visible when disabled, then resumes on re-enable', () => {
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      mesh,
      waypoints: [
        { x: 0, z: 0 },
        { x: 5, z: 0 },
      ],
    });

    const farHidden = { posX: 0, feetY: 0, posZ: 20, isCrouched: false, isHidden: true };
    assert.equal(ai.isEnabled(), true);
    assert.equal(mesh.root.visible, true);

    ai.update(0.05, farHidden);
    const beforeDisable = ai.getPosition();
    assert.ok(beforeDisable.x > 0.01);

    const toggledOff = ai.toggle();
    assert.equal(toggledOff, false);
    assert.equal(ai.isEnabled(), false);
    assert.equal(ai.getState(), 'disabled');
    // Must stay visible in the world when disabled!
    assert.equal(mesh.root.visible, true);

    // Updating while disabled must freeze position and ignore players
    const rightNext = { posX: beforeDisable.x + 0.5, feetY: 0, posZ: beforeDisable.z, isCrouched: false, isHidden: false };
    const disabledSnap = ai.update(0.05, rightNext);
    assert.equal(disabledSnap.enabled, false);
    assert.equal(disabledSnap.state, 'disabled');
    assert.equal(ai.getPosition().x, beforeDisable.x);
    assert.equal(ai.getPosition().z, beforeDisable.z);
    assert.equal(mesh.root.visible, true);

    // Re-enabling wakes him back up right where he stood
    ai.setEnabled(true);
    assert.equal(ai.isEnabled(), true);
    assert.equal(ai.getState(), 'patrol');
    assert.equal(mesh.root.visible, true);
    assert.equal(ai.getPosition().x, beforeDisable.x);

    ai.update(0.05, farHidden);
    assert.ok(ai.getPosition().x > beforeDisable.x, 'AI should resume moving after re-enable');

    mesh.dispose();
    assert.equal(scene.children.length, 0);
  });

  it('detects standing vs crouched player, respects LOS blocking by walls/closed doors, and ignores hidden players', () => {
    const wall = {
      minX: -2,
      maxX: 2,
      minY: 0,
      maxY: 2.5,
      minZ: 2,
      maxZ: 2.3,
      disabled: false,
    };
    const ai = new SimpleEnemyAI([wall], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
      sightRangeStand: 9.0,
      sightRangeCrouch: 5.0,
    });

    let snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 4.5, isCrouched: false, isHidden: false });
    assert.equal(snap.state, 'patrol', 'Closed door/wall must block sight');

    wall.disabled = true;

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: false });
    assert.equal(snap.state, 'patrol', 'Crouched player beyond crouch range stays unseen');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 2.0, isCrouched: true, isHidden: true });
    assert.equal(snap.state, 'patrol', 'Hidden player must not be detected');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: false, isHidden: false });
    assert.equal(snap.state, 'chase', 'Standing player in open LOS should trigger chase');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: true });
    assert.equal(snap.state, 'search', 'Losing sight should switch AI to search');

    for (let i = 0; i < 60 * 10; i++) {
      snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 6.5, isCrouched: true, isHidden: true });
      if (snap.state === 'patrol') break;
    }
    assert.equal(snap.state, 'patrol', 'AI must return to patrol after searching last known position');
  });

  it('chases close to the player and holds distance without killing or resetting', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
      chaseStopDistance: 0.95,
    });

    const player = { posX: 0, feetY: 0, posZ: 3.0, isCrouched: false, isHidden: false };
    let snap = ai.update(1 / 60, player);
    for (let i = 0; i < 180; i++) {
      snap = ai.update(1 / 60, player);
    }

    assert.equal(snap.state, 'chase');
    const dist = Math.hypot(player.posX - snap.x, player.posZ - snap.z);
    assert.ok(dist <= 1.05 && dist >= 0.85, `Expected enemy to stop near chaseStopDistance (0.95), got ${dist.toFixed(3)}`);
  });

  it('survives pathological deltas without NaN corruption and updates enemy mesh across all moods', () => {
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const ai = new SimpleEnemyAI([], { enabled: true, mesh });
    const badDeltas = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 10];
    for (const dt of badDeltas) {
      const snap = ai.update(dt, { posX: 0, feetY: 0, posZ: 8, isCrouched: false, isHidden: false });
      assert.ok(Number.isFinite(snap.x) && Number.isFinite(snap.y) && Number.isFinite(snap.z) && Number.isFinite(snap.yaw));
    }

    for (const mood of ['idle', 'patrol', 'search', 'chase'] as const) {
      mesh.setPose(1, 0, 2, 0.5, mood);
    }

    const box = new THREE.Box3().setFromObject(mesh.root);
    assert.ok(Math.abs(box.min.y) < 0.01, `Expected bean bottom flush on floor, got min.y=${box.min.y}`);
    assert.ok(box.max.y >= 1.58 && box.max.y <= 1.85, `Expected bean height near/slightly above player (1.58m), got ${box.max.y}`);
    mesh.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        assert.equal(obj.castShadow, false);
        assert.equal(obj.receiveShadow, false);
      }
    });

    mesh.dispose();
  });

  it('spots a standing player behind a table while concealing a crouched player behind it', () => {
    const tableTop = {
      minX: -1.0,
      maxX: 1.0,
      minY: 0.70,
      maxY: 0.76,
      minZ: 2.0,
      maxZ: 3.36,
    };
    const ai = new SimpleEnemyAI([tableTop], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });

    // Crouched behind table: eye/torso below 0.76m tabletop should stay concealed
    let snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 4.1, isCrouched: true, isHidden: false });
    assert.equal(snap.state, 'patrol', 'Crouched player behind table should stay hidden');

    // Standing behind table: head/eyes/shoulders above 0.76m tabletop must trigger chase
    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 4.1, isCrouched: false, isHidden: false });
    assert.equal(snap.state, 'chase', 'Standing player behind table must be seen by the enemy');
  });

  it('never enters a hiding locker even when the locker door is open', () => {
    const rig = createFullSceneRig();
    try {
      const locker = rig.built.lockers[0];
      // Simulate wide-open locker door
      locker.doorCollider.disabled = true;

      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: locker.centerX, z: locker.centerZ - 1.3 },
          { x: locker.centerX, z: locker.centerZ + 1.3 },
        ],
      });

      const playerBehind = {
        posX: locker.centerX,
        feetY: 0,
        posZ: locker.centerZ,
        isCrouched: false,
        isHidden: false,
      };
      for (let i = 0; i < 60 * 6; i++) {
        const snap = ai.update(1 / 60, playerBehind);
        const insideX = snap.x > locker.centerX - 0.50 && snap.x < locker.centerX + 0.50;
        const insideZ = snap.z > locker.centerZ - 0.42 && snap.z < locker.centerZ + 0.42;
        assert.ok(
          !(insideX && insideZ),
          `AI clipped inside open locker at (${snap.x.toFixed(2)}, ${snap.z.toFixed(2)})`,
        );
      }
    } finally {
      rig.dispose();
    }
  });

  it('uses A* pathfinding to route around solid walls instead of walking straight into them', () => {
    const wall = {
      minX: -2.5,
      maxX: 2.5,
      minY: 0,
      maxY: 2.5,
      minZ: 2.0,
      maxZ: 2.5,
    };
    const ai = new SimpleEnemyAI([wall], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 5.0 },
      ],
    });

    const hidden = { posX: 0, feetY: 0, posZ: 12, isCrouched: true, isHidden: true };
    let reachedGoal = false;
    for (let i = 0; i < 60 * 14; i++) {
      const snap = ai.update(1 / 60, hidden);
      if (Math.hypot(snap.x - 0, snap.z - 5.0) < 0.7) {
        reachedGoal = true;
        break;
      }
    }
    assert.ok(reachedGoal, 'AI should pathfind around the wall to reach the waypoint behind it');
  });

  it('moves at slower, fair stalker speeds by default', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });
    const farHidden = { posX: 0, feetY: 0, posZ: 12, isCrouched: true, isHidden: true };
    for (let i = 0; i < 60; i++) {
      ai.update(1 / 60, farHidden);
    }
    const patrolDist = ai.getPosition().z;
    assert.ok(patrolDist > 0.9 && patrolDist < 1.3, `Expected stalker patrol speed (~1.12 m/s), moved ${patrolDist.toFixed(2)}m in 1s`);
  });

  it('closes in right against the player (~0.62m) without a forcefield gap', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });
    const player = { posX: 0, feetY: 0, posZ: 3.0, isCrouched: false, isHidden: false };
    let snap = ai.update(1 / 60, player);
    for (let i = 0; i < 60 * 3; i++) {
      snap = ai.update(1 / 60, player);
    }
    const dist = Math.hypot(player.posX - snap.x, player.posZ - snap.z);
    assert.ok(dist <= 0.68 && dist >= 0.56, `Expected flush contact (~0.62m), got ${dist.toFixed(3)}m`);
  });

  it('loses interest and walks away cleanly when player stays under a table instead of shaking or camping', () => {
    const rig = createFullSceneRig();
    try {
      // Table at (-2.6, 5.2), W=2.05, D=1.36 (unreachable for full standing height)
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: -2.6, z: 3.5 },
          { x: 4.0, z: -1.4 },
        ],
        unreachableGiveUpTime: 1.0,
        unreachableIgnoreCooldown: 5.0,
      });
      const underTable = { posX: -2.6, feetY: 0, posZ: 5.2, isCrouched: true, isHidden: false };

      let lostInterest = false;
      for (let i = 0; i < 60 * 6; i++) {
        const snap = ai.update(1 / 60, underTable);
        if (i > 30 && snap.state === 'patrol') {
          lostInterest = true;
          break;
        }
      }
      assert.ok(lostInterest, 'AI must lose interest and leave chase when player is unreachable under a table');

      // While remaining tucked under the same table during cooldown, she must NOT immediately re-aggro
      const staySnap = ai.update(1 / 60, underTable);
      assert.notEqual(staySnap.state, 'chase', 'AI must ignore unreachable under-table spot during cooldown');

      // Once player walks back out into open reachable floor in view, she resumes chasing
      const steppedOut = { posX: staySnap.x, feetY: 0, posZ: staySnap.z + 2.0, isCrouched: false, isHidden: false };
      let reAggro = false;
      for (let i = 0; i < 10; i++) {
        const s = ai.update(1 / 60, {
          ...steppedOut,
          posX: staySnap.x + Math.sin(staySnap.yaw) * 2.0,
          posZ: staySnap.z + Math.cos(staySnap.yaw) * 2.0,
        });
        if (s.state === 'chase') {
          reAggro = true;
          break;
        }
      }
      assert.ok(reAggro, 'AI should immediately chase again once player leaves the unreachable crouch spot');
    } finally {
      rig.dispose();
    }
  });

  it('does not spot a player walking directly behind the enemy outside its FOV cone', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });
    // Facing +Z, player stands directly behind at z = -1.2 (within old omnidirectional sense range)
    const behind = { posX: 0, feetY: 0, posZ: -1.2, isCrouched: false, isHidden: false };
    const snap = ai.update(1 / 60, behind);
    assert.equal(snap.state, 'patrol', 'Enemy must not spot player directly behind it');
  });

  it('searches and resumes patrolling when player hides in a locker instead of freezing in place', () => {
    const rig = createFullSceneRig();
    try {
      const locker = rig.built.lockers[0];
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: locker.centerX, z: locker.centerZ + 2.2 },
          { x: 4.0, z: -1.0 },
        ],
      });
      // Player stands right in front of locker so AI spots and chases
      const frontPlayer = {
        posX: locker.centerX,
        feetY: 0,
        posZ: locker.centerZ + 1.0,
        isCrouched: false,
        isHidden: false,
      };
      let snap = ai.update(1 / 60, frontPlayer);
      for (let i = 0; i < 60; i++) {
        snap = ai.update(1 / 60, frontPlayer);
      }
      assert.equal(snap.state, 'chase');

      // Player hides inside the locker
      const hiddenPlayer = {
        posX: locker.centerX,
        feetY: 0,
        posZ: locker.centerZ,
        isCrouched: false,
        isHidden: true,
      };
      snap = ai.update(1 / 60, hiddenPlayer);
      assert.equal(snap.state, 'search');

      for (let i = 0; i < 60 * 10; i++) {
        snap = ai.update(1 / 60, hiddenPlayer);
        if (snap.state === 'patrol') break;
      }
      assert.equal(snap.state, 'patrol', 'Enemy must finish searching and resume patrolling after player hides');
    } finally {
      rig.dispose();
    }
  });

  it('reports canAttack when player is within 0.7m without attacking or resetting', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });
    let snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 1.5, isCrouched: false, isHidden: false });
    assert.equal(snap.canAttack, false);

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.68, isCrouched: false, isHidden: false });
    assert.equal(snap.canAttack, true, 'canAttack should be true at <= 0.7m');

    snap = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 0.5, isCrouched: false, isHidden: true });
    assert.equal(snap.canAttack, false, 'canAttack must be false while hidden');

    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const fovCone = mesh.root.getObjectByName('EnemyFovCone');
    assert.ok(fovCone instanceof THREE.Mesh, 'Enemy mesh should include a visible FOV cone');
    mesh.dispose();
  });

  it('opens closed doors and chases straight through doorways', () => {
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      assert.equal(door.isOpen, false, 'Door starts closed');

      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: door.centerX, z: door.centerZ + 1.8 },
          { x: door.centerX, z: door.centerZ - 2.6 },
        ],
      });

      // Alert enemy to noise behind the closed door on the opposite side
      ai.alertToNoise(door.centerX, door.centerZ - 2.6);
      const hiddenFar = { posX: door.centerX, feetY: 0, posZ: door.centerZ - 8, isCrouched: true, isHidden: true };

      let crossedDoor = false;
      for (let i = 0; i < 60 * 6; i++) {
        const snap = ai.update(1 / 60, hiddenFar);
        if (door.isAnimating) {
          // Advance door animation the same way DoorHandler does
          door.animTime += 1 / 60;
          if (door.animTime >= 0.55) {
            door.isAnimating = false;
            door.isOpen = true;
            door.closedCollider.disabled = true;
          }
        }
        if (snap.z < door.centerZ - 0.8) {
          crossedDoor = true;
          break;
        }
      }

      assert.ok(door.isOpen || door.isAnimating, 'AI must swing open closed doors in its path');
      assert.ok(crossedDoor, 'AI must route and walk cleanly straight through the doorway');
    } finally {
      rig.dispose();
    }
  });

  it('methodically checks nearby spots when searching before returning to patrol', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
      ],
      searchDuration: 5.0,
      searchSubSpots: 2,
    });
    ai.alertToNoise(0, 3.0);
    const hidden = { posX: 0, feetY: 0, posZ: 12, isCrouched: true, isHidden: true };
    let sawSearch = false;
    let returnedPatrol = false;
    let maxDistFromNoise = 0;

    for (let i = 0; i < 60 * 12; i++) {
      const snap = ai.update(1 / 60, hidden);
      if (snap.state === 'search') {
        sawSearch = true;
        const d = Math.hypot(snap.x - 0, snap.z - 3.0);
        if (d > maxDistFromNoise) maxDistFromNoise = d;
      } else if (sawSearch && snap.state === 'patrol') {
        returnedPatrol = true;
        break;
      }
    }

    assert.ok(sawSearch, 'AI must enter search state on noise');
    assert.ok(maxDistFromNoise > 0.5, 'AI should sweep nearby spots around the last known point');
    assert.ok(returnedPatrol, 'AI must cleanly resume patrol after completing search');
  });

  it('respects acoustic hearing range, wall muffling, chase priority, and louder noise overrides', () => {
    const wall = {
      minX: -4,
      maxX: 4,
      minY: 0,
      maxY: 2.8,
      minZ: 3.0,
      maxZ: 3.3,
    };
    const ai = new SimpleEnemyAI([wall], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: -6 },
      ],
    });

    // Far door sound outside 8.5m radius must be ignored
    assert.equal(ai.alertToNoise(0, 12.0, { radius: 8.5, loudness: 0.55, kind: 'door' }), false);
    assert.equal(ai.getState(), 'patrol');

    // Door sound muffled by a solid wall (8.5 * 0.80 = 6.8m effective range) at 7.5m must be ignored
    assert.equal(ai.alertToNoise(0, 7.5, { radius: 8.5, loudness: 0.55, kind: 'door' }), false);
    assert.equal(ai.getState(), 'patrol');

    // Louder dropped-item clatter is heard globally across the house even through walls
    const dropNoise = computeItemImpactNoise(5.2, 'surface');
    assert.ok(dropNoise.radius >= 24, `Expected house-wide item drop radius, got ${dropNoise.radius.toFixed(2)}`);
    assert.equal(
      ai.alertToNoise(0, 11.0, { radius: dropNoise.radius, loudness: dropNoise.loudness, kind: dropNoise.kind }),
      true,
    );
    assert.equal(ai.getState(), 'search');

    // Quieter door noise nearby should NOT distract while heading to a loud item drop
    assert.equal(ai.alertToNoise(0, 1.5, { radius: 8.5, loudness: 0.55, kind: 'door' }), false);

    // Another dropped item immediately redirects her (classic distraction baiting, no lockout)
    const baitNoise = computeItemImpactNoise(3.0, 'surface');
    assert.equal(
      ai.alertToNoise(-4.0, 2.0, { radius: baitNoise.radius, loudness: baitNoise.loudness, kind: baitNoise.kind }),
      true,
    );

    // Active visual chase must never be interrupted by noise
    const openAi = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });
    const visiblePlayer = { posX: 0, feetY: 0, posZ: 3.0, isCrouched: false, isHidden: false };
    const chaseSnap = openAi.update(1 / 60, visiblePlayer);
    assert.equal(chaseSnap.state, 'chase');
    assert.equal(openAi.alertToNoise(-5.0, 0.0, { radius: 26, loudness: 1.2, kind: 'item_drop' }), false);
    assert.equal(openAi.getState(), 'chase');
  });

  it('emits item drop impact noise only when hitting the floor, never while still airborne', () => {
    const dummyMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.14, 0.18),
      new THREE.MeshBasicMaterial(),
    );
    const activeDrops = [
      {
        item: {
          id: 'test-drop',
          label: 'Test Drop',
          centerX: 2.5,
          centerY: 1.4,
          centerZ: -1.5,
          mesh: dummyMesh,
          hitMesh: dummyMesh,
          interactMeshes: [dummyMesh],
          halfWidth: 0.09,
          halfHeight: 0.07,
          halfDepth: 0.09,
          radius: 0.11,
        },
        x: 2.5,
        y: 1.4,
        z: -1.5,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        spinYaw: 0,
        spinPitch: 0,
        spinRoll: 0,
        halfW: 0.09,
        halfH: 0.07,
        halfD: 0.09,
        radius: 0.11,
        onGround: false,
        age: 0,
      },
    ];
    const impacts: DropImpactEvent[] = [];
    const scratch: import('../src/engine/types').ColliderBox[] = [];

    // First 0.1s airborne: must emit NO sound yet
    for (let i = 0; i < 6; i++) {
      stepWorldDrops(1 / 60, activeDrops, [], scratch, () => {}, (ev) => impacts.push(ev));
    }
    assert.equal(impacts.length, 0, 'Airborne dropped item must not emit impact sound before hitting the floor');

    // Step until it lands on the floor at y=0
    for (let i = 0; i < 90 && impacts.length === 0; i++) {
      stepWorldDrops(1 / 60, activeDrops, [], scratch, () => {}, (ev) => impacts.push(ev));
    }
    assert.equal(impacts.length, 1, 'Item must emit exactly one surface impact event on hitting the floor');
    assert.equal(impacts[0].kind, 'surface');
    assert.ok(Math.abs(impacts[0].x - 2.5) < 0.05);
    assert.ok(Math.abs(impacts[0].y) < 0.02);
    assert.ok(Math.abs(impacts[0].z - -1.5) < 0.05);
    assert.ok(impacts[0].speed > 3.5, `Expected realistic fall impact speed, got ${impacts[0].speed.toFixed(2)}`);

    dummyMesh.geometry.dispose();
    (dummyMesh.material as THREE.Material).dispose();
  });

  it('queues noises heard during an active chase and investigates them once sight breaks', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
      loseSightGrace: 0.4,
    });

    const visible = { posX: 0, feetY: 0, posZ: 3.0, isCrouched: false, isHidden: false };
    assert.equal(ai.update(1 / 60, visible).state, 'chase');

    // Noise heard during chase does NOT interrupt chase, but is logged for afterward
    assert.equal(
      ai.alertToNoise(-4.5, 0.0, { radius: 22, loudness: 1.1, kind: 'item_drop' }),
      false,
    );
    assert.equal(ai.getState(), 'chase');

    // Break line of sight (player moves out of sight range)
    const outOfSight = { posX: 0, feetY: 0, posZ: -20, isCrouched: true, isHidden: false };
    let pivotedToSearch = false;
    for (let i = 0; i < 60; i++) {
      if (ai.update(1 / 60, outOfSight).state === 'search') {
        pivotedToSearch = true;
        break;
      }
    }
    assert.ok(pivotedToSearch, 'AI must switch to search after losing sight');

    // She should walk toward the queued item-drop X coordinate (-4.5)
    for (let i = 0; i < 120; i++) {
      ai.update(1 / 60, outOfSight);
    }
    assert.ok(
      ai.getPosition().x < -1.0,
      `Expected AI to pivot toward queued noise at x=-4.5, got x=${ai.getPosition().x.toFixed(2)}`,
    );
  });

  it('loses interest under a low crouch ceiling and ignores it without camping', () => {
    // Low overhead slab (minY=0.85, maxY=1.2) lets crouched player fit (0.68m) but blocks standing AI (1.66m)
    const lowShelf = {
      minX: -1.5,
      maxX: 1.5,
      minY: 0.85,
      maxY: 1.2,
      minZ: 2.0,
      maxZ: 4.5,
    };
    const ai = new SimpleEnemyAI([lowShelf], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: -8 },
      ],
      unreachableGiveUpTime: 0.8,
      unreachableIgnoreCooldown: 5.0,
    });
    const underCrouchArea = { posX: 0, feetY: 0, posZ: 3.2, isCrouched: true, isHidden: false };

    let gaveUp = false;
    for (let i = 0; i < 60 * 4; i++) {
      const snap = ai.update(1 / 60, underCrouchArea);
      if (i > 10 && snap.state === 'patrol') {
        gaveUp = true;
        break;
      }
    }
    assert.ok(gaveUp, 'AI must lose interest when player stays inside an unreachable crouch area');

    // Verify eyes are preserved on the enemy mesh
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    let meshCount = 0;
    mesh.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshCount++;
    });
    // capsule + 2 sockets + 2 pupils + fov cone = 6 meshes
    assert.ok(meshCount >= 6, `Expected capsule, eyes, and FOV cone meshes, got ${meshCount}`);
    mesh.dispose();
  });
});

