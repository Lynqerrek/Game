import type { CSSProperties } from 'react';
import type {
  CheatsConfig,
  CustomOverlayAction,
  CustomOverlayAnchor,
  CustomOverlayElement,
} from '../../engine/modding';
import { isSafeOverlayImageUrl } from '../../engine/modding/presets';
import type { AiHudState, ModTelemetrySnapshot } from '../../engine/renderer/WorldRenderer';
import type { ControllerState } from '../../engine/types';

interface ModOverlaysProps {
  overlays: readonly CustomOverlayElement[];
  cheats: CheatsConfig;
  telemetry: ModTelemetrySnapshot | null;
  aiState: AiHudState;
  playerState: ControllerState;
  enabledModCount: number;
  mapId?: string;
  onAction: (action: CustomOverlayAction) => void;
}

function getAnchorStyle(
  anchor: CustomOverlayAnchor = 'top-left',
  x?: number,
  y?: number,
  offsetX = 0,
  offsetY = 0,
): CSSProperties {
  if (anchor === 'custom') {
    return {
      left: `${x ?? 50}%`,
      top: `${y ?? 50}%`,
      transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
    };
  }
  switch (anchor) {
    case 'top-left':
      return { left: `${offsetX}px`, top: `${offsetY}px` };
    case 'top-center':
      return {
        left: '50%',
        top: `${offsetY}px`,
        transform: `translateX(calc(-50% + ${offsetX}px))`,
      };
    case 'top-right':
      return { right: `${-offsetX}px`, top: `${offsetY}px` };
    case 'center':
      return {
        left: '50%',
        top: '50%',
        transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
      };
    case 'bottom-left':
      return { left: `${offsetX}px`, bottom: `${-offsetY}px` };
    case 'bottom-center':
      return {
        left: '50%',
        bottom: `${-offsetY}px`,
        transform: `translateX(calc(-50% + ${offsetX}px))`,
      };
    case 'bottom-right':
      return { right: `${-offsetX}px`, bottom: `${-offsetY}px` };
  }
}

function resolveNearestAiDist(telemetry: ModTelemetrySnapshot | null): number {
  if (!telemetry || telemetry.ais.length === 0) return Infinity;
  let best = Infinity;
  for (let i = 0; i < telemetry.ais.length; i++) {
    if (telemetry.ais[i].dist < best) best = telemetry.ais[i].dist;
  }
  return best;
}

function formatBoundValue(
  bind: CustomOverlayElement['bind'],
  telemetry: ModTelemetrySnapshot | null,
  aiState: AiHudState,
  playerState: ControllerState,
  enabledModCount: number,
): string {
  const nearest = resolveNearestAiDist(telemetry);
  const posture = playerState.isHiding || playerState.isBedHiding || playerState.isChestHiding
    ? 'HIDDEN'
    : playerState.isCrouched
      ? 'CROUCH'
      : 'STAND';
  switch (bind) {
    case 'aiState':
      return aiState.state.toUpperCase();
    case 'aiDistance':
      return Number.isFinite(nearest) ? `${nearest.toFixed(1)}m` : '--';
    case 'aiCount':
      return `${telemetry?.ais.length ?? 1}`;
    case 'playerPos':
      return telemetry
        ? `${telemetry.player.x.toFixed(1)}, ${telemetry.player.y.toFixed(1)}, ${telemetry.player.z.toFixed(1)}`
        : '0.0, 0.0, 0.0';
    case 'playerSpeed':
      return telemetry ? `${telemetry.player.speed.toFixed(1)} m/s` : '0.0 m/s';
    case 'fps':
      return `${telemetry?.player.fps ?? 60} FPS`;
    case 'battery':
      return `${telemetry?.flashlight.battery ?? 100}%`;
    case 'posture':
      return posture;
    case 'modsCount':
      return `${enabledModCount}`;
    case 'flashlight':
      if (!telemetry?.flashlight.enabled) return 'NONE';
      return telemetry.flashlight.on ? `ON (${telemetry.flashlight.battery}%)` : 'OFF';
    default:
      return '';
  }
}

