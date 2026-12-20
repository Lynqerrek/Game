import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import {
  BUILTIN_MAPS,
  clearCustomMaps,
  createModEventBus,
  createModScriptHost,
  createShaderPipeline,
  DEFAULT_MAIN_MENU_CONFIG,
  getMap,
  listMaps,
  MOD_API_REFERENCE,
  MOD_SCRIPT_TEMPLATES,
  type MainMenuConfig,
  type ModEngineBridge,
  registerMap,
  unregisterMap,
  validateModPack,
} from '../src/engine/modding';
import { SimpleEnemyAI } from '../src/engine/ai/SimpleEnemyAI';
import { buildMovementTestScene } from '../src/engine/scene/SceneBuilder';

const MOCK_RENDERER = {
  capabilities: { getMaxAnisotropy: () => 4 },
  getPixelRatio: () => 1,
} as unknown as THREE.WebGLRenderer;

interface FakeElement {
  tagName: string;
  className: string;
  textContent: string;
  innerHTML: string;
  type: string;
  value: string;
  placeholder: string;
  title: string;
  checked: boolean;
  disabled: boolean;
  min: string;
  max: string;
  step: string;
  dataset: Record<string, string>;
  style: Record<string, string> & { setProperty: (k: string, v: string) => void };
  children: FakeElement[];
  parent: FakeElement | null;
  listeners: Map<string, Set<(ev: Record<string, unknown>) => void>>;
  appendChild: (child: FakeElement) => FakeElement;
  append: (...children: FakeElement[]) => void;
  remove: () => void;
  focus: () => void;
  addEventListener: (type: string, cb: (ev: Record<string, unknown>) => void) => void;
  removeEventListener: (type: string, cb: (ev: Record<string, unknown>) => void) => void;
  dispatch: (type: string, ev?: Record<string, unknown>) => void;
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  closest: (sel: string) => FakeElement | null;
}

function makeFakeElement(tag: string): FakeElement {
  const styleObj = Object.assign({} as Record<string, string>, {
    setProperty(k: string, v: string) {
      styleObj[k] = v;
    },
  });
  const el: FakeElement = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    innerHTML: '',
    type: '',
    value: '',
    placeholder: '',
    title: '',
    checked: false,
    disabled: false,
    min: '',
    max: '',
    step: '',
    dataset: {},
    style: styleObj,
    children: [],
    parent: null,
    listeners: new Map(),
    appendChild(child) {
      child.parent = el;
      el.children.push(child);
      return child;
    },
    append(...children) {
      for (const c of children) el.appendChild(c);
    },
    remove() {
      if (!el.parent) return;
      const idx = el.parent.children.indexOf(el);
      if (idx >= 0) el.parent.children.splice(idx, 1);
      el.parent = null;
    },
    focus() {},
    addEventListener(type, cb) {
      let set = el.listeners.get(type);
      if (!set) {
        set = new Set();
        el.listeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener(type, cb) {
      el.listeners.get(type)?.delete(cb);
    },
    dispatch(type, ev = {}) {
      const set = el.listeners.get(type);
      if (!set) return;
      for (const cb of Array.from(set)) {
        cb({
          preventDefault: () => {},
          stopPropagation: () => {},
          target: el,
          clientX: 100,
          clientY: 100,
          ...ev,
        });
      }
    },
    getBoundingClientRect: () => ({ left: 16, top: 16, width: 250, height: 180 }),
    closest: () => null,
  };
  return el;
}

function installRichDomEnv() {
  const g = globalThis as Record<string, unknown>;
  const prevWin = g.window;
  const prevDoc = g.document;
  const prevRaf = g.requestAnimationFrame;
  const prevCancelRaf = g.cancelAnimationFrame;

  const winListeners = new Map<string, Set<(ev: Record<string, unknown>) => void>>();
  const rafQueue = new Map<number, (ts: number) => void>();
  let nextRaf = 1;

  const body = makeFakeElement('body');
  const head = makeFakeElement('head');

  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    localStorage: {
      data: new Map<string, string>(),
      getItem(k: string) {
        return this.data.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        this.data.set(k, v);
      },
      removeItem(k: string) {
        this.data.delete(k);
      },
    },
    addEventListener(type: string, cb: (ev: Record<string, unknown>) => void) {
      let s = winListeners.get(type);
      if (!s) {
        s = new Set();
        winListeners.set(type, s);
      }
      s.add(cb);
    },
    removeEventListener(type: string, cb: (ev: Record<string, unknown>) => void) {
      winListeners.get(type)?.delete(cb);
    },
    dispatch(type: string, ev: Record<string, unknown> = {}) {
      const s = winListeners.get(type);
      if (!s) return;
      for (const cb of Array.from(s)) cb({ target: body, repeat: false, ...ev });
    },
  };

  const doc = {
    body,
    head,
    pointerLockElement: null as unknown,
    exitPointerLock() {
      this.pointerLockElement = null;
    },
    createElement(tag: string) {
      if (tag === 'canvas') {
        return {
          width: 256,
          height: 256,
          getContext: () => ({
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            font: '',
            textAlign: 'left',
            textBaseline: 'alphabetic',
            fillRect: () => {},
            strokeRect: () => {},
            beginPath: () => {},
            moveTo: () => {},
            lineTo: () => {},
            stroke: () => {},
            fillText: () => {},
            setLineDash: () => {},
          }),
        };
      }
      return makeFakeElement(tag);
    },
  };

  g.window = win;
  g.document = doc;
  g.requestAnimationFrame = (cb: (ts: number) => void) => {
    const id = nextRaf++;
    rafQueue.set(id, cb);
    return id;
  };
  g.cancelAnimationFrame = (id: number) => {
    rafQueue.delete(id);
  };

  return {
    win,
    doc,
    body,
    head,
    pumpFrames(count: number, dtMs = 16.67) {
      for (let i = 0; i < count; i++) {
        const pending = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, cb] of pending) cb((i + 1) * dtMs);
      }
    },
    restore() {
      if (prevWin === undefined) delete g.window;
      else g.window = prevWin;
      if (prevDoc === undefined) delete g.document;
      else g.document = prevDoc;
      if (prevRaf === undefined) delete g.requestAnimationFrame;
      else g.requestAnimationFrame = prevRaf;
      if (prevCancelRaf === undefined) delete g.cancelAnimationFrame;
      else g.cancelAnimationFrame = prevCancelRaf;
    },
  };
}

