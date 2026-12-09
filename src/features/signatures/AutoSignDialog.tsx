import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { getCachedPdf } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import type { DateStyle } from '../forms/autofill';
import { parsePageRange } from '../save/filename';
import { countTargets, formatToday, planAutoSign, planInitialEveryPage, scanForTargets } from './autoSign';
import type { AutoTarget } from './autoSign';
import type { Corner } from './place';
import { measureHelvetica } from '../overlay/render/paint';
import { defaultFor } from './storage';
import { useSignatureUi } from './store';
import { sigStrings as t } from './strings';
import { SignatureThumb } from './SignatureThumb';

const btn =
  'min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-700';
const primary =
  'min-h-10 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50';
const input =
  'h-10 rounded-md border border-slate-300 bg-white px-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4" role="presentation">
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex h-full w-full flex-col gap-3 overflow-y-auto bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] text-slate-900 outline-none sm:h-auto sm:max-h-[90dvh] sm:max-w-xl sm:rounded-xl sm:shadow-2xl dark:bg-slate-800 dark:text-slate-100"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" aria-label={t.close} onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const KIND_LABEL: Record<AutoTarget['kind'], string> = { signature: 'Signature', initials: 'Initials', date: 'Date' };

/** Review list + apply for "Auto-sign". */
export function AutoSignDialog({ onClose }: { onClose: () => void }) {
  const signatures = useSignatureUi((s) => s.signatures);
  const dateStyle = useSignatureUi((s) => s.dateStyle);
  const setDateStyle = useSignatureUi((s) => s.setDateStyle);
  const [targets, setTargets] = useState<AutoTarget[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const sig = defaultFor(signatures, 'signature');
  const ini = defaultFor(signatures, 'initials');

  useEffect(() => {
    let live = true;
    void useSignatureUi.getState().load();
    void scanForTargets(useEditorStore.getState().doc.pages, getCachedPdf).then((found) => {
      if (!live) return;
      setTargets(found);
      setChecked(new Set(found.map((f) => f.id)));
    });
    return () => {
      live = false;
    };
  }, []);

  const counts = useMemo(() => countTargets(targets ?? []), [targets]);
  const usable = (targets ?? []).filter((x) => x.kind === 'date' || (x.kind === 'signature' ? !!sig : !!ini));
  const chosen = usable.filter((x) => checked.has(x.id));
  const sample = formatToday(dateStyle);

  const apply = (): void => {
    const objs = planAutoSign(chosen, {
      signature: sig,
      initials: ini,
      dateText: sample,
      measure: (s) => measureHelvetica(s, false),
    });
    if (objs.length) {
      const store = useEditorStore.getState();
      store.addObjects(objs, 'Auto-sign');
      store.select(objs.map((o) => o.id));
      store.setTool('select');
    }
    onClose();
  };

  const toggle = (id: string): void =>
    setChecked((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Shell title={t.autoTitle} onClose={onClose}>
      {targets === null ? (
        <p role="status" className="text-sm">
          {t.scanning}
        </p>
      ) : targets.length === 0 ? (
        <p className="text-sm">{t.nothingToSign}</p>
      ) : (
        <>
          <p className="text-sm font-medium" data-testid="autosign-summary">
            {t.found(counts)}
          </p>
          {counts.signature > 0 && !sig && <p className="text-sm text-amber-700 dark:text-amber-300">{t.needSignature}</p>}
          {counts.initials > 0 && !ini && <p className="text-sm text-amber-700 dark:text-amber-300">{t.needInitials}</p>}
          <div className="flex items-center gap-2 text-sm">
            <button type="button" className={btn} onClick={() => setChecked(new Set(usable.map((x) => x.id)))}>
              {t.selectAll}
            </button>
            <button type="button" className={btn} onClick={() => setChecked(new Set())}>
              {t.selectNone}
            </button>
            <label className="ml-auto flex items-center gap-2">
              {t.dateFormat}
              <select value={dateStyle} onChange={(e) => setDateStyle(e.target.value as DateStyle)} className={input}>
                <option value="numeric">{t.dateNumeric}</option>
                <option value="long">{t.dateLong}</option>
                <option value="iso">{t.dateIso}</option>
              </select>
            </label>
          </div>
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto" aria-label={t.autoTitle}>
            {targets.map((x) => {
              const ok = usable.includes(x);
              return (
                <li key={x.id}>
                  <label className={`flex min-h-10 items-center gap-3 rounded-md px-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-700 ${ok ? '' : 'opacity-50'}`}>
                    <input type="checkbox" className="size-4" disabled={!ok} checked={ok && checked.has(x.id)} onChange={() => toggle(x.id)} />
                    <span className="font-medium">{KIND_LABEL[x.kind]}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-500 dark:text-slate-400">{x.label}</span>
                    <span className="text-xs text-slate-500">{t.page(x.pageIndex + 1)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            {sig && <span className="rounded bg-white p-1"><SignatureThumb sig={sig} height={28} /></span>}
            {ini && <span className="rounded bg-white p-1"><SignatureThumb sig={ini} height={28} /></span>}
            <span>{t.dateWillBe(sample)}</span>
          </div>
          <p className="text-xs text-slate-500">{t.undoNote}</p>
        </>
      )}
      <div className="mt-auto flex justify-end gap-2">
        <button type="button" className={btn} onClick={onClose}>
          {t.cancel}
        </button>
        <button type="button" className={primary} disabled={chosen.length === 0} onClick={apply} data-testid="autosign-apply">
          {t.place(chosen.length)}
        </button>
      </div>
    </Shell>
  );
}

/** "Initial every page": default initials at a corner of all (or selected) pages. */
export function InitialEveryPageDialog({ onClose }: { onClose: () => void }) {
  const signatures = useSignatureUi((s) => s.signatures);
  const ini = defaultFor(signatures, 'initials');
  const total = useEditorStore((s) => s.doc.pages.length);
  const [corner, setCorner] = useState<Corner>('bottom-right');
  const [margin, setMargin] = useState(24);
  const [all, setAll] = useState(true);
  const [range, setRange] = useState('');
  const parsed = all ? null : parsePageRange(range, total);
  const error = parsed && !parsed.ok ? parsed.error : null;

  useEffect(() => {
    void useSignatureUi.getState().load();
  }, []);

  const apply = (): void => {
    if (!ini) return;
    const store = useEditorStore.getState();
    const pages = store.doc.pages;
    const pageIds = parsed && parsed.ok ? parsed.pages.map((i) => pages[i]!.id) : undefined;
    const objs = planInitialEveryPage(pages, ini, { corner, margin, ...(pageIds ? { pageIds } : {}) });
    if (objs.length) {
      store.addObjects(objs, 'Initial pages');
      store.setTool('select');
    }
    onClose();
  };

  return (
    <Shell title={t.everyTitle} onClose={onClose}>
      {!ini && <p className="text-sm text-amber-700 dark:text-amber-300">{t.needInitials}</p>}
      {ini && <span className="w-fit rounded bg-white p-1"><SignatureThumb sig={ini} height={36} /></span>}
      <label className="flex flex-col gap-1 text-sm">
        {t.corner}
        <select className={input} value={corner} onChange={(e) => setCorner(e.target.value as Corner)}>
          <option value="bottom-right">{t.cornerBR}</option>
          <option value="bottom-left">{t.cornerBL}</option>
          <option value="top-right">{t.cornerTR}</option>
          <option value="top-left">{t.cornerTL}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.margin}
        <input className={input} type="number" min={0} max={200} value={margin} onChange={(e) => setMargin(Math.max(0, Number(e.target.value) || 0))} />
      </label>
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" checked={all} onChange={() => setAll(true)} />
          {t.pagesAll} ({total})
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={!all} onChange={() => setAll(false)} />
          {t.pagesRange}
          <input className={`${input} flex-1`} disabled={all} value={range} placeholder={t.pagesRangePlaceholder} onChange={(e) => setRange(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
      <p className="text-xs text-slate-500">{t.undoNote}</p>
      <div className="mt-auto flex justify-end gap-2">
        <button type="button" className={btn} onClick={onClose}>
          {t.cancel}
        </button>
        <button type="button" className={primary} disabled={!ini || !!error || (!all && !range.trim())} onClick={apply} data-testid="initial-every-apply">
          {t.initialEvery}
        </button>
      </div>
    </Shell>
  );
}
