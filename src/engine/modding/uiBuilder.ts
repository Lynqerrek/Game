export type UiPanelAnchor = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
export type UiPanelTheme = 'gothic' | 'minimal' | 'neon';
export type UiButtonVariant = 'primary' | 'secondary' | 'danger';

export interface UiThemeOverrides {
  surface?: string;
  border?: string;
  accent?: string;
  text?: string;
  muted?: string;
  radius?: string;
}

export interface UiPanelOptions {
  id?: string;
  title?: string;
  subtitle?: string;
  anchor?: UiPanelAnchor;
  x?: number;
  y?: number;
  width?: number;
  draggable?: boolean;
  collapsible?: boolean;
  closable?: boolean;
  open?: boolean;
  releasePointerOnOpen?: boolean;
  theme?: UiPanelTheme;
  zIndex?: number;
  onClose?: () => void;
}

export interface UiTextHandle {
  readonly el: HTMLDivElement;
  setText: (value: string) => void;
}

export interface UiStatHandle {
  readonly el: HTMLDivElement;
  set: (value: string | number) => void;
}

export interface UiButtonHandle {
  readonly el: HTMLButtonElement;
  setLabel: (label: string) => void;
  setDisabled: (disabled: boolean) => void;
}

export interface UiToggleHandle {
  readonly el: HTMLLabelElement;
  get: () => boolean;
  set: (value: boolean) => void;
}

export interface UiSliderOptions {
  min: number;
  max: number;
  step?: number;
  value?: number;
  suffix?: string;
  onChange?: (value: number) => void;
}

export interface UiSliderHandle {
  readonly el: HTMLDivElement;
  get: () => number;
  set: (value: number) => void;
}

export interface UiSelectOption {
  label: string;
  value: string;
}

export interface UiSelectHandle {
  readonly el: HTMLLabelElement;
  get: () => string;
  set: (value: string) => void;
}

export interface UiInputOptions {
  value?: string;
  placeholder?: string;
  onChange?: (value: string) => void;
  onEnter?: (value: string) => void;
}

export interface UiInputHandle {
  readonly el: HTMLLabelElement;
  get: () => string;
  set: (value: string) => void;
}

export interface UiBarOptions {
  value?: number;
  max?: number;
  color?: string;
}

export interface UiBarHandle {
  readonly el: HTMLDivElement;
  set: (value: number, max?: number) => void;
}

export interface UiPanelHandle {
  readonly el: HTMLDivElement;
  readonly body: HTMLDivElement;
  show: () => void;
  hide: () => void;
  toggleOpen: () => boolean;
  isOpen: () => boolean;
  setTitle: (title: string) => void;
  text: (content: string, opts?: { muted?: boolean; color?: string; mono?: boolean }) => UiTextHandle;
  stat: (label: string, value?: string | number, opts?: { color?: string }) => UiStatHandle;
  button: (
    label: string,
    onClick: () => void,
    opts?: { variant?: UiButtonVariant; accent?: string; fullWidth?: boolean },
  ) => UiButtonHandle;
  row: (build: (row: UiContainer) => void) => HTMLDivElement;
  toggle: (label: string, initial: boolean, onChange?: (value: boolean) => void) => UiToggleHandle;
  slider: (label: string, opts: UiSliderOptions) => UiSliderHandle;
  select: (
    label: string,
    options: ReadonlyArray<string | UiSelectOption>,
    initial?: string,
    onChange?: (value: string) => void,
  ) => UiSelectHandle;
  input: (label: string, opts?: UiInputOptions) => UiInputHandle;
  bar: (label: string, opts?: UiBarOptions) => UiBarHandle;
  divider: () => HTMLHRElement;
  clear: () => void;
  remove: () => void;
}

export interface UiContainer {
  text: UiPanelHandle['text'];
  stat: UiPanelHandle['stat'];
  button: UiPanelHandle['button'];
  toggle: UiPanelHandle['toggle'];
  slider: UiPanelHandle['slider'];
  select: UiPanelHandle['select'];
  input: UiPanelHandle['input'];
  bar: UiPanelHandle['bar'];
}

export interface UiModalButton {
  label: string;
  variant?: UiButtonVariant;
  onClick?: () => void;
}

export interface UiModalOptions {
  title: string;
  body?: string;
  buttons?: readonly UiModalButton[];
  width?: number;
  dismissible?: boolean;
  onClose?: () => void;
}

export interface UiModalHandle {
  readonly el: HTMLDivElement;
  close: () => void;
}

