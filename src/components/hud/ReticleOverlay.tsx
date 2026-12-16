import { memo } from 'react';
import { ControllerState } from '../../engine/types';

interface ReticleOverlayProps {
  state: ControllerState;
}

function getCenterPrompt(s: ControllerState): string | null {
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
  if (s.canPickup) return 'E / F / Space · Pickup';
  if (s.canVault) return 'E / F / Space · Vault';
  if (s.canDoorOpen) return 'E / F / Space · Open';
  if (s.canDoorClose) return 'E / F / Space · Close';
  if (s.canClimb) return 'E / F / Space · Climb';
  if (s.canHide) return 'E / F / R / Space · Hide';
  return null;
}

export const ReticleOverlay = memo(function ReticleOverlay({ state }: ReticleOverlayProps) {
  const centerPrompt = getCenterPrompt(state);
  const showExitPrompt =
    state.isHiding &&
    !state.isLockerAnimating &&
    !state.isCabinetAnimating &&
    !state.isBedAnimating &&
    !state.isChestAnimating;
  const showDropPrompt =
    state.hasHeldItem &&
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

      {/* Subtle slightly-transparent top and bottom bars with soft real blur while squinting */}
      <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden" aria-hidden="true">
        <div
          className={`absolute -inset-x-3 -top-[0.5vh] h-[2vh] bg-black/65 blur-[2.5px] transition-transform ease-[cubic-bezier(0.22,1,0.36,1)] ${
            state.isSquinting
              ? 'duration-700 translate-y-0'
              : 'duration-250 -translate-y-[calc(100%+16px)]'
          }`}
        />
        <div
          className={`absolute -inset-x-3 -bottom-[0.5vh] h-[2vh] bg-black/65 blur-[2.5px] transition-transform ease-[cubic-bezier(0.22,1,0.36,1)] ${
            state.isSquinting
              ? 'duration-700 translate-y-0'
              : 'duration-250 translate-y-[calc(100%+16px)]'
          }`}
        />
      </div>

      {/* OG center dot reticle + high-contrast IM Fell English SC prompts */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center">
        <div
          className="h-2 w-2 rounded-full bg-white/95 shadow-[0_0_0_1.5px_rgba(0,0,0,0.75)] transition-transform duration-100"
          style={{ transform: state.isCrouched ? 'scale(0.8)' : 'scale(1)' }}
        />
        {centerPrompt && (
          <div className="font-fell-sc readable-center-text mt-4 text-[30px] leading-none tracking-wide">
            {centerPrompt}
          </div>
        )}
      </div>

      {showExitPrompt && (
        <div className="pointer-events-none fixed bottom-8 left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text text-[26px] leading-none tracking-wide">
            E / F / R / W / Space · Exit
          </div>
        </div>
      )}

      {showDropPrompt && (
        <div className="pointer-events-none fixed bottom-8 left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text text-[26px] leading-none tracking-wide">
            Q to drop
          </div>
        </div>
      )}
    </>
  );
});
