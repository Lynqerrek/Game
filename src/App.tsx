import { useEffect, useRef, useState } from 'react';
import { PostureHud } from './components/PostureHud';
import { createWorldEngine } from './engine/WorldRenderer';
import { ControllerState } from './engine/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<ControllerState>({
    isCrouched: false,
    isCrouchBlocked: false,
    isPointerLocked: false,
    canVault: false,
    isVaulting: false,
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

      <PostureHud isCrouched={state.isCrouched} />

      {/* OG center dot reticle + high-contrast IM Fell English SC Vault prompt */}
      <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center">
        <div
          className="h-2 w-2 rounded-full bg-white/95 shadow-[0_0_0_1.5px_rgba(0,0,0,0.75)] transition-transform duration-100"
          style={{ transform: state.isCrouched ? 'scale(0.8)' : 'scale(1)' }}
        />
        {state.canVault && !state.isVaulting && (
          <div className="font-fell-sc readable-center-text mt-4 text-[30px] leading-none tracking-wide">
            Space / E · Vault
          </div>
        )}
      </div>
    </main>
  );
}
