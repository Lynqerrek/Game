import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { routeLookDelta } from '../src/engine/controller/actionRouter';
import { BedHandler } from '../src/engine/controller/bed';
import { CabinetHandler } from '../src/engine/controller/cabinet';
import { ChestHandler } from '../src/engine/controller/chest';
import { CONTROLLER_CONSTANTS, resetControllerConstants } from '../src/engine/controller/constants';
import { DoorHandler } from '../src/engine/controller/door';
import { LadderHandler } from '../src/engine/controller/ladder';
import { stepFreeLocomotion } from '../src/engine/controller/locomotion';
import { stepVerticalMotion } from '../src/engine/controller/locomotionVertical';
import { LockerHandler } from '../src/engine/controller/locker';
import {
  applyLookModifiersPatch,
  applyMovementModifiersPatch,
  createDefaultLookModifiers,
  createDefaultMovementModifiers,
} from '../src/engine/controller/modOverrides';
import { PickupHandler } from '../src/engine/controller/pickup';
import { createInitialMotionState } from '../src/engine/controller/state';
import { StunHandler } from '../src/engine/controller/stun';
import { VaultHandler } from '../src/engine/controller/vault';
import {
  createModScriptHost,
  DEFAULT_CHEATS_CONFIG,
  MOD_API_REFERENCE,
  MOD_SCRIPT_TEMPLATES,
  type ModEngineBridge,
} from '../src/engine/modding';

function makeSystems() {
  return {
    vault: new VaultHandler(),
    stun: new StunHandler(),
    locker: new LockerHandler(),
    cabinet: new CabinetHandler(),
    bed: new BedHandler(),
    chest: new ChestHandler(),
    ladder: new LadderHandler(),
    door: new DoorHandler(),
    pickup: new PickupHandler(),
  };
}