function createMockBridge(scene: THREE.Scene, built: ReturnType<typeof buildMovementTestScene>) {
  const events = createModEventBus();
  let overlays: unknown[] = [];
  let menuOpen = false;
  let menuCfg: MainMenuConfig = {
    ...DEFAULT_MAIN_MENU_CONFIG,
    extraButtons: [...DEFAULT_MAIN_MENU_CONFIG.extraButtons],
  };
  let currentMapId = 'default-arena';
  const playCbs = new Set<() => void>();
  const btnCbs = new Map<string, Set<() => void>>();
  const spawned = new Map<string, SimpleEnemyAI>();
  const flags = {
    noclip: false,
    speedHack: 1,
    noFallStun: false,
    godMode: false,
    invisible: false,
    silent: false,
    fullbright: false,
    freezeAIs: false,
    aiEsp: false,
    showMinimap: false,
    showCoords: false,
  };
  const toasts: string[] = [];

  const bridge: ModEngineBridge = {
    getContext: () =>
      ({
        scene,
        camera: new THREE.PerspectiveCamera(),
        viewModelCamera: new THREE.PerspectiveCamera(),
        state: { velX: 0, velY: 0, velZ: 0, pitch: 0 },
        systems: {},
        refs: { colliders: built.colliders, doors: built.doors },
        config: {},
        events,
        services: new Map(),
        allAIs: Array.from(spawned.values()),
        extraAIs: Array.from(spawned.values()),
        getAllAiSnapshots: () => [],
      }) as never,
    getPlayerPose: () => ({ posX: 0, feetY: 0, posZ: 5, lookYaw: 0, lookPitch: 0, isCrouched: false }),
    getPlayerVelocity: () => ({ vx: 0, vy: 0, vz: 0 }),
    teleportPlayer: () => {},
    setCameraFov: () => {},
    shaders: createShaderPipeline(MOCK_RENDERER, 800, 600),
    setFlags: (patch) => Object.assign(flags, patch),
    getFlags: () => ({ ...flags }),
    setLighting: () => {},
    setPostFx: () => {},
    setFlashlight: () => {},
    toggleFlashlight: () => true,
    setConstants: () => {},
    setAiEnabled: () => {},
    setGhostMode: () => {},
    spawnAI: (spec) => {
      const id = spec.id || `ai-${spawned.size + 1}`;
      const ai = new SimpleEnemyAI(built.colliders, { id, doors: built.doors, traits: spec.traits });
      spawned.set(id, ai);
      return ai;
    },
    removeAI: (id) => spawned.delete(id),
    forceAllAiState: () => {},
    resetAllAIs: () => {},
    teleportPlayerToNearestAi: () => spawned.size > 0,
    bringAllAIsToPlayer: () => {},
    emitNoise: () => true,
    pingNoiseAtPlayer: () => true,
    getOverlays: () => overlays as never,
    setOverlays: (next) => {
      overlays = next;
    },
    notify: (msg) => {
      toasts.push(msg);
    },
    showMenu: () => {
      menuOpen = true;
    },
    hideMenu: () => {
      menuOpen = false;
    },
    isMenuOpen: () => menuOpen,
    getMenuConfig: () => menuCfg,
    setMenuConfig: (patch) => {
      menuCfg = { ...menuCfg, ...patch };
    },
    onMenuPlay: (cb) => {
      playCbs.add(cb);
      return () => playCbs.delete(cb);
    },
    onMenuButton: (id, cb) => {
      let s = btnCbs.get(id);
      if (!s) {
        s = new Set();
        btnCbs.set(id, s);
      }
      s.add(cb);
      return () => s?.delete(cb);
    },
    listMaps: () => listMaps(),
    getCurrentMapId: () => currentMapId,
    loadMap: (mapOrId) => {
      if (typeof mapOrId === 'string') currentMapId = mapOrId;
      else {
        registerMap(mapOrId);
        currentMapId = mapOrId.id;
      }
    },
    registerMap: (map) => {
      registerMap(map);
      return () => unregisterMap(map.id);
    },
    unregisterMap: (id) => unregisterMap(id),
  };

  return { bridge, spawned, toasts, playCbs, btnCbs, getOverlays: () => overlays, getMenuOpen: () => menuOpen };
}

