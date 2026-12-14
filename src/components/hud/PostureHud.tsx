import { useEffect, useState } from 'react';
import standingSvg from '../../assets/2d/standing.svg';
import crouchingSvg from '../../assets/2d/crouching.svg';
import { Alignment, DEFAULT_ALIGNMENT, measureSvgFromFile } from './svgMetrics';

interface PostureHudProps {
  isCrouched: boolean;
}

export function PostureHud({ isCrouched }: PostureHudProps) {
  const [align, setAlign] = useState<Alignment>(DEFAULT_ALIGNMENT);

  useEffect(() => {
    let cancelled = false;
    Promise.all([measureSvgFromFile(standingSvg), measureSvgFromFile(crouchingSvg)]).then(
      ([stand, crouch]) => {
        if (cancelled || !stand || !crouch) return;
        setAlign({
          standOriginX: (stand.centerX / stand.viewW) * 100,
          standOriginY: (stand.bottomY / stand.viewH) * 100,
          crouchOriginX: (crouch.centerX / crouch.viewW) * 100,
          crouchOriginY: (crouch.bottomY / crouch.viewH) * 100,
          crouchOffsetX: ((stand.centerX - crouch.centerX) / crouch.viewW) * 100,
          crouchOffsetY: ((stand.bottomY - crouch.bottomY) / crouch.viewH) * 100,
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const crouchScale = 0.78;

  return (
    <div
      className="pointer-events-none fixed top-[2.2vh] left-[2.2vh] z-20 select-none"
      aria-label={isCrouched ? 'Crouching posture' : 'Standing posture'}
    >
      <div className="relative h-[min(27vh,22vw)] w-[calc(min(27vh,22vw)*0.5)]">
        <img
          src={standingSvg}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain drop-shadow-[0_0.35vh_0.9vh_rgba(0,0,0,0.9)] transition-[opacity,transform] duration-150 ease-out"
          style={{
            transformOrigin: `${align.standOriginX}% ${align.standOriginY}%`,
            opacity: isCrouched ? 0 : 0.95,
            transform: isCrouched ? 'translate3d(0, 2.5%, 0)' : 'translate3d(0, 0, 0)',
          }}
        />
        <img
          src={crouchingSvg}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain drop-shadow-[0_0.35vh_0.9vh_rgba(0,0,0,0.9)] transition-[opacity,transform] duration-150 ease-out"
          style={{
            transformOrigin: `${align.crouchOriginX}% ${align.crouchOriginY}%`,
            opacity: isCrouched ? 0.95 : 0,
            transform: isCrouched
              ? `translate3d(${align.crouchOffsetX}%, ${align.crouchOffsetY}%, 0) scale(${crouchScale})`
              : `translate3d(${align.crouchOffsetX}%, ${align.crouchOffsetY - 2.5}%, 0) scale(${crouchScale})`,
          }}
        />
      </div>
    </div>
  );
}
