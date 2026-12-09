import { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, Trash2 } from 'lucide-react';
import { PATTERNS } from '../../core/content';
import { useEditorStore } from '../../model/store';
import type { RedactObject } from '../../model/types';
import { IconButton } from '../../ui/IconButton';
import { displayGeometry } from '../viewer/layout';
import { useViewerStore } from '../viewer/viewerStore';
import { makeRedact, newRedactBoxes } from './boxObjects';
import { useContentStore } from './contentStore';
import { clientRectToModel, glyphRectsInRect } from './geometry';
import type { Box } from './geometry';
import { peekPageText } from './lines';
import { contentStrings as t } from './strings';
import { compileQuery, findMatches } from './textEdits';
import { useLineEntries } from './useLineEntries';

const field =
  'h-9 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const btn =
  'min-h-9 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';
const primary = 'min-h-9 rounded-md bg-rose-600 px-3 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50';

const PATTERN_IDS = ['email', 'phone', 'ssn', 'creditCard', 'iban', 'url', 'ipv4', 'date'];
const NO_OBJECTS = {};

/** Mark the current DOM text selection for redaction, snapped to glyph boxes. Returns the count. */
export function redactSelection(): number {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return 0;
  const rects = Array.from(sel.getRangeAt(0).getClientRects()).filter((r) => r.width > 0 && r.height > 0);
  const store = useEditorStore.getState();
  const vr = useViewerStore.getState().viewRotation;
  const { fill, overlayText } = useContentStore.getState().redact;
  const pageEls = Array.from(document.querySelectorAll<HTMLElement>('[data-page-index]'));
  const byPage = new Map<string, Box[]>();
  for (const r of rects) {
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const el = pageEls.find((p) => {
      const b = p.getBoundingClientRect();
      return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
    });
    const page = el ? store.doc.pages.find((p) => p.id === el.dataset['pageId']) : undefined;
    if (!el || !page) continue;
    const model = clientRectToModel(r, el.getBoundingClientRect(), displayGeometry(page, vr));
    const text = peekPageText(page);
    const snapped = text ? glyphRectsInRect(text.lines, model, 0.5) : [];
    byPage.set(page.id, [...(byPage.get(page.id) ?? []), ...(snapped.length ? snapped : [model])]);
  }
  const objs: RedactObject[] = [];
  const existing = Object.values(store.doc.objects).filter((o): o is RedactObject => o.type === 'redact');
  for (const [pageId, boxes] of byPage) {
    for (const b of newRedactBoxes([...existing, ...objs], { id: pageId }, boxes)) objs.push(makeRedact(pageId, b, fill, overlayText));
  }
  if (objs.length) store.addObjects(objs, 'Redact selection');
  return objs.length;
}