export interface ModUiApi {
  panel: (opts?: UiPanelOptions) => UiPanelHandle;
  modal: (opts: UiModalOptions) => UiModalHandle;
  confirm: (
    message: string,
    opts?: { title?: string; okLabel?: string; cancelLabel?: string },
  ) => Promise<boolean>;
  prompt: (
    message: string,
    opts?: { title?: string; defaultValue?: string; placeholder?: string; okLabel?: string; cancelLabel?: string },
  ) => Promise<string | null>;
  toast: (message: string, durationMs?: number) => void;
  theme: (overrides: UiThemeOverrides) => void;
}

const MOD_UI_BASE_CSS = `
.gmui-panel {
  --gmui-surface: rgba(13, 16, 23, 0.9);
  --gmui-border: rgba(217, 179, 120, 0.42);
  --gmui-accent: #d9b378;
  --gmui-text: #f1f5f9;
  --gmui-muted: rgba(203, 213, 225, 0.72);
  --gmui-radius: 0px;
  position: fixed;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  min-width: 190px;
  max-width: min(92vw, 480px);
  max-height: 84vh;
  background: var(--gmui-surface);
  border: 1px solid var(--gmui-border);
  border-radius: var(--gmui-radius);
  color: var(--gmui-text);
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(8px);
  font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  font-size: 12px;
  line-height: 1.4;
  user-select: none;
  box-sizing: border-box;
}
.gmui-panel[data-theme="minimal"] {
  --gmui-surface: rgba(15, 20, 28, 0.84);
  --gmui-border: rgba(255, 255, 255, 0.18);
  --gmui-accent: #e2e8f0;
  --gmui-radius: 6px;
}
.gmui-panel[data-theme="neon"] {
  --gmui-surface: rgba(7, 10, 18, 0.9);
  --gmui-border: rgba(56, 189, 248, 0.58);
  --gmui-accent: #38bdf8;
  --gmui-text: #e0f2fe;
  --gmui-muted: rgba(186, 230, 253, 0.72);
  --gmui-radius: 4px;
}
.gmui-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
}
.gmui-header[data-draggable="true"] { cursor: grab; }
.gmui-header[data-draggable="true"]:active { cursor: grabbing; }
.gmui-title-wrap { min-width: 0; flex: 1; }
.gmui-title {
  font-family: "IM Fell English SC", Georgia, serif;
  font-size: 14px;
  letter-spacing: 0.08em;
  color: var(--gmui-accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gmui-subtitle { font-size: 10px; color: var(--gmui-muted); }
.gmui-header-btns { display: flex; gap: 4px; }
.gmui-icon-btn {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: transparent;
  color: var(--gmui-muted);
  cursor: pointer;
  width: 22px;
  height: 22px;
  padding: 0;
  font-size: 12px;
  line-height: 1;
  border-radius: var(--gmui-radius);
}
.gmui-icon-btn:hover { border-color: var(--gmui-accent); color: var(--gmui-text); }
.gmui-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  overflow-y: auto;
}
.gmui-row { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
.gmui-row > * { flex: 1 1 0; min-width: 0; }
.gmui-text { font-size: 11px; color: var(--gmui-text); word-break: break-word; }
.gmui-stat {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 3px 6px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: var(--gmui-radius);
}
.gmui-stat-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--gmui-muted); }
.gmui-stat-val { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: var(--gmui-accent); }
.gmui-btn {
  appearance: none;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.06);
  color: var(--gmui-text);
  padding: 6px 10px;
  font-family: "IM Fell English SC", Georgia, serif;
  font-size: 12px;
  letter-spacing: 0.08em;
  border-radius: var(--gmui-radius);
  transition: background 120ms, border-color 120ms, opacity 120ms;
}
.gmui-btn:hover:not(:disabled) { border-color: var(--gmui-accent); background: rgba(255, 255, 255, 0.12); }
.gmui-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.gmui-btn[data-variant="primary"] {
  border-color: var(--gmui-accent);
  background: rgba(217, 179, 120, 0.18);
  color: var(--gmui-text);
}
.gmui-btn[data-variant="danger"] {
  border-color: rgba(248, 113, 113, 0.55);
  background: rgba(127, 29, 29, 0.35);
  color: #fecaca;
}
.gmui-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  font-size: 11px;
  color: var(--gmui-text);
}
.gmui-toggle input { accent-color: var(--gmui-accent); width: 14px; height: 14px; cursor: pointer; }
.gmui-field { display: flex; flex-direction: column; gap: 3px; font-size: 11px; }
.gmui-field-head { display: flex; justify-content: space-between; gap: 6px; color: var(--gmui-muted); font-size: 10px; }
.gmui-field-val { font-family: ui-monospace, SFMono-Regular, monospace; color: var(--gmui-accent); }
.gmui-slider { width: 100%; accent-color: var(--gmui-accent); cursor: pointer; margin: 0; }
.gmui-input, .gmui-select {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(9, 12, 18, 0.9);
  color: var(--gmui-text);
  padding: 5px 7px;
  font-size: 11px;
  border-radius: var(--gmui-radius);
  outline: none;
}
.gmui-input:focus, .gmui-select:focus { border-color: var(--gmui-accent); }
.gmui-bar-track {
  width: 100%;
  height: 7px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.14);
  overflow: hidden;
  border-radius: var(--gmui-radius);
}
.gmui-bar-fill { height: 100%; background: var(--gmui-accent); transition: width 80ms linear; }
.gmui-divider { border: 0; border-top: 1px solid rgba(255, 255, 255, 0.12); margin: 2px 0; }
.gmui-backdrop {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(5, 7, 12, 0.65);
  backdrop-filter: blur(3px);
  z-index: 60;
}
`;

