import { memo } from 'react';
import {
  DEFAULT_GAMEPAD_HUD_PROMPTS,
  DEFAULT_HUD_PROMPTS,
  HudPromptConfig,
} from '../../engine/config';
import type { AiHudState } from '../../engine/renderer/WorldRenderer';
import { ControllerState } from '../../engine/types';

interface ReticleOverlayProps {
  state: ControllerState;
  ai?: AiHudState;
  aiEnabled?: boolean;
  aiState?: AiHudState['state'];
  aiCanAttack?: boolean;
  aiGhostMode?: boolean;
}

type ActionKind = 'trap' | 'pickup' | 'vault' | 'doorOpen' | 'doorClose' | 'climb' | 'hide';

const SHADOW_TEXT = '[text-shadow:0_1px_4px_rgba(0,0,0,0.95),0_0_9px_rgba(0,0,0,0.7)]';

function getAction(s: ControllerState, p: HudPromptConfig): { kind: ActionKind; label: string } | null {
  if (s.isTrapped && s.canRemoveTrap) return { kind: 'trap', label: p.freeTrap };
  if (
    s.isVaulting ||
    s.isClimbing ||
    s.isHiding ||
    s.isLockerAnimating ||
    s.isCabinetAnimating ||
    s.isBedAnimating ||
    s.isChestAnimating
  ) {
    return null;
  }
  if (s.canPickup) return { kind: 'pickup', label: p.pickup };
  if (s.canVault) return { kind: 'vault', label: p.vault };
  if (s.canDoorOpen) return { kind: 'doorOpen', label: p.doorOpen };
  if (s.canDoorClose) return { kind: 'doorClose', label: p.doorClose };
  if (s.canClimb) return { kind: 'climb', label: p.climb };
  if (s.canHide) return { kind: 'hide', label: p.hide };
  return null;
}

