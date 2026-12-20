import { useMemo, useState } from 'react';
import {
  AI_PRESETS,
  AI_TRAIT_META,
  type EnemyAIPresetId,
  type EnemyTraitFlagKey,
  type EnemyTraits,
  type ModPackDescriptor,
  validateModPack,
} from '../../engine/modding';

interface ModLoaderPanelProps {
  open: boolean;
  onClose: () => void;
  builtInPacks: readonly ModPackDescriptor[];
  customPacks: readonly ModPackDescriptor[];
  enabledIds: readonly string[];
  onToggleMod: (id: string) => void;
  onAddCustomPack: (pack: ModPackDescriptor, enableImmediately?: boolean) => void;
  onRemoveCustomPack: (id: string) => void;
  onResetAll: () => void;
  onApply: () => void;
}

const COLOR_SWATCHES = [
  { label: 'Default', hex: 0xc2b9ac, css: '#c2b9ac' },
  { label: 'Crimson', hex: 0x9e4b43, css: '#9e4b43' },
  { label: 'Ash', hex: 0x7c8089, css: '#7c8089' },
  { label: 'Moss', hex: 0x62735e, css: '#62735e' },
  { label: 'Phantom', hex: 0x8ea2e6, css: '#8ea2e6' },
  { label: 'Brass', hex: 0xb5955a, css: '#b5955a' },
] as const;

const EXAMPLE_JSON = JSON.stringify(
  {
    id: 'custom-blind-hound',
    name: 'Blind Hound',
    description: 'Shut eyes, extreme hearing, fast lunge, 360° sense.',
    category: 'Extra AI',
    extraAIs: [
      {
        id: 'blind-hound-1',
        name: 'Blind Hound',
        traits: {
          blind: true,
          keenHearing: true,
          bloodhound: true,
          senseRadius: 2.5,
          enraged: true,
          speedMultiplier: 1.15,
          bodyColor: 0x9e4b43,
        },
        spawn: { x: 4.8, z: -1.4 },
      },
    ],
  } satisfies ModPackDescriptor,
  null,
  2,
);

const CATEGORIES: ReadonlyArray<'Senses' | 'Eyes' | 'Behavior' | 'Doors & Body'> = [
  'Senses',
  'Eyes',
  'Behavior',
  'Doors & Body',
];

function extractPresetFlags(presetId: EnemyAIPresetId): Partial<Record<EnemyTraitFlagKey, boolean>> {
  const p = AI_PRESETS[presetId];
  const flags: Partial<Record<EnemyTraitFlagKey, boolean>> = {};
  for (let i = 0; i < AI_TRAIT_META.length; i++) {
    const k = AI_TRAIT_META[i].key;
    if (p.traits[k]) flags[k] = true;
  }
  return flags;
}

function extractPresetExtras(presetId: EnemyAIPresetId): EnemyTraits {
  const t = AI_PRESETS[presetId].traits;
  const extras: EnemyTraits = {};
  if (t.sightMultiplier !== undefined) extras.sightMultiplier = t.sightMultiplier;
  if (t.hearingMultiplier !== undefined) extras.hearingMultiplier = t.hearingMultiplier;
  if (t.enrageMaxBonus !== undefined) extras.enrageMaxBonus = t.enrageMaxBonus;
  if (t.watchConeRad !== undefined) extras.watchConeRad = t.watchConeRad;
  if (t.watchMaxDist !== undefined) extras.watchMaxDist = t.watchMaxDist;
  if (t.searchBodyColor !== undefined) extras.searchBodyColor = t.searchBodyColor;
  if (t.chaseBodyColor !== undefined) extras.chaseBodyColor = t.chaseBodyColor;
  if (t.eyeColor !== undefined) extras.eyeColor = t.eyeColor;
  if (t.fovColor !== undefined) extras.fovColor = t.fovColor;
  return extras;
}

const INITIAL_PRESET: EnemyAIPresetId = 'blindListener';

