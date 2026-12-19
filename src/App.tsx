import { useEffect, useRef, useState } from 'react';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import { DEFAULT_HUD_PROMPTS, HudPromptConfig } from './engine/modding/config';
import { AiHudState, createWorldEngine, WorldEngineHandle } from './engine/renderer/WorldRenderer';
import { ControllerState } from './engine/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngineHandle | null>(null);
  const [hudPrompts, setHudPrompts] = useState<HudPromptConfig>(DEFAULT_HUD_PROMPTS);
  const [aiState, setAiState] = useState<AiHudState>({
    enabled: true,
    state: 'patrol',
    canAttack: false,
    ghostMode: false,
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

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = createWorldEngine(container, setState, {
      onAiChange: setAiState,
    });
    engineRef.current = engine;
    if (
      engine.config.hudPrompts.pickup !== DEFAULT_HUD_PROMPTS.pickup ||
      engine.config.hudPrompts.vault !== DEFAULT_HUD_PROMPTS.vault ||
      engine.config.hudPrompts.doorOpen !== DEFAULT_HUD_PROMPTS.doorOpen ||
      engine.config.hudPrompts.doorClose !== DEFAULT_HUD_PROMPTS.doorClose ||
      engine.config.hudPrompts.climb !== DEFAULT_HUD_PROMPTS.climb ||
      engine.config.hudPrompts.hide !== DEFAULT_HUD_PROMPTS.hide ||
      engine.config.hudPrompts.exitHide !== DEFAULT_HUD_PROMPTS.exitHide ||
      engine.config.hudPrompts.drop !== DEFAULT_HUD_PROMPTS.drop
    ) {
      setHudPrompts(engine.config.hudPrompts);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyK') {
        engine.toggleAi();
      } else if (e.code === 'KeyG') {
        engine.toggleGhostMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engineRef.current = null;
      engine.dispose();
    };
  }, []);

  const handleToggleAi = () => {
    engineRef.current?.toggleAi();
  };

  const handleToggleGhost = () => {
    engineRef.current?.toggleGhostMode();
  };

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

        {aiState.enabled && !aiState.ghostMode && aiState.canAttack && (
          <div
            role="status"
            className="font-fell-sc pointer-events-none border border-white/35 bg-[#0d1017]/85 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[clamp(10px,min(1.55vh,1.25vw),32px)] leading-none tracking-wider text-slate-100"
          >
            In Range (0.7m)
          </div>
        )}
      </div>
    </main>
  );
}
