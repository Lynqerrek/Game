import { useEffect, useRef, useState } from 'react';
import standingSvg from './assets/2d/standing.svg';
import crouchingSvg from './assets/2d/crouching.svg';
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

      {/* Top-left posture silhouette from 2D assets (SVGs morph smoothly; PNGs kept unused in src/assets/2d) */}
      <div
        className="pointer-events-none fixed top-[2.2vh] left-[2.2vh] z-20 select-none"
        aria-label={state.isCrouched ? 'Crouching posture' : 'Standing posture'}
      >
        <div className="relative h-[min(27vh,22vw)] w-auto aspect-[1/2]">
          <img
            src={standingSvg}
            alt=""
            draggable={false}
            className={`absolute inset-0 h-full w-full origin-bottom object-contain drop-shadow-[0_0.35vh_0.9vh_rgba(0,0,0,0.9)] transition-[opacity,transform] duration-200 ease-out ${
              state.isCrouched
                ? 'opacity-0 translate-y-[4%] scale-x-[1.16] scale-y-[0.58]'
                : 'opacity-95 translate-y-0 scale-x-100 scale-y-100'
            }`}
          />
          <img
            src={crouchingSvg}
            alt=""
            draggable={false}
            className={`absolute inset-0 h-full w-full origin-bottom object-contain drop-shadow-[0_0.35vh_0.9vh_rgba(0,0,0,0.9)] transition-[opacity,transform] duration-200 ease-out ${
              state.isCrouched
                ? 'opacity-95 translate-y-[7.5%] scale-x-[0.78] scale-y-[0.78]'
                : 'opacity-0 translate-y-[-6%] scale-x-[0.68] scale-y-[1.22]'
            }`}
          />
        </div>
      </div>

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
