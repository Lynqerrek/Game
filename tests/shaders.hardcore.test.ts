import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import {
  createModScriptHost,
  createShaderPipeline,
  DEFAULT_CHEATS_CONFIG,
  MOD_API_REFERENCE,
  MOD_SCRIPT_TEMPLATES,
  type ModEngineBridge,
  normalizeUniformValue,
  SHADER_PRESETS,
} from '../src/engine/modding';

function makeMockRenderer(): THREE.WebGLRenderer {
  return {
    getPixelRatio: () => 1,
    setRenderTarget: () => {},
    clear: () => {},
    render: () => {},
    autoClear: true,
  } as unknown as THREE.WebGLRenderer;
}

describe('Shader Modding System (api.shaders & ShaderPipeline)', () => {
  it('ships 16 valid GLSL presets with uniform definitions', () => {
    const ids = Object.keys(SHADER_PRESETS);
    assert.ok(ids.length >= 16, `expected >= 16 presets, got ${ids.length}`);
    for (const id of ids) {
      const p = SHADER_PRESETS[id];
      assert.ok(p.name.length > 0, `${id} has name`);
      assert.ok(p.fragmentShader.includes('gl_FragColor'), `${id} writes gl_FragColor`);
      assert.ok(p.fragmentShader.includes('tDiffuse'), `${id} samples tDiffuse`);
    }
  });

  it('normalizeUniformValue handles numbers, booleans, NaN/Infinity, tuples, and Three types', () => {
    assert.equal(normalizeUniformValue(2.5), 2.5);
    assert.equal(normalizeUniformValue(Number.NaN), 0);
    assert.equal(normalizeUniformValue(Number.POSITIVE_INFINITY), 0);
    assert.equal(normalizeUniformValue(true), 1);
    assert.equal(normalizeUniformValue(false), 0);

    const v2 = normalizeUniformValue([1, Number.NaN]);
    assert.ok(v2 instanceof THREE.Vector2);
    assert.equal(v2.x, 1);
    assert.equal(v2.y, 0);

    const v3 = normalizeUniformValue([0.2, 0.4, 0.6]);
    assert.ok(v3 instanceof THREE.Vector3);
    assert.equal(v3.z, 0.6);

    const v4 = normalizeUniformValue([1, 2, 3, 4]);
    assert.ok(v4 instanceof THREE.Vector4);
    assert.equal(v4.w, 4);

    const col = new THREE.Color(0xff0000);
    assert.equal(normalizeUniformValue(col), col);
  });

  it('ShaderPipeline stays zero-overhead when idle, sorts passes, updates uniforms, and ticks materials', () => {
    const pipeline = createShaderPipeline(makeMockRenderer(), 800, 600);
    assert.equal(pipeline.hasActivePasses(), false);
    assert.equal(pipeline.beginSceneRender(), false, 'idle pipeline must skip render target bind');

    const p2 = pipeline.addPass({
      id: 'second',
      order: 20,
      strength: 0.7,
      uniforms: { uGain: 1.5, uColor: [0.1, 0.2, 0.3] },
      fragmentShader: SHADER_PRESETS.invert.fragmentShader,
    });
    const p1 = pipeline.addPass({
      id: 'first',
      order: 5,
      fragmentShader: SHADER_PRESETS.noir.fragmentShader,
    });
    assert.equal(pipeline.hasActivePasses(), true);
    assert.deepEqual(pipeline.getPasses().map((p) => p.id), ['first', 'second']);

    p2.setOrder(1);
    assert.deepEqual(pipeline.getPasses().map((p) => p.id), ['second', 'first']);

    p2.setUniform('uGain', 3.0);
    p2.setUniforms({ uColor: [1, 0, 0] });
    p2.setStrength(0.4);
    p2.setEnabled(false);
    assert.equal(pipeline.getPasses().find((p) => p.id === 'second')?.enabled, false);
    assert.equal(pipeline.getPasses().find((p) => p.id === 'second')?.strength, 0.4);

    p1.remove();
    assert.equal(pipeline.hasActivePasses(), false);

    // Tracked material uniform updates
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDelta: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: 'void main() { gl_Position = vec4(0.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    });
    const untrack = pipeline.trackMaterial(mat);
    pipeline.tickMaterials(0.05);
    assert.ok(mat.uniforms.uTime.value > 0.04);
    assert.equal(mat.uniforms.uResolution.value.x, 800);
    assert.equal(mat.uniforms.uResolution.value.y, 600);
    untrack();
    const tAfter = mat.uniforms.uTime.value;
    pipeline.tickMaterials(0.05);
    assert.equal(mat.uniforms.uTime.value, tAfter);

    pipeline.clearPasses();
    assert.equal(pipeline.getPasses().length, 0);
    pipeline.dispose();
    mat.dispose();
  });

  it('SDK api.shaders manages presets, mesh swaps, patchMaterial, and auto-cleans on stop', () => {
    const hasGlobalWindow = typeof (globalThis as { window?: unknown }).window !== 'undefined';
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    if (!hasGlobalWindow) {
      (globalThis as { window?: unknown }).window = {
        addEventListener: () => {},
        removeEventListener: () => {},
        localStorage: { getItem: () => null, setItem: () => {} },
      };
    }
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    try {
      const pipeline = createShaderPipeline(makeMockRenderer(), 640, 480);
      const scene = new THREE.Scene();
      const origMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const meshA = new THREE.Mesh(new THREE.BoxGeometry(), origMat);
      meshA.name = 'target';
      const meshB = new THREE.Mesh(new THREE.BoxGeometry(), origMat);
      meshB.name = 'skip';
      scene.add(meshA, meshB);

      const host = createModScriptHost();
      const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 100);
      const bridge: ModEngineBridge = {
        getContext: () => ({ scene, camera: cam, viewModelCamera: cam } as never),
        getPlayerPose: () => ({ posX: 0, feetY: 0, posZ: 0, lookYaw: 0, lookPitch: 0, isCrouched: false }),
        getPlayerVelocity: () => ({ vx: 0, vy: 0, vz: 0 }),
        teleportPlayer: () => {},
        setCameraFov: () => {},
        shaders: pipeline,
        setFlags: () => {},
        getFlags: () => ({ ...DEFAULT_CHEATS_CONFIG }),
        setLighting: () => {},
        setPostFx: () => {},
        setFlashlight: () => {},
        toggleFlashlight: () => false,
        setConstants: () => {},
        setAiEnabled: () => {},
        setGhostMode: () => {},
        spawnAI: () => { throw new Error('unused'); },
        removeAI: () => false,
        forceAllAiState: () => {},
        resetAllAIs: () => {},
        teleportPlayerToNearestAi: () => false,
        bringAllAIsToPlayer: () => {},
        emitNoise: () => false,
        pingNoiseAtPlayer: () => false,
        getOverlays: () => [],
        setOverlays: () => {},
        notify: () => {},
        showMenu: () => {},
        hideMenu: () => {},
        isMenuOpen: () => false,
        getMenuConfig: () => ({} as never),
        setMenuConfig: () => {},
        onMenuPlay: () => () => {},
        onMenuButton: () => () => {},
        listMaps: () => [],
        getCurrentMapId: () => 'default-arena',
        loadMap: () => {},
        registerMap: () => () => {},
        unregisterMap: () => {},
      };
      host.attachBridge(bridge);

      const origCompile = origMat.onBeforeCompile;
      const res = host.runScript({
        id: 'shader-test',
        name: 'ShaderTest',
        description: '',
        enabled: true,
        updatedAt: 0,
        code: `
          api.shaders.addPreset('psx', { order: 1, strength: 0.8 });
          api.shaders.addPass({
            id: 'custom-tint',
            order: 2,
            uniforms: { uTint: [1, 0.5, 0.5] },
            fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
          });
          api.shaders.applyToAllMeshes({
            fragmentShader: 'void main() { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }',
          }, (m) => m.name === 'target');
          const firstMat = api.ctx.scene.children[1].material;
          api.shaders.patchMaterial(firstMat, {
            fragmentMain: 'gl_FragColor.r *= 1.2;',
          });
        `,
      });
      assert.equal(res.ok, true);
      assert.equal(pipeline.getPasses().length, 2);
      assert.notEqual(meshA.material, origMat, 'filtered meshA should be overridden');
      assert.equal(meshB.material, origMat, 'unmatched meshB should keep original material');
      assert.notEqual(origMat.onBeforeCompile, origCompile, 'patchMaterial wraps onBeforeCompile');

      // Stopping script cleans up passes & restores materials + patches automatically
      host.stopScript('shader-test');
      assert.equal(pipeline.getPasses().length, 0);
      assert.equal(meshA.material, origMat, 'meshA material restored on stop');
      assert.equal(origMat.onBeforeCompile, origCompile, 'onBeforeCompile restored on stop');

      host.dispose();
      pipeline.dispose();
      origMat.dispose();
      meshA.geometry.dispose();
      meshB.geometry.dispose();

      assert.ok(MOD_API_REFERENCE.some((g) => g.group === 'api.shaders'));
      assert.ok(MOD_SCRIPT_TEMPLATES.some((t) => t.id === 'shader-lab'));
    } finally {
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      if (!hasGlobalWindow) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
