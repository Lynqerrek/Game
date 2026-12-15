import { memo, useEffect, useState } from 'react';
import crouchingSvg from '../../assets/2d/crouching.svg';
import fallingSvg from '../../assets/2d/falling.svg';
import standingSvg from '../../assets/2d/standing.svg';
import { Alignment, DEFAULT_ALIGNMENT, measureSvgFromFile } from './svgMetrics';

interface PostureHudProps {
  isCrouched: boolean;
  isFalling?: boolean;
  isHardLanding?: boolean;
  isHidden?: boolean;
}

export const PostureHud = memo(function PostureHud({
  isCrouched,
  isFalling = false,
  isHardLanding = false,
  isHidden = false,
}: PostureHudProps) {
  const [align, setAlign] = useState<Alignment>(DEFAULT_ALIGNMENT);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      measureSvgFromFile(standingSvg),
      measureSvgFromFile(crouchingSvg),
      measureSvgFromFile(fallingSvg),
    ]).then(([stand, crouch, fall]) => {
      if (cancelled || !stand || !crouch || !fall) return;
      setAlign({
        standOriginX: (stand.centerX / stand.viewW) * 100,
        standOriginY: (stand.bottomY / stand.viewH) * 100,
        crouchOriginX: (crouch.centerX / crouch.viewW) * 100,
        crouchOriginY: (crouch.bottomY / crouch.viewH) * 100,
        crouchOffsetX: ((stand.centerX - crouch.centerX) / crouch.viewW) * 100,
        crouchOffsetY: ((stand.bottomY - crouch.bottomY) / crouch.viewH) * 100,
        fallOriginX: (fall.centerX / fall.viewW) * 100,
        fallOriginY: (fall.bottomY / fall.viewH) * 100,
        fallOffsetX: ((stand.centerX - fall.centerX) / fall.viewW) * 100 + 8,
        fallOffsetY: ((stand.bottomY - fall.bottomY) / fall.viewH) * 100,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const posture = isFalling ? 'falling' : isCrouched || isHardLanding ? 'crouching' : 'standing';
  const crouchScale = 0.78;
  const fallScale = 1.32;
  const iconClass =
    'absolute inset-0 h-full w-full object-contain drop-shadow-[0_0.35vh_0.9vh_rgba(0,0,0,0.9)] transition-[opacity,transform] duration-150 ease-out';

  return (
    <div
      className={`pointer-events-none fixed top-[2.2vh] left-[2.2vh] z-20 select-none transition-[opacity,transform] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isHidden ? 'duration-[800ms] delay-100' : 'duration-200 delay-0'
      }`}
      style={{
        transformOrigin: '30% 65%',
        opacity: isHidden ? 0 : 1,
        transform: isHidden
          ? 'translate3d(-1.4vh, 1.8vh, 0) scale(0.84)'
          : 'translate3d(0, 0, 0) scale(1)',
      }}
      aria-hidden={isHidden}
      aria-label={`${posture} posture`}
    >
      <div className="relative h-[min(27vh,22vw)] w-[calc(min(27vh,22vw)*0.5)]">
        <img
          src={standingSvg}
          alt=""
          draggable={false}
          className={iconClass}
          style={{
            transformOrigin: `${align.standOriginX}% ${align.standOriginY}%`,
            opacity: posture === 'standing' ? 0.95 : 0,
            transform:
              posture === 'standing'
                ? 'translate3d(0, 0, 0)'
                : `translate3d(0, ${posture === 'falling' ? '-3%' : '2.5%'}, 0)`,
          }}
        />
        <img
          src={crouchingSvg}
          alt=""
          draggable={false}
          className={iconClass}
          style={{
            transformOrigin: `${align.crouchOriginX}% ${align.crouchOriginY}%`,
            opacity: posture === 'crouching' ? 0.95 : 0,
            transform: `translate3d(${align.crouchOffsetX}%, ${
              posture === 'crouching' ? align.crouchOffsetY : align.crouchOffsetY - 2.5
            }%, 0) scale(${crouchScale})`,
          }}
        />
        <img
          src={fallingSvg}
          alt=""
          draggable={false}
          className={iconClass}
          style={{
            transformOrigin: `${align.fallOriginX}% ${align.fallOriginY}%`,
            opacity: posture === 'falling' ? 0.95 : 0,
            transform:
              posture === 'falling'
                ? `translate3d(${align.fallOffsetX}%, ${align.fallOffsetY}%, 0) scale(${fallScale})`
                : `translate3d(${align.fallOffsetX}%, ${align.fallOffsetY - 4}%, 0) scale(${
                    fallScale * 0.9
                  }) rotate(-6deg)`,
          }}
        />
      </div>
    </div>
  );
});