describe('Hardcore Maps, Main Menu, Overlays, Validation & Mod SDK Glitch Suite', () => {
  it('builds and disposes every built-in map cleanly (including 10 rapid switch cycles and double-dispose)', () => {
    const env = installRichDomEnv();
    try {
      assert.ok(BUILTIN_MAPS.length >= 2);
      for (let cycle = 0; cycle < 10; cycle++) {
        const m = BUILTIN_MAPS[cycle % BUILTIN_MAPS.length];
        const scene = new THREE.Scene();
        const built = buildMovementTestScene(scene, MOCK_RENDERER, { map: m });
        for (const c of built.colliders) {
          assert.ok(Number.isFinite(c.minX) && Number.isFinite(c.maxX), `${m.id}: finite X collider`);
          assert.ok(Number.isFinite(c.minY) && Number.isFinite(c.maxY), `${m.id}: finite Y collider`);
          assert.ok(Number.isFinite(c.minZ) && Number.isFinite(c.maxZ), `${m.id}: finite Z collider`);
          assert.ok(c.minX <= c.maxX && c.minY <= c.maxY && c.minZ <= c.maxZ, `${m.id}: ordered bounds`);
        }
        built.dispose();
        built.dispose();
      }
    } finally {
      env.restore();
    }
  });

  it('protects built-in maps from unregister/clear and survives extreme custom map definitions', () => {
    const env = installRichDomEnv();
    try {
      clearCustomMaps();
      unregisterMap('default-arena');
      assert.ok(getMap('default-arena'), 'Built-in map must survive unregister');

      registerMap({
        id: 'empty-void',
        name: 'Empty Void',
        includeArena: false,
        includeDefaultProps: false,
        floorSize: 16,
        blocks: [],
        lights: [],
        props: [],
      });
      assert.ok(getMap('empty-void'));

      const weirdScene = new THREE.Scene();
      const built = buildMovementTestScene(weirdScene, MOCK_RENDERER, {
        map: {
          id: 'weird',
          name: 'Weird Map',
          includeArena: false,
          includeDefaultProps: false,
          floorSize: 20,
          ceilingHeight: 3.5,
          blocks: [
            { cx: 0, cz: 0, sx: 2, sy: 2, sz: 2, material: 'wall' },
            { cx: 3, cz: 3, sx: 1, sy: 1, sz: 1, invisible: true },
            { cx: -3, cz: 0, sx: 2, sy: 0.4, sz: 2, material: 'step', color: 0x334155 },
          ],
          lights: [{ x: 0, y: 3, z: 0, color: 0xffffff, intensity: 5, distance: 12 }],
        },
      });
      assert.ok(built.colliders.length >= 2);
      built.dispose();

      registerMap({ id: 'empty-void', name: 'Replaced Void', includeArena: false });
      assert.equal(getMap('empty-void')?.name, 'Replaced Void');
      clearCustomMaps();
      assert.equal(getMap('empty-void'), undefined);
      assert.ok(getMap('default-arena'));
      assert.ok(getMap('asylum-hallway'));
    } finally {
      env.restore();
    }
  });

  it('strictly validates mainMenu, extended overlays, and rejects prototype pollution & unsafe URLs', () => {
    const valid = validateModPack({
      id: 'full-ui-pack',
      name: 'Full UI Pack',
      config: {
        mapId: 'asylum-hallway',
        mainMenu: {
          enabled: true,
          title: 'Asylum',
          subtitle: 'Chapter 1',
          backgroundOpacity: 0.9,
          backgroundImageUrl: '/assets/aistudio/standing_490d95a3.png',
          extraButtons: [
            { id: 'b1', label: 'Fullbright', action: 'toggleFullbright', accent: '#d9b378' },
          ],
        },
        overlays: [
          {
            id: 'ov-1',
            type: 'badge',
            anchor: 'top-center',
            text: '{map} · {state}',
            fontFamily: 'fell',
            letterSpacing: 2,
            textAlign: 'center',
            zIndex: 42,
            backdropBlur: true,
            shadow: true,
            pulse: true,
            visibleWhen: 'inRange',
          },
          { id: 'ov-2', type: 'button', text: 'Menu', action: 'openMenu', visibleWhen: 'standing' },
          { id: 'ov-3', type: 'text', text: 'Ghost', visibleWhen: 'ghost' },
          { id: 'ov-4', type: 'text', text: 'Item', visibleWhen: 'holdingItem' },
          { id: 'ov-5', type: 'text', text: 'Off', visibleWhen: 'aiDisabled' },
        ],
      },
    });
    assert.equal(valid.ok, true, valid.ok ? '' : valid.error);

    // Rejections
    const badCases: unknown[] = [
      null,
      'string',
      [],
      { id: '', name: 'Bad' },
      JSON.parse('{"id":"ok","name":"Bad","__proto__":{"polluted":true}}'),
      { id: 'ok', name: 'BadCfg', config: JSON.parse('{"__proto__":{"polluted":true}}') },
      { id: 'ok', name: 'BadImg', config: { overlays: [{ id: 'a', type: 'image', imageUrl: 'javascript:alert(1)' }] } },
      { id: 'ok', name: 'BadBlur', config: { overlays: [{ id: 'a', type: 'badge', backdropBlur: 'yes' }] } },
      { id: 'ok', name: 'BadFont', config: { overlays: [{ id: 'a', type: 'badge', fontFamily: 'comic-sans' }] } },
      { id: 'ok', name: 'BadZ', config: { overlays: [{ id: 'a', type: 'badge', zIndex: Number.NaN }] } },
      { id: 'ok', name: 'BadVis', config: { overlays: [{ id: 'a', type: 'badge', visibleWhen: 'flying' }] } },
      {
        id: 'ok',
        name: 'TooManyOverlays',
        config: {
          overlays: Array.from({ length: 65 }, (_, i) => ({ id: `o${i}`, type: 'text', text: 'x' })),
        },
      },
      {
        id: 'ok',
        name: 'BadMenuImg',
        config: { mainMenu: { backgroundImageUrl: 'data:text/html,<script>alert(1)</script>' } },
      },
      {
        id: 'ok',
        name: 'BadBlueprintOpts',
        extraAIs: [{ id: 'e1', options: { mesh: {} } }],
      },
    ];
    for (let i = 0; i < badCases.length; i++) {
      const res = validateModPack(badCases[i]);
      assert.equal(res.ok, false, `badCases[${i}] should fail validation`);
    }
  });

  it('executes every MOD_SCRIPT_TEMPLATE against ModScriptHost and cleans up DOM/styles/AIs/listeners 100%', () => {
    const env = installRichDomEnv();
    const scene = new THREE.Scene();
    const built = buildMovementTestScene(scene, MOCK_RENDERER);
    const mock = createMockBridge(scene, built);
    const host = createModScriptHost();
    host.attachBridge(mock.bridge);

    try {
      assert.ok(MOD_API_REFERENCE.length >= 6);
      assert.ok(MOD_SCRIPT_TEMPLATES.length >= 5);

      for (const tpl of MOD_SCRIPT_TEMPLATES) {
        const run = host.runScript({
          id: `tpl-${tpl.id}`,
          name: tpl.name,
          description: '',
          enabled: true,
          code: tpl.code,
          updatedAt: Date.now(),
        });
        assert.equal(run.ok, true, `Template "${tpl.id}" failed: ${run.error ?? ''}`);
        env.pumpFrames(3);
        host.stopScript(`tpl-${tpl.id}`);
        assert.equal(env.body.children.length, 0, `Template "${tpl.id}" leaked DOM nodes`);
        assert.equal(env.head.children.length, 0, `Template "${tpl.id}" leaked <style> tags`);
        assert.equal(mock.spawned.size, 0, `Template "${tpl.id}" leaked spawned AIs`);
        assert.equal(mock.getOverlays().length, 0, `Template "${tpl.id}" leaked overlays`);
      }

      // Clean up custom map registered by custom-map template
      unregisterMap('pillared-crypt');
    } finally {
      host.dispose();
      host.dispose(); // Double-dispose safe
      built.dispose();
      env.restore();
    }
  });

  it('exercises api.ui controls, dialogs, themes, tick error isolation, LIFO cleanup, and syntax/runtime failures', async () => {
    const env = installRichDomEnv();
    const scene = new THREE.Scene();
    const built = buildMovementTestScene(scene, MOCK_RENDERER);
    const mock = createMockBridge(scene, built);
    const host = createModScriptHost();
    host.attachBridge(mock.bridge);

    try {
      const order: string[] = [];
      (globalThis as Record<string, unknown>).__TEST_ORDER__ = order;

      const script = {
        id: 'ui-stress',
        name: 'UI Stress',
        description: '',
        enabled: true,
        code: `
          api.ui.theme({ accent: '#38bdf8', radius: '4px' });
          const p = api.ui.panel({ title: 'T', subtitle: 'S', theme: 'neon', anchor: 'center', closable: true });
          const txt = p.text('hello', { mono: true, muted: true });
          txt.setText('updated');
          const st = p.stat('HP', 100);
          st.set(80);
          const bar = p.bar('Stamina', { value: 50, max: 100 });
          bar.set(75);
          const tgl = p.toggle('Flag', false, (v) => api.store.set('tgl', v));
          tgl.set(true);
          const sl = p.slider('FOV', { min: 40, max: 120, value: 75 });
          sl.set(95);
          const sel = p.select('Mode', ['a', { label: 'B', value: 'b' }], 'a');
          sel.set('b');
          const inp = p.input('Name', { value: 'x' });
          inp.set('y');
          const btn = p.button('Click', () => {}, { variant: 'danger', fullWidth: true });
          btn.setLabel('Go');
          btn.setDisabled(false);
          p.row((r) => { r.button('R1', () => {}); r.button('R2', () => {}); });
          p.divider();
          p.hide();
          p.show();
          p.toggleOpen();
          api.ui.toast('hi');

          const m = api.ui.modal({ title: 'Dialog', body: 'Body', buttons: [{ label: 'Close' }] });
          m.close();

          api.ai.spawn({ id: 's1', x: 1, z: 1 });
          api.ai.spawn({ id: 's1', x: 2, z: 2 }); // Duplicate ID replaces cleanly

          api.menu.onPlay(() => globalThis.__TEST_ORDER__.push('play'));
          api.menu.onButton('x', () => globalThis.__TEST_ORDER__.push('btn'));

          let ticks = 0;
          api.loop.onTick(() => {
            ticks++;
            if (ticks === 2) throw new Error('tick boom');
          });

          api.onCleanup(() => globalThis.__TEST_ORDER__.push('c1'));
          api.onCleanup(() => { globalThis.__TEST_ORDER__.push('c2'); throw new Error('cleanup boom'); });
          return () => globalThis.__TEST_ORDER__.push('ret');
        `,
        updatedAt: Date.now(),
      };

      const res = host.runScript(script);
      assert.equal(res.ok, true, res.error);
      assert.equal(mock.spawned.size, 1, 'Duplicate spawn id must replace instead of leaking');

      // Pump 3 frames: frame 2 throws inside tick handler, gets caught & unregistered
      env.pumpFrames(3);
      assert.ok(host.getLogs().some((l) => l.level === 'error' && l.message.includes('tick boom')));

      host.stopScript('ui-stress');
      host.stopScript('ui-stress'); // Double-stop safe
      assert.deepEqual(order, ['ret', 'c2', 'c1'], 'Cleanups must run return fn first, then LIFO');
      assert.equal(mock.spawned.size, 0);
      assert.equal(mock.playCbs.size, 0);
      assert.equal(env.body.children.length, 0);
      assert.equal(env.head.children.length, 0);

      // Syntax error & runtime throw must not crash host
      assert.equal(
        host.runScript({ id: 'syn', name: 'Syn', description: '', enabled: true, code: 'const = ;', updatedAt: 0 }).ok,
        false,
      );
      assert.equal(
        host.runScript({ id: 'run', name: 'Run', description: '', enabled: true, code: 'throw new Error("boom")', updatedAt: 0 }).ok,
        false,
      );
      delete (globalThis as Record<string, unknown>).__TEST_ORDER__;
    } finally {
      host.dispose();
      built.dispose();
      env.restore();
    }
  });
});