function ActionGlyph({ kind, color }: { kind: ActionKind; color: string }) {
  const cls = 'h-[min(1.9vh,1.52vw)] w-[min(1.9vh,1.52vw)] shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]';
  switch (kind) {
    case 'pickup':
      return (
        <svg viewBox="0 0 18 18" className={cls} style={{ color }} aria-hidden="true">
          <polygon points="9,2 15,9 9,16 3,9" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="9" cy="9" r="1.8" fill="currentColor" />
        </svg>
      );
    case 'doorOpen':
    case 'doorClose':
      return (
        <svg viewBox="0 0 18 18" className={cls} style={{ color }} aria-hidden="true">
          <rect x="4" y="2.5" width="10" height="13" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
          {kind === 'doorOpen' ? (
            <polygon points="4,2.5 10.5,4.5 10.5,13.5 4,15.5" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.1" />
          ) : (
            <circle cx="11.3" cy="9" r="1" fill="currentColor" />
          )}
        </svg>
      );
    case 'hide':
      return (
        <svg viewBox="0 0 18 18" className={cls} style={{ color }} aria-hidden="true">
          <path d="M2 9 C4.5 5, 13.5 5, 16 9 C13.5 13, 4.5 13, 2 9 Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <line x1="3.5" y1="14.5" x2="14.5" y2="3.5" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.8" />
        </svg>
      );
    case 'vault':
      return (
        <svg viewBox="0 0 18 18" className={cls} style={{ color }} aria-hidden="true">
          <line x1="3" y1="12" x2="15" y2="12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4.5 9 Q9 3 13.5 9" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <polyline points="11.4,6.4 13.5,9 10.6,9.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'climb':
      return (
        <svg viewBox="0 0 18 18" className={cls} aria-hidden="true" style={{ color }}>
          <line x1="5.5" y1="2.5" x2="5.5" y2="15.5" stroke="currentColor" strokeWidth="1.3" />
          <line x1="12.5" y1="2.5" x2="12.5" y2="15.5" stroke="currentColor" strokeWidth="1.3" />
          <line x1="5.5" y1="5.5" x2="12.5" y2="5.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="5.5" y1="9" x2="12.5" y2="9" stroke="currentColor" strokeWidth="1.2" />
          <line x1="5.5" y1="12.5" x2="12.5" y2="12.5" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      );
    case 'trap':
      return (
        <svg viewBox="0 0 18 18" className={cls} style={{ color }} aria-hidden="true">
          <polyline points="3,6 5.5,9 7.5,6 9,9 10.5,6 12.5,9 15,6" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <polyline points="3,12 5.5,9.5 7.5,12 9,9.5 10.5,12 12.5,9.5 15,12" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      );
  }
}

export const ReticleOverlay = memo(function ReticleOverlay({
  state,
  ai,
  aiEnabled,
  aiState,
  aiCanAttack,
  aiGhostMode,
}: ReticleOverlayProps) {
  const resolvedPrompts = state.isUsingGamepad ? DEFAULT_GAMEPAD_HUD_PROMPTS : DEFAULT_HUD_PROMPTS;
  const action = getAction(state, resolvedPrompts);
  const trapProgress = state.isTrapped
    ? Math.min(1, Math.max(0, state.trapEscapeProgress ?? 0))
    : 0;
  const trapAutoProgress = state.isTrapped
    ? Math.min(1, Math.max(0, state.trapAutoReleaseProgress ?? 0))
    : 0;
  const showTrapBar = state.isTrapped && trapProgress > 0;
  const showTrapAutoFree = Boolean(state.isTrapped && (state.trapAutoReleaseRemainingSec ?? 0) > 0);
  const isAnimatingHide =
    state.isLockerAnimating ||
    state.isCabinetAnimating ||
    state.isBedAnimating ||
    state.isChestAnimating;
  const showExitPrompt = state.isHiding && !isAnimatingHide;
  const showDropPrompt =
    state.hasHeldItem &&
    !state.isTrapped &&
    !showExitPrompt &&
    !state.isHiding &&
    !isAnimatingHide &&
    !state.isVaulting &&
    !state.isClimbing &&
    !state.isHardLanding;

  const resolvedEnabled = aiEnabled ?? ai?.enabled ?? false;
  const resolvedGhost = aiGhostMode ?? ai?.ghostMode ?? false;
  const resolvedState = aiState ?? ai?.state;
  const resolvedCanAttack = aiCanAttack ?? ai?.canAttack ?? false;
  const aiActive = resolvedEnabled && !resolvedGhost;
  const isChaseOrRange = aiActive && (resolvedState === 'chase' || resolvedCanAttack);
  const isSearching = aiActive && resolvedState === 'search';

  // Ghostly bone-white palette with restrained danger tints
  const reticleColor = state.isTrapped || isChaseOrRange
    ? '#f4baba'
    : isSearching
      ? '#f3ecd8'
      : 'rgba(248, 250, 252, 0.94)';



  const showClickHint =
    !state.isPointerLocked &&
    !state.isUsingGamepad &&
    !action &&
    !showExitPrompt &&
    !showDropPrompt;

  return (
    <>
      {/* Atmospheric radial vignette */}
      <div
        className="pointer-events-none fixed inset-0 z-10 bg-[radial-gradient(ellipse_at_center,transparent_48%,rgba(5,7,11,0.42)_78%,rgba(3,4,7,0.85)_100%)]"
        aria-hidden="true"
      />

      {/* Subtle slightly-transparent feathered top and bottom bars while squinting */}
      <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden" aria-hidden="true">
        <div
          className={`absolute inset-x-0 top-0 h-[2.6vh] bg-gradient-to-b from-black/75 via-black/40 to-transparent transition-transform ease-[cubic-bezier(0.22,1,0.36,1)] ${
            state.isSquinting ? 'duration-700 translate-y-0' : 'duration-250 -translate-y-full'
          }`}
        />
        <div
          className={`absolute inset-x-0 bottom-0 h-[2.6vh] bg-gradient-to-t from-black/75 via-black/40 to-transparent transition-transform ease-[cubic-bezier(0.22,1,0.36,1)] ${
            state.isSquinting ? 'duration-700 translate-y-0' : 'duration-250 translate-y-full'
          }`}
        />
      </div>

      {/* Simple center dot cursor with outline */}
      <div className="pointer-events-none fixed inset-0 z-20" aria-hidden="false">
        <div
          className="fixed left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/90 transition-colors duration-200"
          style={{ backgroundColor: reticleColor }}
          aria-hidden="true"
        />

        <div className="fixed left-1/2 top-[calc(50%+min(2.9vh,2.3vw))] flex -translate-x-1/2 flex-col items-center">
          {/* Contextual action prompt + minimalist glyph */}
          {action && (
            <div
              key={action.label}
              className="font-fell-sc readable-center-text hud-prompt-in mt-[min(0.35vh,0.28vw)] flex items-center gap-[min(0.85vh,0.68vw)] whitespace-nowrap text-[min(2.6vh,2.08vw)] leading-none tracking-wide"
            >
              <ActionGlyph kind={action.kind} color={reticleColor} />
              <span>{action.label}</span>
            </div>
          )}

          {/* Trap struggle progress hairline bar */}
          {showTrapBar && (
            <div className="hud-prompt-in mt-[min(0.9vh,0.72vw)] h-[min(0.55vh,0.44vw)] w-[min(20vh,16vw)] overflow-hidden rounded-[1px] bg-black/75 ring-1 ring-white/15">
              <div
                className="h-full bg-[#f4baba] transition-[width] duration-100 ease-out"
                style={{
                  width: `${Math.round(trapProgress * 100)}%`,
                  boxShadow: '0 0 6px rgba(244, 186, 186, 0.5)',
                }}
              />
            </div>
          )}

          {/* Trap auto-release thin hairline countdown */}
          {showTrapAutoFree && (
            <div className="hud-prompt-in mt-[min(0.6vh,0.48vw)] h-[min(0.28vh,0.22vw)] w-[min(15vh,12vw)] overflow-hidden rounded-[1px] bg-black/75 ring-1 ring-white/12">
              <div
                className="h-full bg-white/75 transition-[width] duration-250 ease-linear"
                style={{ width: `${Math.round((1 - trapAutoProgress) * 100)}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {showExitPrompt && (
        <div className="pointer-events-none fixed bottom-[min(3vh,2.5vw)] left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text hud-prompt-in text-[min(2.45vh,1.95vw)] leading-none tracking-wide">
            {resolvedPrompts.exitHide}
          </div>
        </div>
      )}

      {showDropPrompt && (
        <div className="pointer-events-none fixed bottom-[min(3vh,2.5vw)] left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text hud-prompt-in text-[min(2.45vh,1.95vw)] leading-none tracking-wide">
            {resolvedPrompts.drop}
          </div>
        </div>
      )}

      {showClickHint && (
        <div className="pointer-events-none fixed bottom-[min(2.2vh,1.8vw)] left-1/2 z-20 -translate-x-1/2">
          <div
            className={`font-fell-sc text-[min(1.45vh,1.15vw)] leading-none tracking-[0.16em] text-white/42 ${SHADOW_TEXT}`}
          >
            Click to look
          </div>
        </div>
      )}
    </>
  );
});
