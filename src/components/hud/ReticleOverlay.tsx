import { memo } from 'react';
import {
  DEFAULT_GAMEPAD_HUD_PROMPTS,
  DEFAULT_HUD_PROMPTS,
  HudPromptConfig,
} from '../../engine/config';
import { ControllerState } from '../../engine/types';

interface ReticleOverlayProps {
  state: ControllerState;
}

function getCenterPrompt(s: ControllerState, p: HudPromptConfig): string | null {
  if (s.isTrapped) return p.freeTrap;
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
  if (s.canPickup) return p.pickup;
  if (s.canVault) return p.vault;
  if (s.canDoorOpen) return p.doorOpen;
  if (s.canDoorClose) return p.doorClose;
  if (s.canClimb) return p.climb;
  if (s.canHide) return p.hide;
  return null;
}

export const ReticleOverlay = memo(function ReticleOverlay({ state }: ReticleOverlayProps) {
  const resolvedPrompts = state.isUsingGamepad ? DEFAULT_GAMEPAD_HUD_PROMPTS : DEFAULT_HUD_PROMPTS;
  const centerPrompt = getCenterPrompt(state, resolvedPrompts);
  const trapProgress = state.isTrapped ? (state.trapEscapeProgress ?? 0) : 0;
  const trapAutoRemaining = state.isTrapped ? (state.trapAutoReleaseRemainingSec ?? 0) : 0;
  const trapAutoProgress = state.isTrapped
    ? Math.min(1, Math.max(0, state.trapAutoReleaseProgress ?? 0))
    : 0;
  const showTrapBar = state.isTrapped && trapProgress > 0;
  const showTrapAutoFree = Boolean(state.isTrapped && trapAutoRemaining > 0);
  const showExitPrompt =
    state.isHiding &&
    !state.isLockerAnimating &&
    !state.isCabinetAnimating &&
    !state.isBedAnimating &&
    !state.isChestAnimating;
  const showDropPrompt =
    state.hasHeldItem &&
    !state.isTrapped &&
    !showExitPrompt &&
    !state.isHiding &&
    !state.isLockerAnimating &&
    !state.isCabinetAnimating &&
    !state.isBedAnimating &&
    !state.isChestAnimating &&
    !state.isVaulting &&
    !state.isClimbing &&
    !state.isHardLanding;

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
            state.isSquinting
              ? 'duration-700 translate-y-0'
              : 'duration-250 -translate-y-full'
          }`}
        />
        <div
          className={`absolute inset-x-0 bottom-0 h-[2.6vh] bg-gradient-to-t from-black/75 via-black/40 to-transparent transition-transform ease-[cubic-bezier(0.22,1,0.36,1)] ${
            state.isSquinting
              ? 'duration-700 translate-y-0'
              : 'duration-250 translate-y-full'
          }`}
        />
      </div>

      {/* OG center dot reticle + high-contrast IM Fell English SC prompts */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center">
        <div
          className="h-[clamp(5px,min(0.75vh,0.6vw),16px)] w-[clamp(5px,min(0.75vh,0.6vw),16px)] rounded-full bg-white/95 shadow-[0_0_0_1.5px_rgba(0,0,0,0.75)] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: state.isCrouched ? 'scale(0.8)' : 'scale(1)' }}
        />
        {centerPrompt && (
          <div
            key={centerPrompt}
            className="font-fell-sc readable-center-text hud-prompt-in mt-[min(1.5vh,1.25vw)] text-[clamp(14px,min(2.8vh,2.25vw),58px)] leading-none tracking-wide"
          >
            {centerPrompt}
          </div>
        )}
        {showTrapBar && (
          <div className="hud-prompt-in mt-[min(1.2vh,1vw)] h-[clamp(6px,0.9vh,12px)] w-[clamp(140px,22vw,280px)] overflow-hidden rounded-sm border border-black/80 bg-black/75 shadow-[0_0_8px_rgba(0,0,0,0.6)]">
            <div
              className="h-full bg-red-600 transition-[width] duration-100 ease-out"
              style={{
                width: `${Math.round(Math.min(1, Math.max(0, trapProgress)) * 100)}%`,
                boxShadow: '0 0 8px rgba(220, 38, 38, 0.6)',
              }}
            />
          </div>
        )}
        {showTrapAutoFree && (
          <div className="hud-prompt-in mt-[min(0.8vh,0.7vw)] flex flex-col items-center gap-[4px]">
            <div className="h-[3px] w-[clamp(112px,17vw,220px)] overflow-hidden rounded-[2px] bg-black/75 ring-1 ring-white/15">
              <div
                className="h-full bg-slate-200/85 transition-[width] duration-250 ease-linear"
                style={{ width: `${Math.round((1 - trapAutoProgress) * 100)}%` }}
              />
            </div>
            <span className="font-tactical text-[clamp(10px,1.25vh,13px)] leading-none tracking-[0.12em] text-slate-200/90 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
              Auto-free in {trapAutoRemaining}s
            </span>
          </div>
        )}
      </div>

      {showExitPrompt && (
        <div className="pointer-events-none fixed bottom-[min(3vh,2.5vw)] left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text hud-prompt-in text-[clamp(13px,min(2.45vh,1.95vw),50px)] leading-none tracking-wide">
            {resolvedPrompts.exitHide}
          </div>
        </div>
      )}

      {showDropPrompt && (
        <div className="pointer-events-none fixed bottom-[min(3vh,2.5vw)] left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text hud-prompt-in text-[clamp(13px,min(2.45vh,1.95vw),50px)] leading-none tracking-wide">
            {resolvedPrompts.drop}
          </div>
        </div>
      )}
    </>
  );
});
