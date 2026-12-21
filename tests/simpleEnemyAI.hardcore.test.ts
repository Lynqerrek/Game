import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { resolveEnemyAIConfig } from '../src/engine/ai/config';
import { EnemyGazeController } from '../src/engine/ai/gaze';
import { EnemyNavGrid } from '../src/engine/ai/navGrid';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { computeItemImpactNoise } from '../src/engine/ai/sound';
import { detectPlayer } from '../src/engine/ai/vision';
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
    for (let i = 0; i < 180; i++) {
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

  it('supports Ghost Mode: never sees the player or sets canAttack, while still reacting to sounds', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      ghostMode: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 10 },
      ],
    });

    // Standing right in front inside FOV cone must NOT trigger chase or canAttack
    const rightInFront = { posX: 0, feetY: 0, posZ: 0.65, isCrouched: false, isHidden: false };
    const snap = ai.update(1 / 60, rightInFront);
    assert.equal(snap.ghostMode, true);
    assert.equal(snap.state, 'patrol', 'Ghost Mode must prevent AI from spotting the player');
    assert.equal(snap.canAttack, false, 'Ghost Mode must keep canAttack false');

    // Dropped-item noise must STILL draw her to search and move toward the sound spot
    assert.equal(ai.alertToNoise(4.0, 0.0, { radius: 22, loudness: 1.0, kind: 'item_drop' }), true);
    assert.equal(ai.getState(), 'search');
    for (let i = 0; i < 60; i++) {
      ai.update(1 / 60, rightInFront);
    }
    assert.ok(ai.getPosition().x > 1.0, `Expected AI in Ghost Mode to still walk toward sound, got x=${ai.getPosition().x.toFixed(2)}`);

    // Turning Ghost Mode on mid-chase immediately drops chase to search
    ai.setGhostMode(false);
    const chaseSnap = ai.update(1 / 60, {
      posX: ai.getPosition().x + Math.sin(ai.getPosition().yaw) * 2.0,
      feetY: 0,
      posZ: ai.getPosition().z + Math.cos(ai.getPosition().yaw) * 2.0,
      isCrouched: false,
      isHidden: false,
    });
    assert.equal(chaseSnap.state, 'chase');
    assert.equal(ai.toggleGhostMode(), true);
    assert.equal(ai.getState(), 'search', 'Enabling Ghost Mode mid-chase must break visual lock');
  });

  it('scans eyes and FOV independently during patrol, glances at noises, detects along gazeYaw, and pitches down at crouched players', () => {
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const fovCone = mesh.root.getObjectByName('EnemyFovCone') as THREE.Mesh;
    assert.ok(fovCone, 'Expected EnemyFovCone mesh on built enemy');

    const ai = new SimpleEnemyAI([], {
      enabled: true,
      mesh,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 12 },
      ],
    });

    const hiddenPlayer = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
    let minOffset = 0;
    let maxOffset = 0;
    for (let i = 0; i < 60 * 5; i++) {
      const snap = ai.update(1 / 60, hiddenPlayer);
      assert.ok(
        Math.abs(snap.gazeYaw - (snap.yaw + snap.eyeYawOffset)) < 1e-6,
        'gazeYaw must equal body yaw + eyeYawOffset',
      );
      assert.ok(
        Math.abs(fovCone.rotation.y - snap.eyeYawOffset) < 1e-6,
        'FOV cone rotation must stay 1:1 locked to eyeYawOffset',
      );
      if (snap.eyeYawOffset < minOffset) minOffset = snap.eyeYawOffset;
      if (snap.eyeYawOffset > maxOffset) maxOffset = snap.eyeYawOffset;
    }
    assert.ok(
      maxOffset - minOffset > 0.35,
      `Expected eyes to scan left/right independently during patrol, got range [${minOffset.toFixed(2)}, ${maxOffset.toFixed(2)}]`,
    );

    // Reset and trigger a loud noise on her +X side (positive yaw relative to +Z body heading)
    ai.resetToSpawn();
    assert.equal(ai.alertToNoise(4.0, 0.5, { radius: 22, loudness: 1.0, kind: 'item_drop' }), true);
    const glanceSnap = ai.update(1 / 60, hiddenPlayer);
    assert.ok(
      glanceSnap.eyeYawOffset > 0.05,
      `Expected eyes to flick toward +X noise, got eyeYawOffset=${glanceSnap.eyeYawOffset.toFixed(3)}`,
    );

    // Keep stepping until her gaze turns far enough toward +X to confirm FOV-locked side detection
    ai.resetToSpawn();
    // Place a player at ~80° to her +X side (outside body-forward half-FOV of ~62°, inside gaze-shifted FOV)
    const angleSide = 1.40;
    const sidePlayer = {
      posX: Math.sin(angleSide) * 3.0,
      feetY: 0,
      posZ: Math.cos(angleSide) * 3.0,
      isCrouched: false,
      isHidden: false,
    };
    // Without her eyes turning right, a body-forward cone cannot see 80° off-axis
    const firstTick = ai.update(1 / 60, sidePlayer);
    assert.equal(firstTick.state, 'patrol', 'Body-forward cone alone should not spot player at 80 degrees');
    // Flick her gaze toward the +X side via a noise slightly further +X, then verify gazeYaw spots the player
    ai.alertToNoise(5.0, 0.5, { radius: 22, loudness: 1.0, kind: 'item_drop' });
    let spottedBySideGaze = false;
    for (let i = 0; i < 26; i++) {
      const s = ai.update(1 / 60, sidePlayer);
      if (s.state === 'chase') {
        spottedBySideGaze = true;
        break;
      }
    }
    assert.equal(spottedBySideGaze, true, 'Shifted eye gaze FOV must detect player in side sector');

    // Chasing a crouched player right in front should tilt eyes downward (positive eyePitch)
    ai.resetToSpawn();
    const crouchedFront = { posX: 0, feetY: 0, posZ: 2.0, isCrouched: true, isHidden: false };
    let chaseSnap = ai.update(1 / 60, crouchedFront);
    for (let i = 0; i < 20; i++) {
      chaseSnap = ai.update(1 / 60, crouchedFront);
    }
    assert.equal(chaseSnap.state, 'chase');
    assert.ok(
      chaseSnap.eyePitch > 0.15,
      `Expected positive downward eyePitch when looking at crouched player, got ${chaseSnap.eyePitch.toFixed(3)}`,
    );
    assert.ok(
      chaseSnap.eyeFocus > 0.6,
      `Expected elevated eyeFocus during active chase, got ${chaseSnap.eyeFocus.toFixed(3)}`,
    );

    // Verify natural blinking occurs over a multi-second patrol and reopens cleanly
    ai.resetToSpawn();
    let maxBlink = 0;
    let blinkReopened = false;
    for (let i = 0; i < 60 * 6; i++) {
      const s = ai.update(1 / 60, hiddenPlayer);
      if (s.eyeBlink > maxBlink) maxBlink = s.eyeBlink;
      if (maxBlink > 0.8 && s.eyeBlink === 0) {
        blinkReopened = true;
        break;
      }
    }
    assert.ok(maxBlink > 0.8, `Expected natural blink cycle to close eyelids, maxBlink=${maxBlink.toFixed(2)}`);
    assert.equal(blinkReopened, true, 'Expected eyelids to reopen cleanly after blinking');

    // Verify eyes keep detailed multi-layer assemblies with aligned parallel yaw when offset is zero
    mesh.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0.2);
    const eye0 = mesh.root.getObjectByName('EnemyEyeball_0') as THREE.Group;
    const eye1 = mesh.root.getObjectByName('EnemyEyeball_1') as THREE.Group;
    assert.ok(eye0 && eye1, 'Expected named eyeball pivots on enemy mesh');
    assert.ok(eye0.children[0] && eye0.children[0].children.length >= 4, 'Expected monster pupil halo, glowing orb, core, and glint');
    assert.ok(
      Math.abs((eye0.parent!.rotation.y + eye0.rotation.y)) < 1e-5,
      'Left eyeball world yaw must equal zero when eyeYawOffset is zero',
    );
    assert.ok(
      Math.abs((eye1.parent!.rotation.y + eye1.rotation.y)) < 1e-5,
      'Right eyeball world yaw must equal zero when eyeYawOffset is zero',
    );

    // Corner look-ahead: routing around a wall should make her eyes peek toward the bend before turning
    const wall = { minX: -0.6, maxX: 0.6, minY: 0, maxY: 2.5, minZ: 1.8, maxZ: 2.4 };
    const cornerAI = new SimpleEnemyAI([wall], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 5 },
      ],
    });
    let sawCornerPeek = false;
    for (let i = 0; i < 60 * 3; i++) {
      const s = cornerAI.update(1 / 60, hiddenPlayer);
      if (Math.abs(s.eyeYawOffset) > 0.15) {
        sawCornerPeek = true;
        break;
      }
    }
    assert.equal(sawCornerPeek, true, 'Expected eyes to peek around the upcoming wall corner');

    mesh.dispose();
  });

  it('keeps hunting around the vault flanking wall after spotting player on the other side without dropping chase early', () => {
    const rig = createFullSceneRig();
    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: 0, z: 3.2 },
          { x: 0, z: 0.5 },
        ],
      });

      let droppedBeforeArrival = false;
      let caught = false;
      for (let i = 0; i < 60 * 7; i++) {
        const player = {
          posX: 0,
          feetY: 0,
          posZ: i < 15 ? 1.4 : 0.8,
          isCrouched: i >= 15,
          isHidden: false,
        };
        const snap = ai.update(1 / 60, player);
        if (snap.state !== 'chase' && Math.hypot(snap.x - 0, snap.z - 1.4) > 0.9) {
          droppedBeforeArrival = true;
        }
        if (snap.distanceToPlayer <= 0.72) {
          caught = true;
          break;
        }
      }
      assert.equal(droppedBeforeArrival, false, 'AI must keep chasing around the vault flanking wall instead of giving up mid-detour');
      assert.equal(caught, true, 'AI must reach the player on the other side of the vault wall');
    } finally {
      rig.dispose();
    }
  });

  it('walks up and down both staircases (0.72m platform and 3.36m upper balcony) and glides eyes upward', () => {
    const rig = createFullSceneRig();
    try {
      // Small 0.72m stairs
      const smallAI = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: 7.5, z: 4.5 },
          { x: 7.5, z: 0.2 },
        ],
      });
      let smallMaxY = 0;
      const smallPlayer = { posX: 7.5, feetY: 0.72, posZ: 0.2, isCrouched: false, isHidden: false };
      for (let i = 0; i < 60 * 5; i++) {
        const s = smallAI.update(1 / 60, smallPlayer);
        if (s.y > smallMaxY) smallMaxY = s.y;
      }
      assert.ok(smallMaxY >= 0.70, `Expected AI to climb small stairs to 0.72m, got ${smallMaxY.toFixed(2)}`);

      // Big 14-step staircase from across the room to the 3.36m upper balcony, then back down to 0m
      const stairAI = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: 8.0, z: 8.0 },
          { x: 8.0, z: 8.0 },
        ],
      });
      assert.equal(
        stairAI.alertToNoise(12.0, -1.5, { y: 3.36, radius: 30, loudness: 1.0, kind: 'item_drop' }),
        true,
      );
      let maxY = 0;
      let sawUpwardChasePitch = false;
      const balconyPlayer = { posX: 12.0, feetY: 3.36, posZ: -1.5, isCrouched: false, isHidden: false };
      for (let i = 0; i < 60 * 14; i++) {
        const s = stairAI.update(1 / 60, balconyPlayer);
        if (s.y > maxY) maxY = s.y;
        if (s.state === 'chase' && s.eyePitch < -0.1) sawUpwardChasePitch = true;
      }
      assert.ok(maxY >= 3.30, `Expected AI to climb the 14-step staircase to the 3.36m balcony, got ${maxY.toFixed(2)}`);
      assert.equal(sawUpwardChasePitch, true, 'Expected AI eyes to look upward toward player on upper balcony');

      // Now lure her back down with a ground-floor noise under the balcony
      const hiddenPlayer = { posX: -12.0, feetY: 0, posZ: -12.0, isCrouched: true, isHidden: true };
      stairAI.update(1 / 60, hiddenPlayer); // hide player so noise triggers immediately
      stairAI.alertToNoise(12.0, -1.5, { y: 0, radius: 30, loudness: 1.0, kind: 'item_drop' });
      let minYAfter = 99;
      for (let i = 0; i < 60 * 18; i++) {
        const s = stairAI.update(1 / 60, hiddenPlayer);
        if (s.y < minYAfter) minYAfter = s.y;
      }
      assert.ok(minYAfter <= 0.1, `Expected AI to descend stairs back to ground floor, minYAfter=${minYAfter.toFixed(2)}`);

      // Patrol upward glance check
      const gazeAI = new SimpleEnemyAI([], {
        enabled: true,
        waypoints: [
          { x: 0, z: 0, pause: 2.5 },
          { x: 0, z: 0, pause: 2.5 },
        ],
      });
      let sawUpwardPatrolGlance = false;
      for (let i = 0; i < 60 * 6; i++) {
        const s = gazeAI.update(1 / 60, hiddenPlayer);
        if (s.eyePitch < -0.12) {
          sawUpwardPatrolGlance = true;
          break;
        }
      }
      assert.equal(sawUpwardPatrolGlance, true, 'Expected AI to glance upward sometimes during patrol sweeps');
    } finally {
      rig.dispose();
    }
  });

  it('makes vertical gaze and blinking actually help or hurt detection, and keeps players spottable during hide/vault/ladder animations', () => {
    const cfg = resolveEnemyAIConfig();
    const out = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity };

    // Peak blink momentarily misses a standing player right in front
    const frontStand = { posX: 0, feetY: 0, posZ: 4.0, isCrouched: false, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0, frontStand, [], [], cfg, out, 0, 0.95).visible, false);
    assert.equal(detectPlayer(0, 0, 0, 0, frontStand, [], [], cfg, out, 0, 0.0).visible, true);

    // Looking UP hurts low crouch detection (misses crouched player at 7.5m) while helping spot high balcony targets (21.5m > 19.5m)
    const lowCrouch75m = { posX: 0, feetY: 0, posZ: 7.5, isCrouched: true, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0, lowCrouch75m, [], [], cfg, out, 0, 0).visible, true);
    assert.equal(detectPlayer(0, 0, 0, 0, lowCrouch75m, [], [], cfg, out, -0.30, 0).visible, false);

    const highStand215 = { posX: 0, feetY: 3.36, posZ: 21.5, isCrouched: false, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0, highStand215, [], [], cfg, out, 0, 0).visible, false);
    assert.equal(detectPlayer(0, 0, 0, 0, highStand215, [], [], cfg, out, -0.30, 0).visible, true);

    // Looking DOWN helps catch a crouched player farther (11.8m > 10.5m) while hurting high balcony sight
    const lowCrouch118 = { posX: 0, feetY: 0, posZ: 11.8, isCrouched: true, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0, lowCrouch118, [], [], cfg, out, 0, 0).visible, false);
    assert.equal(detectPlayer(0, 0, 0, 0, lowCrouch118, [], [], cfg, out, 0.30, 0).visible, true);

    const highStand13 = { posX: 0, feetY: 3.36, posZ: 13.0, isCrouched: false, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0, highStand13, [], [], cfg, out, 0, 0).visible, true);
    assert.equal(detectPlayer(0, 0, 0, 0, highStand13, [], [], cfg, out, 0.30, 0).visible, false);

    // Spottable during hiding entry animation, vaulting, and ladder climbing
    const rig = createFullSceneRig();
    try {
      rig.teleport(0, 0, 2.98, 0, -0.15);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      const vStart = rig.step(25, 1 / 60);
      assert.equal(vStart.isVaulting, true, 'Vault should be animating');
      const vaultPose = rig.controller.getPlayerPose();
      assert.equal(vaultPose.isHidden, false, 'Player must be spottable mid-vault');
      assert.ok(vaultPose.posZ < 2.98 && vaultPose.posZ > 1.5, `Vault pose should track live camera mid-wall, got z=${vaultPose.posZ.toFixed(2)}`);
      for (let i = 0; i < 120; i++) {
        if (!rig.step(1, 1 / 60).isVaulting) break;
      }

      // Locker hiding: entering must keep player visible; settled 'hidden' must hide player
      const locker = rig.built.lockers[0];
      rig.teleport(
        locker.centerX + locker.outX * 1.4,
        0,
        locker.centerZ + locker.outZ * 1.4,
        locker.intoYaw,
        0,
      );
      rig.step(2, 1 / 60);
      rig.tapKey('Space');
      const lEnter = rig.step(5, 1 / 60);
      assert.equal(lEnter.isLockerAnimating, true, 'Locker enter animation should be running');
      assert.equal(
        rig.controller.getPlayerPose().isHidden,
        false,
        'Player must remain spottable during hiding entry animation',
      );
      for (let i = 0; i < 150; i++) {
        if (!rig.step(1, 1 / 60).isLockerAnimating) break;
      }
      assert.equal(
        rig.controller.getPlayerPose().isHidden,
        true,
        'Player must become hidden once fully inside the closed hiding spot',
      );
      // Exiting animation must immediately expose the player again
      rig.tapKey('Space');
      const lExit = rig.step(5, 1 / 60);
      assert.equal(lExit.isLockerAnimating, true, 'Locker exit animation should be running');
      assert.equal(
        rig.controller.getPlayerPose().isHidden,
        false,
        'Player must remain spottable during hiding exit animation',
      );
      for (let i = 0; i < 150; i++) {
        if (!rig.step(1, 1 / 60).isLockerAnimating) break;
      }

      // Ladder climbing: live camera elevation must be reported while climbing
      const ladder = rig.built.ladders[0];
      rig.teleport(ladder.bottomX, ladder.bottomY, ladder.bottomZ, ladder.intoYaw, 0.2);
      rig.step(2, 1 / 60);
      rig.tapKey('Space');
      const cMid = rig.step(40, 1 / 60);
      assert.equal(cMid.isClimbing, true, 'Ladder climb should be animating');
      const climbPose = rig.controller.getPlayerPose();
      assert.equal(climbPose.isHidden, false, 'Player must be spottable mid-ladder climb');
      assert.ok(climbPose.feetY > ladder.bottomY + 0.05, `Expected live ladder feetY to climb above floor, got ${climbPose.feetY.toFixed(2)}`);
    } finally {
      rig.dispose();
    }
  });

  it('keeps the eye system clearance-aware, vertically smart on balcony noises, narrow-FOV safe, and NaN-proof', () => {
    const gaze = new EnemyGazeController();
    const out = { eyeYawOffset: 0, eyePitch: 0, gazeYaw: 0, eyeBlink: 0, eyeFocus: 0 };

    // Left wall blocked: search/patrol scans must favor positive (+X / right) open space
    let rightSamples = 0;
    let leftSamples = 0;
    for (let i = 0; i < 60 * 5; i++) {
      gaze.update(
        {
          dt: 1 / 60,
          elapsed: i / 60,
          state: 'patrol',
          prevState: 'patrol',
          bodyX: 0,
          bodyY: 0,
          bodyZ: 0,
          bodyYaw: 0,
          eyeHeight: 1.48,
          maxEyeYawRad: 0.78,
          isPaused: true,
          isSearchArrived: false,
          visionVisible: false,
          visionDistance: Infinity,
          targetX: 0,
          targetY: 0,
          targetZ: 0,
          hasTarget: false,
          hasCornerLookAhead: false,
          cornerX: 0,
          cornerZ: 0,
          sightRangeStand: 12.2,
          leftBlocked: true,
          rightBlocked: false,
        },
        out,
      );
      if (out.eyeYawOffset > 0.15) rightSamples++;
      if (out.eyeYawOffset < -0.15) leftSamples++;
    }
    assert.ok(
      rightSamples > 0 && leftSamples === 0,
      `Expected blocked-left scan to stay on the open right side (right=${rightSamples}, left=${leftSamples})`,
    );

    // Narrow maxEyeYawRad must stay strictly clamped inside [-0.35, 0.35]
    gaze.reset();
    for (let i = 0; i < 60 * 4; i++) {
      gaze.update(
        {
          dt: 1 / 60,
          elapsed: i / 60,
          state: 'patrol',
          prevState: 'patrol',
          bodyX: 0,
          bodyY: 0,
          bodyZ: 0,
          bodyYaw: 0,
          eyeHeight: 1.48,
          maxEyeYawRad: 0.35,
          isPaused: true,
          isSearchArrived: false,
          visionVisible: false,
          visionDistance: Infinity,
          targetX: 0,
          targetY: 0,
          targetZ: 0,
          hasTarget: false,
          hasCornerLookAhead: false,
          cornerX: 0,
          cornerZ: 0,
          sightRangeStand: 12.2,
        },
        out,
      );
      assert.ok(Math.abs(out.eyeYawOffset) <= 0.35 + 1e-6, `Narrow FOV eye exceeded clamp: ${out.eyeYawOffset}`);
    }

    // Live visible target immediately cancels an active idle glance
    gaze.reset();
    gaze.triggerGlanceToward(-5, 0, 0, 0, 2.0, 0);
    gaze.update(
      {
        dt: 1 / 60,
        elapsed: 0.1,
        state: 'search',
        prevState: 'search',
        bodyX: 0,
        bodyY: 0,
        bodyZ: 0,
        bodyYaw: 0,
        eyeHeight: 1.48,
        maxEyeYawRad: 0.78,
        isPaused: false,
        isSearchArrived: false,
        visionVisible: true,
        visionDistance: 4.0,
        targetX: 4.0,
        targetY: 1.4,
        targetZ: 2.0,
        hasTarget: true,
        hasCornerLookAhead: false,
        cornerX: 0,
        cornerZ: 0,
        sightRangeStand: 12.2,
      },
      out,
    );
    assert.ok(out.eyeYawOffset > 0, `Live target should cancel stale left glance, got ${out.eyeYawOffset}`);

    // Non-finite inputs must never corrupt gaze, vision, or mesh transforms
    gaze.update(
      {
        dt: Number.NaN,
        elapsed: 1,
        state: 'patrol',
        prevState: 'patrol',
        bodyX: 0,
        bodyY: 0,
        bodyZ: 0,
        bodyYaw: 0,
        eyeHeight: 1.48,
        maxEyeYawRad: Number.NaN,
        isPaused: false,
        isSearchArrived: false,
        visionVisible: false,
        visionDistance: Infinity,
        targetX: 0,
        targetY: 0,
        targetZ: 0,
        hasTarget: false,
        hasCornerLookAhead: false,
        cornerX: 0,
        cornerZ: 0,
        sightRangeStand: 12.2,
      },
      out,
    );
    assert.ok(Number.isFinite(out.eyeYawOffset) && Number.isFinite(out.eyePitch));

    const cfg = resolveEnemyAIConfig();
    const vOut = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity };
    detectPlayer(
      0,
      0,
      0,
      0,
      { posX: 0, feetY: 0, posZ: 3, isCrouched: false, isHidden: false },
      [],
      [],
      cfg,
      vOut,
      Number.NaN,
      Number.NaN,
    );
    assert.equal(vOut.visible, true);

    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    mesh.setPose(0, 0, 0, 0, 'patrol', Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    const fovCone = mesh.root.getObjectByName('EnemyFovCone') as THREE.Mesh;
    assert.ok(Number.isFinite(fovCone.rotation.y) && Number.isFinite(fovCone.scale.z));
    mesh.dispose();

    // Elevated noise (balcony y=3.36) should immediately tilt eyes upward (negative eyePitch)
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 6 },
      ],
    });
    assert.equal(ai.alertToNoise(0, 4.0, { y: 3.36, radius: 24, loudness: 1.0, kind: 'item_drop' }), true);
    const hidden = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
    let snap = ai.update(1 / 60, hidden);
    for (let i = 0; i < 6; i++) {
      snap = ai.update(1 / 60, hidden);
    }
    assert.ok(snap.eyePitch < -0.1, `Expected upward eyePitch toward elevated balcony noise, got ${snap.eyePitch.toFixed(3)}`);
  });

  it('climbs BOTH staircases from the side while patrolling or searching (never chasing), even on defaulted y=0 stair noises', () => {
    const rig = createFullSceneRig();
    const hidden = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
    try {
      // Search mode (not chasing): approach big & small stairs from BOTH sides and mid-riser heights
      const searchCases: ReadonlyArray<[string, number, number, number, number, number]> = [
        ['big WEST side step0', 10.2, 11.4, 12.0, -1.5, 3.36],
        ['big WEST side step3', 10.2, 9.4, 12.0, -1.5, 3.36],
        ['big EAST side step0', 14.0, 11.4, 12.0, -1.5, 3.36],
        ['big EAST side step3', 14.0, 9.4, 12.0, -1.5, 3.36],
        ['big WEST side to step3 (0.96m)', 10.4, 10.5, 12.4, 9.4, 0.96],
        ['big WEST side to mid-stair with y=0', 10.2, 10.2, 12.4, 8.8, 0],
        ['small WEST side step0', 5.5, 3.0, 7.5, 0.2, 0.72],
        ['small WEST side step1', 5.5, 1.8, 7.5, 0.2, 0.72],
        ['small EAST side step0', 9.5, 3.0, 7.5, 0.2, 0.72],
        ['small EAST side step1', 9.5, 1.8, 7.5, 0.2, 0.72],
        ['small WEST side to step1 with y=0', 5.5, 2.0, 7.5, 1.8, 0],
      ];

      for (const [label, sx, sz, gx, gz, gy] of searchCases) {
        const ai = new SimpleEnemyAI(rig.built.colliders, {
          enabled: true,
          doors: rig.built.doors,
          waypoints: [
            { x: sx, z: sz },
            { x: sx, z: sz },
          ],
        });
        assert.equal(ai.alertToNoise(gx, gz, { y: gy, radius: 40, loudness: 1.0, kind: 'item_drop' }), true);
        let maxY = 0;
        for (let i = 0; i < 60 * 14; i++) {
          const s = ai.update(1 / 60, hidden);
          assert.notEqual(s.state, 'chase', `${label} must stay non-chasing`);
          if (s.y > maxY) maxY = s.y;
        }
        const expectedY = gy > 0 ? gy - 0.12 : 0.42;
        assert.ok(maxY >= expectedY, `${label}: expected to climb stairs to >=${expectedY.toFixed(2)}m, got ${maxY.toFixed(2)}m`);
      }

      // Patrol mode (not chasing, not searching): waypoints on stair treads / balcony reached from the side
      const patrolCases: ReadonlyArray<[string, number, number, number, number, number]> = [
        ['patrol big WEST -> step3', 10.2, 9.4, 12.4, 9.4, 0.96],
        ['patrol big EAST -> step2', 14.0, 10.1, 12.4, 10.1, 0.72],
        ['patrol small WEST -> platform', 5.5, 2.0, 7.5, 0.2, 0.72],
        ['patrol small EAST -> platform', 9.5, 2.0, 7.5, 0.2, 0.72],
      ];
      for (const [label, sx, sz, gx, gz, expectedY] of patrolCases) {
        const ai = new SimpleEnemyAI(rig.built.colliders, {
          enabled: true,
          doors: rig.built.doors,
          waypoints: [
            { x: sx, z: sz, pause: 0 },
            { x: gx, z: gz, pause: 0 },
          ],
        });
        let maxY = 0;
        for (let i = 0; i < 60 * 12; i++) {
          const s = ai.update(1 / 60, hidden);
          if (s.y > maxY) maxY = s.y;
        }
        assert.ok(
          maxY >= expectedY - 0.12,
          `${label}: expected patrol to climb stairs to >=${(expectedY - 0.12).toFixed(2)}m, got ${maxY.toFixed(2)}m`,
        );
      }
    } finally {
      rig.dispose();
    }
  });

  it('prevents FOV cone and NPC position/yaw/alpha snapping across scans, state switches, blinks, and stairs', () => {
    const rig = createFullSceneRig();
    const scene = new THREE.Scene();
    const mesh = buildEnemyMesh(scene);
    const fovCone = mesh.root.getObjectByName('EnemyFovCone') as THREE.Mesh;
    const fovMat = fovCone.material as THREE.ShaderMaterial;

    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        mesh,
        waypoints: [
          { x: 10.2, z: 11.4, pause: 0.4 },
          { x: 12.0, z: -1.5, pause: 0.4 },
        ],
      });

      const hidden = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
      // Warm up 2 frames to initialize mesh state
      let prev = ai.update(1 / 60, hidden);
      let prevScaleZ = fovCone.scale.z;
      let prevAlpha = fovMat.uniforms.uFillAlpha.value as number;

      let maxDPos = 0;
      let maxDYaw = 0;
      let maxDEyeYaw = 0;
      let maxDEyePitch = 0;
      let maxDScaleZ = 0;
      let maxDAlpha = 0;

      for (let i = 0; i < 60 * 12; i++) {
        // Trigger noises, mood flips, and visibility transitions mid-run
        if (i === 90) {
          ai.alertToNoise(12.0, -1.5, { y: 3.36, radius: 35, loudness: 1.0, kind: 'item_drop' });
        }
        if (i === 240) {
          ai.alertToNoise(4.0, 4.0, { y: 0, radius: 35, loudness: 1.0, kind: 'item_drop' });
        }
        const player =
          i >= 340 && i <= 420
            ? { posX: prev.x + Math.sin(prev.yaw) * 2.4, feetY: prev.y, posZ: prev.z + Math.cos(prev.yaw) * 2.4, isCrouched: false, isHidden: false }
            : hidden;
        const s = ai.update(1 / 60, player);

        const dPos = Math.hypot(s.x - prev.x, s.z - prev.z);
        let dYaw = s.yaw - prev.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        const dEyeYaw = Math.abs(s.eyeYawOffset - prev.eyeYawOffset);
        const dEyePitch = Math.abs(s.eyePitch - prev.eyePitch);
        const dScaleZ = Math.abs(fovCone.scale.z - prevScaleZ);
        const dAlpha = Math.abs((fovMat.uniforms.uFillAlpha.value as number) - prevAlpha);

        if (dPos > maxDPos) maxDPos = dPos;
        if (Math.abs(dYaw) > maxDYaw) maxDYaw = Math.abs(dYaw);
        if (dEyeYaw > maxDEyeYaw) maxDEyeYaw = dEyeYaw;
        if (dEyePitch > maxDEyePitch) maxDEyePitch = dEyePitch;
        if (dScaleZ > maxDScaleZ) maxDScaleZ = dScaleZ;
        if (dAlpha > maxDAlpha) maxDAlpha = dAlpha;

        assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z) && Number.isFinite(s.yaw));
        assert.ok(Number.isFinite(fovCone.rotation.y) && Number.isFinite(fovCone.scale.z));

        prev = { ...s };
        prevScaleZ = fovCone.scale.z;
        prevAlpha = fovMat.uniforms.uFillAlpha.value as number;
      }

      // Per-frame ceilings at 60Hz (zero jarring teleports/pops)
      assert.ok(maxDPos < 0.06, `NPC position snapped: maxDPos=${maxDPos.toFixed(4)}m/frame`);
      assert.ok(maxDYaw < 0.14, `NPC yaw snapped: maxDYaw=${maxDYaw.toFixed(4)}rad/frame`);
      assert.ok(maxDEyeYaw < 0.16, `FOV cone yaw snapped: maxDEyeYaw=${maxDEyeYaw.toFixed(4)}rad/frame`);
      assert.ok(maxDEyePitch < 0.09, `Eye pitch snapped: maxDEyePitch=${maxDEyePitch.toFixed(4)}rad/frame`);
      assert.ok(maxDScaleZ < 0.05, `FOV cone scale snapped: maxDScaleZ=${maxDScaleZ.toFixed(4)}/frame`);
      assert.ok(maxDAlpha < 0.065, `FOV cone alpha popped: maxDAlpha=${maxDAlpha.toFixed(4)}/frame`);
    } finally {
      mesh.dispose();
      rig.dispose();
    }
  });

  it('survives hardcore pathfinding stress, NaN queries, and 4,000-frame multi-state AI chaos fuzzing without glitches', () => {
    const rig = createFullSceneRig();
    try {
      const cfg = resolveEnemyAIConfig();
      const nav = new EnemyNavGrid(rig.built.colliders, cfg, undefined, rig.built.doors);
      nav.ensureBaked();

      // NaN / Infinity safety on navGrid
      const out: Array<{ x: number; z: number }> = [];
      assert.equal(nav.findPath(Number.NaN, 0, 1, 1, 0, out), false);
      assert.equal(nav.findPath(0, 0, Number.POSITIVE_INFINITY, 1, 0, out), false);
      assert.equal(nav.isWorldWalkable(Number.NaN, 0, 0), false);
      assert.equal(nav.resolveGroundY(Number.NaN, 0, 0), 0);
      assert.ok(nav.resolveGroundY(12.4, 8.8, 0) > 0.7, 'resolveGroundY must snap solid stair x/z up onto the tread surface');

      // Diverse arena routes including doors, vault flank, crouch arch bypass, both stairs & balcony
      const routes: ReadonlyArray<[number, number, number, number, number, number]> = [
        [0, 5.5, 0, -5.5, 0, 0],
        [-5.5, -5.0, -5.5, -10.5, 0, 0],
        [10.2, 10.5, 12.0, -1.5, 0, 3.36],
        [14.0, 10.5, 12.0, -1.5, 0, 3.36],
        [12.0, -1.5, -5.0, 7.0, 3.36, 0],
        [5.5, 2.0, 7.5, 0.2, 0, 0.72],
        [9.5, 2.0, 7.5, 0.2, 0, 0.72],
        [7.5, 0.2, 12.0, -1.5, 0.72, 3.36],
        [8.2, -7.0, -2.4, 0.8, 0, 0],
        [-5.4, 7.4, 8.2, -1.6, 0, 0],
      ];
      for (const [sx, sz, gx, gz, sy, gy] of routes) {
        assert.equal(nav.findPath(sx, sz, gx, gz, sy, out, gy), true, `Expected valid route (${sx},${sz},${sy}) -> (${gx},${gz},${gy})`);
        assert.ok(out.length > 0 && out.length < 40, `Expected compact smoothed path, got len=${out.length}`);
        for (const p of out) {
          assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
          assert.ok(p.x >= cfg.arenaMin && p.x <= cfg.arenaMax);
          assert.ok(p.z >= cfg.arenaMin && p.z <= cfg.arenaMax);
        }
      }

      // Deterministic 4,000-frame chaos fuzzer across noises, toggles, ghost flips, hiding, and extreme deltas
      let seed = 0x5f3759df;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      const ai = new SimpleEnemyAI(rig.built.colliders, { enabled: true, doors: rig.built.doors });
      let px = 0;
      let pz = 4;
      let prev = ai.getPosition();

      for (let i = 0; i < 4000; i++) {
        if (i % 45 === 0) {
          const nx = -12 + rand() * 24;
          const nz = -12 + rand() * 24;
          const ny = rand() < 0.25 ? 3.36 : 0;
          ai.alertToNoise(nx, nz, { y: ny, radius: 10 + rand() * 25, loudness: rand(), kind: rand() < 0.5 ? 'item_drop' : 'door' });
        }
        if (i % 270 === 0) ai.toggleGhostMode();
        if (i % 380 === 0) {
          ai.setEnabled(false);
          ai.setEnabled(true);
        }
        px = Math.max(-13, Math.min(13, px + (rand() - 0.5) * 0.4));
        pz = Math.max(-13, Math.min(13, pz + (rand() - 0.5) * 0.4));
        const rawDt = i % 199 === 0 ? Number.NaN : i % 137 === 0 ? -0.5 : i % 111 === 0 ? 5.0 : 1 / 60;
        const s = ai.update(rawDt, {
          posX: px,
          feetY: rand() < 0.1 ? 3.36 : 0,
          posZ: pz,
          isCrouched: rand() < 0.4,
          isHidden: rand() < 0.2,
        });
        assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z));
        assert.ok(Number.isFinite(s.yaw) && Number.isFinite(s.gazeYaw) && Number.isFinite(s.eyeYawOffset) && Number.isFinite(s.eyePitch));
        assert.ok(s.x >= cfg.arenaMin - 1e-4 && s.x <= cfg.arenaMax + 1e-4);
        assert.ok(s.z >= cfg.arenaMin - 1e-4 && s.z <= cfg.arenaMax + 1e-4);
        assert.ok(s.y >= -1e-4 && s.y <= 3.6);
        assert.ok(Math.hypot(s.x - prev.x, s.z - prev.z) <= 0.35, `Chaos step teleported unexpectedly at frame ${i}`);
        prev = { x: s.x, y: s.y, z: s.z, yaw: s.yaw };
      }
    } finally {
      rig.dispose();
    }
  });

  it('uses fair peripheral awareness with eye-dart telegraphing, investigates broken glimpses, and keeps crouched edge vision forgiving', () => {
    const ai = new SimpleEnemyAI([], {
      enabled: true,
      waypoints: [
        { x: 0, z: 0 },
        { x: 0, z: 12 },
      ],
    });
    const hidden = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };

    // Outer peripheral edge (~56° off-axis at 8.2m): must NOT snap to chase on frame 1
    const angle = 0.98;
    const edgePlayer = {
      posX: Math.sin(angle) * 8.2,
      feetY: 0,
      posZ: Math.cos(angle) * 8.2,
      isCrouched: false,
      isHidden: false,
    };
    const first = ai.update(1 / 60, edgePlayer);
    assert.equal(first.state, 'patrol', 'Outer peripheral vision must not instant-lock chase on frame 1');
    assert.ok((first.eyeAwareness ?? 0) > 0, 'Expected peripheral awareness buildup to begin');

    // Breaking line of sight after partial suspicion (e.g., >= 0.42) prompts search investigation, not chase
    let snap = first;
    for (let i = 0; i < 120 && (snap.eyeAwareness ?? 0) < 0.48; i++) {
      snap = ai.update(1 / 60, edgePlayer);
    }
    assert.ok(snap.eyeYawOffset > 0.15, `Expected eyes to dart toward peripheral movement as a telegraph, got ${snap.eyeYawOffset.toFixed(3)}`);
    assert.equal(snap.state, 'patrol', 'Expected awareness buildup window before full lock');
    assert.ok((snap.eyeAwareness ?? 0) >= 0.42);
    const broke = ai.update(1 / 60, { ...edgePlayer, posX: -10, posZ: -10 });
    assert.equal(broke.state, 'search', 'Broken high-suspicion glimpse should trigger search investigation');

    // Reset and verify close/center standing target still locks chase instantly
    ai.resetToSpawn();
    const closeCenter = ai.update(1 / 60, { posX: 0, feetY: 0, posZ: 3.0, isCrouched: false, isHidden: false });
    assert.equal(closeCenter.state, 'chase', 'Close foveal sight must still lock chase immediately');

    // Ensure hidden resets awareness cleanly without locking chase
    ai.resetToSpawn();
    const hidSnap = ai.update(1 / 60, hidden);
    assert.equal(hidSnap.eyeAwareness ?? 0, 0);
  });
});

