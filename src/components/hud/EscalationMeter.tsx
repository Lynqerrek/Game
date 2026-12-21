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
    activeGlow: '[text-shadow:0_0_3px_rgba(57,255,127,0.35)] shadow-[inset_0_0_10px_rgba(57,255,127,0.12)]',
    markerColor: '#39ff7f',
  },
  {
    id: 'suspicious',
    label: 'Alert',
    widthPct: 30,
    activeBorder: 'border-[#a68323]',
    activeText: 'text-[#ffd24c]',
    activeBg: 'bg-[#1a1303]/90',
    activeGlow: '[text-shadow:0_0_3px_rgba(255,210,76,0.35)] shadow-[inset_0_0_10px_rgba(255,210,76,0.12)]',
    markerColor: '#ffd24c',
  },
  {
    id: 'hunting',
    label: 'Hunt',
    widthPct: 25,
    activeBorder: 'border-[#b85a1c]',
    activeText: 'text-[#ff8330]',
    activeBg: 'bg-[#1d0c04]/90',
    activeGlow: '[text-shadow:0_0_3px_rgba(255,131,48,0.38)] shadow-[inset_0_0_10px_rgba(255,131,48,0.14)]',
    markerColor: '#ff8330',
  },
  {
    id: 'paranoid',
    label: 'Max',
    widthPct: 20,
    activeBorder: 'border-[#aa2c36]',
    activeText: 'text-[#ff4151]',
    activeBg: 'bg-[#1b0507]/90',
    activeGlow: '[text-shadow:0_0_4px_rgba(255,65,81,0.42)] shadow-[inset_0_0_12px_rgba(255,65,81,0.16)]',
    markerColor: '#ff4151',
  },
];

// Wide tape scrolled horizontally inside the viewport so only the active tier + neighbor edge(s) appear.
const TAPE_SCALE = 2.8;
const TAPE_WIDTH_PCT = TAPE_SCALE * 100; // 280%
const MAX_SHIFT_TAPE_PCT = ((TAPE_SCALE - 1) / TAPE_SCALE) * 100; // ~64.286% of tape width

