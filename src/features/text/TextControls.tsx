import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
  Upload,
} from 'lucide-react';
import { listFamilies, styleSupport, subscribeFamilies } from '../../core/fonts/registry';
import { addUserFont } from '../../core/fonts/service';
import { useMetricsVersion } from '../../core/text/measure';
import { useEditorStore } from '../../model/store';
import { isText } from '../../model/types';
import type { TextObject } from '../../model/types';
import { coverageReport } from './coverage';
import type { CoverageIssue } from './coverage';
import { familyCss } from './fontCss';
import { applyObjectProps, applyRunStyle, computeFormatState, nudgeFontSize, selectedTextObjects, setScript, toggleRunFlag } from './format';
import type { FormatState } from './format';
import { ensureRunFonts } from './ops';
import { textStrings as t } from './strings';
import { useTextStore } from './textStore';

export function useFormatState(): FormatState {
  const editing = useTextStore((s) => s.editing);
  const sel = useTextStore((s) => s.sel);
  const pending = useTextStore((s) => s.pending);
  const defaults = useTextStore((s) => s.defaults);
  const objects = useEditorStore((s) => s.doc.objects);
  const selection = useEditorStore((s) => s.ui.selection);
  return useMemo(() => {
    const eo = editing ? objects[editing.id] : undefined;
    const selected = selection.map((id) => objects[id]).filter((o): o is TextObject => !!o && isText(o));
    return computeFormatState({ editingObject: eo && isText(eo) ? eo : null, sel, pending, selected, defaults: defaults.style });
  }, [editing, sel, pending, defaults, objects, selection]);
}

const btn = (on: boolean): string =>
  `inline-flex size-8 items-center justify-center rounded text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700 ${on ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50' : ''}`;
const field = 'rounded border border-slate-300 bg-white px-1.5 py-1 text-sm dark:border-slate-600 dark:bg-slate-900';

function Tog({ label, on, onClick, disabled, children }: { label: string; on: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on} disabled={disabled} className={btn(on) + (disabled ? ' opacity-40' : '')} onClick={onClick}>
      {children}
    </button>
  );
}

/** Number input that applies on Enter/blur and shows "" for mixed values. */
function Num({ label, value, min, max, step, onApply, width = 'w-16', list }: { label: string; value: number | undefined; min?: number; max?: number; step?: number; onApply: (v: number) => void; width?: string; list?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === undefined ? '' : String(Math.round(value * 100) / 100));
  const commit = (): void => {
    if (draft === null) return;
    const n = Number(draft);
    setDraft(null);
    if (draft.trim() !== '' && Number.isFinite(n)) onApply(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)));
  };
  return (
    <input
      type="number"
      aria-label={label}
      title={label}
      list={list}
      min={min}
      max={max}
      step={step}
      value={shown}
      placeholder={value === undefined ? t.mixed : undefined}
      className={`${field} ${width}`}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          // Applying may hand focus back to the text editor; without this the Enter keypress would
          // follow it there and replace the selected text with a line break.
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

function useFamilies() {
  return useSyncExternalStore(subscribeFamilies, listFamilies, listFamilies);
}

function FontPicker({ value }: { value: string | undefined }) {
  const fams = useFamilies();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const groups = (['standard', 'sans', 'serif', 'mono', 'script', 'user'] as const).map((g) => ({
    g,
    items: fams.filter((f) => f.category === g && f.family.toLowerCase().includes(q.toLowerCase())),
  }));
  const pick = (family: string): void => {
    setOpen(false);
    applyRunStyle({ fontFamily: family });
    void ensureRunFonts([{ ...useTextStore.getState().defaults.style, fontFamily: family, text: 'x' }]);
  };
  const upload = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const r = await addUserFont(file.name, new Uint8Array(await file.arrayBuffer()));
      setMsg(r.persisted ? t.fontAdded(r.family) : t.uploadFontNotSaved);
      pick(r.family);
    } catch (e) {
      setMsg(t.uploadFontFailed((e as Error).message));
    }
  };
  return (
    <div className="relative">
      <button type="button" aria-label={t.font} aria-haspopup="listbox" aria-expanded={open} className={`${field} w-36 truncate text-left`} style={{ fontFamily: value ? familyCss(value) : undefined }} onClick={() => setOpen(!open)}>
        {value ?? t.mixed}
      </button>
      {open && (
        <div role="listbox" aria-label={t.font} className="absolute left-0 top-full z-30 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-800">
          <input aria-label={t.fontSearch} placeholder={t.fontSearch} value={q} onChange={(e) => setQ(e.target.value)} className={`${field} mb-1 w-full`} />
          {groups.map(({ g, items }) =>
            items.length ? (
              <div key={g}>
                <div className="px-2 pt-1 text-xs uppercase tracking-wide text-slate-500">{t.groups[g]}</div>
                {items.map((f) => (
                  <button key={f.family} role="option" aria-selected={f.family === value} type="button" className="block w-full truncate rounded px-2 py-1 text-left text-base hover:bg-slate-100 dark:hover:bg-slate-700" style={{ fontFamily: familyCss(f.family) }} onClick={() => pick(f.family)} onMouseEnter={() => void ensureRunFonts([{ ...useTextStore.getState().defaults.style, fontFamily: f.family, text: 'x' }])}>
                    {f.family}
                  </button>
                ))}
              </div>
            ) : null,
          )}
          <button type="button" className="mt-1 flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => fileRef.current?.click()}>
            <Upload size={14} aria-hidden="true" /> {t.uploadFont}
          </button>
        </div>
      )}
      <input ref={fileRef} type="file" accept=".ttf,.otf,.woff,.woff2,font/*" hidden data-text-ui onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      {msg && <div role="status" className="absolute left-0 top-full z-20 mt-1 w-56 rounded bg-slate-800 p-1.5 text-xs text-white">{msg}</div>}
    </div>
  );
}