/** Redaction controls: pending list, search-and-redact, options and the "permanent" explanation. */
export function RedactPanel() {
  const objects = useEditorStore((s) => s.doc.objects);
  const pages = useEditorStore((s) => s.doc.pages);
  const metadata = useEditorStore((s) => s.doc.metadata);
  const redact = useContentStore((s) => s.redact);
  const setRedact = useContentStore((s) => s.setRedact);
  const setPreview = useContentStore((s) => s.setRedactPreview);
  const [text, setText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [patterns, setPatterns] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const searching = !!text || patterns.length > 0;
  const { entries, loading } = useLineEntries(searching);

  const pending = useMemo(() => {
    const order = new Map(pages.map((p, i) => [p.id, i]));
    return Object.values(objects)
      .filter((o): o is RedactObject => o.type === 'redact')
      .sort((a, b) => (order.get(a.pageId) ?? 0) - (order.get(b.pageId) ?? 0) || a.y - b.y || a.x - b.x);
  }, [objects, pages]);

  const matches = useMemo(() => {
    const { query } = compileQuery({ text, caseSensitive: matchCase, patterns });
    return query ? findMatches(entries, NO_OBJECTS, query) : [];
  }, [text, matchCase, patterns, entries]);

  useEffect(() => {
    const byPage: Record<string, Box[]> = {};
    for (const m of matches) (byPage[m.pageId] ??= []).push(m.box);
    setPreview(byPage);
  }, [matches, setPreview]);
  useEffect(() => () => setPreview({}), [setPreview]);

  const markAll = (): void => {
    const store = useEditorStore.getState();
    const existing = Object.values(store.doc.objects).filter((o): o is RedactObject => o.type === 'redact');
    const objs: RedactObject[] = [];
    for (const m of matches) {
      for (const b of newRedactBoxes([...existing, ...objs], { id: m.pageId }, [{ x: m.box.x - 0.5, y: m.box.y - 0.5, w: m.box.w + 1, h: m.box.h + 1 }])) {
        objs.push(makeRedact(m.pageId, b, redact.fill, redact.overlayText));
      }
    }
    store.addObjects(objs, 'Search and redact');
    setMsg(t.redact.marked(objs.length));
    setText('');
    setPatterns([]);
  };

  const metaCleared = metadata.title === '' && metadata.author === '' && metadata.subject === '' && metadata.keywords === '';
  const toggleMeta = (on: boolean): void => {
    useEditorStore.getState().commit(on ? 'Clear metadata' : 'Keep metadata', (doc) => ({
      ...doc,
      metadata: on ? { title: '', author: '', subject: '', keywords: '' } : {},
    }));
  };

  const goTo = (o: RedactObject): void => {
    useEditorStore.getState().select([o.id]);
    document.querySelector(`[data-page-id="${o.pageId}"][data-page-index]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  return (
    <div
      role="region"
      aria-label={t.redact.title}
      data-testid="redact-panel"
      className="fixed inset-x-0 bottom-[var(--dock-h,0px)] z-20 max-h-[60dvh] overflow-y-auto rounded-t-xl border border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm shadow-xl md:absolute md:inset-x-auto md:bottom-auto md:left-4 md:top-4 md:max-h-[calc(100%-2rem)] md:w-72 md:rounded-xl dark:border-slate-700 dark:bg-slate-800"
    >
      <div className="mb-2 flex items-center gap-2 font-semibold">
        <ShieldAlert size={16} aria-hidden="true" className="text-rose-600" />
        {t.redact.title}
      </div>
      <p className="mb-2 rounded-md bg-rose-50 p-2 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-100">{t.redact.permanent}</p>
      <p className="mb-2 text-xs text-slate-600 dark:text-slate-300">{t.redact.hint}</p>

      <div className="mb-2 flex flex-col gap-2">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={redact.snap} onChange={(e) => setRedact({ snap: e.target.checked })} />
          {t.redact.snap}
        </label>
        <label className="flex items-center gap-2">
          <span className="w-24 shrink-0">{t.redact.fill}</span>
          <input type="color" aria-label={t.redact.fill} className="size-8 rounded border border-slate-300 p-0.5 dark:border-slate-600" value={redact.fill} onChange={(e) => setRedact({ fill: e.target.value })} />
        </label>
        <label className="flex items-center gap-2">
          <span className="w-24 shrink-0">{t.redact.overlayText}</span>
          <input className={`${field} flex-1`} placeholder={t.redact.overlayPlaceholder} value={redact.overlayText} onChange={(e) => setRedact({ overlayText: e.target.value })} />
        </label>
        <button type="button" className={btn} onClick={() => setMsg(redactSelection() ? t.redact.marked(1) : t.redact.noSelection)}>
          {t.redact.fromSelection}
        </button>
      </div>

      <div className="mb-2 border-t border-slate-200 pt-2 dark:border-slate-700">
        <div className="mb-1 font-medium">{t.redact.searchTitle}</div>
        <input aria-label={t.redact.searchPlaceholder} className={`${field} w-full`} placeholder={t.redact.searchPlaceholder} value={text} onChange={(e) => { setText(e.target.value); setMsg(''); }} />
        <label className="mt-1 flex items-center gap-2 text-xs">
          <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
          {t.redact.matchCase}
        </label>
        <div className="mt-2 text-xs text-slate-600 dark:text-slate-300">{t.redact.patterns}</div>
        <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
          {PATTERN_IDS.filter((id) => PATTERNS[id]).map((id) => (
            <label key={id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={patterns.includes(id)}
                onChange={(e) => {
                  setPatterns(e.target.checked ? [...patterns, id] : patterns.filter((p) => p !== id));
                  setMsg('');
                }}
              />
              {t.redact.patternLabels[id] ?? PATTERNS[id]!.label}
            </label>
          ))}
        </div>
        {searching && (
          <div className="mt-2 flex items-center gap-2">
            <span role="status" aria-live="polite" className="text-xs text-slate-600 dark:text-slate-300">
              {loading && matches.length === 0 ? t.redact.searching : t.redact.found(matches.length)}
            </span>
            <span className="flex-1" />
            <button type="button" className={primary} disabled={matches.length === 0} onClick={markAll}>
              {t.redact.markAll(matches.length)}
            </button>
          </div>
        )}
        {msg && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{msg}</p>}
      </div>

      <div className="border-t border-slate-200 pt-2 dark:border-slate-700">
        <div className="mb-1 flex items-center justify-between">
          <span className="font-medium">{t.redact.pending(pending.length)}</span>
          {pending.length > 0 && (
            <button type="button" className="text-xs text-rose-700 underline dark:text-rose-300" onClick={() => useEditorStore.getState().removeObjects(pending.map((o) => o.id), 'Remove redactions')}>
              {t.redact.clear}
            </button>
          )}
        </div>
        <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
          {pending.map((o) => (
            <li key={o.id} className="flex items-center gap-1">
              <button type="button" className="flex-1 truncate rounded px-1 py-1 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-700" aria-label={t.redact.go} onClick={() => goTo(o)}>
                {t.redact.page(pages.findIndex((p) => p.id === o.pageId) + 1)}
                {o.overlayText ? ` - ${o.overlayText}` : ''} ({Math.round(o.w)} x {Math.round(o.h)})
              </button>
              <IconButton label={t.redact.remove} className="size-7" onClick={() => useEditorStore.getState().removeObjects([o.id], 'Remove redaction')}>
                <Trash2 size={14} aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      </div>

      <label className="mt-2 flex items-start gap-2 border-t border-slate-200 pt-2 text-xs dark:border-slate-700">
        <input type="checkbox" className="mt-0.5" checked={metaCleared} onChange={(e) => toggleMeta(e.target.checked)} />
        <span>{t.redact.metadata}</span>
      </label>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t.redact.imagesNote}</p>
    </div>
  );
}

