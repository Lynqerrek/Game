import { memo, useEffect, useRef } from 'react';
import type { EnemyAIState } from '../../engine/ai/SimpleEnemyAI';

interface EscalationMeterProps {
  enabled: boolean;
  state: EnemyAIState;
  level: number;
  tier: string;
  delta: -1 | 0 | 1;
  quietProgress?: number;
  quietRemainingSec?: number;
  cooling?: boolean;
  highMode?: boolean;
}

interface TierSegment {
  id: 'calm' | 'suspicious' | 'hunting' | 'paranoid';
  label: string;
  widthPct: number;
  activeText: string;
  markerColor: string;
}

const SEGMENTS: readonly TierSegment[] = [
  {
    id: 'calm',
    label: 'Calm',
    widthPct: 25,
    activeText: 'text-white/95',
    markerColor: 'rgba(248, 250, 252, 0.94)',
  },
  {
    id: 'suspicious',
    label: 'Alert',
    widthPct: 30,
    activeText: 'text-[#f3ecd8]',
    markerColor: 'rgba(243, 236, 216, 0.94)',
  },
  {
    id: 'hunting',
    label: 'Agitated',
    widthPct: 25,
    activeText: 'text-[#f2d3c4]',
    markerColor: 'rgba(242, 211, 196, 0.95)',
  },
  {
    id: 'paranoid',
    label: 'Deranged',
    widthPct: 20,
    activeText: 'text-[#f4baba]',
    markerColor: 'rgba(244, 186, 186, 0.96)',
  },
];

const VERTICAL_SEGMENTS: readonly TierSegment[] = [...SEGMENTS].reverse();

// Minimal hairline ticks aligned to segment boundaries (0%, 25%, 55%, 80%, 100%) + gentle midpoints
const TICKS: readonly { pct: number; major: boolean }[] = [
  { pct: 0, major: true },
  { pct: 12.5, major: false },
  { pct: 25, major: true },
  { pct: 40, major: false },
  { pct: 55, major: true },
  { pct: 67.5, major: false },
  { pct: 80, major: true },
  { pct: 90, major: false },
  { pct: 100, major: true },
];

const SHADOW_TEXT = '[text-shadow:0_1px_4px_rgba(0,0,0,0.95),0_0_9px_rgba(0,0,0,0.68)]';

const HIGH_SEGMENT_LABELS: Record<TierSegment['id'], string> = {
  calm: 'Chill',
  suspicious: 'Buzzed',
  hunting: 'Crazy',
  paranoid: 'Geeked',
};

function resolveStatus(
  enabled: boolean,
  state: EnemyAIState,
  tier: string,
  highMode: boolean,
): { label: string; color: string; alertActive: boolean } {
  if (!enabled) {
    return {
      label: 'Offline',
      color: 'rgba(226, 232, 240, 0.42)',
      alertActive: false,
    };
  }
  if (state === 'chase') {
    return {
      label: highMode ? 'Exposed' : 'Detected',
      color: '#f4baba',
      alertActive: true,
    };
  }
  if (state === 'search') {
    return {
      label: highMode ? 'They Know' : 'Searching',
      color: '#f3ecd8',
      alertActive: true,
    };
  }
  if (tier === 'paranoid') {
    return {
      label: highMode ? 'Geeked' : 'Deranged',
      color: '#f4baba',
      alertActive: true,
    };
  }
  if (tier === 'hunting') {
    return {
      label: highMode ? 'Crazy' : 'Agitated',
      color: '#f2d3c4',
      alertActive: true,
    };
  }
  if (tier === 'suspicious') {
    return {
      label: highMode ? 'Buzzed' : 'Alert',
      color: '#f3ecd8',
      alertActive: false,
    };
  }
  return {
    label: 'Undetected',
    color: 'rgba(248, 250, 252, 0.92)',
    alertActive: false,
  };
}

