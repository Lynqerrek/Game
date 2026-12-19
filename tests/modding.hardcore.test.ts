import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { IceScreamController } from '../src/engine/controller/IceScreamController';
import {
  applyControllerConstants,
  clearRegisteredMods,
  composeMods,
  CONTROLLER_CONSTANTS,
  DEFAULT_CONTROLLER_CONSTANTS,
  DEFAULT_SCENE_LAYOUT,
  registerMod,
  registerSceneProp,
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

  it('wires custom keybindings, spawn, and lifecycle hooks into IceScreamController', () => {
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

    const controller = new IceScreamController(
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
});
