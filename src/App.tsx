import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModLoaderPanel } from './components/hud/ModLoaderPanel';
import { ModOverlays } from './components/hud/ModOverlays';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import {
  buildModFromPack,
  BUILTIN_MOD_PACKS,
  type CheatsConfig,
  type CustomOverlayAction,
  type CustomOverlayElement,
  DEFAULT_CHEATS_CONFIG,
  DEFAULT_FLASHLIGHT_CONFIG,
  DEFAULT_HUD_PROMPTS,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_POST_FX_CONFIG,
  type FlashlightConfig,
  type HudPromptConfig,
  type LightingConfig,
  loadEnabledModIds,
  loadSavedCustomMods,
  type ModConfigOverrides,
  type ModPackDescriptor,
  type PostFxConfig,
  saveCustomMods,
  saveEnabledModIds,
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
  const [activeLighting, setActiveLighting] = useState<LightingConfig>(DEFAULT_LIGHTING_CONFIG);
  const [activePostFx, setActivePostFx] = useState<PostFxConfig>(DEFAULT_POST_FX_CONFIG);
  const [activeCheats, setActiveCheats] = useState<CheatsConfig>(DEFAULT_CHEATS_CONFIG);
  const [activeFlashlight, setActiveFlashlight] = useState<FlashlightConfig>(DEFAULT_FLASHLIGHT_CONFIG);
  const [activeOverlays, setActiveOverlays] = useState<CustomOverlayElement[]>([]);
  const [telemetry, setTelemetry] = useState<ModTelemetrySnapshot | null>(null);
  const [modLoaderOpen, setModLoaderOpen] = useState(false);
  const [customPacks, setCustomPacks] = useState<ModPackDescriptor[]>(() => loadSavedCustomMods());
  const [enabledModIds, setEnabledModIds] = useState<string[]>(() => loadEnabledModIds());
  const [engineEpoch, setEngineEpoch] = useState(0);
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

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = createWorldEngine(container, setState, {
      mods: activeModsRef.current,
      onAiChange: setAiState,
      onTelemetry: setTelemetry,
    });
    engineRef.current = engine;
    setHudPrompts(engine.config.hudPrompts);
    setActiveLighting(engine.config.lighting);
    setActivePostFx(engine.config.postFx);
    setActiveCheats(engine.config.cheats);
    setActiveFlashlight(engine.config.flashlight);
    setActiveOverlays([...engine.config.overlays]);
    engine.setOverlayPreviewActive(engine.config.overlays.length > 0);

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
      engineRef.current = null;
      engine.dispose();
    };
  }, [engineEpoch]);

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
    setEngineEpoch((e) => e + 1);
  }, []);

  const handleApplyMods = useCallback(() => {
    setEngineEpoch((e) => e + 1);
  }, []);

  const handlePreviewLighting = useCallback((overrides: ModConfigOverrides['lighting']) => {
    engineRef.current?.applyLighting(overrides);
  }, []);

  const handlePreviewPostFx = useCallback((next: PostFxConfig) => {
    setActivePostFx(next);
  }, []);

  const handlePreviewFov = useCallback((fov: number) => {
    engineRef.current?.setCameraFov(fov);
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

  const handlePreviewFlashlight = useCallback((patch: Partial<FlashlightConfig>) => {
    setActiveFlashlight((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.setFlashlight(patch);
      return next;
    });
  }, []);

  const handleToggleFlashlight = useCallback(() => {
    const on = engineRef.current?.toggleFlashlight();
    setActiveFlashlight((prev) => ({
      ...prev,
      enabled: true,
      on: on ?? !prev.on,
    }));
  }, []);

  const handlePreviewOverlays = useCallback((next: CustomOverlayElement[]) => {
    setActiveOverlays(next);
    engineRef.current?.setOverlayPreviewActive(next.length > 0);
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

      <ModLoaderPanel
        open={modLoaderOpen}
        onClose={() => setModLoaderOpen(false)}
        builtInPacks={BUILTIN_MOD_PACKS}
        customPacks={customPacks}
        enabledIds={enabledModIds}
        activeLighting={activeLighting}
        activePostFx={activePostFx}
        activeCheats={activeCheats}
        activeFlashlight={activeFlashlight}
        activeOverlays={activeOverlays}
        onPreviewLighting={handlePreviewLighting}
        onPreviewPostFx={handlePreviewPostFx}
        onPreviewFov={handlePreviewFov}
        onPreviewCheats={handlePreviewCheats}
        onPreviewFlashlight={handlePreviewFlashlight}
        onToggleFlashlight={handleToggleFlashlight}
        onPreviewOverlays={handlePreviewOverlays}
        onTeleportSpawn={handleTeleportSpawn}
        onTpToNearestAi={handleTpToNearestAi}
        onBringAiHere={handleBringAiHere}
        onPingNoise={handlePingNoise}
        onForceAiState={handleForceAiState}
        onResetAIs={handleResetAIs}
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