function applyTemplateTokens(
  raw: string,
  telemetry: ModTelemetrySnapshot | null,
  aiState: AiHudState,
  playerState: ControllerState,
  enabledModCount: number,
  mapId?: string,
): string {
  const nearest = resolveNearestAiDist(telemetry);
  const posture = playerState.isHiding || playerState.isBedHiding || playerState.isChestHiding
    ? 'HIDDEN'
    : playerState.isCrouched
      ? 'CROUCH'
      : 'STAND';
  const flLabel = !telemetry?.flashlight.enabled
    ? 'NONE'
    : telemetry.flashlight.on
      ? `ON (${telemetry.flashlight.battery}%)`
      : 'OFF';
  return raw
    .replaceAll('{state}', aiState.state.toUpperCase())
    .replaceAll('{dist}', Number.isFinite(nearest) ? nearest.toFixed(1) : '--')
    .replaceAll('{x}', telemetry ? telemetry.player.x.toFixed(1) : '0.0')
    .replaceAll('{y}', telemetry ? telemetry.player.y.toFixed(1) : '0.0')
    .replaceAll('{z}', telemetry ? telemetry.player.z.toFixed(1) : '0.0')
    .replaceAll('{speed}', telemetry ? telemetry.player.speed.toFixed(1) : '0.0')
    .replaceAll('{fps}', String(telemetry?.player.fps ?? 60))
    .replaceAll('{battery}', String(telemetry?.flashlight.battery ?? 100))
    .replaceAll('{aiCount}', String(telemetry?.ais.length ?? 1))
    .replaceAll('{mods}', String(enabledModCount))
    .replaceAll('{posture}', posture)
    .replaceAll('{flashlight}', flLabel)
    .replaceAll('{map}', mapId ?? 'default-arena');
}

function isVisible(
  when: CustomOverlayElement['visibleWhen'],
  aiState: AiHudState,
  playerState: ControllerState,
): boolean {
  if (!when || when === 'always') return true;
  if (when === 'chase') return aiState.state === 'chase';
  if (when === 'search') return aiState.state === 'search';
  if (when === 'patrol') return aiState.state === 'patrol';
  if (when === 'hidden') {
    return playerState.isHiding || playerState.isBedHiding || playerState.isChestHiding;
  }
  if (when === 'crouched') return playerState.isCrouched;
  if (when === 'standing') {
    return (
      !playerState.isCrouched &&
      !playerState.isHiding &&
      !playerState.isBedHiding &&
      !playerState.isChestHiding
    );
  }
  if (when === 'holdingItem') return playerState.hasHeldItem;
  if (when === 'inRange') return aiState.enabled && !aiState.ghostMode && aiState.canAttack;
  if (when === 'aiDisabled') return !aiState.enabled;
  if (when === 'ghost') return aiState.ghostMode;
  return true;
}

function RadarWidget({
  telemetry,
  size = 132,
  opacity = 0.9,
  borderColor = 'rgba(217,179,120,0.45)',
  background = 'rgba(10,14,22,0.78)',
}: {
  telemetry: ModTelemetrySnapshot | null;
  size?: number;
  opacity?: number;
  borderColor?: string;
  background?: string;
}) {
  const half = size * 0.5;
  const maxRange = 18;
  const p = telemetry?.player;
  const fwdX = p ? Math.sin(p.yaw) : 0;
  const fwdZ = p ? Math.cos(p.yaw) : -1;
  const rightX = -fwdZ;
  const rightZ = fwdX;

  return (
    <div
      className="relative overflow-hidden border"
      style={{
        width: size,
        height: size,
        opacity,
        borderColor,
        background,
        borderRadius: '50%',
      }}
    >
      {/* Concentric range rings */}
      <div
        className="pointer-events-none absolute inset-[25%] rounded-full border border-white/10"
      />
      <div
        className="pointer-events-none absolute inset-[50%] rounded-full border border-white/15"
      />
      {/* Cross axes */}
      <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-white/10" />
      <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-white/10" />
      {/* Player forward cone */}
      <svg
        width={size}
        height={size}
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
      >
        <polygon
          points={`${half},${half} ${half - size * 0.22},${half - size * 0.38} ${half + size * 0.22},${half - size * 0.38}`}
          fill="rgba(217,179,120,0.13)"
        />
        <polygon
          points={`${half},${half - 6} ${half - 4.5},${half + 4.5} ${half + 4.5},${half + 4.5}`}
          fill="#f5e1b5"
        />
        {p &&
          telemetry.ais.map((ai) => {
            const dx = ai.x - p.x;
            const dz = ai.z - p.z;
            const localFwd = dx * fwdX + dz * fwdZ;
            const localRight = dx * rightX + dz * rightZ;
            const dist = Math.hypot(localRight, localFwd);
            const clamped = Math.min(dist, maxRange);
            const scale = dist > 1e-4 ? (clamped / maxRange) * (half - 7) / dist : 0;
            const dotX = half + localRight * scale;
            const dotY = half - localFwd * scale;
            const dotColor =
              ai.state === 'chase'
                ? '#ff5f5f'
                : ai.state === 'search'
                  ? '#fbbf24'
                  : '#7dd3fc';
            return (
              <g key={ai.id}>
                <circle cx={dotX} cy={dotY} r={dist > maxRange ? 3 : 4} fill={dotColor} />
                {ai.state === 'chase' && (
                  <circle
                    cx={dotX}
                    cy={dotY}
                    r={7}
                    fill="none"
                    stroke="#ff5f5f"
                    strokeOpacity={0.55}
                    strokeWidth={1.2}
                  />
                )}
              </g>
            );
          })}
      </svg>
    </div>
  );
}

