import { useCallback, useEffect, useRef, useState } from 'react';
import { BloodOverlay } from './components/hud/BloodOverlay';
import { EscalationMeter } from './components/hud/EscalationMeter';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import {
  AiHudState,
  createWorldEngine,
  GameMode,
  WorldEngineHandle,
} from './engine/renderer/WorldRenderer';
import { ControllerState } from './engine/types';

const HIGH_EVENT_PROMPTS = [
  "don't even trip dawg",
  'aint no way i just hit that shit',
  'lol',
  'ez',
] as const;

function pickHighEventPrompt(): string {
  return HIGH_EVENT_PROMPTS[Math.floor(Math.random() * HIGH_EVENT_PROMPTS.length)];
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngineHandle | null>(null);
  const [engineEpoch, setEngineEpoch] = useState(0);
  const [gameMode, setGameMode] = useState<GameMode>('normal');
  const gameModeRef = useRef<GameMode>('normal');
  const [stunToast, setStunToast] = useState<{ id: number; text: string; tone?: 'high' } | null>(null);
  const prevIsStunnedRef = useRef(false);
  const prevStunPeakRef = useRef(0);
  const stunToastIdRef = useRef(0);
  const [aiState, setAiState] = useState<AiHudState>({
    enabled: true,
    state: 'patrol',
    canAttack: false,
    ghostMode: false,
    caught: false,
    caughtPhase: 'none',
    caughtVariant: 'sideswing',
    escalationLevel: 0,
    escalationTier: 'calm',
    escalationDelta: 0,
    escalationQuietProgress: 1,
    escalationQuietRemainingSec: 0,
    escalationCooling: false,
    isStunned: false,
    isBlinded: false,
    stunRemainingSec: 0,
    blindRemainingSec: 0,
    isCursedRaged: false,
    owlShotTrack: false,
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
    isUsingGamepad: false,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = createWorldEngine(container, setState, {
      gameMode: gameModeRef.current,
      onAiChange: setAiState,
      onGameModeChange: (nextMode) => {
        gameModeRef.current = nextMode;
        setGameMode(nextMode);
        setStunToast(null);
      },
      onHighToast: (text) => {
        stunToastIdRef.current += 1;
        setStunToast({ id: stunToastIdRef.current, text, tone: 'high' });
      },
    });
    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyK') {
        engine.toggleAi();
      } else if (e.code === 'KeyG') {
        engine.toggleGhostMode();
      } else if (e.code === 'KeyH') {
        engine.toggleGameMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engineRef.current = null;
      engine.dispose();
    };
  }, [engineEpoch]);

  const handleToggleAi = useCallback(() => {
    engineRef.current?.toggleAi();
  }, []);

  const handleToggleGhost = useCallback(() => {
    engineRef.current?.toggleGhostMode();
  }, []);

  const handleToggleMode = useCallback(() => {
    engineRef.current?.toggleGameMode();
  }, []);

  const isHighMode = gameMode === 'too_high';

  const handleRetry = useCallback(() => {
    setState((prev) => ({
      ...prev,
      isTrapped: false,
      canRemoveTrap: false,
      trapEscapeProgress: 0,
      isHardLanding: false,
      isSquinting: false,
      isFalling: false,
      heldItemKind: null,
      heldItemUses: 0,
      heldItemMaxUses: 0,
      heldItemLabel: null,
    }));
    setAiState((prev) => ({
      ...prev,
      state: 'patrol',
      caught: false,
      caughtPhase: 'none',
      caughtVariant: 'sideswing',
      canAttack: false,
      escalationLevel: 0,
      escalationTier: 'calm',
      escalationDelta: 0,
      escalationQuietProgress: 1,
      escalationQuietRemainingSec: 0,
      escalationCooling: false,
      isStunned: false,
      isBlinded: false,
      stunRemainingSec: 0,
      blindRemainingSec: 0,
      isCursedRaged: false,
      owlShotTrack: false,
      aimingAtEnemy: false,
    }));
    prevIsStunnedRef.current = false;
    prevStunPeakRef.current = 0;
    setStunToast(null);
    setEngineEpoch((e) => e + 1);
  }, []);

  useEffect(() => {
    if (aiState.caughtPhase !== 'down') return;
    const onRetryKey = (e: KeyboardEvent) => {
      setState((prev) => (prev.isUsingGamepad ? { ...prev, isUsingGamepad: false } : prev));
      if (e.code === 'Enter' || e.code === 'KeyR') {
        handleRetry();
      }
    };
    const onPointerDown = () => {
      setState((prev) => (prev.isUsingGamepad ? { ...prev, isUsingGamepad: false } : prev));
    };
    window.addEventListener('keydown', onRetryKey);
    window.addEventListener('pointerdown', onPointerDown);

    let rafId = 0;
    let prevA = true;
    let prevStart = true;
    let initialized = false;
    const pollRetryPad = () => {
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null;
      let aDown = false;
      let startDown = false;
      let anyActivity = false;
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          const pad = pads[i];
          if (!pad || !pad.connected) continue;
          if (pad.buttons[0]?.pressed) aDown = true;
          if (pad.buttons[9]?.pressed) startDown = true;
          if (!anyActivity) {
            for (let b = 0; b < pad.buttons.length; b++) {
              if (pad.buttons[b]?.pressed) {
                anyActivity = true;
                break;
              }
            }
          }
          if (!anyActivity) {
            for (let a = 0; a < pad.axes.length; a++) {
              if (Math.abs(pad.axes[a] ?? 0) > 0.25) {
                anyActivity = true;
                break;
              }
            }
          }
        }
      }
      if (anyActivity) {
        setState((prev) => (prev.isUsingGamepad ? prev : { ...prev, isUsingGamepad: true }));
      }
      if (!initialized) {
        prevA = aDown;
        prevStart = startDown;
        initialized = true;
      } else if ((aDown && !prevA) || (startDown && !prevStart)) {
        handleRetry();
        return;
      }
      prevA = aDown;
      prevStart = startDown;
      rafId = requestAnimationFrame(pollRetryPad);
    };
    rafId = requestAnimationFrame(pollRetryPad);

    return () => {
      window.removeEventListener('keydown', onRetryKey);
      window.removeEventListener('pointerdown', onPointerDown);
      cancelAnimationFrame(rafId);
    };
  }, [aiState.caughtPhase, handleRetry]);

  const aiLabel = !aiState.enabled
    ? 'AI: Off [K]'
    : aiState.isStunned
      ? 'AI: Stunned [K]'
      : aiState.isCursedRaged && aiState.state === 'chase'
        ? 'AI: Enraged [K]'
        : aiState.state === 'chase'
          ? 'AI: Hunt [K]'
          : aiState.state === 'search'
            ? 'AI: Search [K]'
            : 'AI: On [K]';

  const aiToneClass = !aiState.enabled
    ? 'text-slate-400 border-white/15'
    : aiState.isStunned
      ? 'text-[#f6e0b5] border-[#d1a968]/65'
      : aiState.isCursedRaged
        ? 'text-[#f5c0c0] border-[#b45050]/75'
        : aiState.state === 'chase'
          ? 'text-[#f8fafc] border-white/50'
          : aiState.state === 'search'
            ? 'text-[#f0d8b2] border-[#9c8256]/60'
            : 'text-slate-100 border-white/25';

  // Trigger a transient Granny-style center text prompt only when stunned (never when blinded).
  useEffect(() => {
    const active = aiState.enabled && !aiState.ghostMode && !aiState.caught;
    if (!active) {
      prevIsStunnedRef.current = false;
      prevStunPeakRef.current = 0;
      setStunToast(null);
      return;
    }

    const isStunned = Boolean(aiState.isStunned);
    const stunCeil = isStunned ? Math.max(1, Math.ceil(aiState.stunRemainingSec ?? 0)) : 0;

    if (isStunned && (!prevIsStunnedRef.current || stunCeil > prevStunPeakRef.current + 1)) {
      prevStunPeakRef.current = stunCeil;
      stunToastIdRef.current += 1;
      if (gameModeRef.current === 'too_high') {
        setStunToast({
          id: stunToastIdRef.current,
          text: pickHighEventPrompt(),
          tone: 'high',
        });
      } else {
        setStunToast({
          id: stunToastIdRef.current,
          text: `Stunned for ${stunCeil} ${stunCeil === 1 ? 'second' : 'seconds'}`,
        });
      }
    } else if (!isStunned) {
      prevStunPeakRef.current = 0;
    }
    prevIsStunnedRef.current = isStunned;
  }, [aiState.enabled, aiState.ghostMode, aiState.caught, aiState.isStunned, aiState.stunRemainingSec]);

  useEffect(() => {
    if (!aiState.owlShotTrack || aiState.caught) return;
    stunToastIdRef.current += 1;
    if (gameModeRef.current === 'too_high') {
      setStunToast({
        id: stunToastIdRef.current,
        text: pickHighEventPrompt(),
        tone: 'high',
      });
    } else {
      setStunToast({
        id: stunToastIdRef.current,
        text: 'You shot the owl — it knows where you are',
      });
    }
  }, [aiState.owlShotTrack, aiState.caught]);

  useEffect(() => {
    if (!stunToast) return;
    const timer = window.setTimeout(() => {
      setStunToast((current) => (current?.id === stunToast.id ? null : current));
    }, 3250);
    return () => window.clearTimeout(timer);
  }, [stunToast]);

  return (
    <main
      className={`relative h-screen w-screen overflow-hidden bg-[#181d26] ${
        isHighMode ? 'high-mode-active' : ''
      }`}
    >
      <div ref={mountRef} className="h-full w-full" />
      {!aiState.caught && (
        <>
          <EscalationMeter
            key={engineEpoch}
            enabled={aiState.enabled}
            state={aiState.state}
            level={aiState.escalationLevel}
            tier={aiState.escalationTier}
            delta={aiState.escalationDelta}
            quietProgress={aiState.escalationQuietProgress}
            quietRemainingSec={aiState.escalationQuietRemainingSec}
            cooling={aiState.escalationCooling}
            highMode={isHighMode}
          />
          <ReticleOverlay
            state={state}
            aiEnabled={aiState.enabled}
            aiState={aiState.state}
            aiCanAttack={aiState.canAttack}
            aiGhostMode={aiState.ghostMode}
            aiAimingAtEnemy={aiState.aimingAtEnemy}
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
          {stunToast && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none fixed left-1/2 top-[43%] z-30 -translate-x-1/2 -translate-y-1/2"
            >
              <div
                key={stunToast.id}
                className={`font-fell-sc readable-center-text stun-toast-fade whitespace-nowrap text-[min(3.4vh,2.7vw)] leading-none tracking-[0.06em] ${
                  stunToast.tone === 'high' ? '!text-[#dff2cf]' : ''
                }`}
              >
                {stunToast.text}
              </div>
            </div>
          )}
        </>
      )}

      <div className="fixed top-[min(2.4vh,2vw)] right-[min(2.4vh,2vw)] z-30 flex flex-col items-end gap-[min(0.65vh,0.55vw)]">
        <button
          type="button"
          onClick={handleToggleAi}
          aria-pressed={aiState.enabled}
          className={`font-fell-sc cursor-pointer rounded-[2px] border bg-[#0d1017]/88 px-[min(1.4vh,1.15vw)] py-[min(0.62vh,0.5vw)] text-[min(1.95vh,1.55vw)] leading-none tracking-wider transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#171c26]/95 active:scale-[0.97] focus:outline-none ${aiToneClass}`}
        >
          {aiLabel}
        </button>

        <button
          type="button"
          onClick={handleToggleGhost}
          aria-pressed={aiState.ghostMode}
          className={`font-fell-sc cursor-pointer rounded-[2px] border bg-[#0d1017]/88 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[min(1.55vh,1.25vw)] leading-none tracking-wider transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#171c26]/95 active:scale-[0.97] focus:outline-none ${
            aiState.ghostMode
              ? 'text-slate-100 border-white/50'
              : 'text-slate-400 border-white/15'
          }`}
        >
          {aiState.ghostMode ? 'Ghost: On [G]' : 'Ghost: Off [G]'}
        </button>

        <button
          type="button"
          onClick={handleToggleMode}
          aria-pressed={isHighMode}
          className={`font-fell-sc cursor-pointer rounded-[2px] border px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[min(1.55vh,1.25vw)] leading-none tracking-wider transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] focus:outline-none ${
            isHighMode
              ? 'border-[#8eb882]/75 bg-[#162216]/90 text-[#dff2cf] hover:bg-[#1f301f]/95'
              : 'border-white/15 bg-[#0d1017]/88 text-slate-400 hover:bg-[#171c26]/95'
          }`}
        >
          {isHighMode ? 'Too High to Die [H]' : 'Normal Mode [H]'}
        </button>

        {aiState.enabled && !aiState.ghostMode && !aiState.caught && aiState.isStunned && (
          <div
            role="status"
            className="font-fell-sc hud-prompt-in pointer-events-none rounded-[2px] border border-[#d1a968]/60 bg-[#0d1017]/90 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[min(1.55vh,1.25vw)] leading-none tracking-wider text-[#f6e0b5]"
          >
            {`Stunned · ${Math.ceil(aiState.stunRemainingSec ?? 0)}s`}
          </div>
        )}

        {aiState.enabled && !aiState.ghostMode && !aiState.caught && !aiState.isStunned && aiState.isBlinded && (
          <div
            role="status"
            className="font-fell-sc hud-prompt-in pointer-events-none rounded-[2px] border border-[#9c8256]/55 bg-[#0d1017]/90 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[min(1.55vh,1.25vw)] leading-none tracking-wider text-[#f0d8b2]"
          >
            {(aiState.blindRemainingSec ?? 0) > 0
              ? `Blinded · ${Math.ceil(aiState.blindRemainingSec ?? 0)}s`
              : 'Blinded'}
          </div>
        )}

        {aiState.enabled && !aiState.ghostMode && !aiState.caught && aiState.isCursedRaged && (
          <div
            role="status"
            className="font-fell-sc hud-prompt-in esc-alert-breathe pointer-events-none rounded-[2px] border border-[#b45050]/70 bg-[#1a090b]/90 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[min(1.55vh,1.25vw)] leading-none tracking-wider text-[#f5c0c0]"
          >
            Raged
          </div>
        )}

        {aiState.enabled && !aiState.ghostMode && aiState.canAttack && !aiState.isStunned && !aiState.caught && (
          <div
            role="status"
            className="font-fell-sc hud-prompt-in esc-alert-breathe pointer-events-none rounded-[2px] border border-white/35 bg-[#0d1017]/90 px-[min(1.2vh,0.98vw)] py-[min(0.48vh,0.39vw)] text-[min(1.55vh,1.25vw)] leading-none tracking-wider text-slate-100"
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

      <BloodOverlay
        key={engineEpoch}
        caught={aiState.caught}
        caughtPhase={aiState.caughtPhase}
        caughtVariant={aiState.caughtVariant}
        isTrapped={Boolean(state.isTrapped)}
        isHardLanding={state.isHardLanding}
      />

      {aiState.caughtPhase === 'down' && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Caught"
          className="caught-dialog fixed inset-0 z-50 flex flex-col items-center justify-center gap-[min(3vh,2.4vw)]"
        >
          <div className="font-fell-sc readable-center-text text-[min(11vh,8vw)] tracking-[0.2em] text-red-100">
            Caught
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="font-fell-sc cursor-pointer rounded-[2px] border border-red-200/50 bg-[#180608]/90 px-[min(4.2vh,3.4vw)] py-[min(1.4vh,1.15vw)] text-[min(2.8vh,2.2vw)] tracking-widest text-red-50 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-red-100 hover:bg-[#2c0b10] active:scale-[0.98] focus:outline-none"
          >
            {state.isUsingGamepad ? 'Restart [A / Start]' : 'Restart [R]'}
          </button>
        </div>
      )}
    </main>
  );
}