const SIZES = [6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96];

function CoverageWarning({ state }: { state: FormatState }) {
  const version = useMetricsVersion((s) => s.version);
  const [issue, setIssue] = useState<CoverageIssue | null>(null);
  const runs = useMemo(() => state.objects.flatMap((o) => o.runs), [state.objects]);
  useEffect(() => {
    let alive = true;
    void coverageReport(runs).then((r) => alive && setIssue(r)).catch(() => alive && setIssue(null));
    return () => {
      alive = false;
    };
  }, [runs, version]);
  if (!issue) return null;
  return (
    <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-400">
      {t.coverage(issue.missing.slice(0, 6).join(' '), issue.family)}{' '}
      {issue.suggestions.length ? t.coverageSuggest(issue.suggestions.join(', ')) : t.coverageUpload}
    </p>
  );
}

/** All text formatting controls; used by the format bar and the properties panel. */
export function TextControls({ vertical = false }: { vertical?: boolean }) {
  const state = useFormatState();
  const s = state.style;
  const o = state.objects[0];
  const defaults = useTextStore((x) => x.defaults);
  const align = o ? (state.objects.every((x) => x.align === o.align) ? o.align : undefined) : defaults.align;
  const sup = styleSupport(s.fontFamily ?? 'Helvetica');
  const row = `flex flex-wrap items-center gap-1 ${vertical ? '' : ''}`;
  const obj = (p: Parameters<typeof applyObjectProps>[0]): void => applyObjectProps(p);
  const borderColor = o?.border?.color ?? '#000000';
  const borderWidth = o?.border?.width ?? 0;
  return (
    <div className="flex flex-col gap-1.5" data-text-ui>
      <div className={row}>
        <FontPicker value={s.fontFamily} />
        <datalist id="fpe-sizes">{SIZES.map((n) => <option key={n} value={n} />)}</datalist>
        <Num label={t.size} value={s.fontSize} min={1} max={400} step={0.5} list="fpe-sizes" onApply={(v) => applyRunStyle({ fontSize: v })} />
        <Tog label={t.bold} on={s.bold === true} disabled={!sup.bold} onClick={() => toggleRunFlag('bold', state)}><Bold size={16} aria-hidden="true" /></Tog>
        <Tog label={t.italic} on={s.italic === true} disabled={!sup.italic} onClick={() => toggleRunFlag('italic', state)}><Italic size={16} aria-hidden="true" /></Tog>
        <Tog label={t.underline} on={s.underline === true} onClick={() => toggleRunFlag('underline', state)}><Underline size={16} aria-hidden="true" /></Tog>
        <Tog label={t.strike} on={s.strike === true} onClick={() => toggleRunFlag('strike', state)}><Strikethrough size={16} aria-hidden="true" /></Tog>
        <Tog label={t.superscript} on={s.script === 'super'} onClick={() => setScript('super', state)}><Superscript size={16} aria-hidden="true" /></Tog>
        <Tog label={t.subscript} on={s.script === 'sub'} onClick={() => setScript('sub', state)}><Subscript size={16} aria-hidden="true" /></Tog>
        <button type="button" className={btn(false)} aria-label="Increase font size" onClick={() => nudgeFontSize(1, state)}>A+</button>
        <button type="button" className={btn(false)} aria-label="Decrease font size" onClick={() => nudgeFontSize(-1, state)}>A-</button>
      </div>
      <div className={row}>
        <label className="flex items-center gap-1 text-xs">{t.color}
          <input type="color" aria-label={t.color} value={/^#[0-9a-f]{6}$/i.test(s.color ?? '') ? s.color : '#000000'} onChange={(e) => applyRunStyle({ color: e.target.value })} className="size-7 cursor-pointer p-0" />
        </label>
        <label className="flex items-center gap-1 text-xs">{t.highlight}
          <input type="color" aria-label={t.highlight} value={o?.background && /^#[0-9a-f]{6}$/i.test(o.background) ? o.background : '#ffff00'} onChange={(e) => obj({ background: e.target.value })} className="size-7 cursor-pointer p-0" />
          <button type="button" className="rounded px-1 text-xs underline" onClick={() => obj({ background: null })}>{t.noBackground}</button>
        </label>
        <Tog label={t.alignLeft} on={align === 'left'} onClick={() => obj({ align: 'left' })}><AlignLeft size={16} aria-hidden="true" /></Tog>
        <Tog label={t.alignCenter} on={align === 'center'} onClick={() => obj({ align: 'center' })}><AlignCenter size={16} aria-hidden="true" /></Tog>
        <Tog label={t.alignRight} on={align === 'right'} onClick={() => obj({ align: 'right' })}><AlignRight size={16} aria-hidden="true" /></Tog>
        <Tog label={t.alignJustify} on={align === 'justify'} onClick={() => obj({ align: 'justify' })}><AlignJustify size={16} aria-hidden="true" /></Tog>
      </div>
      <div className={row}>
        <label className="flex items-center gap-1 text-xs">{t.lineHeight}<Num label={t.lineHeight} value={o?.lineHeight ?? defaults.lineHeight} min={0.5} max={4} step={0.1} width="w-14" onApply={(v) => obj({ lineHeight: v })} /></label>
        <label className="flex items-center gap-1 text-xs">{t.letterSpacing}<Num label={t.letterSpacing} value={s.letterSpacing} min={-5} max={50} step={0.1} width="w-14" onApply={(v) => applyRunStyle({ letterSpacing: v })} /></label>
        {o && <>
          <label className="flex items-center gap-1 text-xs">{t.opacity}<Num label={t.opacity} value={Math.round(o.opacity * 100)} min={0} max={100} width="w-14" onApply={(v) => obj({ opacity: v / 100 })} /></label>
          <label className="flex items-center gap-1 text-xs">{t.rotation}<Num label={t.rotation} value={o.rotation} min={-360} max={360} width="w-14" onApply={(v) => obj({ rotation: v })} /></label>
          <label className="flex items-center gap-1 text-xs">{t.padding}<Num label={t.padding} value={o.padding} min={0} max={50} width="w-12" onApply={(v) => obj({ padding: v })} /></label>
          <label className="flex items-center gap-1 text-xs">{t.borderColor}
            <input type="color" aria-label={t.borderColor} value={/^#[0-9a-f]{6}$/i.test(borderColor) ? borderColor : '#000000'} onChange={(e) => obj({ border: { color: e.target.value, width: borderWidth || 1 } })} className="size-7 cursor-pointer p-0" />
          </label>
          <label className="flex items-center gap-1 text-xs">{t.borderWidth}<Num label={t.borderWidth} value={borderWidth} min={0} max={20} step={0.5} width="w-12" onApply={(v) => obj({ border: v > 0 ? { color: borderColor, width: v } : null })} /></label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={state.objects.every((x) => x.autoFit)} onChange={(e) => obj({ autoFit: e.target.checked })} />{t.autoFit}</label>
        </>}
      </div>
      <CoverageWarning state={state} />
    </div>
  );
}

export { selectedTextObjects };