export interface ModUiBuilderDeps {
  mount: (content?: string | Node) => HTMLDivElement;
  addStyle: (css: string) => HTMLStyleElement;
  releasePointer: () => void;
  notify: (message: string, durationMs?: number) => void;
  onCleanup: (fn: () => void) => void;
}

export function createModUiApi(deps: ModUiBuilderDeps): ModUiApi {
  let baseStyleInjected = false;
  let themeStyleEl: HTMLStyleElement | null = null;
  const activeThemes: UiThemeOverrides = {};

  const ensureStyles = () => {
    if (baseStyleInjected) return;
    baseStyleInjected = true;
    deps.addStyle(MOD_UI_BASE_CSS);
  };

  const applyThemeVars = (el: HTMLElement) => {
    if (activeThemes.surface) el.style.setProperty('--gmui-surface', activeThemes.surface);
    if (activeThemes.border) el.style.setProperty('--gmui-border', activeThemes.border);
    if (activeThemes.accent) el.style.setProperty('--gmui-accent', activeThemes.accent);
    if (activeThemes.text) el.style.setProperty('--gmui-text', activeThemes.text);
    if (activeThemes.muted) el.style.setProperty('--gmui-muted', activeThemes.muted);
    if (activeThemes.radius) el.style.setProperty('--gmui-radius', activeThemes.radius);
  };

  const attachControls = (target: HTMLElement): UiContainer => ({
    text: (content, opts = {}) => {
      const el = document.createElement('div');
      el.className = 'gmui-text';
      el.textContent = content;
      if (opts.muted) el.style.color = 'var(--gmui-muted)';
      if (opts.color) el.style.color = opts.color;
      if (opts.mono) el.style.fontFamily = 'ui-monospace, SFMono-Regular, monospace';
      target.appendChild(el);
      return {
        el,
        setText: (v: string) => {
          el.textContent = v;
        },
      };
    },
    stat: (label, value = '', opts = {}) => {
      const el = document.createElement('div');
      el.className = 'gmui-stat';
      const lbl = document.createElement('span');
      lbl.className = 'gmui-stat-label';
      lbl.textContent = label;
      const val = document.createElement('span');
      val.className = 'gmui-stat-val';
      val.textContent = String(value);
      if (opts.color) val.style.color = opts.color;
      el.append(lbl, val);
      target.appendChild(el);
      return {
        el,
        set: (v: string | number) => {
          val.textContent = String(v);
        },
      };
    },
    button: (label, onClick, opts = {}) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'gmui-btn';
      el.dataset.variant = opts.variant ?? 'secondary';
      el.textContent = label;
      if (opts.fullWidth) el.style.width = '100%';
      if (opts.accent) {
        el.style.borderColor = opts.accent;
        el.style.color = opts.accent;
      }
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      target.appendChild(el);
      return {
        el,
        setLabel: (next: string) => {
          el.textContent = next;
        },
        setDisabled: (disabled: boolean) => {
          el.disabled = disabled;
        },
      };
    },
    toggle: (label, initial, onChange) => {
      const el = document.createElement('label');
      el.className = 'gmui-toggle';
      const span = document.createElement('span');
      span.textContent = label;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(initial);
      input.addEventListener('change', () => onChange?.(input.checked));
      el.append(span, input);
      target.appendChild(el);
      return {
        el,
        get: () => input.checked,
        set: (v: boolean) => {
          input.checked = Boolean(v);
        },
      };
    },
    slider: (label, opts) => {
      const el = document.createElement('div');
      el.className = 'gmui-field';
      const head = document.createElement('div');
      head.className = 'gmui-field-head';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const suffix = opts.suffix ?? '';
      const valSpan = document.createElement('span');
      valSpan.className = 'gmui-field-val';
      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'gmui-slider';
      input.min = String(opts.min);
      input.max = String(opts.max);
      input.step = String(opts.step ?? 1);
      const startVal = opts.value ?? opts.min;
      input.value = String(startVal);
      valSpan.textContent = `${startVal}${suffix}`;
      input.addEventListener('input', () => {
        const num = Number(input.value);
        valSpan.textContent = `${num}${suffix}`;
        opts.onChange?.(num);
      });
      head.append(lbl, valSpan);
      el.append(head, input);
      target.appendChild(el);
      return {
        el,
        get: () => Number(input.value),
        set: (v: number) => {
          input.value = String(v);
          valSpan.textContent = `${v}${suffix}`;
        },
      };
    },
    select: (label, options, initial, onChange) => {
      const el = document.createElement('label');
      el.className = 'gmui-field';
      const lbl = document.createElement('span');
      lbl.className = 'gmui-field-head';
      lbl.textContent = label;
      const sel = document.createElement('select');
      sel.className = 'gmui-select';
      for (const opt of options) {
        const o = document.createElement('option');
        if (typeof opt === 'string') {
          o.value = opt;
          o.textContent = opt;
        } else {
          o.value = opt.value;
          o.textContent = opt.label;
        }
        sel.appendChild(o);
      }
      if (initial !== undefined) sel.value = initial;
      sel.addEventListener('change', () => onChange?.(sel.value));
      el.append(lbl, sel);
      target.appendChild(el);
      return {
        el,
        get: () => sel.value,
        set: (v: string) => {
          sel.value = v;
        },
      };
    },
    input: (label, opts = {}) => {
      const el = document.createElement('label');
      el.className = 'gmui-field';
      const lbl = document.createElement('span');
      lbl.className = 'gmui-field-head';
      lbl.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'gmui-input';
      inp.value = opts.value ?? '';
      inp.placeholder = opts.placeholder ?? '';
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') opts.onEnter?.(inp.value);
      });
      inp.addEventListener('input', () => opts.onChange?.(inp.value));
      el.append(lbl, inp);
      target.appendChild(el);
      return {
        el,
        get: () => inp.value,
        set: (v: string) => {
          inp.value = v;
        },
      };
    },
    bar: (label, opts = {}) => {
      const el = document.createElement('div');
      el.className = 'gmui-field';
      const head = document.createElement('div');
      head.className = 'gmui-field-head';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const valSpan = document.createElement('span');
      valSpan.className = 'gmui-field-val';
      const track = document.createElement('div');
      track.className = 'gmui-bar-track';
      const fill = document.createElement('div');
      fill.className = 'gmui-bar-fill';
      if (opts.color) fill.style.background = opts.color;
      track.appendChild(fill);
      let maxVal = opts.max && opts.max > 0 ? opts.max : 100;
      const update = (v: number, nextMax?: number) => {
        if (nextMax !== undefined && nextMax > 0) maxVal = nextMax;
        const pct = Math.max(0, Math.min(100, (v / maxVal) * 100));
        fill.style.width = `${pct}%`;
        valSpan.textContent = `${Math.round(pct)}%`;
      };
      update(opts.value ?? 100, maxVal);
      head.append(lbl, valSpan);
      el.append(head, track);
      target.appendChild(el);
      return { el, set: update };
    },
  });

  const panel = (opts: UiPanelOptions = {}): UiPanelHandle => {
    ensureStyles();
    const root = deps.mount();
    root.style.zIndex = String(opts.zIndex ?? 38);

    const card = document.createElement('div');
    card.className = 'gmui-panel';
    if (opts.id) card.dataset.panelId = opts.id;
    card.dataset.theme = opts.theme ?? 'gothic';
    card.style.width = `${opts.width ?? 250}px`;
    applyThemeVars(card);
    card.addEventListener('keydown', (e) => e.stopPropagation());

    const anchor = opts.anchor ?? 'top-left';
    const px = opts.x ?? 16;
    const py = opts.y ?? 16;
    if (anchor === 'top-left') {
      card.style.left = `${px}px`;
      card.style.top = `${py}px`;
    } else if (anchor === 'top-right') {
      card.style.right = `${px}px`;
      card.style.top = `${py}px`;
    } else if (anchor === 'bottom-left') {
      card.style.left = `${px}px`;
      card.style.bottom = `${py}px`;
    } else if (anchor === 'bottom-right') {
      card.style.right = `${px}px`;
      card.style.bottom = `${py}px`;
    } else {
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.transform = 'translate(-50%, -50%)';
    }

    const header = document.createElement('div');
    header.className = 'gmui-header';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'gmui-title-wrap';
    const titleEl = document.createElement('div');
    titleEl.className = 'gmui-title';
    titleEl.textContent = opts.title ?? 'Mod Panel';
    titleWrap.appendChild(titleEl);
    if (opts.subtitle) {
      const subEl = document.createElement('div');
      subEl.className = 'gmui-subtitle';
      subEl.textContent = opts.subtitle;
      titleWrap.appendChild(subEl);
    }

    const body = document.createElement('div');
    body.className = 'gmui-body';

    const headerBtns = document.createElement('div');
    headerBtns.className = 'gmui-header-btns';

    let collapsed = false;
    if (opts.collapsible !== false) {
      const colBtn = document.createElement('button');
      colBtn.type = 'button';
      colBtn.className = 'gmui-icon-btn';
      colBtn.title = 'Collapse';
      colBtn.textContent = '−';
      colBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        collapsed = !collapsed;
        body.style.display = collapsed ? 'none' : 'flex';
        colBtn.textContent = collapsed ? '+' : '−';
      });
      headerBtns.appendChild(colBtn);
    }

    let isOpen = opts.open !== false;
    const setOpen = (next: boolean) => {
      isOpen = next;
      card.style.display = next ? 'flex' : 'none';
      if (next && opts.releasePointerOnOpen) deps.releasePointer();
    };

    if (opts.closable) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'gmui-icon-btn';
      closeBtn.title = 'Close';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setOpen(false);
        opts.onClose?.();
      });
      headerBtns.appendChild(closeBtn);
    }

    header.append(titleWrap, headerBtns);

    if (opts.draggable !== false) {
      header.dataset.draggable = 'true';
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let origLeft = 0;
      let origTop = 0;
      const onMove = (e: PointerEvent) => {
        if (!dragging) return;
        card.style.left = `${Math.max(4, Math.min(window.innerWidth - 60, origLeft + (e.clientX - startX)))}px`;
        card.style.top = `${Math.max(4, Math.min(window.innerHeight - 36, origTop + (e.clientY - startY)))}px`;
        card.style.right = 'auto';
        card.style.bottom = 'auto';
        card.style.transform = 'none';
      };
      const onUp = () => {
        dragging = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      header.addEventListener('pointerdown', (e) => {
        if ((e.target as HTMLElement | null)?.closest('button')) return;
        const rect = card.getBoundingClientRect();
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        origLeft = rect.left;
        origTop = rect.top;
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
      deps.onCleanup(onUp);
    }

    card.append(header, body);
    root.appendChild(card);
    setOpen(isOpen);

    const baseControls = attachControls(body);

    return {
      el: card,
      body,
      show: () => setOpen(true),
      hide: () => setOpen(false),
      toggleOpen: () => {
        const next = !isOpen;
        setOpen(next);
        return next;
      },
      isOpen: () => isOpen,
      setTitle: (t: string) => {
        titleEl.textContent = t;
      },
      ...baseControls,
      row: (build) => {
        const rowEl = document.createElement('div');
        rowEl.className = 'gmui-row';
        build(attachControls(rowEl));
        body.appendChild(rowEl);
        return rowEl;
      },
      divider: () => {
        const hr = document.createElement('hr');
        hr.className = 'gmui-divider';
        body.appendChild(hr);
        return hr;
      },
      clear: () => {
        body.innerHTML = '';
      },
      remove: () => {
        root.remove();
      },
    };
  };

  const modal = (opts: UiModalOptions): UiModalHandle => {
    ensureStyles();
    deps.releasePointer();
    const root = deps.mount();
    root.style.zIndex = '60';
    const backdrop = document.createElement('div');
    backdrop.className = 'gmui-backdrop';

    const card = document.createElement('div');
    card.className = 'gmui-panel';
    card.style.position = 'relative';
    card.style.width = `${opts.width ?? 340}px`;
    applyThemeVars(card);
    card.addEventListener('keydown', (e) => e.stopPropagation());

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      root.remove();
      opts.onClose?.();
    };

    if (opts.dismissible !== false) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
    }

    const header = document.createElement('div');
    header.className = 'gmui-header';
    const titleEl = document.createElement('div');
    titleEl.className = 'gmui-title';
    titleEl.textContent = opts.title;
    header.appendChild(titleEl);

    const body = document.createElement('div');
    body.className = 'gmui-body';
    if (opts.body) {
      const p = document.createElement('div');
      p.className = 'gmui-text';
      p.textContent = opts.body;
      body.appendChild(p);
    }

    if (opts.buttons && opts.buttons.length > 0) {
      const row = document.createElement('div');
      row.className = 'gmui-row';
      for (const b of opts.buttons) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gmui-btn';
        btn.dataset.variant = b.variant ?? 'secondary';
        btn.textContent = b.label;
        btn.addEventListener('click', () => {
          b.onClick?.();
          close();
        });
        row.appendChild(btn);
      }
      body.appendChild(row);
    }

    card.append(header, body);
    backdrop.appendChild(card);
    root.appendChild(backdrop);

    return { el: card, close };
  };

  return {
    panel,
    modal,
    confirm: (message, opts = {}) =>
      new Promise<boolean>((resolve) => {
        let settled = false;
        const done = (v: boolean) => {
          if (settled) return;
          settled = true;
          resolve(v);
        };
        modal({
          title: opts.title ?? 'Confirm',
          body: message,
          onClose: () => done(false),
          buttons: [
            { label: opts.cancelLabel ?? 'Cancel', variant: 'secondary', onClick: () => done(false) },
            { label: opts.okLabel ?? 'Confirm', variant: 'primary', onClick: () => done(true) },
          ],
        });
      }),
    prompt: (message, opts = {}) =>
      new Promise<string | null>((resolve) => {
        ensureStyles();
        deps.releasePointer();
        let settled = false;
        const root = deps.mount();
        root.style.zIndex = '60';
        const backdrop = document.createElement('div');
        backdrop.className = 'gmui-backdrop';
        const card = document.createElement('div');
        card.className = 'gmui-panel';
        card.style.position = 'relative';
        card.style.width = '340px';
        applyThemeVars(card);
        const header = document.createElement('div');
        header.className = 'gmui-header';
        const titleEl = document.createElement('div');
        titleEl.className = 'gmui-title';
        titleEl.textContent = opts.title ?? 'Input';
        header.appendChild(titleEl);
        const body = document.createElement('div');
        body.className = 'gmui-body';
        const msg = document.createElement('div');
        msg.className = 'gmui-text';
        msg.textContent = message;
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'gmui-input';
        inp.value = opts.defaultValue ?? '';
        inp.placeholder = opts.placeholder ?? '';
        const finish = (v: string | null) => {
          if (settled) return;
          settled = true;
          root.remove();
          resolve(v);
        };
        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') finish(inp.value);
          else if (e.key === 'Escape') finish(null);
        });
        const row = document.createElement('div');
        row.className = 'gmui-row';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'gmui-btn';
        cancelBtn.textContent = opts.cancelLabel ?? 'Cancel';
        cancelBtn.addEventListener('click', () => finish(null));
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'gmui-btn';
        okBtn.dataset.variant = 'primary';
        okBtn.textContent = opts.okLabel ?? 'OK';
        okBtn.addEventListener('click', () => finish(inp.value));
        row.append(cancelBtn, okBtn);
        body.append(msg, inp, row);
        card.append(header, body);
        backdrop.appendChild(card);
        root.appendChild(backdrop);
        requestAnimationFrame(() => inp.focus());
      }),
    toast: (message, durationMs) => deps.notify(message, durationMs),
    theme: (overrides) => {
      ensureStyles();
      Object.assign(activeThemes, overrides);
      const decls: string[] = [];
      if (overrides.surface) decls.push(`--gmui-surface:${overrides.surface}`);
      if (overrides.border) decls.push(`--gmui-border:${overrides.border}`);
      if (overrides.accent) decls.push(`--gmui-accent:${overrides.accent}`);
      if (overrides.text) decls.push(`--gmui-text:${overrides.text}`);
      if (overrides.muted) decls.push(`--gmui-muted:${overrides.muted}`);
      if (overrides.radius) decls.push(`--gmui-radius:${overrides.radius}`);
      if (decls.length > 0) {
        if (themeStyleEl) themeStyleEl.remove();
        themeStyleEl = deps.addStyle(`.gmui-panel{${decls.join(';')};}`);
      }
    },
  };
}