export function ModLoaderPanel({
  open,
  onClose,
  builtInPacks,
  customPacks,
  enabledIds,
  onToggleMod,
  onAddCustomPack,
  onRemoveCustomPack,
  onResetAll,
  onApply,
}: ModLoaderPanelProps) {
  const initialTraits = AI_PRESETS[INITIAL_PRESET].traits;
  const [tab, setTab] = useState<'mods' | 'create' | 'json'>('mods');
  const [name, setName] = useState('Custom Stalker');
  const [preset, setPreset] = useState<EnemyAIPresetId>(INITIAL_PRESET);
  const [mode, setMode] = useState<'replace' | 'extra'>('extra');
  const [selectedTraits, setSelectedTraits] = useState<Partial<Record<EnemyTraitFlagKey, boolean>>>(
    () => extractPresetFlags(INITIAL_PRESET),
  );
  const [presetExtras, setPresetExtras] = useState<EnemyTraits>(() =>
    extractPresetExtras(INITIAL_PRESET),
  );
  const [speedMult, setSpeedMult] = useState(initialTraits.speedMultiplier ?? 1.0);
  const [senseRadius, setSenseRadius] = useState(initialTraits.senseRadius ?? 2.2);
  const [scale, setScale] = useState(initialTraits.scale ?? 1.0);
  const [opacity, setOpacity] = useState(initialTraits.opacity ?? 1.0);
  const [bodyColor, setBodyColor] = useState<number>(initialTraits.bodyColor ?? 0xc2b9ac);
  const [spawnX, setSpawnX] = useState(4.8);
  const [spawnZ, setSpawnZ] = useState(-1.4);
  const [showFov, setShowFov] = useState(!initialTraits.blind && !initialTraits.hideFov);
  const [jsonText, setJsonText] = useState(EXAMPLE_JSON);
  const [jsonStatus, setJsonStatus] = useState<string | null>(null);

  const enabledSet = useMemo(() => new Set(enabledIds), [enabledIds]);

  if (!open) return null;

  const applyPresetSelection = (nextPreset: EnemyAIPresetId) => {
    setPreset(nextPreset);
    const p = AI_PRESETS[nextPreset];
    setSelectedTraits(extractPresetFlags(nextPreset));
    setPresetExtras(extractPresetExtras(nextPreset));
    setSpeedMult(p.traits.speedMultiplier ?? 1.0);
    setSenseRadius(p.traits.senseRadius ?? 2.2);
    setScale(p.traits.scale ?? 1.0);
    setOpacity(p.traits.opacity ?? 1.0);
    setBodyColor(p.traits.bodyColor ?? 0xc2b9ac);
    setShowFov(!p.traits.blind && !p.traits.hideFov);
  };

  const toggleTrait = (key: EnemyTraitFlagKey) => {
    setSelectedTraits((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCreateAI = () => {
    const cleanName = name.trim() || 'Custom AI';
    const slug = `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`;
    const basePresetTraits = AI_PRESETS[preset].traits;
    const flagOverrides: Partial<Record<EnemyTraitFlagKey, boolean>> = {};
    for (let i = 0; i < AI_TRAIT_META.length; i++) {
      const k = AI_TRAIT_META[i].key;
      if (selectedTraits[k]) {
        flagOverrides[k] = true;
      } else if (basePresetTraits[k]) {
        flagOverrides[k] = false;
      }
    }
    const traits: EnemyTraits = {
      ...presetExtras,
      ...flagOverrides,
      speedMultiplier: speedMult,
      ...(selectedTraits.bloodhound
        ? { senseRadius }
        : basePresetTraits.senseRadius !== undefined
          ? { senseRadius: 0 }
          : {}),
      ...(scale !== 1 || basePresetTraits.scale !== undefined ? { scale } : {}),
      ...(opacity < 0.99 || basePresetTraits.opacity !== undefined ? { opacity } : {}),
      bodyColor,
    };
    const blueprint = {
      id: slug,
      name: cleanName,
      preset,
      traits,
      showFovCone: showFov && !selectedTraits.blind && !selectedTraits.hideFov,
      replaceDefault: mode === 'replace',
      spawn: { x: spawnX, z: spawnZ },
    };
    const activeLabels = AI_TRAIT_META.filter((m) => selectedTraits[m.key]).map((m) => m.label);
    const pack: ModPackDescriptor = {
      id: `custom-${slug}`,
      name: cleanName,
      description: `${mode === 'replace' ? 'Replaces AI' : 'Extra AI'} · ${activeLabels.join(', ') || 'Default traits'}`,
      category: 'Custom',
      ...(mode === 'replace' ? { replaceAI: blueprint } : { extraAIs: [blueprint] }),
    };
    onAddCustomPack(pack, true);
    setTab('mods');
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
      if (list.length === 0) {
        setJsonStatus('JSON array is empty.');
        return;
      }
      const validated: ModPackDescriptor[] = [];
      for (let i = 0; i < list.length; i++) {
        const res = validateModPack(list[i]);
        if (!res.ok) {
          const prefix = list.length > 1 ? `Item ${i}: ` : '';
          setJsonStatus(`Invalid mod JSON — ${prefix}${res.error}`);
          return;
        }
        validated.push({ ...res.pack, category: 'Custom' });
      }
      for (let i = 0; i < validated.length; i++) {
        onAddCustomPack(validated[i], true);
      }
      setJsonStatus(`Loaded ${validated.length} mod(s).`);
    } catch {
      setJsonStatus('Invalid JSON syntax.');
    }
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(customPacks, null, 2);
    setJsonText(payload);
    setJsonStatus(`Exported ${customPacks.length} custom mod(s).`);
  };

  const renderPackRow = (pack: ModPackDescriptor, isCustom: boolean) => {
    const isOn = enabledSet.has(pack.id);
    return (
      <div
        key={pack.id}
        className={`flex items-start justify-between gap-2 border px-2.5 py-2 transition-colors ${
          isOn
            ? 'border-[#d9b378]/70 bg-[#1a1f2b]/95 text-slate-100'
            : 'border-white/10 bg-[#0d1017]/65 text-slate-300'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-fell-sc truncate text-sm tracking-wide">{pack.name}</span>
            <span className="border border-white/15 px-1 text-[10px] tracking-wide text-slate-400">
              {pack.category}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{pack.description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleMod(pack.id)}
            className={`font-fell-sc cursor-pointer border px-2 py-1 text-[11px] tracking-wider ${
              isOn
                ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                : 'border-white/20 text-slate-400 hover:border-white/40 hover:text-slate-200'
            }`}
          >
            {isOn ? 'ON' : 'OFF'}
          </button>
          {isCustom && (
            <button
              type="button"
              onClick={() => onRemoveCustomPack(pack.id)}
              title="Remove custom mod"
              className="cursor-pointer border border-white/15 px-1.5 py-1 text-[11px] text-slate-400 hover:border-red-400/60 hover:text-red-300"
            >
              ×
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="In-Game Mod Loader"
      className="fixed top-[min(2.4vh,2vw)] left-[min(2.4vh,2vw)] z-40 flex max-h-[88vh] w-[min(92vw,420px)] flex-col border border-white/25 bg-[#0d1017]/92 text-slate-100 shadow-2xl backdrop-blur-sm"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-white/15 px-3 py-2">
        <div>
          <h2 className="font-fell-sc text-base tracking-wider text-slate-100">Mod Loader [M]</h2>
          <p className="text-[10px] text-slate-400">
            {enabledIds.length === 0 ? 'Vanilla (1:1 defaults)' : `${enabledIds.length} active mod(s)`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="font-fell-sc cursor-pointer border border-white/20 px-2 py-0.5 text-xs text-slate-300 hover:border-white/45 hover:text-white"
        >
          Close
        </button>
      </div>

      <div className="grid grid-cols-3 border-b border-white/15 text-xs">
        {(['mods', 'create', 'json'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`font-fell-sc cursor-pointer py-1.5 tracking-wider transition-colors ${
              tab === t
                ? 'border-b-2 border-[#d9b378] bg-white/5 text-[#f0d8b2]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t === 'mods' ? 'Mods' : t === 'create' ? 'New AI' : 'JSON'}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
        {tab === 'mods' && (
          <>
            {customPacks.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-fell-sc text-[11px] tracking-wider text-[#f0d8b2]">Custom</div>
                {customPacks.map((p) => renderPackRow(p, true))}
              </div>
            )}
            <div className="space-y-1.5">
              <div className="font-fell-sc text-[11px] tracking-wider text-slate-400">Built-in Packs</div>
              {builtInPacks.map((p) => renderPackRow(p, false))}
            </div>
          </>
        )}

        {tab === 'create' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">AI Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Mode</span>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'replace' | 'extra')}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
                >
                  <option value="extra">Spawn Extra AI</option>
                  <option value="replace">Replace Default</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-[10px] text-slate-400">Starting Preset</span>
              <select
                value={preset}
                onChange={(e) => applyPresetSelection(e.target.value as EnemyAIPresetId)}
                className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-1 text-xs text-white focus:border-[#d9b378] focus:outline-none"
              >
                {(Object.keys(AI_PRESETS) as EnemyAIPresetId[]).map((id) => (
                  <option key={id} value={id}>
                    {AI_PRESETS[id].name} — {AI_PRESETS[id].description}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Speed ×{speedMult.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={speedMult}
                  onChange={(e) => setSpeedMult(parseFloat(e.target.value))}
                  className="mt-1 w-full accent-[#d9b378]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Scale ×{scale.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.05}
                  value={scale}
                  onChange={(e) => setScale(parseFloat(e.target.value))}
                  className="mt-1 w-full accent-[#d9b378]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Opacity {Math.round(opacity * 100)}%</span>
                <input
                  type="range"
                  min={0.2}
                  max={1.0}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => setOpacity(parseFloat(e.target.value))}
                  className="mt-1 w-full accent-[#d9b378]"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Spawn X</span>
                <input
                  type="number"
                  step={0.5}
                  value={spawnX}
                  onChange={(e) => setSpawnX(parseFloat(e.target.value) || 0)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Spawn Z</span>
                <input
                  type="number"
                  step={0.5}
                  value={spawnZ}
                  onChange={(e) => setSpawnZ(parseFloat(e.target.value) || 0)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Sense (m)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={12}
                  value={senseRadius}
                  onChange={(e) => setSenseRadius(parseFloat(e.target.value) || 0)}
                  className="mt-0.5 w-full border border-white/20 bg-[#141923] px-1.5 py-0.5 text-xs text-white"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {COLOR_SWATCHES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    title={s.label}
                    onClick={() => setBodyColor(s.hex)}
                    style={{ backgroundColor: s.css }}
                    className={`h-4 w-4 cursor-pointer border ${
                      bodyColor === s.hex ? 'border-white scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>
              <label className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={showFov}
                  onChange={(e) => setShowFov(e.target.checked)}
                  className="accent-[#d9b378]"
                />
                Show FOV
              </label>
            </div>

            {CATEGORIES.map((cat) => (
              <div key={cat}>
                <div className="font-fell-sc mb-1 text-[11px] tracking-wider text-slate-400">{cat}</div>
                <div className="grid grid-cols-2 gap-1">
                  {AI_TRAIT_META.filter((t) => t.category === cat).map((trait) => {
                    const active = Boolean(selectedTraits[trait.key]);
                    return (
                      <button
                        key={trait.key}
                        type="button"
                        title={trait.description}
                        onClick={() => toggleTrait(trait.key)}
                        className={`cursor-pointer border px-2 py-1 text-left text-[11px] transition-colors ${
                          active
                            ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                            : 'border-white/10 bg-[#141923]/60 text-slate-400 hover:border-white/30 hover:text-slate-200'
                        }`}
                      >
                        {active ? '✓ ' : ''}
                        {trait.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={handleCreateAI}
              className="font-fell-sc w-full cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-sm tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
            >
              Create & Load AI
            </button>
          </div>
        )}

        {tab === 'json' && (
          <div className="space-y-2">
            <p className="text-[11px] text-slate-400">
              Paste a mod JSON object or array to load custom AIs, traits, or config overrides.
            </p>
            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              rows={12}
              spellCheck={false}
              className="w-full border border-white/20 bg-[#141923] p-2 font-mono text-[11px] text-slate-200 focus:border-[#d9b378] focus:outline-none"
            />
            {jsonStatus && <div className="text-[11px] text-[#f0d8b2]">{jsonStatus}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleImportJson}
                className="font-fell-sc flex-1 cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-xs tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
              >
                Import JSON
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="font-fell-sc cursor-pointer border border-white/25 px-3 py-1.5 text-xs tracking-wider text-slate-300 hover:border-white/50"
              >
                Export Custom
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-white/15 px-3 py-2">
        <button
          type="button"
          onClick={onResetAll}
          className="font-fell-sc cursor-pointer border border-white/20 px-2.5 py-1 text-xs tracking-wider text-slate-400 hover:border-white/45 hover:text-slate-200"
        >
          Vanilla Reset
        </button>
        <button
          type="button"
          onClick={onApply}
          className="font-fell-sc cursor-pointer border border-white/45 bg-white/10 px-3 py-1 text-xs tracking-wider text-white hover:bg-white/20"
        >
          Apply & Reload
        </button>
      </div>
    </aside>
  );
}
