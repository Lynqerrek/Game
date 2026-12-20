import { useMemo, useRef, useState } from 'react';
import {
  BLANK_SCRIPT_TEMPLATE,
  type MainMenuConfig,
  type MapDefinition,
  MOD_API_REFERENCE,
  MOD_SCRIPT_TEMPLATES,
  type ModLogEntry,
  type ModPackDescriptor,
  type UserModScript,
  validateModPack,
} from '../../engine/modding';

interface ModLoaderPanelProps {
  open: boolean;
  onClose: () => void;
  builtInPacks: readonly ModPackDescriptor[];
  customPacks: readonly ModPackDescriptor[];
  enabledIds: readonly string[];
  scripts: readonly UserModScript[];
  runningScriptIds: readonly string[];
  scriptErrors: Readonly<Record<string, string>>;
  scriptLogs: readonly ModLogEntry[];
  maps: readonly MapDefinition[];
  activeMapId: string;
  onSelectMap: (mapId: string) => void;
  menuOpen: boolean;
  menuConfig: MainMenuConfig;
  onToggleMenu: (open: boolean) => void;
  onUpdateMenuConfig: (patch: Partial<MainMenuConfig>) => void;
  onSaveScript: (script: UserModScript, runNow?: boolean) => void;
  onToggleScript: (id: string) => void;
  onStopScript: (id: string) => void;
  onDeleteScript: (id: string) => void;
  onClearScriptLogs: () => void;
  onToggleMod: (id: string) => void;
  onAddCustomPack: (pack: ModPackDescriptor, enableImmediately?: boolean) => void;
  onRemoveCustomPack: (id: string) => void;
  onResetAll: () => void;
  onApply: () => void;
}

type RunnerTab = 'runner' | 'world' | 'api' | 'console';
type LogFilter = 'all' | 'error' | 'warn' | 'log';

function detectFormat(raw: string): 'json' | 'js' {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return 'js';
  try {
    JSON.parse(trimmed);
    return 'json';
  } catch {
    return 'js';
  }
}