function CrosshairWidget({
  shape = 'plus',
  color = '#d9b378',
  size = 20,
}: {
  shape?: CustomOverlayElement['crosshairShape'];
  color?: string;
  size?: number;
}) {
  const half = size / 2;
  const q = size * 0.25;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {shape === 'dot' && <circle cx={half} cy={half} r={Math.max(2, size * 0.14)} fill={color} />}
      {shape === 'plus' && (
        <>
          <line x1={half} y1={1} x2={half} y2={size - 1} stroke={color} strokeWidth={1.6} />
          <line x1={1} y1={half} x2={size - 1} y2={half} stroke={color} strokeWidth={1.6} />
        </>
      )}
      {shape === 'circle' && (
        <>
          <circle cx={half} cy={half} r={half - 2} fill="none" stroke={color} strokeWidth={1.5} />
          <circle cx={half} cy={half} r={1.8} fill={color} />
        </>
      )}
      {shape === 'diamond' && (
        <polygon
          points={`${half},2 ${size - 2},${half} ${half},${size - 2} 2,${half}`}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
        />
      )}
      {shape === 'brackets' && (
        <>
          <path d={`M ${q} 2 L 2 2 L 2 ${q}`} fill="none" stroke={color} strokeWidth={1.6} />
          <path d={`M ${size - q} 2 L ${size - 2} 2 L ${size - 2} ${q}`} fill="none" stroke={color} strokeWidth={1.6} />
          <path d={`M 2 ${size - q} L 2 ${size - 2} L ${q} ${size - 2}`} fill="none" stroke={color} strokeWidth={1.6} />
          <path d={`M ${size - 2} ${size - q} L ${size - 2} ${size - 2} L ${size - q} ${size - 2}`} fill="none" stroke={color} strokeWidth={1.6} />
          <circle cx={half} cy={half} r={1.5} fill={color} />
        </>
      )}
    </svg>
  );
}

