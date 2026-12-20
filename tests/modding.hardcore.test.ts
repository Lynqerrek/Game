import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { resolveEnemyAIConfig, DEFAULT_WAYPOINTS } from '../src/engine/ai/config';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { StealthController } from '../src/engine/controller/StealthController';
import {
  applyControllerConstants,
  clearRegisteredMods,
  composeMods,
  CONTROLLER_CONSTANTS,
  createAiTunerMod,
  createConstantsMod,
  createModEventBus,
  DEFAULT_AI_CONFIG,
  DEFAULT_CONTROLLER_CONSTANTS,
  DEFAULT_RENDERER_CONFIG,
  DEFAULT_SCENE_LAYOUT,
  defineMod,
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
    built.dispose();
    unregister();
  });
});
