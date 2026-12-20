import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { resolveEnemyAIConfig, DEFAULT_WAYPOINTS } from '../src/engine/ai/config';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { StealthController } from '../src/engine/controller/StealthController';
import {
  AI_PRESETS,
  AI_TRAIT_META,
  applyControllerConstants,
  buildModFromPack,
  BUILTIN_MOD_PACKS,
  clearRegisteredMods,
  composeMods,
  CONTROLLER_CONSTANTS,
  createAiTunerMod,
  createConstantsMod,
  createEnemyAIFromBlueprint,
  createEnemyAIMod,
  createModEventBus,
  DEFAULT_AI_CONFIG,
  DEFAULT_CONTROLLER_CONSTANTS,
  DEFAULT_RENDERER_CONFIG,
  DEFAULT_SCENE_LAYOUT,
  defineEnemyAI,
  defineMod,
  validateModPack,
  type EnemyAIController,
  registerMod,
  registerSceneProp,
  registerSimpleBoxProp,
  resetControllerConstants,
  unregisterSceneProp,
} from '../src/engine/modding';
import { buildMovementTestScene } from '../src/engine/scene/SceneBuilder';
import { installMockDomEnv } from './helpers/testHarness';

describe('Modding & Modularity', () => {
  it('merges mod configs and resets controller constants cleanly', () => {
    clearRegisteredMods();
    const unregister = registerMod({
      id: 'speed-mod',
      config: {
        constants: { WALK_SPEED: 4.5 },
        spawn: { posZ: 5 },
        keybindings: { drop: ['KeyG'] },
        hudPrompts: { drop: 'G to drop' },
      },
    });

    const composed = composeMods();
    assert.equal(composed.hasMods, true);
    assert.equal(composed.config.constants.WALK_SPEED, 4.5);
    assert.equal(composed.config.spawn.posZ, 5);
    assert.deepEqual(composed.config.keybindings.drop, ['KeyG']);
    assert.equal(composed.config.hudPrompts.drop, 'G to drop');
    assert.equal(composed.config.constants.CROUCH_SPEED, DEFAULT_CONTROLLER_CONSTANTS.CROUCH_SPEED);

    applyControllerConstants(composed.config.constants);
    assert.equal(CONTROLLER_CONSTANTS.WALK_SPEED, 4.5);
    resetControllerConstants();
    assert.equal(CONTROLLER_CONSTANTS.WALK_SPEED, DEFAULT_CONTROLLER_CONSTANTS.WALK_SPEED);

    unregister();
    clearRegisteredMods();
  });

  it('supports custom registered scene props and extendScene hooks', () => {
    const customType = 'test-mod-marker';
    let spawnedCount = 0;
    const unregisterProp = registerSceneProp<{ type: typeof customType; x: number }>(
      customType,
      (env, desc) => {
        spawnedCount++;
        env.colliders.push({
          minX: desc.x - 0.5,
          maxX: desc.x + 0.5,
          minY: 0,
          maxY: 1,
          minZ: -0.5,
          maxZ: 0.5,
        });
      },
    );

    const scene = new THREE.Scene();
    const mockRenderer = {
      capabilities: { getMaxAnisotropy: () => 4 },
    } as unknown as THREE.WebGLRenderer;
    const built = buildMovementTestScene(scene, mockRenderer, {
      includeArena: false,
      layout: [{ type: customType, x: 3 }],
      extendScene: (ctx) => {
        ctx.spawnProp({ type: customType, x: -3 });
      },
    });

    assert.equal(spawnedCount, 2);
    assert.equal(built.colliders.length, 2);
    assert.equal(DEFAULT_SCENE_LAYOUT.length, 9);

    built.dispose();
    unregisterProp();
    unregisterSceneProp(customType);
  });

  it('wires custom keybindings, spawn, and lifecycle hooks into StealthController', () => {
    const env = installMockDomEnv();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.08, 120);
    const composed = composeMods(
      [
        {
          id: 'hooks-mod',
          config: {
            spawn: { posX: 1, posZ: 2 },
            keybindings: { crouch: ['KeyX'] },
          },
        },
      ],
      undefined,
      false,
    );

    let beforeCount = 0;
    let afterCount = 0;
    let intercepted = false;
    let disposed = false;

    const controller = new StealthController(
      camera,
      env.canvasElement as unknown as HTMLElement,
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      camera,
      {
        config: composed.config,
        scene,
        hooks: {
          onBeforeUpdate: () => {
            beforeCount++;
          },
          onAfterUpdate: () => {
            afterCount++;
          },
          onInteract: (trigger) => {
            if (trigger === 'e') {
              intercepted = true;
              return true;
            }
            return false;
          },
          onDispose: () => {
            disposed = true;
          },
        },
      },
    );

    const ctx = controller.getModContext();
    assert.equal(ctx.state.posX, 1);
    assert.equal(ctx.state.posZ, 2);

    env.windowTarget.emit('keydown', { code: 'KeyX', repeat: false });
    assert.equal(ctx.state.wantCrouch, true);

    env.windowTarget.emit('keydown', { code: 'KeyE', repeat: false });
    assert.equal(intercepted, true);

    controller.update(1 / 60);
    assert.equal(beforeCount, 1);
    assert.equal(afterCount, 1);

    controller.dispose();
    assert.equal(disposed, true);
    env.restore();
  });

  it('orders mods by priority, skips disabled mods, and matches default AI/renderer config 1:1', () => {
    const resolvedAi = resolveEnemyAIConfig();
    assert.equal(DEFAULT_AI_CONFIG.patrolSpeed, resolvedAi.patrolSpeed);
    assert.equal(DEFAULT_AI_CONFIG.searchSpeed, resolvedAi.searchSpeed);
    assert.equal(DEFAULT_AI_CONFIG.chaseSpeed, resolvedAi.chaseSpeed);
    assert.equal(DEFAULT_AI_CONFIG.sightRangeStand, resolvedAi.sightRangeStand);
    assert.equal(DEFAULT_AI_CONFIG.sightRangeCrouch, resolvedAi.sightRangeCrouch);
    assert.equal(DEFAULT_AI_CONFIG.fovHalfAngleRad, resolvedAi.fovHalfAngleRad);
    assert.equal(DEFAULT_AI_CONFIG.stepClearance, resolvedAi.stepClearance);
    assert.equal(DEFAULT_AI_CONFIG.arenaMin, resolvedAi.arenaMin);
    assert.equal(DEFAULT_AI_CONFIG.arenaMax, resolvedAi.arenaMax);
    assert.equal(DEFAULT_AI_CONFIG.navAgentMargin, resolvedAi.navAgentMargin);
    assert.equal(DEFAULT_AI_CONFIG.doorOpenRange, resolvedAi.doorOpenRange);
    assert.deepEqual(DEFAULT_AI_CONFIG.waypoints, DEFAULT_WAYPOINTS);
    assert.equal(DEFAULT_RENDERER_CONFIG.maxPixelRatio, 1.5);
    assert.equal(DEFAULT_RENDERER_CONFIG.cameraNear, 0.08);
    assert.equal(DEFAULT_RENDERER_CONFIG.cameraFar, 120);

    const order: string[] = [];
    const composed = composeMods(
      [
        defineMod({
          id: 'late',
          priority: 10,
          config: { ai: { chaseSpeed: 3.1 }, renderer: { pickupGlowEnabled: false } },
          onAiUpdate: () => {
            order.push('late');
          },
        }),
        defineMod({
          id: 'disabled',
          priority: -10,
          enabled: false,
          config: { ai: { chaseSpeed: 9.9 } },
        }),
        createConstantsMod('early', { WALK_SPEED: 3.0 }, -5),
        createAiTunerMod('mid', { chaseSpeed: 2.5 }, 0),
        defineMod({
          id: 'first-hook',
          priority: 1,
          onAiUpdate: () => {
            order.push('first');
          },
        }),
      ],
      undefined,
      false,
    );

    assert.deepEqual(
      composed.mods.map((m) => m.id),
      ['early', 'mid', 'first-hook', 'late'],
    );
    assert.equal(composed.config.constants.WALK_SPEED, 3.0);
    assert.equal(composed.config.ai.chaseSpeed, 3.1);
    assert.equal(composed.config.renderer.pickupGlowEnabled, false);

    const ai = new SimpleEnemyAI([]);
    assert.equal(ai.getConfig().chaseSpeed, resolvedAi.chaseSpeed);
    assert.equal(ai.getWaypoints().length, DEFAULT_WAYPOINTS.length);
    ai.applyConfig({ chaseSpeed: 2.8, sightRangeStand: 14 });
    assert.equal(ai.getConfig().chaseSpeed, 2.8);
    assert.equal(ai.getConfig().sightRangeStand, 14);
    ai.forceState('chase');
    assert.equal(ai.getState(), 'chase');
    ai.forceState('patrol');
    assert.equal(ai.getState(), 'patrol');

    const fakeSnapshot = {
      enabled: true,
      ghostMode: false,
      state: 'patrol' as const,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      gazeYaw: 0,
      gazePitch: 0,
      eyeYawOffset: 0,
      eyePitch: 0,
      eyeBlink: 0,
      eyeFocus: 0,
      speed: 0,
      distanceToPlayer: 5,
      seesPlayer: false,
      canAttack: false,
    };
    composed.engineHooks?.onAiUpdate?.(fakeSnapshot, 1 / 60, {} as never);
    assert.deepEqual(order, ['first', 'late']);
  });

  it('supports typed mod event bus and registerSimpleBoxProp helper', () => {
    const bus = createModEventBus();
    const seen: string[] = [];
    const off = bus.on('ai:noise', (e) => {
      seen.push(`on:${e.x}:${e.heard}`);
    });
    bus.once('ai:noise', (e) => {
      seen.push(`once:${e.z}`);
    });
    assert.equal(bus.hasListeners('ai:noise'), true);
    bus.emit('ai:noise', { x: 1, z: 2, heard: true });
    bus.emit('ai:noise', { x: 3, z: 4, heard: false });
    assert.deepEqual(seen, ['on:1:true', 'once:2', 'on:3:false']);
    off();
    assert.equal(bus.hasListeners('ai:noise'), false);
    bus.on('mod:ready', () => seen.push('ready'));
    bus.clear();
    assert.equal(bus.hasListeners('mod:ready'), false);

    const propType = 'test-simple-box';
    const unregister = registerSimpleBoxProp(propType);
    const scene = new THREE.Scene();
    const mockRenderer = {
      capabilities: { getMaxAnisotropy: () => 4 },
    } as unknown as THREE.WebGLRenderer;
    const built = buildMovementTestScene(scene, mockRenderer, {
      includeArena: false,
      layout: [{ type: propType, cx: 2, cz: -1, sx: 1, sy: 2, sz: 1, color: 0x334155 }],
    });
    assert.equal(built.colliders.length, 1);
    assert.equal(built.colliders[0].minX, 1.5);
    assert.equal(built.colliders[0].maxY, 2);
    assert.equal(scene.children.length, 1);
    built.dispose();
    assert.equal(scene.children.length, 0);
    unregister();
  });

  it('supports AI traits (blind shut eyes, deaf, freezeWhenWatched, ambusher, enraged, intangible) and custom AI mods', () => {
    assert.ok(AI_TRAIT_META.length >= 20);
    assert.ok(Object.keys(AI_PRESETS).length >= 8);

    // Blind AI: eyes permanently closed (eyeBlink === 1), zero vision, cannot spot player right in front
    const blindAI = new SimpleEnemyAI([], {
      id: 'blind-test',
      traits: { blind: true, keenHearing: true },
    });
    blindAI.setSpawnPosition(0, 0, 0);
    const blindSnap = blindAI.update(1 / 60, {
      posX: 0,
      feetY: 0,
      posZ: 2.0,
      isCrouched: false,
      isHidden: false,
    });
    assert.equal(blindSnap.eyeBlink, 1);
    assert.equal(blindSnap.state, 'patrol');
    assert.equal(blindAI.getConfig().sightRangeStand, 0);
    assert.equal(blindAI.alertToNoise(0, 5, { radius: 10, loudness: 0.9 }), true);

    // Deaf AI: ignores loud noise right beside it
    const deafAI = new SimpleEnemyAI([], { traits: { deaf: true, noBlink: true } });
    assert.equal(deafAI.alertToNoise(0, 0, { radius: 25, loudness: 1.0 }), false);
    const deafSnap = deafAI.update(1 / 60, {
      posX: 50,
      feetY: 0,
      posZ: 50,
      isCrouched: false,
      isHidden: false,
    });
    assert.equal(deafSnap.eyeBlink, 0);

    // Weeping Watcher: freezes when player stares straight at it with LOS
    const watcher = new SimpleEnemyAI([], {
      traits: { freezeWhenWatched: true, intangible: true },
    });
    watcher.setSpawnPosition(0, 4, 0);
    assert.equal(watcher.isIntangible(), true);
    const startZ = watcher.getPosition().z;
    const frozenSnap = watcher.update(1 / 60, {
      posX: 0,
      feetY: 0,
      posZ: 0,
      isCrouched: false,
      isHidden: false,
      lookYaw: 0, // looking toward +Z (straight at watcher at z=4)
    });
    assert.equal(frozenSnap.frozen, true);
    assert.equal(watcher.getPosition().z, startZ);

    // Ambusher stays at home post during patrol
    const ambusher = new SimpleEnemyAI([], { traits: { ambusher: true } });
    ambusher.setSpawnPosition(3, 3, 0);
    for (let i = 0; i < 30; i++) {
      ambusher.update(1 / 60, { posX: -12, feetY: 0, posZ: -12, isCrouched: true, isHidden: false });
    }
    assert.ok(Math.hypot(ambusher.getPosition().x - 3, ambusher.getPosition().z - 3) < 0.05);

    // Enraged ramps enrageFactor during chase
    const enraged = new SimpleEnemyAI([], { traits: { enraged: true } });
    enraged.setSpawnPosition(0, 0, 0);
    enraged.forceState('chase');
    let snap = enraged.update(0.05, { posX: 0, feetY: 0, posZ: 6, isCrouched: false, isHidden: false });
    for (let i = 0; i < 20; i++) {
      snap = enraged.update(0.05, { posX: 0, feetY: 0, posZ: 6, isCrouched: false, isHidden: false });
    }
    assert.ok((snap.enrageFactor ?? 1) > 1.05);

    // AI mod factory & extraAIs composition + built-in packs
    const extraBp = defineEnemyAI({ id: 'extra-1', preset: 'bloodhound', spawn: { x: 2, z: 2 } });
    const mod = createEnemyAIMod(extraBp);
    const composed = composeMods([mod, buildModFromPack(BUILTIN_MOD_PACKS[0])], undefined, false);
    assert.equal(composed.extraAIs.length, 1);
    assert.equal(composed.extraAIs[0].id, 'extra-1');
    assert.equal(typeof composed.createEnemyAI, 'function');
    assert.equal(typeof composed.createEnemyMesh, 'function');

    // applyConfig() updates id, label, enabled, ghostMode, waypoints, traits, and nav bounds
    const liveAI = new SimpleEnemyAI([]);
    liveAI.applyConfig({
      id: 'hot-swapped',
      label: 'Hot Swapped',
      enabled: false,
      ghostMode: true,
      waypoints: [{ x: 1, z: 1 }, { x: 2, z: 2 }],
      traits: { blind: true, deaf: true },
      arenaMin: -10,
      arenaMax: 10,
      radius: 0.4,
    });
    assert.equal(liveAI.getId(), 'hot-swapped');
    assert.equal(liveAI.getLabel(), 'Hot Swapped');
    assert.equal(liveAI.isEnabled(), false);
    assert.equal(liveAI.getState(), 'disabled');
    assert.equal(liveAI.isGhostMode(), true);
    assert.equal(liveAI.getWaypoints().length, 2);
    assert.equal(liveAI.getTraits().blind, true);
    assert.equal(liveAI.getConfig().sightRangeStand, 0);
    assert.equal(liveAI.getConfig().hearingMultiplier, 0);
    assert.equal(liveAI.getConfig().arenaMin, -10);
    assert.equal(liveAI.getRadius(), 0.4);
    assert.equal(liveAI.alertToNoise(1, 1, { radius: 20, loudness: 1 }), false);

    // Interchangeable custom EnemyAIController (does NOT inherit SimpleEnemyAI)
    const customMod = defineMod({
      id: 'custom-brain',
      createEnemyAI: (): EnemyAIController => ({
        getId: () => 'custom-brain',
        getLabel: () => 'Custom Brain',
        getState: () => 'patrol',
        getPosition: () => ({ x: 0, y: 0, z: 0, yaw: 0 }),
        getRadius: () => 0.3,
        getHeight: () => 1.66,
        getConfig: () => liveAI.getConfig(),
        getTraits: () => ({}),
        isEnabled: () => true,
        isGhostMode: () => false,
        isIntangible: () => true,
        setEnabled: () => {},
        toggle: () => true,
        setGhostMode: () => {},
        toggleGhostMode: () => false,
        setFovCulled: () => {},
        alertToNoise: () => false,
        update: () => ({
          enabled: true,
          state: 'patrol',
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          gazeYaw: 0,
          eyeYawOffset: 0,
          eyePitch: 0,
          eyeBlink: 0,
          eyeFocus: 0,
          canAttack: false,
          ghostMode: false,
          distanceToPlayer: 99,
        }),
      }),
    });
    const customComposed = composeMods([customMod], undefined, false);
    const created = customComposed.createEnemyAI!([], {}, {
      doors: [],
      mesh: {} as never,
      config: customComposed.config,
    });
    assert.equal(created.getId(), 'custom-brain');
    assert.equal(created.isIntangible(), true);
  });

  it('applies blueprint traits once, prevents compounding on runtime trait updates, and validates JSON mod packs', () => {
    const fakeMesh = {
      root: new THREE.Group(),
      setPose: () => {},
      setFovRays: () => {},
      setVisible: () => {},
      setFovVisible: () => {},
      dispose: () => {},
    };

    // 1. Factory applies traits strictly once (not twice)
    const watcher = createEnemyAIFromBlueprint(
      [],
      [],
      fakeMesh,
      { id: 'w-1', preset: 'weepingWatcher' },
    );
    assert.ok(
      Math.abs(watcher.getConfig().patrolSpeed - 1.05 * 1.45) < 1e-6,
      `Expected single 1.45x speed, got ${watcher.getConfig().patrolSpeed}`,
    );

    const sentinel = createEnemyAIFromBlueprint(
      [],
      [],
      fakeMesh,
      { id: 's-1', preset: 'deafSentinel' },
    );
    assert.ok(
      Math.abs(sentinel.getConfig().sightRangeStand - 12.2 * 1.38) < 1e-6,
      `Expected single 1.38x sight, got ${sentinel.getConfig().sightRangeStand}`,
    );
    assert.ok(
      Math.abs(sentinel.getConfig().fovHalfAngleRad - 1.08 * 1.22) < 1e-6,
      `Expected single 1.22x fov, got ${sentinel.getConfig().fovHalfAngleRad}`,
    );

    // 2. Runtime setTraits / applyConfig never compound and clear cleanly
    const ai = new SimpleEnemyAI([]);
    ai.setTraits({ speedMultiplier: 2, blind: true, deaf: true });
    assert.ok(Math.abs(ai.getConfig().patrolSpeed - 1.05 * 2) < 1e-6);
    assert.equal(ai.getConfig().sightRangeStand, 0);
    assert.equal(ai.getConfig().hearingMultiplier, 0);

    // Calling setTraits again must NOT multiply speed to 4x
    ai.setTraits({ speedMultiplier: 2, blind: true, deaf: true });
    assert.ok(Math.abs(ai.getConfig().patrolSpeed - 1.05 * 2) < 1e-6);

    // Updating a single base field must NOT re-compound traits on other fields
    ai.applyConfig({ chaseSpeed: 3.0 });
    assert.ok(Math.abs(ai.getConfig().chaseSpeed - 3.0 * 2) < 1e-6);
    assert.ok(Math.abs(ai.getConfig().patrolSpeed - 1.05 * 2) < 1e-6);

    // Clearing traits restores clean base values (no sticky 0 sight/hearing)
    ai.setTraits({});
    assert.ok(Math.abs(ai.getConfig().patrolSpeed - 1.05) < 1e-6);
    assert.ok(Math.abs(ai.getConfig().chaseSpeed - 3.0) < 1e-6);
    assert.ok(Math.abs(ai.getConfig().sightRangeStand - 12.2) < 1e-6);
    assert.ok(Math.abs(ai.getConfig().hearingMultiplier - 1.0) < 1e-6);

    // 3. validateModPack accepts valid packs and rejects malformed data
    const valid = validateModPack({
      id: 'good-mod',
      name: 'Good Mod',
      description: 'Valid pack',
      category: 'Extra AI',
      config: { ai: { patrolSpeed: 1.5 }, constants: { WALK_SPEED: 2.5 } },
      extraAIs: [
        {
          id: 'hound-1',
          preset: 'bloodhound',
          traits: { enraged: true, scale: 1.1, bodyColor: 0x9e4b43 },
          spawn: { x: 2, z: 3 },
          waypoints: [{ x: 0, z: 0, pause: 1 }],
        },
      ],
    });
    assert.equal(valid.ok, true);

    assert.equal(validateModPack({ id: '   ', name: 'Bad' }).ok, false);
    assert.equal(validateModPack({ id: 'x', name: 'Bad', extraAIs: 'nope' }).ok, false);
    assert.equal(
      validateModPack({ id: 'x', name: 'Bad', replaceAI: { id: 'a', preset: 'doesNotExist' } }).ok,
      false,
    );
    assert.equal(
      validateModPack({ id: 'x', name: 'Bad', replaceAI: { id: 'a', traits: { blind: 'yes' } } }).ok,
      false,
    );
    assert.equal(
      validateModPack({ id: 'x', name: 'Bad', replaceAI: { id: 'a', traits: { scale: 0 } } }).ok,
      false,
    );
    assert.equal(
      validateModPack({ id: 'x', name: 'Bad', replaceAI: { id: 'a', spawn: { x: 1, z: NaN } } }).ok,
      false,
    );
    assert.equal(
      validateModPack({ id: 'x', name: 'Bad', config: { unknownSection: {} } }).ok,
      false,
    );
    assert.equal(
      validateModPack(JSON.parse('{"id":"x","name":"Bad","__proto__":{"polluted":true}}')).ok,
      false,
    );
  });
});
