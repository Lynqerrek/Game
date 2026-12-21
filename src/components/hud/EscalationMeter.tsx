import { memo } from 'react';
import type { EnemyAIState } from '../../engine/ai/SimpleEnemyAI';

interface EscalationMeterProps {
  enabled: boolean;
  state: EnemyAIState;
  level: number;
  tier: string;
  delta: -1 | 0 | 1;
}

interface TierSegment {
  id: 'calm' | 'suspicious' | 'hunting' | 'paranoid';
  label: string;
  widthPct: number;
  activeBorder: string;
  activeText: string;
  activeBg: string;
  activeGlow: string;
  markerColor: string;
}

const SEGMENTS: readonly TierSegment[] = [
  {
    id: 'calm',
    label: 'Calm',
    widthPct: 25,
    activeBorder: 'border-[#2f9d57]',
    activeText: 'text-[#39ff7f]',
    activeBg: 'bg-[#04180c]/88',
    activeGlow: 'drop-shadow-[0_0_5px_rgba(57,255,127,0.55)]',
    markerColor: '#39ff7f',
  },
  {
    id: 'suspicious',
    label: 'Alert',
    widthPct: 30,
    activeBorder: 'border-[#a68323]',
    activeText: 'text-[#ffd24c]',
    activeBg: 'bg-[#1a1303]/88',
    activeGlow: 'drop-shadow-[0_0_5px_rgba(255,210,76,0.5)]',
    markerColor: '#ffd24c',
  },
  {
    id: 'hunting',
    label: 'Hunt',
    widthPct: 25,
    activeBorder: 'border-[#b85a1c]',
    activeText: 'text-[#ff8330]',
    activeBg: 'bg-[#1d0c04]/88',
    activeGlow: 'drop-shadow-[0_0_5px_rgba(255,131,48,0.55)]',
    markerColor: '#ff8330',
  },
  {
    id: 'paranoid',
    label: 'Max',
    widthPct: 20,
    activeBorder: 'border-[#aa2c36]',
    activeText: 'text-[#ff4151]',
    activeBg: 'bg-[#1b0507]/88',
    activeGlow: 'drop-shadow-[0_0_6px_rgba(255,65,81,0.65)]',
    markerColor: '#ff4151',
  },
];

// Wide tape scrolled horizontally inside the viewport so only the active tier + neighbor edge(s) appear.
const TAPE_SCALE = 2.6;
const TAPE_WIDTH_PCT = TAPE_SCALE * 100; // 260%
const MAX_SHIFT_TAPE_PCT = ((TAPE_SCALE - 1) / TAPE_SCALE) * 100; // ~61.538% of tape width

// Major ticks aligned cleanly to segment boundaries (0%, 25%, 55%, 80%, 100% of tape)
const MAJOR_TICKS = new Set([0, 10, 22, 32, 40]);
const TOTAL_TICKS = 41;

function resolveStatus(
  enabled: boolean,
  state: EnemyAIState,
  tier: string,
): { label: string; color: string; border: string; glow: string; alertActive: boolean } {
  if (!enabled) {
    return {
      label: 'OFFLINE',
      color: '#6e7b8a',
      border: 'border-[#2f3944]',
      glow: 'none',
      alertActive: false,
    };
  }
  if (state === 'chase') {
    return {
      label: 'DETECTED',
      color: '#ff4252',
      border: 'border-[#8f2930]',
      glow: '0 0 8px rgba(255, 66, 82, 0.55)',
      alertActive: true,
    };
  }
  if (state === 'search') {
    return {
      label: 'SEARCHING',
      color: '#ffae2b',
      border: 'border-[#8a6121]',
      glow: '0 0 7px rgba(255, 174, 43, 0.45)',
      alertActive: true,
    };
  }
  if (tier === 'paranoid') {
    return {
      label: 'PARANOID',
      color: '#ff4252',
      border: 'border-[#7c272e]',
      glow: '0 0 6px rgba(255, 66, 82, 0.45)',
      alertActive: true,
    };
  }
  if (tier === 'hunting') {
    return {
      label: 'HOSTILE',
      color: '#ff8533',
      border: 'border-[#87441c]',
      glow: '0 0 6px rgba(255, 133, 51, 0.4)',
      alertActive: true,
    };
  }
  if (tier === 'suspicious') {
    return {
      label: 'SUSPICIOUS',
      color: '#ffd24c',
      border: 'border-[#755f20]',
      glow: '0 0 5px rgba(255, 210, 76, 0.35)',
      alertActive: false,
    };
  }
  return {
    label: 'UNDETECTED',
    color: '#39ff7f',
    border: 'border-[#205936]',
    glow: '0 0 5px rgba(57, 255, 127, 0.3)',
    alertActive: false,
  };
}