export function ModOverlays({
  overlays,
  cheats,
  telemetry,
  aiState,
  playerState,
  enabledModCount,
  mapId,
  onAction,
}: ModOverlaysProps) {
  const hasOverlayRadar = overlays.some((ov) => ov.type === 'radar');

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* AI ESP Projected Boxes */}
      {cheats.aiEsp &&
        telemetry &&
        telemetry.ais.map((ai) => {
          if (!ai.onScreen) return null;
          const boxH = Math.max(28, Math.min(260, 290 / Math.max(0.8, ai.dist)));
          const boxW = boxH * 0.52;
          const color =
            ai.state === 'chase'
              ? '#ff5f5f'
              : ai.state === 'search'
                ? '#fbbf24'
                : '#94a3b8';
          return (
            <div
              key={`esp-${ai.id}`}
              className="pointer-events-none fixed"
              style={{
                left: `${ai.screenX - boxW * 0.5}px`,
                top: `${ai.screenY - boxH * 0.5}px`,
                width: `${boxW}px`,
                height: `${boxH}px`,
                border: `1.5px solid ${color}`,
                boxShadow: `0 0 8px ${color}40`,
              }}
            >
              <div
                className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap px-1 font-mono text-[9px] font-semibold tracking-wider"
                style={{ color, background: 'rgba(10,12,18,0.72)' }}
              >
                {ai.name.toUpperCase()} · {ai.dist.toFixed(1)}m
              </div>
              <div
                className="absolute -bottom-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[8px] tracking-widest"
                style={{ color }}
              >
                {ai.state.toUpperCase()}
              </div>
            </div>
          );
        })}

      {/* Built-in Coords & FPS Cheat Box */}
      {cheats.showCoords && telemetry && (
        <div className="fixed top-3 left-3 border border-white/20 bg-[#0d1017]/75 px-2.5 py-1.5 font-mono text-[10px] leading-snug text-slate-200">
          <div>
            XYZ: {telemetry.player.x.toFixed(1)}, {telemetry.player.y.toFixed(1)},{' '}
            {telemetry.player.z.toFixed(1)}
          </div>
          <div className="text-[#d9b378]">
            {telemetry.player.speed.toFixed(1)} m/s · {telemetry.player.fps} FPS · {telemetry.ais.length} AI
          </div>
        </div>
      )}

      {/* Built-in Minimap Cheat Radar (skipped if a custom radar overlay is already present) */}
      {cheats.showMinimap && !hasOverlayRadar && (
        <div className="fixed bottom-4 left-4">
          <RadarWidget telemetry={telemetry} size={136} />
        </div>
      )}

      {/* Declarative JSON Custom Overlays */}
      {overlays.map((ov) => {
        if (!isVisible(ov.visibleWhen, aiState, playerState)) return null;
        const posStyle = getAnchorStyle(
          ov.anchor,
          ov.x,
          ov.y,
          ov.offsetX ?? 0,
          ov.offsetY ?? 0,
        );
        const text = ov.text
          ? applyTemplateTokens(ov.text, telemetry, aiState, playerState, enabledModCount, mapId)
          : ov.bind
            ? formatBoundValue(ov.bind, telemetry, aiState, playerState, enabledModCount)
            : '';

        const fontFamily =
          ov.fontFamily === 'fell'
            ? '"IM Fell English SC", Georgia, serif'
            : ov.fontFamily === 'mono'
              ? 'ui-monospace, SFMono-Regular, monospace'
              : ov.fontFamily === 'sans'
                ? 'ui-sans-serif, system-ui, sans-serif'
                : undefined;

        const commonStyle: CSSProperties = {
          position: 'fixed',
          ...posStyle,
          opacity: ov.opacity ?? 1,
          color: ov.color ?? '#f1f5f9',
          fontSize: ov.fontSize ? `${ov.fontSize}px` : undefined,
          fontFamily,
          letterSpacing: ov.letterSpacing !== undefined ? `${ov.letterSpacing}px` : undefined,
          textAlign: ov.textAlign,
          zIndex: ov.zIndex !== undefined ? Math.max(0, Math.min(100, ov.zIndex)) : undefined,
          backdropFilter: ov.backdropBlur ? 'blur(8px)' : undefined,
          boxShadow: ov.shadow ? '0 10px 28px rgba(0,0,0,0.45)' : undefined,
        };
        const pulseClass = ov.pulse ? ' animate-pulse' : '';

        if (ov.type === 'crosshair') {
          return (
            <div key={ov.id} className="pointer-events-none" style={commonStyle}>
              <CrosshairWidget
                shape={ov.crosshairShape ?? 'plus'}
                color={ov.color ?? '#d9b378'}
                size={ov.width ?? ov.height ?? 20}
              />
            </div>
          );
        }

        if (ov.type === 'radar') {
          return (
            <div key={ov.id} className="pointer-events-none" style={commonStyle}>
              <RadarWidget
                telemetry={telemetry}
                size={ov.width ?? ov.height ?? 132}
                opacity={ov.opacity ?? 0.9}
                borderColor={ov.borderColor}
                background={ov.background}
              />
            </div>
          );
        }

        if (ov.type === 'image') {
          if (!ov.imageUrl || !isSafeOverlayImageUrl(ov.imageUrl)) return null;
          return (
            <img
              key={ov.id}
              src={ov.imageUrl}
              alt=""
              className="pointer-events-none object-contain"
              style={{
                ...commonStyle,
                width: ov.width ? `${ov.width}px` : 'auto',
                height: ov.height ? `${ov.height}px` : 'auto',
                borderRadius: ov.borderRadius ? `${ov.borderRadius}px` : undefined,
              }}
            />
          );
        }

        if (ov.type === 'bar') {
          const maxVal = ov.barMax && ov.barMax > 0 ? ov.barMax : 100;
          let curVal = ov.barValue ?? 100;
          if (ov.bind === 'battery') curVal = telemetry?.flashlight.battery ?? 100;
          else if (ov.bind === 'playerSpeed') curVal = (telemetry?.player.speed ?? 0) * 20;
          else if (ov.bind === 'aiDistance') curVal = Math.max(0, 100 - resolveNearestAiDist(telemetry) * 5);
          const pct = Math.max(0, Math.min(100, (curVal / maxVal) * 100));
          return (
            <div
              key={ov.id}
              className="pointer-events-none flex flex-col gap-1"
              style={commonStyle}
            >
              {text && (
                <span className="font-mono text-[10px] tracking-wider" style={{ color: ov.color ?? '#f5e1b5' }}>
                  {text}
                </span>
              )}
              <div
                className="overflow-hidden border"
                style={{
                  width: `${ov.width ?? 140}px`,
                  height: `${ov.height ?? 8}px`,
                  background: ov.background ?? 'rgba(13,16,23,0.75)',
                  borderColor: ov.borderColor ?? 'rgba(217,179,120,0.4)',
                  borderRadius: ov.borderRadius ? `${ov.borderRadius}px` : '0px',
                }}
              >
                <div
                  className="h-full transition-[width] duration-75"
                  style={{ width: `${pct}%`, background: ov.color ?? '#d9b378' }}
                />
              </div>
            </div>
          );
        }

        if (ov.type === 'box') {
          return (
            <div
              key={ov.id}
              className="pointer-events-none border"
              style={{
                ...commonStyle,
                width: ov.width ? `${ov.width}px` : '120px',
                height: ov.height ? `${ov.height}px` : '60px',
                background: ov.background ?? 'rgba(13,16,23,0.55)',
                borderColor: ov.borderColor ?? 'rgba(217,179,120,0.35)',
                borderRadius: ov.borderRadius ? `${ov.borderRadius}px` : undefined,
                padding: ov.padding !== undefined ? `${ov.padding}px` : undefined,
              }}
            >
              {text && <span className="font-fell-sc tracking-wider">{text}</span>}
            </div>
          );
        }

        if (ov.type === 'button') {
          return (
            <button
              key={ov.id}
              type="button"
              onClick={() => ov.action && onAction(ov.action)}
              className={`pointer-events-auto cursor-pointer border px-2.5 py-1 font-fell-sc tracking-wider transition-opacity hover:opacity-100${pulseClass}`}
              style={{
                ...commonStyle,
                background: ov.background ?? 'rgba(20,24,36,0.85)',
                borderColor: ov.borderColor ?? 'rgba(217,179,120,0.5)',
                borderRadius: ov.borderRadius ? `${ov.borderRadius}px` : undefined,
                padding: ov.padding !== undefined ? `${ov.padding}px` : undefined,
              }}
            >
              {text || ov.action || 'ACTION'}
            </button>
          );
        }

        // 'text' or 'badge'
        return (
          <div
            key={ov.id}
            className={`pointer-events-none whitespace-nowrap${pulseClass} ${
              ov.type === 'badge' ? 'border px-2.5 py-1 font-fell-sc tracking-wider' : 'font-mono px-2 py-0.5'
            }`}
            style={{
              ...commonStyle,
              background:
                ov.background ?? (ov.type === 'badge' ? 'rgba(13,16,23,0.75)' : 'transparent'),
              borderColor: ov.borderColor ?? (ov.type === 'badge' ? 'rgba(217,179,120,0.45)' : 'transparent'),
              borderWidth: ov.borderColor || ov.type === 'badge' ? '1px' : '0px',
              borderStyle: 'solid',
              borderRadius: ov.borderRadius ? `${ov.borderRadius}px` : undefined,
              padding: ov.padding !== undefined ? `${ov.padding}px` : undefined,
            }}
          >
            {text}
          </div>
        );
      })}
    </div>
  );
}
