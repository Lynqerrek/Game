import { useEffect, useState } from 'react';
import standingSvg from '../assets/2d/standing.svg';
import crouchingSvg from '../assets/2d/crouching.svg';

interface SvgMetrics {
  viewW: number;
  viewH: number;
  centerX: number;
  bottomY: number;
}

interface Alignment {
  standOriginX: number;
  standOriginY: number;
  crouchOriginX: number;
  crouchOriginY: number;
  crouchOffsetX: number;
  crouchOffsetY: number;
}

const DEFAULT_ALIGNMENT: Alignment = {
  standOriginX: 50,
  standOriginY: 99.8,
  crouchOriginX: 50,
  crouchOriginY: 90.4,
  crouchOffsetX: 0,
  crouchOffsetY: 9.4,
};

async function measureSvgFromFile(url: string): Promise<SvgMetrics | null> {
  try {
    const res = await fetch(url);
    const text = await res.text();
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    if (!svg) return null;

    const vbAttr = svg.getAttribute('viewBox');
    const vbNums = vbAttr ? vbAttr.trim().split(/[\s,]+/).map(Number) : [0, 0, 256, 512];
    const viewW = vbNums[2] || 256;
    const viewH = vbNums[3] || 512;

    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;left:-99999px;top:-99999px;width:256px;height:512px;visibility:hidden;pointer-events:none;';
    const clone = document.importNode(svg, true);
    host.appendChild(clone);
    document.body.appendChild(host);

    const graphic = clone.querySelector('path, g, rect, circle, polygon') as SVGGraphicsElement | null;
    const bbox = graphic?.getBBox();
    document.body.removeChild(host);

    if (!bbox || bbox.height <= 0) return null;
    return {
      viewW,
      viewH,
      centerX: bbox.x + bbox.width * 0.5,
      bottomY: bbox.y + bbox.height,
    };
  } catch {
    return null;
  }
}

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
            transform: isCrouched
              ? 'translate3d(0, 6%, 0) scale(0.94)'
              : 'translate3d(0, 0, 0) scale(1)',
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
              : `translate3d(${align.crouchOffsetX}%, ${align.crouchOffsetY - 6}%, 0) scale(${crouchScale * 1.04})`,
          }}
        />
      </div>
    </div>
  );
}