// Major ticks aligned cleanly to segment boundaries (0%, 25%, 55%, 80%, 100% of tape)
const MAJOR_TICKS = new Set([0, 15, 33, 48, 60]);
const TOTAL_TICKS = 61;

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
  cooling = false,
}: EscalationMeterProps) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  const status = resolveStatus(enabled, state, tier);
  const needleColor = status.alertActive
    ? '#ff4252'
    : (SEGMENTS.find((s) => s.id === tier)?.markerColor ?? '#39ff7f');

  // Imperative refs for variable-speed burst-and-brake animation, slight blur, and directional arrows
  const tapeRef = useRef<HTMLDivElement | null>(null);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const statusTextRef = useRef<HTMLSpanElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const upArrowRef = useRef<HTMLDivElement | null>(null);
  const downArrowRef = useRef<HTMLDivElement | null>(null);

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
  });

  useEffect(() => {
    const applyArrows = (vel: number, val: number) => {
      const t = liveTrendRef.current;
      const movingUp = t.enabled && val < 0.995 && (vel > 0.008 || t.delta > 0);
      const movingDown =
        t.enabled &&
        val > 0.005 &&
        !movingUp &&
        (vel < -0.006 || t.cooling || t.delta < 0);

      // Control outer wrapper visibility & opacity so inner keyframe animation never leaks a hidden arrow.
      if (upArrowRef.current) {
        upArrowRef.current.style.opacity = movingUp ? '1' : '0';
        upArrowRef.current.style.visibility = movingUp ? 'visible' : 'hidden';
      }
      if (downArrowRef.current) {
        downArrowRef.current.style.opacity = movingDown ? '1' : '0';
        downArrowRef.current.style.visibility = movingDown ? 'visible' : 'hidden';
      }
    };

    const applyVisuals = (val: number, tapeBlurPx: number, textBlurPx: number, vel: number) => {
      const shiftPct = -(val * MAX_SHIFT_TAPE_PCT);
      const pct = val * 100;
      if (tapeRef.current) {
        tapeRef.current.style.transform = `translateX(${shiftPct}%)`;
      }
      if (needleRef.current) {
        needleRef.current.style.left = `clamp(2cqw, ${pct}%, calc(100% - 2cqw))`;
      }
      if (viewportRef.current) {
        const active = tapeBlurPx > 0.04;
        viewportRef.current.style.willChange = active ? 'filter' : '';
        viewportRef.current.style.filter = active ? `blur(${tapeBlurPx.toFixed(2)}px)` : '';
      }
      if (statusTextRef.current) {
        const active = textBlurPx > 0.04;
        statusTextRef.current.style.willChange = active ? 'filter' : '';
        statusTextRef.current.style.filter = active ? `blur(${textBlurPx.toFixed(2)}px)` : '';
      }
      applyArrows(vel, val);
    };

    const anim = animRef.current;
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

      // Variable speed: accelerates into the move, surges faster on bigger jumps, then brakes to a stop.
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

      const speedBlur = Math.min(0.65, Math.abs(anim.velocity) * 1.25);
      const tapeBlur = Math.min(0.75, Math.max(speedBlur, anim.blurPulse * 0.55));
      const textBlur = 0;

      applyVisuals(anim.displayLevel, tapeBlur, textBlur, anim.velocity);

      const settled =
        anim.displayLevel === anim.targetLevel && anim.velocity === 0 && anim.blurPulse === 0;
      if (settled) {
        anim.running = false;
        anim.lastFrameMs = 0;
        anim.rafId = 0;
        applyVisuals(anim.targetLevel, 0, 0, 0);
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
    return () => {
      if (anim.rafId) {
        cancelAnimationFrame(anim.rafId);
        anim.rafId = 0;
        anim.running = false;
      }
    };
  }, []);

  const initialShiftPct = -(clamped * MAX_SHIFT_TAPE_PCT);
  const initialPct = clamped * 100;
  const initialRising = enabled && delta > 0 && clamped < 0.995;
  const initialFalling = enabled && !initialRising && (cooling || delta < 0) && clamped > 0.005;

  return (
    <div
      className="font-tactical @container pointer-events-none fixed left-[calc(2.2vh_-_min(27vh,22vw)*0.06)] top-[calc(2.2vh+min(27vh,22vw)+0.6vh)] z-20 w-[calc(min(27vh,22vw)*0.62)] select-none"
      aria-label={`Enemy escalation ${tier}`}
    >
      {/* Top alert status box */}
      <div
        className={`flex items-center justify-center gap-[4cqw] rounded-[2cqw] border bg-black/92 px-[3.5cqw] py-[3cqw] transition-[border-color,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${status.border}`}
        style={{
          boxShadow: status.alertActive ? 'inset 0 0 8px rgba(255, 66, 82, 0.2)' : 'none',
        }}
      >
        <svg
          width="11"
          height="10"
          viewBox="0 0 22 20"
          className={`h-[9.5cqw] w-[10.5cqw] shrink-0 transition-[filter,transform] duration-300 ${status.alertActive ? 'esc-alert-breathe' : ''}`}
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
          ref={statusTextRef}
          className={`whitespace-nowrap text-[9.5cqw] font-bold leading-none tracking-[0.04em] transition-[color,text-shadow] duration-300 ${status.alertActive ? 'esc-alert-breathe' : ''}`}
          style={{
            color: status.color,
            textShadow: status.glow !== 'none' ? `0 0 2px ${status.color}88` : undefined,
          }}
        >
          {status.label}
        </span>
      </div>

      {/* Horizontally scrolling ruler + sliding marker + tier tape viewport */}
      <div
        ref={viewportRef}
        className="relative mt-[1.5cqw] overflow-hidden rounded-[2cqw]"
      >
        <div
          ref={tapeRef}
          className="will-change-transform"
          style={{
            width: `${TAPE_WIDTH_PCT}%`,
            transform: `translateX(${initialShiftPct}%)`,
          }}
        >
          {/* Ruler tick track locked to tape coordinates */}
          <div className="relative h-[8.5cqw] w-full bg-gradient-to-b from-black/80 to-black/92">
            <div
              ref={needleRef}
              className="absolute bottom-[1.4cqw] z-10 -translate-x-1/2"
              style={{ left: `clamp(2cqw, ${initialPct}%, calc(100% - 2cqw))` }}
            >
              <div className="relative flex flex-col items-center">
                {/* Outer wrapper gates visibility/opacity independently of inner keyframe animation */}
                <div
                  ref={upArrowRef}
                  className="absolute left-[4.2cqw] bottom-[0.8cqw] flex items-center transition-opacity duration-150"
                  style={{
                    color: needleColor,
                    opacity: initialRising ? 1 : 0,
                    visibility: initialRising ? 'visible' : 'hidden',
                  }}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 14 10" className="esc-trend-right h-[5.8cqw] w-[7.2cqw]">
                    <polygon points="0,1 5.5,5 0,9" fill="currentColor" />
                    <polygon points="6.5,1 12,5 6.5,9" fill="currentColor" />
                  </svg>
                </div>
                <div
                  ref={downArrowRef}
                  className="absolute right-[4.2cqw] bottom-[0.8cqw] flex items-center transition-opacity duration-150"
                  style={{
                    color: '#8ab8d4',
                    opacity: initialFalling ? 1 : 0,
                    visibility: initialFalling ? 'visible' : 'hidden',
                  }}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 14 10" className="esc-trend-left h-[5.8cqw] w-[7.2cqw]">
                    <polygon points="14,1 8.5,5 14,9" fill="currentColor" />
                    <polygon points="7.5,1 2,5 7.5,9" fill="currentColor" />
                  </svg>
                </div>
                <svg
                  viewBox="0 0 6 13"
                  className="h-[6.5cqw] w-[3.6cqw]"
                  style={{
                    filter: `drop-shadow(0 0 3px ${needleColor})`,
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
              const isMid = !isMajor && idx % 3 === 0;
              const leftPct = (idx / (TOTAL_TICKS - 1)) * 100;
              return (
                <span
                  key={idx}
                  className="absolute bottom-[0.8cqw] -translate-x-1/2"
                  style={{
                    left: `${leftPct}%`,
                    width: isMajor ? '1.6cqw' : isMid ? '1.1cqw' : '0.75cqw',
                    height: isMajor ? '4cqw' : isMid ? '2.5cqw' : '1.4cqw',
                    backgroundColor: isMajor
                      ? 'rgba(248, 250, 252, 0.98)'
                      : isMid
                        ? 'rgba(220, 232, 242, 0.8)'
                        : 'rgba(190, 208, 224, 0.56)',
                  }}
                  aria-hidden="true"
                />
              );
            })}
          </div>

          {/* Scrolling segmented tier strip — shows active tier + peeking neighbor edge(s) */}
          <div className="flex w-full gap-[1cqw] pt-[0.8cqw]">
            {SEGMENTS.map((seg) => {
              const isActive = enabled && seg.id === tier;
              return (
                <div
                  key={seg.id}
                  style={{ width: `${seg.widthPct}%` }}
                  className={`relative flex h-[13.5cqw] items-center justify-center overflow-hidden rounded-[2cqw] border pl-[0.08em] text-[8.8cqw] font-bold uppercase leading-none tracking-[0.08em] transition-[border-color,background-color,color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isActive
                      ? `${seg.activeBorder} ${seg.activeBg} ${seg.activeText} ${seg.activeGlow}`
                      : 'border-[#38414d] bg-black/90 text-[#8694a3]'
                  }`}
                >
                  <span
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.4cqw] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      backgroundColor: seg.markerColor,
                      opacity: isActive ? 0.9 : 0,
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
    </div>
  );
});
