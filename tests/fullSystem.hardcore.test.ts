import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { resolveEnemyAIConfig } from '../src/engine/ai/config';
import { EnemyNavGrid } from '../src/engine/ai/navGrid';
import { detectPlayer } from '../src/engine/ai/vision';
import { buildEnemyMesh } from '../src/engine/scene/enemyMesh';
import { createFullSceneRig } from './helpers/testHarness';

function findNamedMeshOrGroup(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (!found && o.name === name) found = o;
  });
  return found;
}

describe('Hardcore Full-System Integration & Regression Suite', () => {
  it('renders inverted human-eye monster eyes (black sclera, crisp white or red center circle, zero haze) and couples FOV cone to vertical gaze', () => {
    const scene = new THREE.Scene();
    const handle = buildEnemyMesh(scene, { fovHalfAngleRad: 1.08, sightRange: 12.2 });
    try {
      const eyesGroup = findNamedMeshOrGroup(handle.root, 'EnemyEyes') as THREE.Group;
      const fovCone = findNamedMeshOrGroup(handle.root, 'EnemyFovCone') as THREE.Mesh;
      assert.ok(eyesGroup, 'EnemyEyes group must exist');
      assert.ok(fovCone, 'EnemyFovCone mesh must exist');

      // FOV cone must never occlude item glows
      assert.equal(fovCone.userData.noGlowOcclude, true);
      const fovMat = fovCone.material as THREE.ShaderMaterial;
      assert.equal(fovMat.transparent, true);
      assert.equal(fovMat.depthWrite, false);

      const eyeMount0 = eyesGroup.children[0] as THREE.Group;
      const socketRim = eyeMount0.children[0] as THREE.Mesh;
      const socketVoid = eyeMount0.children[1] as THREE.Mesh;
      const pivot0 = eyeMount0.children[2] as THREE.Group;
      const pupilGroup = pivot0.children[0] as THREE.Group;
      const halo = pupilGroup.children[0] as THREE.Mesh;
      const orb = pupilGroup.children[1] as THREE.Mesh;
      const core = pupilGroup.children[2] as THREE.Mesh;
      const glint = pupilGroup.children[3] as THREE.Mesh;

      const rimMat = socketRim.material as THREE.MeshBasicMaterial;
      const voidMat = socketVoid.material as THREE.MeshBasicMaterial;
      const haloMat = halo.material as THREE.MeshBasicMaterial;
      const orbMat = orb.material as THREE.MeshBasicMaterial;
      const coreMat = core.material as THREE.MeshBasicMaterial;
      assert.ok(glint, 'Catchlight glint should be present');

      // Outer eyeball (sclera) must stay pure black
      assert.equal(voidMat.color.getHex(), 0x000000);
      assert.ok(rimMat.color.r <= 0.05 && rimMat.color.g <= 0.05 && rimMat.color.b <= 0.05);

      // Human iris-to-sclera ratio: center circle must stay clearly smaller than the black eyeball
      const socketRadius = (socketVoid.geometry as THREE.SphereGeometry).parameters.radius;
      const orbRadius = (orb.geometry as THREE.SphereGeometry).parameters.radius;
      assert.ok(
        orbRadius / socketRadius <= 0.36,
        `Center circle should leave wide black sclera around it, ratio=${(orbRadius / socketRadius).toFixed(3)}`,
      );

      // Patrol / Search / Idle: crisp WHITE center circle, subtle halo (no haze wash)
      for (const mood of ['patrol', 'search', 'idle'] as const) {
        handle.setPose(0, 0, 0, 0, mood, 0.2, 0, 0, 0.4);
        assert.equal(orbMat.color.getHex(), 0xffffff, `${mood} center circle must be white`);
        assert.equal(coreMat.color.getHex(), 0xffffff, `${mood} inner disc must be white`);
        assert.ok(haloMat.opacity <= 0.20, `${mood} halo must stay tight without washing the black eye`);
      }

      // Chase (hunting): crisp RED center circle, outer sclera STILL pure black, tight halo
      handle.setPose(0, 0, 0, 0, 'chase', 0.15, -0.25, 0, 0.85);
      assert.equal(voidMat.color.getHex(), 0x000000, 'Black sclera must remain pure black while hunting');
      assert.equal(orbMat.color.getHex(), 0xe61919, 'Hunting circle must be red');
      assert.ok(haloMat.opacity <= 0.22, 'Red halo must not bleed over the whole eye');
      assert.equal(eyesGroup.visible, true);

      // Vertical gaze & blink coupling on FOV cone
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0, 0);
      const levelScaleZ = fovCone.scale.z;
      const levelFill = fovMat.uniforms.uFillAlpha.value as number;

      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0.32, 0, 0); // looking DOWN
      const downScaleZ = fovCone.scale.z;
      const downFill = fovMat.uniforms.uFillAlpha.value as number;
      assert.ok(downScaleZ < levelScaleZ && downFill > levelFill);

      handle.setPose(0, 0, 0, 0, 'patrol', 0, -0.32, 0, 0); // looking UP
      const upScaleZ = fovCone.scale.z;
      const upFill = fovMat.uniforms.uFillAlpha.value as number;
      assert.ok(upScaleZ > levelScaleZ && upFill < levelFill);

      const eyelidsFrame = eyeMount0.children[3] as THREE.Group;
      const upperLid = eyelidsFrame.children[0] as THREE.Group;
      const lowerLid = eyelidsFrame.children[1] as THREE.Group;
      assert.ok(upperLid && lowerLid, 'Whole-eye upper and lower eyelid pivots must exist');

      const openUpperX = upperLid.rotation.x;
      const openLowerX = lowerLid.rotation.x;
      handle.setPose(0, 0, 0, 0, 'patrol', 0, 0, 0.95, 0); // peak BLINK
      const blinkFill = fovMat.uniforms.uFillAlpha.value as number;
      assert.ok(blinkFill < levelFill * 0.5, 'Peak blink should dim floor FOV cone');
      assert.ok(upperLid.rotation.x > 0.1 && upperLid.rotation.x > openUpperX + 0.9, 'Upper eyelid must sweep down past midline to close whole eye');
      assert.ok(lowerLid.rotation.x < -0.05 && lowerLid.rotation.x < openLowerX - 0.9, 'Lower eyelid must rise past midline to meet upper lid');
      assert.equal(pivot0.visible, false, 'Pupil must be tucked safely behind closed eyelids at peak blink');
      assert.ok(Math.abs(pupilGroup.scale.x - pupilGroup.scale.y) < 1e-5, 'Pupil must stay round instead of squashing vertically');
    } finally {
      handle.dispose();
    }
  });

  it('guarantees doors, hiding, and vaulting never trigger AI noise while dropped items do', () => {
    const worldRendererSrc = fs.readFileSync('src/engine/renderer/WorldRenderer.ts', 'utf8');
    const silentFiles = [
      'src/engine/ai/doorHandler.ts',
      'src/engine/controller/actionRouter.ts',
      'src/engine/controller/door.ts',
      'src/engine/controller/vault.ts',
      'src/engine/controller/locker.ts',
      'src/engine/controller/cabinet.ts',
      'src/engine/controller/bed.ts',
      'src/engine/controller/chest.ts',
      'src/engine/controller/hideCommon.ts',
    ];
    for (const file of silentFiles) {
      const src = fs.readFileSync(file, 'utf8');
      assert.ok(!/alertToNoise/.test(src), `${file} must stay silent`);
    }
    assert.ok(!/prevVaulting|vault.*alertToNoise/i.test(worldRendererSrc), 'WorldRenderer must not emit vaulting noise');

    // Only item impact noise and hard landings may alert the enemy
    const noiseCalls = worldRendererSrc.match(/enemyAI\.alertToNoise\(/g) ?? [];
    assert.ok(noiseCalls.length >= 1 && noiseCalls.length <= 2, `Expected only item-impact and hard-landing noise calls, found ${noiseCalls.length}`);

    // Functional check: opening a door right beside the enemy never alerts her
    const rig = createFullSceneRig();
    try {
      const door = rig.built.doors[0];
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: door.centerX + door.fwdX * 3.5, z: door.centerZ + door.fwdZ * 3.5, pause: 5 },
          { x: door.centerX + door.fwdX * 3.5, z: door.centerZ + door.fwdZ * 3.5, pause: 5 },
        ],
      });
      rig.teleport(door.centerX - door.fwdX * 1.1, 0, door.centerZ - door.fwdZ * 1.1, Math.atan2(door.fwdX, door.fwdZ), 0);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      rig.step(10, 1 / 60);
      const s = ai.update(1 / 60, { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true });
      assert.equal(s.state, 'patrol', 'Opening a door must never pull the AI into search');
    } finally {
      rig.dispose();
    }
  });

  it('enforces eye trade-offs in live AI and allows spotting mid-vault, mid-hide-enter, mid-hide-exit, and mid-ladder-climb', () => {
    const cfg = resolveEnemyAIConfig();
    const out = { visible: false, pointX: 0, pointY: 0, pointZ: 0, distance: Infinity };

    // Horizontal gaze trade-off: helps catch off-axis target along gazeYaw, hurts opposite blind side
    const sideLeft = { posX: 4.5, feetY: 0, posZ: 2.0, isCrouched: false, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0.55, sideLeft, [], [], cfg, out, 0, 0).visible, true);
    assert.equal(detectPlayer(0, 0, 0, -0.55, sideLeft, [], [], cfg, out, 0, 0).visible, false);

    // Vertical gaze trade-offs (matches sightRangeStand=19.5m, sightRangeCrouch=10.5m)
    const lowCrouch = { posX: 0, feetY: 0, posZ: 7.5, isCrouched: true, isHidden: false };
    const highBalcony = { posX: 0, feetY: 3.36, posZ: 21.5, isCrouched: false, isHidden: false };
    assert.equal(detectPlayer(0, 0, 0, 0, lowCrouch, [], [], cfg, out, -0.3, 0).visible, false);
    assert.equal(detectPlayer(0, 0, 0, 0, highBalcony, [], [], cfg, out, -0.3, 0).visible, true);
    assert.equal(detectPlayer(0, 0, 0, 0, { ...lowCrouch, posZ: 11.8 }, [], [], cfg, out, 0.3, 0).visible, true);
    assert.equal(detectPlayer(0, 0, 0, 0, { ...highBalcony, posZ: 13.0 }, [], [], cfg, out, 0.3, 0).visible, false);

    // Blink window misses while patrolling, never blinds an active chase
    assert.equal(detectPlayer(0, 0, 0, 0, { posX: 0, feetY: 0, posZ: 4, isCrouched: false, isHidden: false }, [], [], cfg, out, 0, 0.92).visible, false);

    // Live AI spots player during locker enter/exit, vault, and ladder animations
    const rig = createFullSceneRig();
    try {
      const locker = rig.built.lockers[0];
      const watchAI = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: locker.centerX + locker.outX * 4.0, z: locker.centerZ + locker.outZ * 4.0, pause: 10 },
          { x: locker.centerX + locker.outX * 1.4, z: locker.centerZ + locker.outZ * 1.4, pause: 10 },
        ],
      });
      rig.teleport(locker.centerX + locker.outX * 1.4, 0, locker.centerZ + locker.outZ * 1.4, locker.intoYaw, 0);
      rig.step(2, 1 / 60);
      for (let i = 0; i < 60; i++) watchAI.update(1 / 60, rig.controller.getPlayerPose());
      assert.equal(watchAI.getState(), 'chase', 'AI should lock onto standing player before hiding');

      // Start entering locker: must remain spottable (isHidden === false) until settled
      rig.tapKey('Space');
      const entering = rig.step(5, 1 / 60);
      assert.equal(entering.isLockerAnimating, true);
      const enterPose = rig.controller.getPlayerPose();
      assert.equal(enterPose.isHidden, false);
      assert.equal(watchAI.update(1 / 60, enterPose).state, 'chase');

      // Finish entering -> hidden
      for (let i = 0; i < 150; i++) {
        if (!rig.step(1, 1 / 60).isLockerAnimating) break;
      }
      assert.equal(rig.controller.getPlayerPose().isHidden, true);

      // Start exiting -> immediately spottable again
      rig.tapKey('Space');
      const exiting = rig.step(5, 1 / 60);
      assert.equal(exiting.isLockerAnimating, true);
      assert.equal(rig.controller.getPlayerPose().isHidden, false);
      for (let i = 0; i < 150; i++) {
        if (!rig.step(1, 1 / 60).isLockerAnimating) break;
      }

      // Mid-vault spottable
      rig.teleport(0, 0, 2.98, 0, -0.15);
      rig.step(2, 1 / 60);
      rig.tapKey('KeyE');
      const vMid = rig.step(25, 1 / 60);
      assert.equal(vMid.isVaulting, true);
      assert.equal(rig.controller.getPlayerPose().isHidden, false);
      for (let i = 0; i < 120; i++) {
        if (!rig.step(1, 1 / 60).isVaulting) break;
      }

      // Mid-ladder climb spottable with rising feetY
      const ladder = rig.built.ladders[0];
      rig.teleport(ladder.bottomX, ladder.bottomY, ladder.bottomZ, ladder.intoYaw, 0.2);
      rig.step(2, 1 / 60);
      rig.tapKey('Space');
      const cMid = rig.step(40, 1 / 60);
      assert.equal(cMid.isClimbing, true);
      const climbPose = rig.controller.getPlayerPose();
      assert.equal(climbPose.isHidden, false);
      assert.ok(climbPose.feetY > ladder.bottomY + 0.05);
    } finally {
      rig.dispose();
    }
  });

  it('routes efficiently up and down stairs from multiple angles with minimal waypoints, zero vertical reversals, and balcony-safe searches', () => {
    const rig = createFullSceneRig();
    try {
      const cfg = resolveEnemyAIConfig();
      const nav = new EnemyNavGrid(rig.built.colliders, cfg, undefined, rig.built.doors);
      nav.ensureBaked();

      // Efficiency + collapsed straight-stair waypoint count
      const path: Array<{ x: number; z: number }> = [];
      let totalMs = 0;
      for (let k = 0; k < 20; k++) {
        const t0 = performance.now();
        const ok = nav.findPath(8.0, 8.0, 12.0, -1.5, 0, path, 3.36);
        totalMs += performance.now() - t0;
        assert.equal(ok, true, 'Must always find route to upper balcony');
      }
      const avgMs = totalMs / 20;
      assert.ok(avgMs < 20, `Expected fast steady-state A* pathing (<20ms), got ${avgMs.toFixed(2)}ms`);
      assert.ok(path.length <= 6, `Expected collapsed straight-stair path (<=6 waypoints), got ${path.length}`);

      // Upper balcony findWalkableNear must return balcony positions (never ground floor underneath)
      const near = nav.findWalkableNear(12.0, -1.5, 2.2, 0, 3.36);
      assert.ok(near, 'Should find walkable balcony spot near (12, -1.5, 3.36)');
      assert.equal(nav.isWorldWalkable(near.x, near.z, 3.36), true);

      // Multi-angle approach test for the 14-step staircase (front, diagonal-west, far-east, side)
      const starts = [
        { x: 8.0, z: 8.0 },
        { x: 10.2, z: 13.0 },
        { x: 13.5, z: 13.0 },
        { x: 12.4, z: 12.8 },
      ];
      for (const st of starts) {
        const ai = new SimpleEnemyAI(rig.built.colliders, {
          enabled: true,
          doors: rig.built.doors,
          waypoints: [
            { x: st.x, z: st.z },
            { x: st.x, z: st.z },
          ],
        });
        assert.equal(
          ai.alertToNoise(12.0, -1.5, { y: 3.36, radius: 35, loudness: 1.0, kind: 'item_drop' }),
          true,
          `Start (${st.x},${st.z}) should hear balcony drop`,
        );

        const target = { posX: 12.0, feetY: 3.36, posZ: -1.5, isCrouched: false, isHidden: false };
        let prevY = 0;
        let maxY = 0;
        let upRev = 0;
        let lastDir = 0;
        for (let i = 0; i < 60 * 16; i++) {
          const s = ai.update(1 / 60, target);
          assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z));
          if (s.y > maxY) maxY = s.y;
          const dy = s.y - prevY;
          if (Math.abs(dy) > 0.05) {
            const dir = dy > 0 ? 1 : -1;
            if (lastDir !== 0 && dir !== lastDir) upRev++;
            lastDir = dir;
          }
          prevY = s.y;
        }
        assert.ok(maxY >= 3.30, `Start (${st.x},${st.z}) failed to climb balcony, maxY=${maxY.toFixed(2)}`);
        assert.equal(upRev, 0, `Start (${st.x},${st.z}) had ${upRev} vertical reversals climbing stairs`);

        // Descend back down to ground floor with zero vertical reversals
        const hid = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
        ai.update(1 / 60, hid);
        ai.alertToNoise(12.0, -1.5, { y: 0, radius: 35, loudness: 1.0, kind: 'item_drop' });
        let minY = 99;
        let downRev = 0;
        lastDir = 0;
        for (let i = 0; i < 60 * 18; i++) {
          const s = ai.update(1 / 60, hid);
          if (s.y < minY) minY = s.y;
          const dy = s.y - prevY;
          if (Math.abs(dy) > 0.05) {
            const dir = dy > 0 ? 1 : -1;
            if (lastDir !== 0 && dir !== lastDir) downRev++;
            lastDir = dir;
          }
          prevY = s.y;
        }
        assert.ok(minY <= 0.1, `Start (${st.x},${st.z}) failed to descend stairs, minY=${minY.toFixed(2)}`);
        assert.equal(downRev, 0, `Start (${st.x},${st.z}) had ${downRev} vertical reversals descending stairs`);
      }

      // Small 3-step stairs up & down with zero vertical reversals
      const smallAI = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
        waypoints: [
          { x: 7.5, z: 4.5 },
          { x: 7.5, z: 0.2 },
        ],
      });
      const hid = { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: true };
      let prevSmallY = 0;
      let maxSmallY = 0;
      let smallRev = 0;
      let smallDir = 0;
      for (let i = 0; i < 60 * 6; i++) {
        const s = smallAI.update(1 / 60, hid);
        if (s.y > maxSmallY) maxSmallY = s.y;
        const dy = s.y - prevSmallY;
        if (Math.abs(dy) > 0.05) {
          const d = dy > 0 ? 1 : -1;
          if (smallDir !== 0 && d !== smallDir) smallRev++;
          smallDir = d;
        }
        prevSmallY = s.y;
        if (maxSmallY >= 0.70) break;
      }
      assert.ok(maxSmallY >= 0.70, `Expected small stairs climb to >=0.70m, got ${maxSmallY.toFixed(2)}`);
      assert.equal(smallRev, 0, `Small stairs ascent had ${smallRev} vertical reversals`);
    } finally {
      rig.dispose();
    }
  });

  it('survives 900-frame multi-room chaos stress test across patrol, noise, Ghost Mode, vault-wall chase, and doors with zero NaNs or escapes', () => {
    const rig = createFullSceneRig();
    try {
      const ai = new SimpleEnemyAI(rig.built.colliders, {
        enabled: true,
        doors: rig.built.doors,
      });

      const noises = [
        { x: 0.0, y: 0, z: -6.5 },
        { x: 12.0, y: 3.36, z: -1.5 },
        { x: 0.0, y: 0, z: 1.0 },
        { x: -5.4, y: 0, z: 7.2 },
        { x: 7.5, y: 0.72, z: 0.2 },
      ];

      for (let f = 0; f < 900; f++) {
        if (f % 150 === 40) {
          const n = noises[((f / 150) | 0) % noises.length];
          ai.alertToNoise(n.x, n.z, { y: n.y, radius: 40, loudness: 1.0, kind: 'item_drop' });
        }
        if (f === 300) ai.setGhostMode(true);
        if (f === 450) ai.setGhostMode(false);

        const angle = f * 0.04;
        const player = {
          posX: Math.cos(angle) * 6.0,
          feetY: f > 500 && f < 650 ? 3.36 : 0,
          posZ: Math.sin(angle) * 6.0,
          isCrouched: f % 90 < 30,
          isHidden: f % 180 >= 150,
        };

        const s = ai.update(1 / 60, player);
        assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z), `NaN pos at frame ${f}`);
        assert.ok(Number.isFinite(s.yaw) && Number.isFinite(s.gazeYaw) && Number.isFinite(s.eyePitch), `NaN angle at frame ${f}`);
        assert.ok(s.x >= -14.2 && s.x <= 14.2 && s.z >= -14.2 && s.z <= 14.2, `Out of bounds at frame ${f}: (${s.x}, ${s.z})`);
        assert.ok(s.y >= -0.01 && s.y <= 3.5, `Invalid elevation at frame ${f}: ${s.y}`);
        if (ai.isGhostMode()) {
          assert.equal(s.canAttack, false, 'Ghost Mode must never report canAttack');
          assert.notEqual(s.state, 'chase', 'Ghost Mode must never enter visual chase');
        }
      }
    } finally {
      rig.dispose();
    }
  });
});