export function ModLoaderPanel({
  open,
  onClose,
  builtInPacks,
  customPacks,
  enabledIds,
  scripts,
  runningScriptIds,
  scriptErrors,
  scriptLogs,
  maps,
  activeMapId,
  onSelectMap,
  menuOpen,
  menuConfig,
  onToggleMenu,
  onUpdateMenuConfig,
  onSaveScript,
  onToggleScript,
  onStopScript,
  onDeleteScript,
  onClearScriptLogs,
  onToggleMod,
  onAddCustomPack,
  onRemoveCustomPack,
  onResetAll,
  onApply,
}: ModLoaderPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<RunnerTab>('runner');
  const [editingKind, setEditingKind] = useState<'js' | 'json' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState(BLANK_SCRIPT_TEMPLATE);
  const [status, setStatus] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [apiFilter, setApiFilter] = useState('');
  const [logFilter, setLogFilter] = useState<LogFilter>('all');

  const enabledSet = useMemo(() => new Set(enabledIds), [enabledIds]);
  const runningSet = useMemo(() => new Set(runningScriptIds), [runningScriptIds]);
  const detected = useMemo(() => detectFormat(code), [code]);
  const lineCount = useMemo(() => code.split('\n').length, [code]);
  const errorCount = useMemo(
    () => scriptLogs.filter((l) => l.level === 'error').length + Object.keys(scriptErrors).length,
    [scriptErrors, scriptLogs],
  );

  const totalActive = enabledIds.length + scripts.filter((s) => s.enabled).length;

  const userItems = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const items: Array<
      | { kind: 'js'; id: string; name: string; sub: string; active: boolean; live: boolean; error?: string; raw: UserModScript }
      | { kind: 'json'; id: string; name: string; sub: string; active: boolean; live: boolean; error?: string; raw: ModPackDescriptor }
    > = [
      ...scripts.map((s) => ({
        kind: 'js' as const,
        id: s.id,
        name: s.name,
        sub: s.description || 'JavaScript mod',
        active: s.enabled,
        live: runningSet.has(s.id),
        error: scriptErrors[s.id],
        raw: s,
      })),
      ...customPacks.map((p) => ({
        kind: 'json' as const,
        id: p.id,
        name: p.name,
        sub: p.description || `${p.category} JSON pack`,
        active: enabledSet.has(p.id),
        live: enabledSet.has(p.id),
        raw: p,
      })),
    ];
    if (!q) return items;
    return items.filter((it) => `${it.name} ${it.sub} ${it.kind}`.toLowerCase().includes(q));
  }, [customPacks, enabledSet, filter, runningSet, scriptErrors, scripts]);

  const filteredBuiltIn = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return builtInPacks;
    return builtInPacks.filter((p) => `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q));
  }, [builtInPacks, filter]);

  const filteredApiGroups = useMemo(() => {
    const q = apiFilter.trim().toLowerCase();
    if (!q) return MOD_API_REFERENCE;
    return MOD_API_REFERENCE.map((g) => ({
      group: g.group,
      items: g.items.filter((it) =>
        `${g.group} ${it.sig} ${it.desc}`.toLowerCase().includes(q),
      ),
    })).filter((g) => g.items.length > 0);
  }, [apiFilter]);

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return scriptLogs;
    return scriptLogs.filter((l) => l.level === logFilter);
  }, [logFilter, scriptLogs]);

  if (!open) return null;

  const startNew = () => {
    setEditingKind(null);
    setEditingId(null);
    setName('');
    setCode(BLANK_SCRIPT_TEMPLATE);
    setStatus(null);
    setTab('runner');
  };

  const applyTemplate = (tplId: string) => {
    const tpl = MOD_SCRIPT_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setEditingKind(null);
    setEditingId(null);
    setName(tpl.name);
    setCode(tpl.code);
    setStatus(`Loaded "${tpl.label}" template — click Run Mod.`);
    setTab('runner');
  };

  const handleSaveAndRun = (activate: boolean) => {
    const trimmed = code.trim();
    if (!trimmed) {
      setStatus('Paste or write JS code or a JSON mod pack first.');
      return;
    }

    if (detected === 'json') {
      try {
        const parsed = JSON.parse(trimmed);
        const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
        if (list.length === 0) {
          setStatus('JSON array is empty.');
          return;
        }
        const validated: ModPackDescriptor[] = [];
        for (let i = 0; i < list.length; i++) {
          const res = validateModPack(list[i]);
          if (!res.ok) {
            setStatus(`Invalid JSON mod — ${res.error}`);
            return;
          }
          validated.push(res.pack);
        }
        validated.forEach((pack) => onAddCustomPack(pack, activate));
        setEditingKind('json');
        setEditingId(validated[0].id);
        setName(validated[0].name);
        setStatus(
          activate
            ? `Loaded ${validated.length} JSON mod(s).`
            : `Saved ${validated.length} JSON mod(s).`,
        );
      } catch {
        setStatus('Invalid JSON syntax.');
      }
      return;
    }

    const cleanName = name.trim() || 'Untitled Mod';
    const id =
      editingKind === 'js' && editingId
        ? editingId
        : `mod-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22)}-${Date.now().toString(36)}`;
    onSaveScript(
      {
        id,
        name: cleanName,
        description: '',
        enabled: activate,
        code,
        updatedAt: Date.now(),
      },
      activate,
    );
    setEditingKind('js');
    setEditingId(id);
    setStatus(activate ? `Running "${cleanName}".` : `Saved "${cleanName}".`);
  };

  const handleEditItem = (item: (typeof userItems)[number]) => {
    if (item.kind === 'js') {
      setEditingKind('js');
      setEditingId(item.id);
      setName(item.raw.name);
      setCode(item.raw.code);
    } else {
      setEditingKind('json');
      setEditingId(item.id);
      setName(item.raw.name);
      setCode(JSON.stringify(item.raw, null, 2));
    }
    setStatus(null);
    setTab('runner');
  };

  const handleInspectPack = (pack: ModPackDescriptor) => {
    setEditingKind(null);
    setEditingId(null);
    setName(`${pack.name} (Copy)`);
    setCode(
      JSON.stringify(
        { ...pack, id: `${pack.id}-copy`, name: `${pack.name} (Copy)` },
        null,
        2,
      ),
    );
    setStatus(`Copied "${pack.name}" into editor.`);
    setTab('runner');
  };

  const handleToggleItem = (item: (typeof userItems)[number]) => {
    if (item.kind === 'js') {
      if (item.live) onStopScript(item.id);
      else onToggleScript(item.id);
    } else {
      onToggleMod(item.id);
    }
  };

  const handleDeleteItem = (item: (typeof userItems)[number]) => {
    if (editingId === item.id) startNew();
    if (item.kind === 'js') onDeleteScript(item.id);
    else onRemoveCustomPack(item.id);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setEditingKind(null);
      setEditingId(null);
      setName(file.name.replace(/\.(js|mjs|ts|json|txt)$/i, ''));
      setCode(text);
      setStatus(`Loaded "${file.name}" — click Run Mod.`);
      setTab('runner');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportAll = () => {
    const payload = { version: 1, scripts, packs: customPacks };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-mods.json';
      a.click();
      URL.revokeObjectURL(url);
      setStatus(`Exported ${scripts.length + customPacks.length} mod(s).`);
    } catch {
      setStatus('Export failed in this browser.');
    }
  };

  const handleCopyText = (text: string) => {
    try {
      void navigator.clipboard?.writeText(text);
      setStatus(`Copied: ${text.slice(0, 40)}${text.length > 40 ? '...' : ''}`);
    } catch {
      setStatus('Copy unavailable in this browser.');
    }
  };

  const handleCodeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      setCode(`${code.slice(0, start)}  ${code.slice(end)}`);
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSaveAndRun(true);
    }
  };

  return (
    <aside
      aria-label="Mod Runner"
      className="fixed top-[min(2.4vh,2vw)] left-[min(2.4vh,2vw)] z-50 flex max-h-[90vh] w-[min(95vw,560px)] flex-col border border-white/25 bg-[#0d1017]/95 text-slate-100 shadow-2xl backdrop-blur-md"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-white/15 px-3 py-2">
        <div>
          <h2 className="font-fell-sc text-base tracking-wider text-slate-100">Mod Runner [M]</h2>
          <p className="text-[10px] text-slate-400">
            {totalActive === 0 ? 'Vanilla' : `${totalActive} active`} · {maps.length} maps · {builtInPacks.length} packs · JS &amp; JSON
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

      <div className="grid grid-cols-4 border-b border-white/15 text-[11px]">
        {(
          [
            ['runner', 'Runner'],
            ['world', `Maps & Menu`],
            ['api', 'API Docs'],
            ['console', `Console (${scriptLogs.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`font-fell-sc flex cursor-pointer items-center justify-center gap-1.5 py-1.5 tracking-wider transition-colors ${
              tab === id
                ? 'border-b-2 border-[#d9b378] bg-white/5 text-[#f0d8b2]'
                : 'border-b border-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>{label}</span>
            {id === 'console' && errorCount > 0 && (
              <span className="border border-red-400/60 bg-red-950/80 px-1 font-mono text-[9px] text-red-200">
                {errorCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        {tab === 'runner' && (
          <>
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[10px] tracking-wider text-slate-500 uppercase">Templates:</span>
              {MOD_SCRIPT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl.id)}
                  className="cursor-pointer border border-white/15 bg-white/[0.03] px-2 py-0.5 text-[10px] text-slate-300 transition-colors hover:border-[#d9b378] hover:text-[#f0d8b2]"
                >
                  {tpl.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Mod name (JS)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-w-0 flex-1 border border-white/20 bg-[#141923] px-2 py-1 text-xs text-white placeholder:text-slate-500 focus:border-[#d9b378] focus:outline-none"
              />
              <span className="shrink-0 border border-[#d9b378]/50 bg-[#d9b378]/10 px-1.5 py-1 font-mono text-[10px] uppercase text-[#f0d8b2]">
                {detected}
              </span>
              <button
                type="button"
                onClick={startNew}
                className="shrink-0 cursor-pointer border border-white/15 px-2 py-1 text-[10px] text-slate-300 hover:border-[#d9b378] hover:text-[#f0d8b2]"
              >
                + New
              </button>
            </div>

            <div className="relative">
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={handleCodeKeyDown}
                rows={12}
                spellCheck={false}
                placeholder="Write JS (uses `api` & `THREE`) or paste a JSON mod pack..."
                className="w-full resize-y border border-white/20 bg-[#0b0e14] p-2.5 font-mono text-[11px] leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-[#d9b378] focus:outline-none"
              />
              <div className="pointer-events-none absolute right-2 bottom-2 font-mono text-[9px] text-slate-500">
                {lineCount}L · {code.length}C
              </div>
            </div>

            {status && <div className="text-[11px] text-[#f0d8b2]">{status}</div>}
            {editingKind === 'js' && editingId && scriptErrors[editingId] && (
              <div className="border border-red-400/40 bg-red-950/40 px-2 py-1 font-mono text-[10px] text-red-200">
                {scriptErrors[editingId]}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleSaveAndRun(true)}
                className="font-fell-sc cursor-pointer border border-[#d9b378] bg-[#d9b378]/20 py-1.5 text-xs tracking-wider text-[#f0d8b2] hover:bg-[#d9b378]/30"
              >
                Run Mod (Ctrl+Enter)
              </button>
              <button
                type="button"
                onClick={() => handleSaveAndRun(false)}
                className="font-fell-sc cursor-pointer border border-white/25 py-1.5 text-xs tracking-wider text-slate-200 hover:border-white/50"
              >
                Save Only
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer border border-white/15 py-1 text-[10px] text-slate-300 hover:border-white/40"
              >
                Import .js / .json
              </button>
              <button
                type="button"
                onClick={handleExportAll}
                className="cursor-pointer border border-white/15 py-1 text-[10px] text-slate-300 hover:border-white/40"
              >
                Export All
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".js,.mjs,.ts,.json,.txt,application/json,text/javascript"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>

            <div className="space-y-1.5 border-t border-white/10 pt-2">
              <input
                type="text"
                placeholder="Search your mods & packs..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="w-full border border-white/15 bg-[#141923] px-2 py-1 text-[11px] text-white placeholder:text-slate-500 focus:border-[#d9b378] focus:outline-none"
              />

              {userItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-fell-sc text-[11px] tracking-wider text-[#f0d8b2]">
                    Your Mods ({userItems.length})
                  </div>
                  {userItems.map((item) => (
                    <div
                      key={`${item.kind}:${item.id}`}
                      className={`flex items-start justify-between gap-2 border px-2.5 py-1.5 ${
                        item.active
                          ? 'border-[#d9b378]/65 bg-[#1a1f2b]/90 text-slate-100'
                          : 'border-white/10 bg-[#0d1017]/60 text-slate-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-fell-sc truncate text-sm tracking-wide">
                            {item.name}
                          </span>
                          <span className="border border-white/15 px-1 font-mono text-[9px] uppercase text-slate-400">
                            {item.kind}
                          </span>
                          {item.live && item.kind === 'js' && (
                            <span className="border border-emerald-400/50 px-1 text-[9px] text-emerald-300">
                              LIVE
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[10px] text-slate-400">{item.sub}</p>
                        {item.error && (
                          <p className="truncate font-mono text-[10px] text-red-300">{item.error}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleItem(item)}
                          className={`font-fell-sc cursor-pointer border px-2 py-0.5 text-[10px] tracking-wider ${
                            item.active
                              ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                              : 'border-white/20 text-slate-400 hover:border-white/40'
                          }`}
                        >
                          {item.active ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditItem(item)}
                          title="Edit"
                          className="cursor-pointer border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-[#d9b378]"
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item)}
                          title="Delete"
                          className="cursor-pointer border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-red-400/60 hover:text-red-300"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {filteredBuiltIn.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="font-fell-sc text-[11px] tracking-wider text-slate-400">
                    Packs ({filteredBuiltIn.length})
                  </div>
                  {filteredBuiltIn.map((pack) => {
                    const isOn = enabledSet.has(pack.id);
                    return (
                      <div
                        key={pack.id}
                        className={`flex items-start justify-between gap-2 border px-2.5 py-1.5 ${
                          isOn
                            ? 'border-[#d9b378]/65 bg-[#1a1f2b]/90 text-slate-100'
                            : 'border-white/10 bg-[#0d1017]/60 text-slate-300'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-fell-sc truncate text-sm tracking-wide">
                              {pack.name}
                            </span>
                            <span className="border border-white/15 px-1 text-[9px] text-slate-400">
                              {pack.category}
                            </span>
                          </div>
                          <p className="text-[10px] leading-snug text-slate-400">
                            {pack.description}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleMod(pack.id)}
                            className={`font-fell-sc cursor-pointer border px-2 py-0.5 text-[10px] tracking-wider ${
                              isOn
                                ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                                : 'border-white/20 text-slate-400 hover:border-white/40'
                            }`}
                          >
                            {isOn ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInspectPack(pack)}
                            title="Copy pack JSON into editor"
                            className="cursor-pointer border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-[#d9b378] hover:text-[#f0d8b2]"
                          >
                            ⧉
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {userItems.length === 0 && filteredBuiltIn.length === 0 && (
                <p className="py-3 text-center text-[11px] text-slate-500">No matches.</p>
              )}
            </div>
          </>
        )}

        {tab === 'world' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="font-fell-sc text-sm tracking-wider text-[#f0d8b2]">
                  Maps ({maps.length})
                </h3>
                <button
                  type="button"
                  onClick={() => applyTemplate('custom-map')}
                  className="cursor-pointer border border-white/15 px-2 py-0.5 text-[10px] text-slate-300 hover:border-[#d9b378] hover:text-[#f0d8b2]"
                >
                  + Map Template
                </button>
              </div>
              {maps.map((m) => {
                const isActive = m.id === activeMapId;
                return (
                  <div
                    key={m.id}
                    className={`flex items-start justify-between gap-2 border px-2.5 py-2 ${
                      isActive
                        ? 'border-[#d9b378]/70 bg-[#1a1f2b]/90'
                        : 'border-white/10 bg-[#0d1017]/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-fell-sc text-sm text-slate-100">{m.name}</span>
                        <span className="font-mono text-[9px] text-slate-500">{m.id}</span>
                      </div>
                      {m.description && (
                        <p className="text-[10px] leading-snug text-slate-400">{m.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isActive}
                      onClick={() => onSelectMap(m.id)}
                      className={`font-fell-sc shrink-0 cursor-pointer border px-2.5 py-1 text-[10px] tracking-wider ${
                        isActive
                          ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2] opacity-80'
                          : 'border-white/25 text-slate-200 hover:border-[#d9b378] hover:text-[#f0d8b2]'
                      }`}
                    >
                      {isActive ? 'Loaded' : 'Load'}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between">
                <h3 className="font-fell-sc text-sm tracking-wider text-[#f0d8b2]">Main Menu</h3>
                <button
                  type="button"
                  onClick={() => onToggleMenu(!menuOpen)}
                  className={`font-fell-sc cursor-pointer border px-2.5 py-0.5 text-[10px] tracking-wider ${
                    menuOpen
                      ? 'border-[#d9b378] bg-[#d9b378]/20 text-[#f0d8b2]'
                      : 'border-white/25 text-slate-200 hover:border-[#d9b378]'
                  }`}
                >
                  {menuOpen ? 'Hide Menu' : 'Preview Menu'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400">Title</span>
                  <input
                    type="text"
                    value={menuConfig.title}
                    onChange={(e) => onUpdateMenuConfig({ title: e.target.value })}
                    className="w-full border border-white/15 bg-[#141923] px-2 py-1 text-[11px] text-white focus:border-[#d9b378] focus:outline-none"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400">Play Button</span>
                  <input
                    type="text"
                    value={menuConfig.playLabel}
                    onChange={(e) => onUpdateMenuConfig({ playLabel: e.target.value })}
                    className="w-full border border-white/15 bg-[#141923] px-2 py-1 text-[11px] text-white focus:border-[#d9b378] focus:outline-none"
                  />
                </label>
                <label className="col-span-2 space-y-0.5">
                  <span className="text-[10px] text-slate-400">Subtitle</span>
                  <input
                    type="text"
                    value={menuConfig.subtitle}
                    onChange={(e) => onUpdateMenuConfig({ subtitle: e.target.value })}
                    className="w-full border border-white/15 bg-[#141923] px-2 py-1 text-[11px] text-white focus:border-[#d9b378] focus:outline-none"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={menuConfig.showMapSelect}
                    onChange={(e) => onUpdateMenuConfig({ showMapSelect: e.target.checked })}
                    className="accent-[#d9b378]"
                  />
                  Map Select
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={menuConfig.showModsButton}
                    onChange={(e) => onUpdateMenuConfig({ showModsButton: e.target.checked })}
                    className="accent-[#d9b378]"
                  />
                  Mods Button
                </label>
                <button
                  type="button"
                  onClick={() => applyTemplate('main-menu')}
                  className="ml-auto cursor-pointer border border-white/15 px-2 py-0.5 text-[10px] text-slate-300 hover:border-[#d9b378] hover:text-[#f0d8b2]"
                >
                  Open Menu Script
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'api' && (
          <div className="space-y-2.5">
            <input
              type="text"
              placeholder="Search API (e.g. panel, spawn, map, menu)..."
              value={apiFilter}
              onChange={(e) => setApiFilter(e.target.value)}
              className="w-full border border-white/15 bg-[#141923] px-2 py-1 text-[11px] text-white placeholder:text-slate-500 focus:border-[#d9b378] focus:outline-none"
            />
            {status && <div className="text-[10px] text-[#f0d8b2]">{status}</div>}
            {filteredApiGroups.map((grp) => (
              <div key={grp.group} className="space-y-1">
                <div className="font-fell-sc text-xs tracking-wider text-[#f0d8b2]">
                  {grp.group}
                </div>
                <div className="space-y-1">
                  {grp.items.map((item) => (
                    <div
                      key={item.sig}
                      className="flex items-start justify-between gap-2 border border-white/10 bg-[#0b0e14] px-2 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="break-words font-mono text-[10px] text-slate-100">
                          {item.sig}
                        </div>
                        <div className="text-[10px] text-slate-400">{item.desc}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyText(item.sig)}
                        title="Copy signature"
                        className="shrink-0 cursor-pointer border border-white/15 px-1.5 py-0.5 text-[9px] text-slate-400 hover:border-[#d9b378] hover:text-[#f0d8b2]"
                      >
                        Copy
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {filteredApiGroups.length === 0 && (
              <p className="py-3 text-center text-[11px] text-slate-500">No matching API methods.</p>
            )}
          </div>
        )}

        {tab === 'console' && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['all', 'error', 'warn', 'log'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLogFilter(lvl)}
                    className={`cursor-pointer border px-1.5 py-0.5 text-[10px] uppercase ${
                      logFilter === lvl
                        ? 'border-[#d9b378] bg-[#d9b378]/15 text-[#f0d8b2]'
                        : 'border-white/15 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onClearScriptLogs}
                className="cursor-pointer border border-white/15 px-2 py-0.5 text-[10px] text-slate-400 hover:text-white"
              >
                Clear
              </button>
            </div>
            <div className="max-h-96 space-y-1 overflow-y-auto border border-white/15 bg-[#0b0e14] p-2 font-mono text-[10px]">
              {filteredLogs.length === 0 ? (
                <div className="text-slate-500">
                  {scriptLogs.length === 0
                    ? 'No output yet. Use api.log(...) in a mod.'
                    : `No ${logFilter} entries.`}
                </div>
              ) : (
                filteredLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className={
                      entry.level === 'error'
                        ? 'text-red-300'
                        : entry.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-slate-200'
                    }
                  >
                    <span className="text-slate-500">[{entry.time}]</span>{' '}
                    <span className="text-[#d9b378]">{entry.scriptName}:</span> {entry.message}
                  </div>
                ))
              )}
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
          Disable All
        </button>
        <button
          type="button"
          onClick={onApply}
          className="font-fell-sc cursor-pointer border border-white/45 bg-white/10 px-3 py-1 text-xs tracking-wider text-white hover:bg-white/20"
        >
          Reload Engine
        </button>
      </div>
    </aside>
  );
}
