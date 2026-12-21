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
}

type ActionKind = 'trap' | 'pickup' | 'vault' | 'doorOpen' | 'doorClose' | 'climb' | 'hide';

const SHADOW_TEXT = '[text-shadow:0_1px_4px_rgba(0,0,0,0.95),0_0_9px_rgba(0,0,0,0.7)]';
const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function getAction(s: ControllerState, p: HudPromptConfig): { kind: ActionKind; label: string } | null {
  if (s.isTrapped) return { kind: 'trap', label: p.freeTrap };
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

export const ReticleOverlay = memo(function ReticleOverlay({ state, ai }: ReticleOverlayProps) {
  const resolvedPrompts = state.isUsingGamepad ? DEFAULT_GAMEPAD_HUD_PROMPTS : DEFAULT_HUD_PROMPTS;
  const action = getAction(state, resolvedPrompts);
  const trapProgress = state.isTrapped
    ? Math.min(1, Math.max(0, state.trapEscapeProgress ?? 0))
    : 0;
  const trapAutoRemaining = state.isTrapped ? (state.trapAutoReleaseRemainingSec ?? 0) : 0;
  const trapAutoProgress = state.isTrapped
    ? Math.min(1, Math.max(0, state.trapAutoReleaseProgress ?? 0))
    : 0;
  const showTrapBar = state.isTrapped && trapProgress > 0;
  const showTrapAutoFree = Boolean(state.isTrapped && trapAutoRemaining > 0);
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

  const isInteracting = Boolean(action && action.kind !== 'trap');
  const aiActive = Boolean(ai?.enabled && !ai.ghostMode);
  const isChaseOrRange = Boolean(aiActive && (ai?.state === 'chase' || ai?.canAttack));
  const isSearching = Boolean(aiActive && ai?.state === 'search');
  const quietSec = aiActive ? Math.max(0, ai?.escalationQuietRemainingSec ?? 0) : 0;
  const quietProgress = aiActive
    ? Math.min(1, Math.max(0, ai?.escalationQuietProgress ?? 1))
    : 1;
  const showQuietArc = Boolean(
    !state.isTrapped &&
      aiActive &&
      ai?.state === 'patrol' &&
      (ai.escalationLevel ?? 0) > 0.03 &&
      quietSec > 0.08 &&
      !ai.escalationCooling,
  );

  // Ghostly bone-white palette with restrained danger tints
  const reticleColor = state.isTrapped || isChaseOrRange
    ? '#f4baba'
    : isSearching
      ? '#f3ecd8'
      : 'rgba(248, 250, 252, 0.94)';

  // Contextual sub-whisper for gameplay states not previously shown on the cursor
  let statusWhisper: string | null = null;
  let statusTone = 'text-white/62';
  if (showTrapAutoFree) {
    statusWhisper = `Auto-free in ${trapAutoRemaining}s`;
    statusTone = 'text-[#f4d4d4]/90';
  } else if (state.isCrouchBlocked) {
    statusWhisper = 'Low ceiling';
    statusTone = 'text-[#f3ecd8]/85';
  } else if (state.isHardLanding) {
    statusWhisper = 'Stunned';
    statusTone = 'text-[#f3ecd8]/85';
  } else if (showExitPrompt) {
    statusWhisper = state.isBedHiding ? 'Hidden · Bed' : state.isChestHiding ? 'Hidden · Chest' : 'Hidden';
    statusTone = 'text-white/68';
  } else if (showQuietArc) {
    statusWhisper = `Calm in ${Math.ceil(quietSec)}s`;
    statusTone = 'text-white/65';
  } else if (aiActive && ai?.state === 'patrol' && ai.escalationCooling && (ai.escalationLevel ?? 0) > 0.04) {
    statusWhisper = 'Cooling';
    statusTone = 'text-white/55';
  } else if (ai?.ghostMode && !action) {
    statusWhisper = 'Ghost';
    statusTone = 'text-white/45';
  }

  // Ring progress: trap escape when trapped, quiet cooldown arc when escaping sight
  const ringProgress = state.isTrapped ? trapProgress : showQuietArc ? quietProgress : 0;
  const showProgressRing = ringProgress > 0.01;
  const ringOffset = RING_CIRCUMFERENCE * (1 - ringProgress);

  const ringScale = state.isSquinting
    ? 0.72
    : isInteracting
      ? 1.12
      : state.isCrouched
        ? 0.88
        : 1;

  const dotScale = state.isSquinting
    ? 0.82
    : state.isCrouched
      ? 0.76
      : 1;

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

      {/* Layered minimalist bone-white reticle pinned to exact screen center */}
      <div className="pointer-events-none fixed inset-0 z-20" aria-hidden="false">
        <div
          className={`fixed left-1/2 top-1/2 flex h-[min(5.2vh,4.2vw)] w-[min(5.2vh,4.2vw)] -translate-x-1/2 -translate-y-1/2 items-center justify-center transition-[color,opacity] duration-200 ${
            isChaseOrRange || state.isTrapped ? 'esc-alert-breathe' : ''
          }`}
          style={{ color: reticleColor }}
        >
          <svg
            viewBox="0 0 40 40"
            className="h-full w-full overflow-visible drop-shadow-[0_0_3px_rgba(0,0,0,0.92)]"
            aria-hidden="true"
          >
            {/* Outer delicate focus/ghost/state ring */}
            <g
              className="origin-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `scale(${ringScale})` }}
            >
              <circle
                cx="20"
                cy="20"
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth="0.9"
                strokeDasharray={ai?.ghostMode ? '2.5 2.5' : undefined}
                opacity={
                  state.isTrapped
                    ? 0.45
                    : isInteracting
                      ? 0.55
                      : state.isSquinting
                        ? 0.52
                        : isChaseOrRange
                          ? 0.62
                          : isSearching
                            ? 0.36
                            : ai?.ghostMode
                              ? 0.38
                              : 0.16
                }
              />

              {/* Progress arc: trap struggle escape OR quiet cooldown until threat decays */}
              {showProgressRing && (
                <circle
                  cx="20"
                  cy="20"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={state.isTrapped ? '1.8' : '1.3'}
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={ringOffset}
                  transform="rotate(-90 20 20)"
                  opacity={state.isTrapped ? 0.95 : 0.72}
                  className="transition-[stroke-dashoffset] duration-150 ease-linear"
                />
              )}

              {/* Subtle 4-corner lock-on diamond brackets when targeting an interactable */}
              <g
                className="origin-center transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  opacity: isInteracting || state.isTrapped ? 0.92 : 0,
                  transform: isInteracting
                    ? 'rotate(45deg) scale(1)'
                    : state.isTrapped
                      ? 'rotate(45deg) scale(0.92)'
                      : 'rotate(0deg) scale(0.6)',
                }}
              >
                <line x1="20" y1="5.5" x2="20" y2="9.5" stroke="currentColor" strokeWidth="1.2" />
                <line x1="20" y1="30.5" x2="20" y2="34.5" stroke="currentColor" strokeWidth="1.2" />
                <line x1="5.5" y1="20" x2="9.5" y2="20" stroke="currentColor" strokeWidth="1.2" />
                <line x1="30.5" y1="20" x2="34.5" y2="20" stroke="currentColor" strokeWidth="1.2" />
              </g>
            </g>

            {/* Crouch stealth side ticks */}
            {state.isCrouched && !isInteracting && !state.isHiding && (
              <g opacity="0.62">
                <line x1="9" y1="20" x2="12.5" y2="20" stroke="currentColor" strokeWidth="1.1" />
                <line x1="27.5" y1="20" x2="31" y2="20" stroke="currentColor" strokeWidth="1.1" />
              </g>
            )}

            {/* Hiding peek slat brackets */}
            {state.isHiding && !isAnimatingHide && (
              <g opacity="0.58">
                <line x1="11.5" y1="13" x2="11.5" y2="27" stroke="currentColor" strokeWidth="1" />
                <line x1="28.5" y1="13" x2="28.5" y2="27" stroke="currentColor" strokeWidth="1" />
              </g>
            )}

            {/* Low-ceiling flat cap above dot when standing is blocked */}
            {state.isCrouchBlocked && (
              <g opacity="0.92">
                <line x1="13" y1="11.2" x2="27" y2="11.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                <line x1="20" y1="11.2" x2="20" y2="14.2" stroke="currentColor" strokeWidth="1" opacity="0.7" />
              </g>
            )}

            {/* Held-item small diamond pip beneath center dot */}
            {state.hasHeldItem && !state.isTrapped && !state.isHiding && (
              <polygon
                points="20,27.2 22,29.2 20,31.2 18,29.2"
                fill="currentColor"
                opacity="0.78"
              />
            )}

            {/* Core center pip */}
            <circle
              cx="20"
              cy="20"
              r={isInteracting ? 2.1 : 2.5}
              fill={isInteracting ? 'none' : 'currentColor'}
              stroke={isInteracting ? 'currentColor' : 'none'}
              strokeWidth={isInteracting ? 1.3 : 0}
              className="origin-center transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `scale(${dotScale})` }}
            />
          </svg>
        </div>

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

          {/* Quiet single-line state whisper for previously hidden info */}
          {statusWhisper && (
            <span
              className={`font-fell-sc hud-prompt-in mt-[min(0.65vh,0.52vw)] whitespace-nowrap text-[min(1.55vh,1.25vw)] leading-none tracking-[0.14em] ${SHADOW_TEXT} ${statusTone}`}
            >
              {statusWhisper}
            </span>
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