export const EscalationMeter = memo(function EscalationMeter({
  enabled,
  state,
  level,
  tier,
  delta,
  cooling = false,
  highMode = false,
}: EscalationMeterProps) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  const status = resolveStatus(enabled, state, tier, highMode);
  const needleColor = status.alertActive
    ? status.color
    : (SEGMENTS.find((s) => s.id === tier)?.markerColor ?? 'rgba(248, 250, 252, 0.94)');

  // Imperative refs for variable-speed burst-and-brake animation and directional arrows
  const fillRef = useRef<HTMLDivElement | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const axisRef = useRef<HTMLDivElement | null>(null);
  const statusTextRef = useRef<HTMLSpanElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const upArrowRef = useRef<HTMLDivElement | null>(null);
  const downArrowRef = useRef<HTMLDivElement | null>(null);
  const trackHeightRef = useRef<number>(0);

  const liveTrendRef = useRef<{
    enabled: boolean;
    delta: -1 | 0 | 1;
    cooling: boolean;
  }>({
    enabled,
    delta,
    cooling,
  });
  liveTrendRef.current = { enabled, delta, cooling };

  const animRef = useRef({
    displayLevel: clamped,
    targetLevel: clamped,
    velocity: 0,
    accelPhase: 0,
    blurPulse: 0,
    lastStatusKey: `${enabled}:${state}:${tier}`,
    lastFrameMs: 0,
    rafId: 0,
    running: false,
    lastMovingUp: null as boolean | null,
    lastMovingDown: null as boolean | null,
  });

  useEffect(() => {
    const anim = animRef.current;
    const applyArrows = (vel: number, val: number) => {
      const t = liveTrendRef.current;
      const movingUp = t.enabled && val < 0.995 && (vel > 0.008 || t.delta > 0);
      const movingDown =
        t.enabled &&
        val > 0.005 &&
        !movingUp &&
        (vel < -0.006 || t.cooling || t.delta < 0);

      if (movingUp !== anim.lastMovingUp && upArrowRef.current) {
        anim.lastMovingUp = movingUp;
        upArrowRef.current.style.opacity = movingUp ? '1' : '0';
        upArrowRef.current.style.visibility = movingUp ? 'visible' : 'hidden';
      }
      if (movingDown !== anim.lastMovingDown && downArrowRef.current) {
        anim.lastMovingDown = movingDown;
        downArrowRef.current.style.opacity = movingDown ? '1' : '0';
        downArrowRef.current.style.visibility = movingDown ? 'visible' : 'hidden';
      }
    };

    const applyVisuals = (val: number, vel: number) => {
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleY(${val})`;
      }
      if (needleRef.current) {
        const trackH = trackHeightRef.current;
        if (trackH > 0) {
          needleRef.current.style.transform = `translate3d(-50%, calc(50% - ${val * trackH}px), 0)`;
        }
      }
      applyArrows(vel, val);
    };

    const prevTarget = anim.targetLevel;
    const jumpSize = Math.abs(clamped - prevTarget);
    anim.targetLevel = clamped;

    const statusKey = `${enabled}:${state}:${tier}`;
    if (statusKey !== anim.lastStatusKey) {
      anim.lastStatusKey = statusKey;
      anim.blurPulse = Math.max(anim.blurPulse, 0.95);
    } else if (jumpSize >= 0.015) {
      anim.blurPulse = Math.max(anim.blurPulse, Math.min(0.85, 0.3 + jumpSize * 2.4));
    }

    if (jumpSize >= 0.008) {
      anim.accelPhase = Math.max(0.15, anim.accelPhase * 0.45);
    }

    applyArrows(anim.velocity, anim.displayLevel);

    const tick = (nowMs: number) => {
      const dt = anim.lastFrameMs > 0 ? Math.min(0.05, (nowMs - anim.lastFrameMs) / 1000) : 0.016;
      anim.lastFrameMs = nowMs;

      const diff = anim.targetLevel - anim.displayLevel;
      const dist = Math.abs(diff);
      const isRising = diff > 0;

      anim.accelPhase = Math.min(1, anim.accelPhase + dt * (isRising ? 3.8 : 2.2));
      const rampUp = 0.42 + 0.58 * (anim.accelPhase * anim.accelPhase);

      const distanceBoost = 1 + Math.min(2.6, Math.pow(dist * 7.5, 1.18));
      const stiffness = (isRising ? 15 : 9.5) * rampUp * distanceBoost;
      const damping = isRising ? 7.6 + Math.min(3.5, distanceBoost) : 7.2;

      const force = diff * stiffness - anim.velocity * damping;
      anim.velocity += force * dt;
      anim.displayLevel += anim.velocity * dt;

      if (anim.displayLevel <= 0) {
        anim.displayLevel = 0;
        if (anim.velocity < 0) anim.velocity = 0;
      } else if (anim.displayLevel >= 1) {
        anim.displayLevel = 1;
        if (anim.velocity > 0) anim.velocity = 0;
      }

      if (dist < 0.0005 && Math.abs(anim.velocity) < 0.004) {
        anim.displayLevel = anim.targetLevel;
        anim.velocity = 0;
        anim.accelPhase = 0;
      }

      anim.blurPulse *= Math.exp(-dt * 8.8);
      if (anim.blurPulse < 0.03) anim.blurPulse = 0;

      applyVisuals(anim.displayLevel, anim.velocity);

      const settled =
        anim.displayLevel === anim.targetLevel && anim.velocity === 0 && anim.blurPulse === 0;
      if (settled) {
        anim.running = false;
        anim.lastFrameMs = 0;
        anim.rafId = 0;
        applyVisuals(anim.targetLevel, 0);
        return;
      }
      anim.rafId = requestAnimationFrame(tick);
    };

    if (!anim.running) {
      anim.running = true;
      anim.lastFrameMs = 0;
      anim.rafId = requestAnimationFrame(tick);
    }
  }, [clamped, cooling, delta, enabled, state, tier]);

  useEffect(() => {
    const anim = animRef.current;
    const axisEl = axisRef.current;
    const updateTrackHeight = () => {
      if (!axisEl) return;
      const h = axisEl.clientHeight;
      if (h > 0) {
        trackHeightRef.current = h;
        if (needleRef.current) {
          needleRef.current.style.transform = `translate3d(-50%, calc(50% - ${anim.displayLevel * h}px), 0)`;
        }
      }
    };
    updateTrackHeight();
    const ro = typeof ResizeObserver !== 'undefined' && axisEl ? new ResizeObserver(updateTrackHeight) : null;
    if (ro && axisEl) ro.observe(axisEl);
    return () => {
      ro?.disconnect();
      if (anim.rafId) {
        cancelAnimationFrame(anim.rafId);
        anim.rafId = 0;
        anim.running = false;
      }
    };
  }, []);

  const initialRising = enabled && delta > 0 && clamped < 0.995;
  const initialFalling = enabled && !initialRising && (cooling || delta < 0) && clamped > 0.005;
  const isCalmIdle = !enabled || (tier === 'calm' && state === 'patrol' && delta <= 0);

  return (
    <div
      className="font-fell-sc @container pointer-events-none fixed left-[calc(2.2vh_-_min(27vh,22vw)*0.06)] top-[calc(2.2vh+min(27vh,22vw)+1.1vh)] z-20 flex w-[calc(min(27vh,22vw)*0.62)] flex-col select-none"
      aria-label={`Enemy escalation ${tier}`}
    >
      {/* Minimal bare status label with faint hairline underline */}
      <div className="flex items-center justify-center gap-[3.5cqw] border-b border-white/20 pb-[2.8cqw] drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
        {status.alertActive &&
          (enabled && state === 'search' ? (
            <svg
              viewBox="0 0 12 18"
              className="esc-alert-breathe h-[9cqw] w-[6cqw] shrink-0"
              style={{ color: status.color }}
              aria-hidden="true"
            >
              <path
                d="M2.2 5.4 C2.2 2.4 4.1 1.2 6.2 1.2 C8.5 1.2 10.1 2.7 10.1 4.9 C10.1 7.0 8.5 8.0 7.1 8.9 C6.3 9.4 6.0 10.1 6.0 11.4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <circle cx="6" cy="15.2" r="1.6" fill="currentColor" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 10 18"
              className="esc-alert-breathe h-[9cqw] w-[5cqw] shrink-0"
              style={{ color: status.color }}
              aria-hidden="true"
            >
              <polygon points="5,0.5 7,1.5 6.2,11.5 3.8,11.5 3,1.5" fill="currentColor" />
              <circle cx="5" cy="15.2" r="1.6" fill="currentColor" />
            </svg>
          ))}
        <span
          ref={statusTextRef}
          className={`whitespace-nowrap text-[10.5cqw] leading-none tracking-[0.12em] transition-colors duration-300 ${SHADOW_TEXT} ${
            status.alertActive ? 'esc-alert-breathe' : ''
          }`}
          style={{ color: status.color }}
        >
          {status.label}
        </span>
      </div>

      {/* Minimal vertical hairline gauge + bare floating tier labels */}
      <div
        ref={viewportRef}
        className={`mt-[4.5cqw] flex h-[126cqw] w-full items-stretch justify-center gap-[6cqw] transition-opacity duration-1000 ease-out ${
          isCalmIdle ? 'opacity-35' : 'opacity-100'
        }`}
      >
        {/* Left delicate hairline axis */}
        <div ref={axisRef} className="relative w-[16cqw] shrink-0">
          {/* Thin faded vertical rail */}
          <div
            className="absolute inset-y-0 left-1/2 w-[1.1cqw] -translate-x-1/2 bg-white/22 shadow-[0_0_5px_rgba(0,0,0,0.9)]"
            aria-hidden="true"
          >
            {/* Rising bone-white level line (GPU scaleY transform, zero layout reflow) */}
            <div
              ref={fillRef}
              className="absolute inset-0 origin-bottom will-change-transform transition-colors duration-300"
              style={{
                transform: `scaleY(${clamped})`,
                backgroundColor: needleColor,
                boxShadow: '0 0 4px rgba(0,0,0,0.7)',
              }}
            />
          </div>

          {/* Spare hairline tick marks */}
          {TICKS.map((t) => (
            <span
              key={t.pct}
              className="absolute left-1/2 -translate-x-1/2 translate-y-1/2 shadow-[0_0_3px_rgba(0,0,0,0.9)]"
              style={{
                bottom: `${t.pct}%`,
                height: t.major ? '0.9cqw' : '0.6cqw',
                width: t.major ? '6cqw' : '3cqw',
                backgroundColor: t.major
                  ? 'rgba(248, 250, 252, 0.62)'
                  : 'rgba(248, 250, 252, 0.28)',
              }}
              aria-hidden="true"
            />
          ))}

          {/* Sliding minimal needle + subtle directional chevrons (GPU translate3d, zero layout reflow) */}
          <div
            ref={needleRef}
            className="absolute bottom-0 left-1/2 z-10 will-change-transform"
            style={{
              transform: 'translate3d(-50%, 50%, 0)',
            }}
          >
            <div className="relative flex items-center justify-center">
              <div
                ref={upArrowRef}
                className="absolute right-[calc(100%+2.5cqw)] bottom-[0.6cqw] flex items-center transition-opacity duration-150"
                style={{
                  color: needleColor,
                  opacity: initialRising ? 1 : 0,
                  visibility: initialRising ? 'visible' : 'hidden',
                }}
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 10 14"
                  className="esc-trend-up h-[6.5cqw] w-[4.8cqw] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                >
                  <polyline
                    points="1.5,5.5 5,2 8.5,5.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points="1.5,11 5,7.5 8.5,11"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div
                ref={downArrowRef}
                className="absolute right-[calc(100%+2.5cqw)] top-[0.6cqw] flex items-center transition-opacity duration-150"
                style={{
                  color: 'rgba(226, 232, 240, 0.78)',
                  opacity: initialFalling ? 1 : 0,
                  visibility: initialFalling ? 'visible' : 'hidden',
                }}
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 10 14"
                  className="esc-trend-down h-[6.5cqw] w-[4.8cqw] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                >
                  <polyline
                    points="1.5,3 5,6.5 8.5,3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points="1.5,8.5 5,12 8.5,8.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              {/* Minimal diamond-tip marker pointing toward tier labels */}
              <svg
                viewBox="0 0 14 8"
                className="h-[4.8cqw] w-[9.5cqw] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]"
                aria-hidden="true"
              >
                <polygon
                  points="1,4 4.5,1 13,4 4.5,7"
                  fill={needleColor}
                  className="transition-colors duration-300"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Right bare floating serif tier labels aligned to hairline brackets */}
        <div className="flex flex-1 flex-col">
          {VERTICAL_SEGMENTS.map((seg) => {
            const isActive = enabled && seg.id === tier;
            return (
              <div
                key={seg.id}
                style={{ flexGrow: seg.widthPct, flexBasis: 0 }}
                className="flex items-center gap-[3.5cqw]"
              >
                <span
                  className="h-[0.9cqw] w-[4.5cqw] shrink-0 transition-[opacity,transform,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shadow-[0_0_3px_rgba(0,0,0,0.9)]"
                  style={{
                    backgroundColor: seg.markerColor,
                    opacity: isActive ? 0.92 : 0,
                    transform: isActive ? 'scaleX(1)' : 'scaleX(0.25)',
                    transformOrigin: 'left center',
                  }}
                  aria-hidden="true"
                />
                <span
                  className={`whitespace-nowrap text-[10.8cqw] leading-none tracking-[0.14em] transition-[color,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${SHADOW_TEXT} ${
                    isActive ? `${seg.activeText} opacity-100 translate-x-[0.8cqw]` : 'text-white/35'
                  }`}
                >
                  {highMode ? HIGH_SEGMENT_LABELS[seg.id] : seg.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
