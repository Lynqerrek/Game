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
  if (s.canVault) return 'Space / Click · Vault';
  if (s.canDoorOpen) return 'F / Click · Open';
  if (s.canDoorClose) return 'F / Click · Close';
  if (s.canClimb) return 'Space / Click · Climb';
  if (s.canHide) return 'Space / Click · Hide';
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

  return (
    <>
      {/* Atmospheric radial vignette */}
      <div
        className="pointer-events-none fixed inset-0 z-10 bg-[radial-gradient(ellipse_at_center,transparent_48%,rgba(5,7,11,0.42)_78%,rgba(3,4,7,0.85)_100%)]"
        aria-hidden="true"
      />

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
        <div className="pointer-events-none fixed bottom-8 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
          {state.isChestHiding && (
            <div className="font-fell-sc readable-center-text text-[22px] leading-none tracking-wide opacity-90">
              W · Peek
            </div>
          )}
          <div className="font-fell-sc readable-center-text text-[26px] leading-none tracking-wide">
            Space / Click · Exit
          </div>
        </div>
      )}
    </>
  );
});
