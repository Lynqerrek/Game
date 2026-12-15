import { ControllerState } from '../../engine/types';

interface ReticleOverlayProps {
  state: ControllerState;
}

export function ReticleOverlay({ state }: ReticleOverlayProps) {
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
        {state.canVault && !state.isVaulting && (
          <div className="font-fell-sc readable-center-text mt-4 text-[30px] leading-none tracking-wide">
            Space / E · Vault
          </div>
        )}
        {(state.canDoorOpen || state.canDoorClose) &&
          !state.isVaulting &&
          !state.isClimbing &&
          !state.isHiding && (
          <div className="font-fell-sc readable-center-text mt-4 text-[30px] leading-none tracking-wide">
            {state.canDoorOpen ? 'E · Open' : 'E · Close'}
          </div>
        )}
        {state.canClimb && !state.isClimbing && !state.isVaulting && (
          <div className="font-fell-sc readable-center-text mt-4 text-[30px] leading-none tracking-wide">
            Space / E · Climb
          </div>
        )}
        {state.canHide &&
          !state.isHiding &&
          !state.isLockerAnimating &&
          !state.isCabinetAnimating &&
          !state.isBedAnimating &&
          !state.isVaulting &&
          !state.isClimbing && (
          <div className="font-fell-sc readable-center-text mt-4 text-[30px] leading-none tracking-wide">
            Space / E · Hide
          </div>
        )}
      </div>

      {state.isHiding &&
        !state.isLockerAnimating &&
        !state.isCabinetAnimating &&
        !state.isBedAnimating && (
        <div className="pointer-events-none fixed bottom-8 left-1/2 z-20 -translate-x-1/2">
          <div className="font-fell-sc readable-center-text text-[26px] leading-none tracking-wide">
            Space / E · Exit
          </div>
        </div>
      )}
    </>
  );
}
