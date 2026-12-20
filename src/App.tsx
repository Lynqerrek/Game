import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MainMenuOverlay } from './components/hud/MainMenuOverlay';
import { ModLoaderPanel } from './components/hud/ModLoaderPanel';
import { ModOverlays } from './components/hud/ModOverlays';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import {
  applyControllerConstants,
  buildModFromPack,
  BUILTIN_MOD_PACKS,
  type CheatsConfig,
  createModScriptHost,
  type CustomOverlayAction,
  type CustomOverlayElement,
  DEFAULT_CHEATS_CONFIG,
  DEFAULT_HUD_PROMPTS,
  DEFAULT_MAIN_MENU_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_POST_FX_CONFIG,
  getMap,
  type HudPromptConfig,
  listMaps,
  loadEnabledModIds,
  loadSavedCustomMods,
  loadUserScripts,
  type MainMenuConfig,
  type MapDefinition,
  type ModLogEntry,
  type ModPackDescriptor,
  type ModScriptHost,
  type PostFxConfig,
  registerMap,
  saveCustomMods,
  saveEnabledModIds,
  saveUserScripts,
  unregisterMap,
  type UserModScript,
} from './engine/modding';
import type { EnemyAIState } from './engine/ai/types';
import {
  AiHudState,
  createWorldEngine,
  type ModTelemetrySnapshot,
  WorldEngineHandle,
} from './engine/renderer/WorldRenderer';
import { ControllerState } from './engine/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngineHandle | null>(null);
  const [hudPrompts, setHudPrompts] = useState<HudPromptConfig>(DEFAULT_HUD_PROMPTS);
  const [activePostFx, setActivePostFx] = useState<PostFxConfig>(DEFAULT_POST_FX_CONFIG);
  const [activeCheats, setActiveCheats] = useState<CheatsConfig>(DEFAULT_CHEATS_CONFIG);
  const [activeOverlays, setActiveOverlays] = useState<CustomOverlayElement[]>([]);
  const activeOverlaysRef = useRef<CustomOverlayElement[]>([]);
  activeOverlaysRef.current = activeOverlays;
  const [telemetry, setTelemetry] = useState<ModTelemetrySnapshot | null>(null);
  const [modLoaderOpen, setModLoaderOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const [menuConfig, setMenuConfig] = useState<MainMenuConfig>(DEFAULT_MAIN_MENU_CONFIG);
  const menuConfigRef = useRef<MainMenuConfig>(menuConfig);
  menuConfigRef.current = menuConfig;
  const menuPlayListenersRef = useRef<Set<() => void>>(new Set());
  const menuButtonListenersRef = useRef<Map<string, Set<() => void>>>(new Map());
  const [activeMapId, setActiveMapId] = useState<string>('default-arena');
  const activeMapIdRef = useRef<string>(activeMapId);
  activeMapIdRef.current = activeMapId;
  const activeMapDefRef = useRef<MapDefinition | null>(null);
  const [mapsVersion, setMapsVersion] = useState(0);
  const [customPacks, setCustomPacks] = useState<ModPackDescriptor[]>(() => loadSavedCustomMods());
  const [enabledModIds, setEnabledModIds] = useState<string[]>(() => loadEnabledModIds());
  const [engineEpoch, setEngineEpoch] = useState(0);
  const [userScripts, setUserScripts] = useState<UserModScript[]>(() => loadUserScripts());
  const userScriptsRef = useRef<UserModScript[]>(userScripts);
  userScriptsRef.current = userScripts;
  const [runningScriptIds, setRunningScriptIds] = useState<string[]>([]);
  const [scriptErrors, setScriptErrors] = useState<Record<string, string>>({});
  const [scriptLogs, setScriptLogs] = useState<ModLogEntry[]>([]);
  const [modToast, setModToast] = useState<string | null>(null);
  const modToastTimerRef = useRef<number | null>(null);
  const scriptHostRef = useRef<ModScriptHost | null>(null);
  const [aiState, setAiState] = useState<AiHudState>({
    enabled: true,
    state: 'patrol',
    canAttack: false,
    ghostMode: false,
    caught: false,
    caughtPhase: 'none',
    caughtVariant: 'sideswing',
  });
  const [state, setState] = useState<ControllerState>({
    isCrouched: false,
    isFalling: false,
    isHardLanding: false,
    isCrouchBlocked: false,
    isPointerLocked: false,
    canVault: false,
    isVaulting: false,
    canClimb: false,
    isClimbing: false,
    canHide: false,
    isHiding: false,
    isBedHiding: false,
    isChestHiding: false,
    isLockerAnimating: false,
    isCabinetAnimating: false,
    isBedAnimating: false,
    isChestAnimating: false,
    canPickup: false,
    hasHeldItem: false,
    canDoorOpen: false,
    canDoorClose: false,
    isDoorAnimating: false,
    isSquinting: false,
  });

  const activeMods = useMemo(() => {
    const enabledSet = new Set(enabledModIds);
    const allPacks = [...BUILTIN_MOD_PACKS, ...customPacks];
    return allPacks
      .filter((pack) => enabledSet.has(pack.id))
      .map((pack, idx) => buildModFromPack(pack, idx));
  }, [customPacks, enabledModIds]);

  const activeModsRef = useRef(activeMods);
  activeModsRef.current = activeMods;

  const showModToast = useCallback((message: string, durationMs = 2400) => {
    setModToast(message);
    if (modToastTimerRef.current !== null) {
      window.clearTimeout(modToastTimerRef.current);
    }
    modToastTimerRef.current = window.setTimeout(() => {
      setModToast(null);
      modToastTimerRef.current = null;
    }, Math.max(400, durationMs));
  }, []);

  useEffect(() => {
    const host = createModScriptHost();
    scriptHostRef.current = host;
    const unsubLogs = host.onLogChange((next) => setScriptLogs([...next]));
    return () => {
      unsubLogs();
      host.dispose();
      scriptHostRef.current = null;
      if (modToastTimerRef.current !== null) {
        window.clearTimeout(modToastTimerRef.current);
      }
    };
  }, []);

  const syncScriptHostUi = useCallback(() => {
    const host = scriptHostRef.current;
    if (!host) return;
    setRunningScriptIds(host.getRunningIds());
    setScriptErrors(host.getErrors());
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const overrideMap = activeMapDefRef.current;
    const engine = createWorldEngine(container, setState, {
      mods: activeModsRef.current,
      map: overrideMap ?? undefined,
      mapId: overrideMap ? undefined : activeMapIdRef.current !== 'default-arena' ? activeMapIdRef.current : undefined,
      onAiChange: setAiState,
      onTelemetry: setTelemetry,
    });
    engineRef.current = engine;
    if (engine.mapId !== activeMapIdRef.current) {
      activeMapIdRef.current = engine.mapId;
      setActiveMapId(engine.mapId);
    }
    setHudPrompts(engine.config.hudPrompts);
    setActivePostFx(engine.config.postFx);
    setActiveCheats(engine.config.cheats);
    setActiveOverlays([...engine.config.overlays]);
    engine.setOverlayPreviewActive(engine.config.overlays.length > 0);
    setMenuConfig(engine.config.mainMenu);
    menuConfigRef.current = engine.config.mainMenu;
    if (engine.config.mainMenu.enabled) {
      setMenuOpen(true);
      menuOpenRef.current = true;
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      setMenuOpen(false);
      menuOpenRef.current = false;
    }

    const host = scriptHostRef.current;
    if (host) {
      host.attachBridge({
        getContext: () => Object.assign(engine.getContext(), { controller: engine.controller }),
        getPlayerPose: () => {
          const p = engine.controller.getPlayerPose();
          const st = engine.controller.getModContext().state;
          return {
            posX: p.posX,
            feetY: p.feetY,
            posZ: p.posZ,
            lookYaw: p.lookYaw,
            lookPitch: st.pitch,
            isCrouched: p.isCrouched,
          };
        },
        getPlayerVelocity: () => {
          const st = engine.controller.getModContext().state;
          return { vx: st.velX, vy: st.velY, vz: st.velZ };
        },
        teleportPlayer: (x, y, z, yaw) => engine.teleportPlayer(x, y, z, yaw),
        setCameraFov: (fov) => engine.setCameraFov(fov),
        getCameraState: () => engine.getCameraState(),
        setCameraMod: (patch) => engine.setCameraMod(patch),
        setCameraPosition: (x, y, z) => engine.setCameraPosition(x, y, z),
        lookCameraAt: (x, y, z) => engine.lookCameraAt(x, y, z),
        triggerCameraShake: (intensity, dur, freq) => engine.triggerCameraShake(intensity, dur, freq),
        resetCamera: () => engine.resetCamera(),
        setMovementModifiers: (patch) => engine.setMovementModifiers(patch),
        resetMovementModifiers: () => engine.resetMovementModifiers(),
        shaders: engine.shaders,
        setFlags: (patch) => {
          engine.setCheats(patch);
          setActiveCheats((prev) => ({ ...prev, ...patch }));
        },
        getFlags: () => engine.getCheats(),
        setLighting: (patch) => engine.applyLighting(patch),
        setPostFx: (patch) => setActivePostFx((prev) => ({ ...prev, ...patch })),
        setFlashlight: (patch) => engine.setFlashlight(patch),
        toggleFlashlight: () => engine.toggleFlashlight(),
        setConstants: (patch) => applyControllerConstants(patch),
        setAiEnabled: (enabled) => engine.setAiEnabled(enabled),
        setGhostMode: (ghost) => engine.setGhostMode(ghost),
        spawnAI: (spec) => engine.spawnAI(spec),
        removeAI: (id) => engine.removeAI(id),
        forceAllAiState: (s) => engine.forceAllAiState(s),
        resetAllAIs: () => engine.resetAllAIs(),
        teleportPlayerToNearestAi: () => engine.teleportPlayerToNearestAi(),
        bringAllAIsToPlayer: () => engine.bringAllAIsToPlayer(),
        emitNoise: (x, z, opts) => engine.emitNoise(x, z, opts),
        pingNoiseAtPlayer: (loudness, radius) => engine.pingNoiseAtPlayer(loudness, radius),
        getOverlays: () => activeOverlaysRef.current,
        setOverlays: (elements) => {
          activeOverlaysRef.current = elements;
          setActiveOverlays(elements);
          engine.setOverlayPreviewActive(elements.length > 0);
        },
        notify: (msg, ms) => showModToast(msg, ms),
        showMenu: () => {
          if (document.pointerLockElement) document.exitPointerLock();
          menuOpenRef.current = true;
          setMenuOpen(true);
        },
        hideMenu: () => {
          menuOpenRef.current = false;
          setMenuOpen(false);
        },
        isMenuOpen: () => menuOpenRef.current,
        getMenuConfig: () => menuConfigRef.current,
        setMenuConfig: (patch) => {
          setMenuConfig((prev) => {
            const next = { ...prev, ...patch };
            menuConfigRef.current = next;
            return next;
          });
        },
        onMenuPlay: (cb) => {
          menuPlayListenersRef.current.add(cb);
          return () => {
            menuPlayListenersRef.current.delete(cb);
          };
        },
        onMenuButton: (id, cb) => {
          let set = menuButtonListenersRef.current.get(id);
          if (!set) {
            set = new Set();
            menuButtonListenersRef.current.set(id, set);
          }
          set.add(cb);
          return () => {
            set?.delete(cb);
          };
        },
        listMaps: () => listMaps(),
        getCurrentMapId: () => engine.mapId,
        loadMap: (mapOrId) => {
          if (typeof mapOrId === 'string') {
            if (!getMap(mapOrId)) {
              showModToast(`Map not found: ${mapOrId}`);
              return;
            }
            if (activeMapIdRef.current === mapOrId && activeMapDefRef.current === null) return;
            activeMapDefRef.current = null;
            activeMapIdRef.current = mapOrId;
            setActiveMapId(mapOrId);
          } else {
            registerMap(mapOrId);
            setMapsVersion((v) => v + 1);
            activeMapDefRef.current = mapOrId;
            activeMapIdRef.current = mapOrId.id;
            setActiveMapId(mapOrId.id);
          }
          setEngineEpoch((e) => e + 1);
        },
        registerMap: (map) => {
          registerMap(map);
          setMapsVersion((v) => v + 1);
          return () => {
            unregisterMap(map.id);
            setMapsVersion((v) => v + 1);
          };
        },
        unregisterMap: (id) => {
          unregisterMap(id);
          setMapsVersion((v) => v + 1);
        },
      });
      host.syncScripts(userScriptsRef.current);
      syncScriptHostUi();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.code === 'KeyK') {
        engine.toggleAi();
      } else if (e.code === 'KeyG') {
        engine.toggleGhostMode();
      } else if (e.code === 'KeyM') {
        setModLoaderOpen((prev) => {
          const next = !prev;
          if (next && document.pointerLockElement) {
            document.exitPointerLock();
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      scriptHostRef.current?.attachBridge(null);
      engineRef.current = null;
      engine.dispose();
    };
  }, [engineEpoch, showModToast, syncScriptHostUi]);

  const handleToggleAi = () => {
    engineRef.current?.toggleAi();
  };

  const handleToggleGhost = () => {
    engineRef.current?.toggleGhostMode();
  };

  const handleToggleModLoader = () => {
    setModLoaderOpen((prev) => {
      const next = !prev;
      if (next && document.pointerLockElement) {
        document.exitPointerLock();
      }
      return next;
    });
  };

  const handleToggleMod = useCallback((id: string) => {
    setEnabledModIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      saveEnabledModIds(next);
      return next;
    });
  }, []);

  const handleAddCustomPack = useCallback((pack: ModPackDescriptor, enableImmediately = true) => {
    setCustomPacks((prev) => {
      const filtered = prev.filter((p) => p.id !== pack.id);
      const next = [...filtered, pack];
      saveCustomMods(next);
      return next;
    });
    if (enableImmediately) {
      setEnabledModIds((prev) => {
        const next = prev.includes(pack.id) ? prev : [...prev, pack.id];
        saveEnabledModIds(next);
        return next;
      });
      setEngineEpoch((e) => e + 1);
    }
  }, []);

  const handleRemoveCustomPack = useCallback((id: string) => {
    setCustomPacks((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveCustomMods(next);
      return next;
    });
    setEnabledModIds((prev) => {
      const next = prev.filter((x) => x !== id);
      saveEnabledModIds(next);
      return next;
    });
  }, []);

  const handleResetAll = useCallback(() => {
    setEnabledModIds([]);
    saveEnabledModIds([]);
    scriptHostRef.current?.stopAll();
    setUserScripts((prev) => {
      const next = prev.map((s) => (s.enabled ? { ...s, enabled: false } : s));
      saveUserScripts(next);
      return next;
    });
    syncScriptHostUi();
    setEngineEpoch((e) => e + 1);
  }, [syncScriptHostUi]);

  const handleApplyMods = useCallback(() => {
    setEngineEpoch((e) => e + 1);
  }, []);

  const handlePingNoise = useCallback(() => {
    engineRef.current?.pingNoiseAtPlayer(1.0, 26.0);
  }, []);

  const handleForceAiState = useCallback((next: EnemyAIState) => {
    engineRef.current?.forceAllAiState(next);
  }, []);

  const handleResetAIs = useCallback(() => {
    engineRef.current?.resetAllAIs();
  }, []);

  const handlePreviewCheats = useCallback((patch: Partial<CheatsConfig>) => {
    setActiveCheats((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.setCheats(patch);
      return next;
    });
  }, []);

  const handleToggleFlashlight = useCallback(() => {
    engineRef.current?.toggleFlashlight();
  }, []);

  const handleSaveScript = useCallback(
    (script: UserModScript, runNow = false) => {
      setUserScripts((prev) => {
        const next = [...prev.filter((s) => s.id !== script.id), script];
        saveUserScripts(next);
        return next;
      });
      const host = scriptHostRef.current;
      if (host) {
        if (runNow) host.runScript(script);
        else host.stopScript(script.id);
        syncScriptHostUi();
      }
    },
    [syncScriptHostUi],
  );

  const handleToggleScript = useCallback(
    (id: string) => {
      setUserScripts((prev) => {
        const next = prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s));
        saveUserScripts(next);
        const target = next.find((s) => s.id === id);
        if (target && scriptHostRef.current) {
          if (target.enabled) scriptHostRef.current.runScript(target);
          else scriptHostRef.current.stopScript(id);
          syncScriptHostUi();
        }
        return next;
      });
    },
    [syncScriptHostUi],
  );

  const handleStopScript = useCallback(
    (id: string) => {
      scriptHostRef.current?.stopScript(id);
      setUserScripts((prev) => {
        const next = prev.map((s) => (s.id === id ? { ...s, enabled: false } : s));
        saveUserScripts(next);
        return next;
      });
      syncScriptHostUi();
    },
    [syncScriptHostUi],
  );

  const handleDeleteScript = useCallback(
    (id: string) => {
      scriptHostRef.current?.stopScript(id);
      setUserScripts((prev) => {
        const next = prev.filter((s) => s.id !== id);
        saveUserScripts(next);
        return next;
      });
      syncScriptHostUi();
    },
    [syncScriptHostUi],
  );

  const handleClearScriptLogs = useCallback(() => {
    scriptHostRef.current?.clearLogs();
  }, []);

  const handleTeleportSpawn = useCallback(() => {
    const sp = engineRef.current?.config.spawn ?? DEFAULT_PLAYER_SPAWN;
    engineRef.current?.teleportPlayer(sp.posX, sp.feetY, sp.posZ, sp.yaw);
  }, []);

  const handleTpToNearestAi = useCallback(() => {
    engineRef.current?.teleportPlayerToNearestAi();
  }, []);

  const handleBringAiHere = useCallback(() => {
    engineRef.current?.bringAllAIsToPlayer();
  }, []);

  const handleOverlayAction = useCallback(
    (action: CustomOverlayAction) => {
      switch (action) {
        case 'pingNoise':
          handlePingNoise();
          break;
        case 'toggleFlashlight':
          handleToggleFlashlight();
          break;
        case 'toggleNoclip':
          handlePreviewCheats({ noclip: !activeCheats.noclip });
          break;
        case 'toggleGodMode':
          handlePreviewCheats({ godMode: !activeCheats.godMode });
          break;
        case 'toggleInvisible':
          handlePreviewCheats({ invisible: !activeCheats.invisible });
          break;
        case 'toggleFullbright':
          handlePreviewCheats({ fullbright: !activeCheats.fullbright });
          break;
        case 'toggleFreezeAIs':
          handlePreviewCheats({ freezeAIs: !activeCheats.freezeAIs });
          break;
        case 'toggleAiEsp':
          handlePreviewCheats({ aiEsp: !activeCheats.aiEsp });
          break;
        case 'toggleMinimap':
          handlePreviewCheats({ showMinimap: !activeCheats.showMinimap });
          break;
        case 'teleportSpawn':
          handleTeleportSpawn();
          break;
        case 'tpToNearestAi':
          handleTpToNearestAi();
          break;
        case 'bringAiHere':
          handleBringAiHere();
          break;
        case 'forceChase':
          handleForceAiState('chase');
          break;
        case 'forceSearch':
          handleForceAiState('search');
          break;
        case 'forcePatrol':
          handleForceAiState('patrol');
          break;
        case 'resetAIs':
          handleResetAIs();
          break;
        case 'toggleGhost':
          engineRef.current?.toggleGhostMode();
          break;
        case 'toggleAi':
          engineRef.current?.toggleAi();
          break;
        case 'toggleMods':
          setModLoaderOpen((prev) => !prev);
          break;
        case 'openMenu':
          if (document.pointerLockElement) document.exitPointerLock();
          menuOpenRef.current = true;
          setMenuOpen(true);
          break;
        case 'closeMenu':
          menuOpenRef.current = false;
          setMenuOpen(false);
          break;
      }
    },
    [
      activeCheats,
      handleBringAiHere,
      handleForceAiState,
      handlePingNoise,
      handlePreviewCheats,
      handleResetAIs,
      handleTeleportSpawn,
      handleToggleFlashlight,
      handleTpToNearestAi,
    ],
  );

  const handleRetry = useCallback(() => {
    setAiState((prev) => ({
      ...prev,
      caught: false,
      caughtPhase: 'none',
      caughtVariant: 'sideswing',
      canAttack: false,
    }));
    setEngineEpoch((e) => e + 1);
  }, []);

  useEffect(() => {
    if (aiState.caughtPhase !== 'down') return;
    const onRetryKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'KeyR') {
        handleRetry();
      }
    };
    window.addEventListener('keydown', onRetryKey);
    return () => window.removeEventListener('keydown', onRetryKey);
  }, [aiState.caughtPhase, handleRetry]);

  const aiLabel = !aiState.enabled
    ? 'AI: Off [K]'
    : aiState.state === 'chase'
      ? 'AI: Hunt [K]'
      : aiState.state === 'search'
        ? 'AI: Search [K]'
        : 'AI: On [K]';

  const aiToneClass = !aiState.enabled
    ? 'text-slate-400 border-white/15'
    : aiState.state === 'chase'
      ? 'text-[#f8fafc] border-white/50'
      : aiState.state === 'search'
        ? 'text-[#f0d8b2] border-[#9c8256]/60'
        : 'text-slate-100 border-white/25';

  const hasFilterFx =
    Math.abs(activePostFx.brightness - 1) > 0.005 ||
    Math.abs(activePostFx.contrast - 1) > 0.005 ||
    Math.abs(activePostFx.saturation - 1) > 0.005 ||
    activePostFx.sepia > 0.005 ||
    activePostFx.grayscale > 0.005 ||
    Math.abs(activePostFx.hueRotate) > 0.5;
  const mountFilterStyle = hasFilterFx
    ? {
        filter: `brightness(${activePostFx.brightness}) contrast(${activePostFx.contrast}) saturate(${activePostFx.saturation}) sepia(${activePostFx.sepia}) grayscale(${activePostFx.grayscale}) hue-rotate(${activePostFx.hueRotate}deg)`,
      }
    : undefined;
  const tintHex = `#${Math.max(0, Math.min(0xffffff, Math.round(activePostFx.tintColor)))
    .toString(16)
    .padStart(6, '0')}`;

  const availableMaps = useMemo(() => listMaps(), [mapsVersion]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#181d26]">
      <div ref={mountRef} className="h-full w-full" style={mountFilterStyle} />
      {activePostFx.tintOpacity > 0.005 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 mix-blend-screen"
          style={{ backgroundColor: tintHex, opacity: activePostFx.tintOpacity }}
        />
      )}
      {activePostFx.vignetteOpacity > 0.005 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10"
          style={{
            background: `radial-gradient(ellipse at center, transparent 42%, rgba(0,0,0,${Math.min(0.95, activePostFx.vignetteOpacity)}) 100%)`,
          }}
        />
      )}
      {activePostFx.scanlines && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 opacity-20"
          style={{
            backgroundImage:
              'repeating-linear-gradient(to bottom, transparent 0px, transparent 2px, rgba(0,0,0,0.65) 2px, rgba(0,0,0,0.65) 4px)',
          }}
        />
      )}
      {activePostFx.filmGrain > 0.005 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 mix-blend-overlay"
          style={{
            opacity: activePostFx.filmGrain,
            backgroundImage:
              'radial-gradient(rgba(255,255,255,0.45) 0.7px, transparent 0.7px), radial-gradient(rgba(0,0,0,0.45) 0.7px, transparent 0.7px)',
            backgroundSize: '4px 4px',
            backgroundPosition: '0 0, 2px 2px',
          }}
        />
      )}
      {!aiState.caught && (
        <>
          <ReticleOverlay state={state} prompts={hudPrompts} />
          <ModOverlays
            overlays={activeOverlays}
            cheats={activeCheats}
            telemetry={telemetry}
            aiState={aiState}
            playerState={state}
            enabledModCount={enabledModIds.length}
            mapId={activeMapId}
            onAction={handleOverlayAction}
          />
          <PostureHud
            isCrouched={state.isCrouched}
            isFalling={state.isFalling}
            isHardLanding={state.isHardLanding}
            isHidden={
              state.isBedHiding ||
              state.isBedAnimating ||
              state.isChestHiding ||
              state.isChestAnimating ||
              state.isVaulting
            }
          />
        </>
      )}

      {modToast && (
        <div
          role="status"
          className="font-fell-sc pointer-events-none fixed bottom-16 left-1/2 z-50 -translate-x-1/2 border border-[#d9b378]/60 bg-[#0d1017]/90 px-4 py-1.5 text-sm tracking-wider text-[#f5e1b5] shadow-lg"
        >
          {modToast}
        </div>
      )}

      <MainMenuOverlay
        open={menuOpen}
        config={menuConfig}
        maps={availableMaps}
        activeMapId={activeMapId}
        onPlay={() => {
          menuOpenRef.current = false;
          setMenuOpen(false);
          menuPlayListenersRef.current.forEach((cb) => {
            try {
              cb();
            } catch {
              // listener errors are isolated
            }
          });
        }}
        onSelectMap={(mapId) => {
          activeMapDefRef.current = null;
          activeMapIdRef.current = mapId;
          setActiveMapId(mapId);
          setEngineEpoch((e) => e + 1);
        }}
        onOpenMods={() => {
          if (document.pointerLockElement) document.exitPointerLock();
          setModLoaderOpen(true);
        }}
        onCustomButton={(buttonId) => {
          const btn = menuConfigRef.current.extraButtons.find((b) => b.id === buttonId);
          if (btn?.action) {
            handleOverlayAction(btn.action);
          }
          menuButtonListenersRef.current.get(buttonId)?.forEach((cb) => {
            try {
              cb();
            } catch {
              // listener errors are isolated
            }
          });
        }}
      />

      <ModLoaderPanel
        open={modLoaderOpen}
        onClose={() => setModLoaderOpen(false)}
        builtInPacks={BUILTIN_MOD_PACKS}
        customPacks={customPacks}
        enabledIds={enabledModIds}
        scripts={userScripts}
        runningScriptIds={runningScriptIds}
        scriptErrors={scriptErrors}
        scriptLogs={scriptLogs}
        maps={availableMaps}
        activeMapId={activeMapId}
        onSelectMap={(mapId) => {
          activeMapDefRef.current = null;
          activeMapIdRef.current = mapId;
          setActiveMapId(mapId);
          setEngineEpoch((e) => e + 1);
        }}
        menuOpen={menuOpen}
        menuConfig={menuConfig}
        onToggleMenu={(next) => {
          if (next && document.pointerLockElement) document.exitPointerLock();
          menuOpenRef.current = next;
          setMenuOpen(next);
        }}
        onUpdateMenuConfig={(patch) => {
          setMenuConfig((prev) => {
            const next = { ...prev, ...patch };
            menuConfigRef.current = next;
            return next;
          });
        }}
        onSaveScript={handleSaveScript}
        onToggleScript={handleToggleScript}
        onStopScript={handleStopScript}
        onDeleteScript={handleDeleteScript}
        onClearScriptLogs={handleClearScriptLogs}
        onToggleMod={handleToggleMod}
        onAddCustomPack={handleAddCustomPack}
        onRemoveCustomPack={handleRemoveCustomPack}
        onResetAll={handleResetAll}
        onApply={handleApplyMods}
      />

      <div className="fixed top-[min(2.4vh,2vw)] right-[min(2.4vh,2vw)] z-30 flex flex-col items-end gap-[min(0.65vh,0.55vw)]">
        <button
          type="button"
          onClick={handleToggleAi}
          aria-pressed={aiState.enabled}
          className={`font-fell-sc cursor-pointer border bg-[#0d1017]/80 px-[min(1.4vh,1.15vw)] py-[min(0.62vh,0.5vw)] text-[clamp(11px,min(1.95vh,1.55vw),40px)] leading-none tracking-wider transition-colors duration-150 hover:bg-[#171c26]/95 focus:outline-none ${aiToneClass}`}
        >
          {aiLabel}
        </button>

        <button
          type="button"
          onClick={handleToggleGhost}
          aria-pressed={aiState.ghostMode}
          className={`font-fell-sc cursor-pointer border bg-[#0d1017]/80 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[clamp(10px,min(1.55vh,1.25vw),32px)] leading-none tracking-wider transition-colors duration-150 hover:bg-[#171c26]/95 focus:outline-none ${
            aiState.ghostMode
              ? 'text-slate-100 border-white/50'
              : 'text-slate-400 border-white/15'
          }`}
        >
          {aiState.ghostMode ? 'Ghost: On [G]' : 'Ghost: Off [G]'}
        </button>

        <button
          type="button"
          onClick={handleToggleModLoader}
          aria-pressed={modLoaderOpen}
          className={`font-fell-sc cursor-pointer border bg-[#0d1017]/80 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[clamp(10px,min(1.55vh,1.25vw),32px)] leading-none tracking-wider transition-colors duration-150 hover:bg-[#171c26]/95 focus:outline-none ${
            modLoaderOpen || enabledModIds.length > 0
              ? 'text-[#f0d8b2] border-[#9c8256]/60'
              : 'text-slate-400 border-white/15'
          }`}
        >
          {enabledModIds.length > 0 ? `Mods (${enabledModIds.length}) [M]` : 'Mods [M]'}
        </button>

        {aiState.enabled && !aiState.ghostMode && aiState.canAttack && !aiState.caught && (
          <div
            role="status"
            className="font-fell-sc pointer-events-none border border-white/35 bg-[#0d1017]/85 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[clamp(10px,min(1.55vh,1.25vw),32px)] leading-none tracking-wider text-slate-100"
          >
            In Range (1.0m)
          </div>
        )}
      </div>

      {aiState.caught && (
        <>
          <div
            aria-hidden="true"
            className={`${
              aiState.caughtPhase === 'hit'
                ? 'opacity-0'
                : aiState.caughtVariant === 'rush'
                  ? 'caught-flash-double'
                  : aiState.caughtVariant === 'overhead' || aiState.caughtVariant === 'underbed'
                    ? 'caught-flash-heavy'
                    : 'caught-flash'
            } pointer-events-none fixed inset-0 z-40`}
          />
          <div
            aria-hidden="true"
            className={`caught-vignette pointer-events-none fixed inset-0 z-40 ${
              aiState.caughtPhase === 'fall'
                ? 'opacity-95'
                : aiState.caughtPhase === 'down'
                  ? 'opacity-100'
                  : 'opacity-45'
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none fixed inset-0 z-40 bg-[#050102] transition-opacity ${
              aiState.caughtPhase === 'down'
                ? 'opacity-90 duration-700'
                : aiState.caughtPhase === 'fall'
                  ? 'opacity-35 duration-1000'
                  : 'opacity-0 duration-300'
            }`}
          />
        </>
      )}

      {aiState.caughtPhase === 'down' && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Caught"
          className="caught-dialog fixed inset-0 z-50 flex flex-col items-center justify-center gap-6"
        >
          <div className="font-fell-sc readable-center-text text-[clamp(40px,8vw,104px)] tracking-[0.2em] text-red-100">
            Caught
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="font-fell-sc cursor-pointer border border-red-200/50 bg-[#180608]/90 px-9 py-3 text-[clamp(14px,2.2vw,24px)] tracking-widest text-red-50 transition-colors duration-150 hover:border-red-100 hover:bg-[#2c0b10] focus:outline-none"
          >
            Restart [R]
          </button>
        </div>
      )}
    </main>
  );
}