describe('Camera & Movement Modifiers', () => {
  it('applyMovementModifiersPatch clamps extremes and ignores NaN/Infinity', () => {
    const m = createDefaultMovementModifiers();
    applyMovementModifiersPatch(m, {
      gravityScale: Number.NaN,
      speedScale: 999,
      crouchSpeedScale: -10,
      accelScale: Number.POSITIVE_INFINITY,
      frictionScale: -1,
      jumpStrength: 500,
      maxAirJumps: 999,
      bobScale: 99,
      sprintMultiplier: 0.01,
    });
    assert.equal(m.gravityScale, 1);
    assert.equal(m.speedScale, 15);
    assert.equal(m.crouchSpeedScale, 0.05);
    assert.equal(m.accelScale, 1);
    assert.equal(m.frictionScale, 0);
    assert.equal(m.jumpStrength, 40);
    assert.equal(m.maxAirJumps, 20);
    assert.equal(m.bobScale, 5);
    assert.equal(m.sprintMultiplier, 0.25);
  });

  it('applyLookModifiersPatch clamps sensitivity, maxPitchRad, and turnRollScale', () => {
    const l = createDefaultLookModifiers();
    applyLookModifiersPatch(l, {
      sensitivityScale: Number.NaN,
      maxPitchRad: 10,
      turnRollScale: -5,
      invertX: true,
      invertY: true,
      lockLook: true,
    });
    assert.equal(l.sensitivityScale, 1);
    assert.ok(l.maxPitchRad !== null && l.maxPitchRad <= Math.PI * 0.495);
    assert.equal(l.turnRollScale, 0);
    assert.equal(l.invertX, true);
    assert.equal(l.invertY, true);
    assert.equal(l.lockLook, true);
  });

  it('routeLookDelta respects lockLook, invertX, invertY, and sensitivityScale', () => {
    const sys = makeSystems();
    const s = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const l = createDefaultLookModifiers();

    l.lockLook = true;
    routeLookDelta(100, 50, s, sys, l);
    assert.equal(s.yaw, 0);
    assert.equal(s.pitch, 0);

    l.lockLook = false;
    l.invertX = true;
    l.invertY = true;
    l.sensitivityScale = 2;
    routeLookDelta(10, 5, s, sys, l);
    assert.ok(s.yaw > 0, 'invertX should flip yaw direction');
    assert.ok(s.pitch > 0, 'invertY should flip pitch direction');
    assert.ok(Math.abs(s.yaw - 10 * 2 * CONTROLLER_CONSTANTS.MOUSE_SENS) < 1e-6);
  });

  it('stepVerticalMotion supports upward jump velocity, moon gravity, and reverse gravity', () => {
    const s = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const stun = new StunHandler();
    s.velY = 6.8;
    s.isGrounded = false;
    stepVerticalMotion(0.05, s, [], stun, 1);
    assert.ok(s.feetY > 0.25, 'jump should lift feetY upward');
    assert.equal(s.isGrounded, false);

    // Moon gravity falls slower than normal gravity
    const sNorm = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const sMoon = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    sNorm.velY = 6;
    sMoon.velY = 6;
    stepVerticalMotion(0.1, sNorm, [], stun, 1);
    stepVerticalMotion(0.1, sMoon, [], stun, 0.3);
    assert.ok(sMoon.velY > sNorm.velY, 'lower gravityScale keeps upward velocity higher');

    // Reverse gravity lifts off from grounded state
    const sRev = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    stepVerticalMotion(0.1, sRev, [], stun, -0.5);
    assert.ok(sRev.feetY > 0 && sRev.velY > 0, 'negative gravity should lift player upward');
  });

  it('stepFreeLocomotion supports sprint, frozen, ice friction, forceCrouch, and invertMove', () => {
    resetControllerConstants();
    const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 100);
    const sys = makeSystems();

    // Sprint increases velocity over walk
    const sWalk = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const sSprint = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const mSprint = createDefaultMovementModifiers();
    mSprint.sprintEnabled = true;
    mSprint.sprintMultiplier = 2.0;
    const keys = new Set(['KeyW', 'ShiftLeft']);
    for (let i = 0; i < 15; i++) {
      stepFreeLocomotion(0.02, sWalk, cam, keys, [], [], [], sys.door, sys.stun);
      stepFreeLocomotion(0.02, sSprint, cam, keys, [], [], [], sys.door, sys.stun, undefined, undefined, mSprint);
    }
    assert.ok(Math.abs(sSprint.velZ) > Math.abs(sWalk.velZ) * 1.5);

    // Frozen halts motion and zeros velocity
    const mFrozen = createDefaultMovementModifiers();
    mFrozen.frozen = true;
    const frozenX = sSprint.posX;
    const frozenZ = sSprint.posZ;
    stepFreeLocomotion(0.05, sSprint, cam, keys, [], [], [], sys.door, sys.stun, undefined, undefined, mFrozen);
    assert.equal(sSprint.posX, frozenX);
    assert.equal(sSprint.posZ, frozenZ);
    assert.equal(sSprint.velZ, 0);

    // Ice friction preserves momentum when keys released
    const sIce = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const mIce = createDefaultMovementModifiers();
    mIce.frictionScale = 0.05;
    sIce.velZ = -2.0;
    stepFreeLocomotion(0.05, sIce, cam, new Set(), [], [], [], sys.door, sys.stun, undefined, undefined, mIce);
    assert.ok(sIce.velZ < -1.5, 'low friction should keep player gliding');

    // invertMoveZ reverses forward key direction
    const sInv = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const mInv = createDefaultMovementModifiers();
    mInv.invertMoveZ = true;
    stepFreeLocomotion(0.05, sInv, cam, new Set(['KeyW']), [], [], [], sys.door, sys.stun, undefined, undefined, mInv);
    assert.ok(sInv.velZ > 0, 'invertMoveZ should move opposite to forward');

    // forceCrouch forces crouch even without crouch key
    const sCrouch = createInitialMotionState({ posX: 0, feetY: 0, posZ: 0, yaw: 0 });
    const mCrouch = createDefaultMovementModifiers();
    mCrouch.forceCrouch = true;
    const crouched = stepFreeLocomotion(0.05, sCrouch, cam, new Set(), [], [], [], sys.door, sys.stun, undefined, undefined, mCrouch);
    assert.equal(crouched, true);
  });

  it('Mod SDK exposes api.camera & movement APIs, auto-resets on stop, and ships template & docs', () => {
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
      let camResets = 0;
      let moveResets = 0;
      let lastCamPatch: Record<string, unknown> = {};
      let lastMovePatch: Record<string, unknown> = {};
      const host = createModScriptHost();
      const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 100);
      const bridge: ModEngineBridge = {
        getContext: () => ({ camera: cam, viewModelCamera: cam } as never),
        getPlayerPose: () => ({ posX: 0, feetY: 0, posZ: 0, lookYaw: 0, lookPitch: 0, isCrouched: false }),
        getPlayerVelocity: () => ({ vx: 0, vy: 0, vz: 0 }),
        teleportPlayer: () => {},
        setCameraFov: () => {},
        setCameraMod: (p) => { lastCamPatch = { ...lastCamPatch, ...p }; },
        resetCamera: () => { camResets++; },
        setMovementModifiers: (p) => { lastMovePatch = { ...lastMovePatch, ...p }; },
        resetMovementModifiers: () => { moveResets++; },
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

      const res = host.runScript({
        id: 'cam-move-test',
        name: 'CamMove',
        description: '',
        enabled: true,
        updatedAt: 0,
        code: `
          api.camera.setMode('third-person');
          api.camera.setRoll(0.2);
          api.camera.setOffset(0.5, 0.3, 0);
          api.player.setJump(true, 8, true, 2);
          api.player.setSprint(true, 1.9);
          api.player.setGravityScale(0.4);
        `,
      });
      assert.equal(res.ok, true);
      assert.equal(lastCamPatch.mode, 'third-person');
      assert.equal(lastCamPatch.roll, 0.2);
      assert.equal(lastMovePatch.jumpEnabled, true);
      assert.equal(lastMovePatch.gravityScale, 0.4);
      assert.equal(lastMovePatch.sprintMultiplier, 1.9);

      host.stopScript('cam-move-test');
      assert.equal(camResets, 1, 'camera overrides auto-reset on stop');
      assert.equal(moveResets, 1, 'movement overrides auto-reset on stop');
      host.dispose();

      assert.ok(MOD_API_REFERENCE.some((g) => g.group === 'api.camera'));
      assert.ok(MOD_SCRIPT_TEMPLATES.some((t) => t.id === 'camera-movement-rig'));
    } finally {
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
      if (!hasGlobalWindow) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
