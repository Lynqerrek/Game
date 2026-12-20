import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModLoaderPanel } from './components/hud/ModLoaderPanel';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import {
  buildModFromPack,
  BUILTIN_MOD_PACKS,
  DEFAULT_HUD_PROMPTS,
  type HudPromptConfig,
  loadEnabledModIds,
  loadSavedCustomMods,
  type ModPackDescriptor,
  saveCustomMods,
  saveEnabledModIds,
} from './engine/modding';
import { AiHudState, createWorldEngine, WorldEngineHandle } from './engine/renderer/WorldRenderer';
import { ControllerState } from './engine/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngineHandle | null>(null);
  const [hudPrompts, setHudPrompts] = useState<HudPromptConfig>(DEFAULT_HUD_PROMPTS);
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
    });
    engineRef.current = engine;
    setHudPrompts(engine.config.hudPrompts);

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

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#181d26]">
      <div ref={mountRef} className="h-full w-full" />
      {!aiState.caught && (
        <>
          <ReticleOverlay state={state} prompts={hudPrompts} />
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
