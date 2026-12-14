import { useEffect, useRef, useState } from 'react';
import { PostureHud } from './components/hud/PostureHud';
import { ReticleOverlay } from './components/hud/ReticleOverlay';
import { createWorldEngine } from './engine/renderer/WorldRenderer';
import { ControllerState } from './engine/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<ControllerState>({
    isCrouched: false,
    isCrouchBlocked: false,
    isPointerLocked: false,
    canVault: false,
    isVaulting: false,
    canHide: false,
    isHiding: false,
    isLockerAnimating: false,
    isBedAnimating: false,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = createWorldEngine(container, setState);
    return () => engine.dispose();
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#181d26]">
      <div ref={mountRef} className="h-full w-full" />
      <ReticleOverlay state={state} />
      <PostureHud isCrouched={state.isCrouched} />
    </main>
  );
}
