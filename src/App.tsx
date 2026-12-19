import { useEffect, useRef, useState } from 'react';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import { DEFAULT_HUD_PROMPTS, HudPromptConfig } from './engine/modding/config';
import { createWorldEngine } from './engine/renderer/WorldRenderer';
import { ControllerState } from './engine/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [hudPrompts, setHudPrompts] = useState<HudPromptConfig>(DEFAULT_HUD_PROMPTS);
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

    const engine = createWorldEngine(container, setState);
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
    return () => engine.dispose();
  }, []);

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
    </main>
  );
}
