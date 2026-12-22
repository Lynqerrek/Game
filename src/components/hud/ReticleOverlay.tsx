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
  aiAimingAtEnemy?: boolean;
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
  if (s.canPickup) {
    if (s.heldItemKind === 'shotgun') {
      return { kind: 'pickup', label: p.loadShell };
    }
    if (s.heldItemKind === 'shotgun_ammo') {
      return { kind: 'pickup', label: p.loadShotgun };
    }
    return { kind: 'pickup', label: p.pickup };
  }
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
  aiGhostMode,
  aiAimingAtEnemy,
}: ReticleOverlayProps) {
  const resolvedPrompts = state.isUsingGamepad ? DEFAULT_GAMEPAD_HUD_PROMPTS : DEFAULT_HUD_PROMPTS;
  const action = getAction(state, resolvedPrompts);
  const trapProgress = state.isTrapped
    ? Math.min(1, Math.max(0, state.trapEscapeProgress ?? 0))
    : 0;
  const isTrapPrompt = action?.kind === 'trap';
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
  const resolvedAiming = aiAimingAtEnemy ?? ai?.aimingAtEnemy ?? false;
  const aiActive = resolvedEnabled && !resolvedGhost;
  const isSearching = aiActive && resolvedState === 'search';
  const showAimTargetRed = aiActive && resolvedAiming && !isTrapPrompt;

  // Bone-white palette; cursor dot turns red strictly when aiming a loaded shotgun or in-range spray at the AI
  const dotColor = showAimTargetRed
    ? '#e03535'
    : 'rgba(248, 250, 252, 0.94)';
  const reticleColor = state.isTrapped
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
          className={`fixed left-1/2 top-1/2 z-30 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/90 transition-[opacity,background-color,box-shadow] duration-150 ease-out ${
            isTrapPrompt ? 'opacity-0' : 'opacity-100'
          }`}
          style={{
            backgroundColor: dotColor,
            boxShadow: showAimTargetRed
              ? '0 0 8px rgba(224, 53, 53, 0.6)'
              : 'none',
          }}
          aria-hidden="true"
        />

        {isTrapPrompt && action ? (
          <div className="hud-prompt-in fixed left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
            {/* Minimal bone-white circular hold-to-remove ring matching the left-side HUD */}
            <div
              className="relative flex h-[min(19vh,15.2vw)] w-[min(19vh,15.2vw)] items-center justify-center rounded-full transition-transform duration-150 ease-out"
              style={{
                transform: trapProgress > 0 ? 'scale(1.015)' : 'scale(1)',
                background:
                  'radial-gradient(circle at center, rgba(6, 8, 12, 0.34) 0%, rgba(6, 8, 12, 0.16) 58%, rgba(6, 8, 12, 0) 74%)',
              }}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(trapProgress * 100)}
              aria-label="Remove bear trap progress"
            >
              <svg
                viewBox="0 0 120 120"
                className="absolute inset-0 h-full w-full drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
                aria-hidden="true"
              >
                {/* Delicate outer hairline ring echoing EscalationMeter rail */}
                <circle
                  cx="60"
                  cy="60"
                  r="54"
                  fill="none"
                  stroke="rgba(248, 250, 252, 0.18)"
                  strokeWidth="0.9"
                />

                {/* Spare cardinal hairline ticks */}
                <line x1="60" y1="2.5" x2="60" y2="9.5" stroke="rgba(248, 250, 252, 0.58)" strokeWidth="1.1" />
                <line x1="117.5" y1="60" x2="110.5" y2="60" stroke="rgba(248, 250, 252, 0.42)" strokeWidth="1.1" />
                <line x1="60" y1="117.5" x2="60" y2="110.5" stroke="rgba(248, 250, 252, 0.42)" strokeWidth="1.1" />
                <line x1="2.5" y1="60" x2="9.5" y2="60" stroke="rgba(248, 250, 252, 0.42)" strokeWidth="1.1" />

                {/* Minor diagonal ticks */}
                <line x1="99.6" y1="20.4" x2="96.4" y2="23.6" stroke="rgba(248, 250, 252, 0.24)" strokeWidth="0.85" />
                <line x1="99.6" y1="99.6" x2="96.4" y2="96.4" stroke="rgba(248, 250, 252, 0.24)" strokeWidth="0.85" />
                <line x1="20.4" y1="99.6" x2="23.6" y2="96.4" stroke="rgba(248, 250, 252, 0.24)" strokeWidth="0.85" />
                <line x1="20.4" y1="20.4" x2="23.6" y2="23.6" stroke="rgba(248, 250, 252, 0.24)" strokeWidth="0.85" />

                {/* Inner progress track */}
                <circle
                  cx="60"
                  cy="60"
                  r="47"
                  fill="none"
                  stroke="rgba(248, 250, 252, 0.22)"
                  strokeWidth="2.2"
                />

                {/* Active white clockwise completion arc */}
                <circle
                  cx="60"
                  cy="60"
                  r="47"
                  fill="none"
                  stroke="rgba(248, 250, 252, 0.96)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 47}
                  strokeDashoffset={2 * Math.PI * 47 * (1 - trapProgress)}
                  transform="rotate(-90 60 60)"
                  style={{
                    filter:
                      trapProgress > 0
                        ? 'drop-shadow(0 0 3px rgba(248, 250, 252, 0.65))'
                        : 'none',
                  }}
                />

                {/* Tiny leading diamond marker matching EscalationMeter needle */}
                {trapProgress > 0 && (
                  <g transform={`rotate(${(trapProgress * 360).toFixed(2)} 60 60)`}>
                    <polygon
                      points="60,8.8 63.4,13 60,17.2 56.6,13"
                      fill="rgba(248, 250, 252, 0.98)"
                    />
                  </g>
                )}
              </svg>

              {/* Bare floating IM Fell English SC text centered inside circle */}
              <div className="relative z-10 flex flex-col items-center text-center select-none">
                <span className="font-fell-sc readable-center-text text-[min(2.65vh,2.12vw)] leading-[1.06] tracking-[0.09em]">
                  Hold to
                </span>
                <span className="font-fell-sc readable-center-text text-[min(2.65vh,2.12vw)] leading-[1.06] tracking-[0.09em]">
                  Remove
                </span>
              </div>

              {/* Bare floating control caption below circle */}
              <div
                className={`font-fell-sc absolute left-1/2 top-full mt-[min(1vh,0.8vw)] -translate-x-1/2 whitespace-nowrap text-[min(1.65vh,1.32vw)] leading-none tracking-[0.14em] text-white/68 ${SHADOW_TEXT}`}
              >
                {action.label}
              </div>
            </div>
          </div>
        ) : (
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
          </div>
        )}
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
          {state.heldItemKind === 'pepper_spray' ? (
            <div className="hud-prompt-in flex flex-col items-center gap-[min(0.9vh,0.72vw)]">
              {/* Minimal Granny-style bone-white pepper spray charge pips */}
              <div
                className="flex items-center gap-[min(0.95vh,0.76vw)]"
                role="status"
                aria-label={`Pepper spray charges: ${state.heldItemUses ?? 0} of ${state.heldItemMaxUses ?? 5} remaining`}
              >
                {Array.from({ length: Math.max(1, state.heldItemMaxUses ?? 5) }).map((_, idx) => {
                  const loaded = idx < (state.heldItemUses ?? 0);
                  return (
                    <div
                      key={idx}
                      className="relative flex h-[min(4.2vh,3.36vw)] w-[min(1.5vh,1.2vw)] items-center justify-center"
                    >
                      {loaded ? (
                        <svg
                          viewBox="0 0 14 38"
                          className="h-full w-full drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
                          aria-hidden="true"
                        >
                          {/* Subtle spray cap & nozzle */}
                          <rect x="4" y="2" width="6" height="5" rx="1" fill="rgba(248, 250, 252, 0.92)" stroke="rgba(0, 0, 0, 0.65)" strokeWidth="0.9" />
                          {/* Bone-white charge bar */}
                          <rect x="2.2" y="8" width="9.6" height="27.5" rx="2" fill="rgba(248, 250, 252, 0.94)" stroke="rgba(0, 0, 0, 0.65)" strokeWidth="1" />
                          {/* Subtle reflection */}
                          <rect x="4" y="11" width="1.8" height="21" rx="0.8" fill="rgba(255, 255, 255, 0.45)" />
                        </svg>
                      ) : (
                        <svg
                          viewBox="0 0 14 38"
                          className="h-full w-full drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                          aria-hidden="true"
                        >
                          {/* Empty dashed hairline charge outline */}
                          <rect
                            x="4.2"
                            y="2.2"
                            width="5.6"
                            height="4.6"
                            rx="1"
                            fill="none"
                            stroke="rgba(248, 250, 252, 0.28)"
                            strokeWidth="1"
                          />
                          <rect
                            x="2.4"
                            y="8.2"
                            width="9.2"
                            height="27.1"
                            rx="2"
                            fill="none"
                            stroke="rgba(248, 250, 252, 0.32)"
                            strokeWidth="1.2"
                            strokeDasharray="3 2.2"
                          />
                        </svg>
                      )}
                    </div>
                  );
                })}
              </div>
              <div
                className={`font-fell-sc readable-center-text whitespace-nowrap text-[min(2.35vh,1.88vw)] leading-none tracking-wide ${
                  (state.heldItemUses ?? 0) > 0 ? '' : 'opacity-60'
                }`}
              >
                {(state.heldItemUses ?? 0) > 0
                  ? `${resolvedPrompts.spray}  ·  ${resolvedPrompts.drop}`
                  : `Empty  ·  ${resolvedPrompts.drop}`}
              </div>
            </div>
          ) : state.heldItemKind === 'shotgun' ? (
            <div className="hud-prompt-in flex flex-col items-center gap-[min(0.9vh,0.72vw)]">
              {/* Minimal Granny-style bone-white shotgun chamber silhouettes */}
              <div
                className="flex items-center gap-[min(1.4vh,1.12vw)]"
                role="status"
                aria-label={`Shotgun chambers: ${state.heldItemUses ?? 0} of ${state.heldItemMaxUses ?? 2} loaded`}
              >
                {Array.from({ length: Math.max(2, state.heldItemMaxUses ?? 2) }).map((_, idx) => {
                  const loaded = idx < (state.heldItemUses ?? 0);
                  return (
                    <div
                      key={idx}
                      className="relative flex h-[min(5.8vh,4.65vw)] w-[min(2.6vh,2.08vw)] items-center justify-center"
                    >
                      {loaded ? (
                        <svg
                          viewBox="0 0 24 48"
                          className="h-full w-full drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]"
                          aria-hidden="true"
                        >
                          {/* Bone-white 12-gauge shell hull */}
                          <rect x="4" y="4" width="16" height="27" rx="1.8" fill="rgba(248, 250, 252, 0.94)" stroke="rgba(0, 0, 0, 0.65)" strokeWidth="1" />
                          {/* Top crimp fold line */}
                          <line x1="5.5" y1="8.5" x2="18.5" y2="8.5" stroke="rgba(13, 16, 23, 0.5)" strokeWidth="1.2" />
                          {/* Subtle hull reflection */}
                          <rect x="6.5" y="10.5" width="2.5" height="18" rx="0.8" fill="rgba(255, 255, 255, 0.45)" />
                          {/* Base head & rim */}
                          <rect x="3.5" y="31.5" width="17" height="10" rx="1" fill="rgba(248, 250, 252, 0.88)" stroke="rgba(0, 0, 0, 0.65)" strokeWidth="1" />
                          <rect x="2.2" y="41.5" width="19.6" height="3.2" rx="1" fill="rgba(248, 250, 252, 0.96)" stroke="rgba(0, 0, 0, 0.7)" strokeWidth="0.9" />
                        </svg>
                      ) : (
                        <svg
                          viewBox="0 0 24 48"
                          className="h-full w-full drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                          aria-hidden="true"
                        >
                          {/* Empty chamber dashed hairline shell outline */}
                          <rect
                            x="4.2"
                            y="4.2"
                            width="15.6"
                            height="36.6"
                            rx="1.8"
                            fill="none"
                            stroke="rgba(248, 250, 252, 0.32)"
                            strokeWidth="1.25"
                            strokeDasharray="3.2 2.4"
                          />
                          <rect
                            x="2.4"
                            y="41.2"
                            width="19.2"
                            height="3.2"
                            rx="1"
                            fill="none"
                            stroke="rgba(248, 250, 252, 0.28)"
                            strokeWidth="1.1"
                          />
                        </svg>
                      )}
                    </div>
                  );
                })}
              </div>
              <div
                className={`font-fell-sc readable-center-text whitespace-nowrap text-[min(2.35vh,1.88vw)] leading-none tracking-wide ${
                  (state.heldItemUses ?? 0) > 0 ? '' : 'opacity-60'
                }`}
              >
                {(state.heldItemUses ?? 0) > 0
                  ? `${resolvedPrompts.fire}${
                      (state.heldItemUses ?? 0) < (state.heldItemMaxUses ?? 2)
                        ? `  ·  ${resolvedPrompts.loadShell}`
                        : ''
                    }  ·  ${resolvedPrompts.drop}`
                  : `Empty  ·  ${resolvedPrompts.loadShell}  ·  ${resolvedPrompts.drop}`}
              </div>
            </div>
          ) : state.heldItemKind === 'shotgun_ammo' ? (
            <div className="font-fell-sc readable-center-text hud-prompt-in whitespace-nowrap text-[min(2.45vh,1.95vw)] leading-none tracking-wide">
              {`Shotgun Ammo  ·  ${resolvedPrompts.drop}`}
            </div>
          ) : state.heldItemKind === 'cursed' ? (
            <div className="font-fell-sc readable-center-text hud-prompt-in whitespace-nowrap text-[min(2.45vh,1.95vw)] leading-none tracking-wide text-[#f2b5b5]">
              {`${state.heldItemLabel ?? 'Cursed Item'}  ·  ${resolvedPrompts.drop}`}
            </div>
          ) : (
            <div className="font-fell-sc readable-center-text hud-prompt-in text-[min(2.45vh,1.95vw)] leading-none tracking-wide">
              {resolvedPrompts.drop}
            </div>
          )}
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
