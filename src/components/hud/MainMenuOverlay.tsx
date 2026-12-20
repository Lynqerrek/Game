import type { MainMenuConfig } from '../../engine/modding/config';
import type { MapDefinition } from '../../engine/scene/maps';

interface MainMenuOverlayProps {
  open: boolean;
  config: MainMenuConfig;
  maps: readonly MapDefinition[];
  activeMapId: string;
  onPlay: () => void;
  onSelectMap: (mapId: string) => void;
  onOpenMods: () => void;
  onCustomButton: (buttonId: string) => void;
}

export function MainMenuOverlay({
  open,
  config,
  maps,
  activeMapId,
  onPlay,
  onSelectMap,
  onOpenMods,
  onCustomButton,
}: MainMenuOverlayProps) {
  if (!open) return null;

  const accentHex = `#${Math.max(0, Math.min(0xffffff, Math.round(config.accentColor)))
    .toString(16)
    .padStart(6, '0')}`;
  const bgHex = `#${Math.max(0, Math.min(0xffffff, Math.round(config.backgroundColor)))
    .toString(16)
    .padStart(6, '0')}`;
  const textHex = `#${Math.max(0, Math.min(0xffffff, Math.round(config.textColor)))
    .toString(16)
    .padStart(6, '0')}`;
  const bgOpacity = Math.max(0, Math.min(1, config.backgroundOpacity));
  const hasBgImage = Boolean(config.backgroundImageUrl && config.backgroundImageUrl.trim().length > 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={config.title || 'Main Menu'}
      className="fixed inset-0 z-40 flex flex-col items-center justify-center p-6 select-none"
      style={{
        backgroundColor: `${bgHex}${Math.round(bgOpacity * 255)
          .toString(16)
          .padStart(2, '0')}`,
        backgroundImage: hasBgImage ? `url(${config.backgroundImageUrl})` : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        color: textHex,
      }}
    >
      <div className="flex w-full max-w-md flex-col items-center gap-6 text-center">
        <div className="flex flex-col items-center gap-2">
          <h1
            className="font-fell-sc readable-center-text text-[clamp(40px,7vw,76px)] leading-none tracking-[0.14em]"
            style={{ color: textHex }}
          >
            {config.title}
          </h1>
          {config.subtitle && (
            <p className="text-sm tracking-[0.2em] uppercase opacity-75">{config.subtitle}</p>
          )}
        </div>

        <div className="flex w-full max-w-xs flex-col gap-2.5">
          {config.showPlayButton && (
            <button
              type="button"
              onClick={onPlay}
              className="font-fell-sc cursor-pointer border px-6 py-2.5 text-xl tracking-[0.16em] transition-colors hover:brightness-125 focus:outline-none"
              style={{
                borderColor: accentHex,
                backgroundColor: `${accentHex}26`,
                color: textHex,
              }}
            >
              {config.playLabel || 'Play'}
            </button>
          )}

          {config.showMapSelect && maps.length > 0 && (
            <label className="flex flex-col gap-1 text-left">
              <span className="font-fell-sc text-xs tracking-[0.16em] uppercase opacity-70">
                Map
              </span>
              <select
                value={activeMapId}
                onChange={(e) => onSelectMap(e.target.value)}
                className="font-fell-sc cursor-pointer border border-white/25 bg-[#0d1017]/90 px-3 py-2 text-base tracking-wider text-slate-100 focus:outline-none"
              >
                {maps.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#0d1017] text-slate-100">
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {config.extraButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => onCustomButton(btn.id)}
              className="font-fell-sc cursor-pointer border border-white/25 bg-[#0d1017]/80 px-6 py-2 text-base tracking-[0.14em] transition-colors hover:border-white/50 hover:bg-[#171c26]/95 focus:outline-none"
              style={btn.accent ? { borderColor: btn.accent, color: btn.accent } : undefined}
            >
              {btn.label}
            </button>
          ))}

          {config.showModsButton && (
            <button
              type="button"
              onClick={onOpenMods}
              className="font-fell-sc cursor-pointer border border-white/20 bg-[#0d1017]/75 px-6 py-2 text-base tracking-[0.14em] opacity-90 transition-colors hover:border-white/45 hover:bg-[#171c26]/95 focus:outline-none"
            >
              Mods
            </button>
          )}
        </div>

        {config.footerText && (
          <p className="text-xs tracking-wider opacity-60">{config.footerText}</p>
        )}
      </div>
    </div>
  );
}