export const EscalationMeter = memo(function EscalationMeter({
  enabled,
  state,
  level,
  tier,
  delta,
}: EscalationMeterProps) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  const pct = clamped * 100;
  // Shifts tape left smoothly from 0% to -MAX_SHIFT_TAPE_PCT so marker, ticks & tier boxes stay locked together.
  const tapeShiftPct = -(clamped * MAX_SHIFT_TAPE_PCT);
  const status = resolveStatus(enabled, state, tier);
  const needleColor = status.alertActive
    ? '#ff4252'
    : (SEGMENTS.find((s) => s.id === tier)?.markerColor ?? '#39ff7f');
  const showRising = enabled && delta > 0 && clamped < 0.995;
  const showFalling = enabled && delta < 0 && clamped > 0.005;

  return (
    <div
      className="font-tactical pointer-events-none fixed top-[min(1.8vh,1.5vw)] left-1/2 z-20 w-[clamp(220px,24vw,320px)] -translate-x-1/2 select-none"
      aria-label={`Enemy escalation ${Math.round(pct)}% (${tier})`}
    >
      {/* Top alert status box matching screenshot */}
      <div
        className={`flex items-center gap-2 rounded-[2px] border bg-black/80 px-2.5 py-[3.5px] backdrop-blur-[2px] transition-[border-color,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${status.border}`}
        style={{
          boxShadow: status.alertActive ? 'inset 0 0 12px rgba(255, 66, 82, 0.14)' : 'none',
        }}
      >
        <svg
          width="17"
          height="16"
          viewBox="0 0 22 20"
          className={`shrink-0 transition-[filter,transform] duration-300 ${status.alertActive ? 'esc-alert-breathe' : ''}`}
          style={{ filter: status.glow !== 'none' ? `drop-shadow(${status.glow})` : undefined }}
          aria-hidden="true"
        >
          <path
            d="M7 1H15V6L21 12L14 19H8L1 12L7 6V1Z"
            fill={status.color}
            className="transition-colors duration-300"
          />
          <rect x="9.8" y="3.8" width="2.4" height="7.6" fill="#050608" />
          <rect x="9.8" y="13.2" width="2.4" height="2.6" fill="#050608" />
        </svg>
        <span
          className={`text-[clamp(11px,1.5vh,14px)] font-bold leading-none tracking-[0.18em] transition-[color,text-shadow] duration-300 ${status.alertActive ? 'esc-alert-breathe' : ''}`}
          style={{
            color: status.color,
            textShadow: status.glow !== 'none' ? status.glow : undefined,
          }}
        >
          {status.label}
        </span>
      </div>

      {/* Horizontally scrolling ruler + sliding marker + tier tape viewport */}
      <div className="relative mt-[2px] overflow-hidden">
        <div
          className="will-change-transform transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${TAPE_WIDTH_PCT}%`,
            transform: `translateX(${tapeShiftPct}%)`,
          }}
        >
          {/* Ruler tick track locked to tape coordinates */}
          <div className="relative h-[18px] w-full bg-gradient-to-b from-black/62 to-black/78">
            <div
              className="absolute bottom-[5px] z-10 -translate-x-1/2 transition-[left] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ left: `clamp(4px, ${pct}%, calc(100% - 4px))` }}
            >
              <div className="relative flex flex-col items-center">
                {showRising && (
                  <div
                    className="esc-trend-right absolute right-[8px] bottom-[2px] flex items-center"
                    style={{ color: needleColor }}
                    aria-hidden="true"
                  >
                    <svg width="11" height="10" viewBox="0 0 12 10">
                      <polygon points="0,1 5,5 0,9" fill="currentColor" />
                      <polygon points="5.5,1 10.5,5 5.5,9" fill="currentColor" />
                    </svg>
                  </div>
                )}
                {showFalling && (
                  <div
                    className="esc-trend-left absolute left-[8px] bottom-[2px] flex items-center"
                    style={{ color: '#8ab8d4' }}
                    aria-hidden="true"
                  >
                    <svg width="11" height="10" viewBox="0 0 12 10">
                      <polygon points="11,1 6,5 11,9" fill="currentColor" />
                      <polygon points="5.5,1 0.5,5 5.5,9" fill="currentColor" />
                    </svg>
                  </div>
                )}
                <svg
                  width="6"
                  height="13"
                  viewBox="0 0 6 13"
                  style={{
                    filter: `drop-shadow(0 0 4px ${needleColor})`,
                  }}
                  aria-hidden="true"
                >
                  <polygon
                    points="1,0 5,0 4.2,8.5 1.8,8.5"
                    fill={needleColor}
                    className="transition-colors duration-300"
                  />
                  <rect
                    x="1.8"
                    y="10"
                    width="2.4"
                    height="2.4"
                    fill={needleColor}
                    className="transition-colors duration-300"
                  />
                </svg>
              </div>
            </div>

            {Array.from({ length: TOTAL_TICKS }, (_, idx) => {
              const isMajor = MAJOR_TICKS.has(idx);
              const leftPct = (idx / (TOTAL_TICKS - 1)) * 100;
              return (
                <span
                  key={idx}
                  className="absolute bottom-[1px] -translate-x-1/2"
                  style={{
                    left: `${leftPct}%`,
                    width: isMajor ? '2px' : '1px',
                    height: isMajor ? '5px' : '2px',
                    backgroundColor: isMajor
                      ? 'rgba(241, 245, 249, 0.95)'
                      : 'rgba(180, 198, 214, 0.52)',
                  }}
                  aria-hidden="true"
                />
              );
            })}
          </div>

          {/* Scrolling segmented tier strip — shows active tier + peeking neighbor edge(s) */}
          <div className="flex w-full gap-[2px]">
            {SEGMENTS.map((seg) => {
              const isActive = enabled && seg.id === tier;
              return (
                <div
                  key={seg.id}
                  style={{ width: `${seg.widthPct}%` }}
                  className={`relative flex h-[24px] items-center justify-center overflow-hidden rounded-[2px] border text-[clamp(10px,1.4vh,13px)] font-semibold leading-none tracking-[0.08em] backdrop-blur-[2px] transition-[border-color,background-color,color,filter] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isActive
                      ? `${seg.activeBorder} ${seg.activeBg} ${seg.activeText} ${seg.activeGlow}`
                      : 'border-[#2d333b] bg-black/75 text-[#596471]'
                  }`}
                >
                  <span
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      backgroundColor: seg.markerColor,
                      opacity: isActive ? 0.85 : 0,
                      transform: isActive ? 'scaleX(1)' : 'scaleX(0.3)',
                    }}
                    aria-hidden="true"
                  />
                  {seg.label}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Diagonal hatch strip */}
      <div className="esc-hatch-strip mt-[2px] h-[7px] w-full bg-black/45" aria-hidden="true" />

      {/* Bottom caption */}
      <div className="mt-[2px] text-center text-[clamp(8.5px,1.1vh,10.5px)] font-semibold leading-none tracking-[0.18em] text-[#b4d2e8] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
        ENEMY ESCALATION
      </div>
    </div>
  );
});
