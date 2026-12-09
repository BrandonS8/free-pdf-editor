import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { nanoid } from 'nanoid';
import { loadPdf, releasePdf } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import { sessionName } from '../../storage/session';
import { exportCurrentPdf } from '../compress/exportCurrent';
import { extractPageTexts } from './extractText';
import { commonScale, diffImages, renderOverlay } from './pixelDiff';
import type { ImageDataLike, Mode } from './pixelDiff';
import { compareTexts, wordRuns } from './textDiff';
import type { PagePair, TextDiff } from './textDiff';

type Source = { kind: 'current' } | { kind: 'file'; file: File };
interface Loaded {
  pdfA: PDFDocumentProxy;
  pdfB: PDFDocumentProxy;
  nameA: string;
  nameB: string;
  text: TextDiff;
}

const sourceName = (s: Source | null, current: string): string => (!s ? '' : s.kind === 'current' ? current : s.file.name);

async function bytesOf(s: Source): Promise<Uint8Array> {
  return s.kind === 'current' ? exportCurrentPdf(true) : new Uint8Array(await s.file.arrayBuffer());
}

function friendly(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? '';
  if (/Password/.test(name)) return 'A password-protected PDF cannot be compared. Open it in the editor and save an unprotected copy first.';
  return e instanceof Error ? e.message : String(e);
}

/** Full-screen comparison of two PDFs: word-level text diff and a pixel diff of the pages. */
export function CompareView({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <CompareBody onClose={onClose} />;
}

function CompareBody({ onClose }: { onClose: () => void }) {
  const hasCurrent = useEditorStore((s) => s.doc.pages.length > 0);
  const currentName = sessionName(useEditorStore.getState().doc);
  const [a, setA] = useState<Source | null>(hasCurrent ? { kind: 'current' } : null);
  const [b, setB] = useState<Source | null>(null);
  const [tab, setTab] = useState<'text' | 'visual'>('text');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const ids = useRef<string[]>([]);

  const freeDocs = useCallback(() => {
    for (const id of ids.current) releasePdf(id);
    ids.current = [];
  }, []);
  useEffect(() => freeDocs, [freeDocs]);

  const run = async () => {
    if (!a || !b) return;
    setBusy(true);
    setError(null);
    setLoaded(null);
    freeDocs();
    try {
      const idA = `compare-a-${nanoid()}`;
      const idB = `compare-b-${nanoid()}`;
      ids.current = [idA, idB];
      const [pdfA, pdfB] = [await loadPdf(idA, await bytesOf(a)), await loadPdf(idB, await bytesOf(b))];
      const [ta, tb] = [await extractPageTexts(pdfA), await extractPageTexts(pdfB)];
      setLoaded({ pdfA, pdfB, nameA: sourceName(a, currentName), nameB: sourceName(b, currentName), text: compareTexts(ta, tb) });
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const picker = (label: string, src: Source | null, set: (s: Source) => void, allowCurrent: boolean) => (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="max-w-full truncate rounded bg-slate-100 px-2 py-1 text-sm dark:bg-slate-700" title={sourceName(src, currentName)}>
          {src ? sourceName(src, currentName) : 'No file chosen'}
        </span>
        <label className="cursor-pointer rounded border border-slate-300 px-2 py-1 text-sm dark:border-slate-600">
          Choose PDF
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) set({ kind: 'file', file: f });
              e.target.value = '';
              setLoaded(null);
            }}
          />
        </label>
        {allowCurrent && hasCurrent && src?.kind !== 'current' && (
          <button
            type="button"
            className="rounded border border-slate-300 px-2 py-1 text-sm dark:border-slate-600"
            onClick={() => {
              set({ kind: 'current' });
              setLoaded(null);
            }}
          >
            Use open document
          </button>
        )}
      </div>
    </div>
  );

  const tabBtn = (id: 'text' | 'visual', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`min-h-10 border-b-2 px-4 text-sm font-medium ${tab === id ? 'border-blue-600 text-blue-700 dark:text-blue-300' : 'border-transparent'}`}
    >
      {label}
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-title"
      className="fixed inset-0 z-50 flex flex-col bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
        <h2 id="compare-title" className="text-lg font-semibold">
          Compare PDFs
        </h2>
        <div role="tablist" className="flex">
          {tabBtn('text', 'Text')}
          {tabBtn('visual', 'Visual')}
        </div>
        <button type="button" className="ml-auto rounded border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-600" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="flex flex-wrap items-end gap-4 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
        {picker('Original (left)', a, setA, true)}
        {picker('Changed (right)', b, setB, false)}
        <button
          type="button"
          disabled={!a || !b || busy}
          className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50"
          onClick={() => void run()}
        >
          {busy ? 'Comparing...' : 'Compare'}
        </button>
      </div>

      {error && (
        <div role="alert" className="m-4 rounded bg-red-50 p-2 text-sm text-red-800 dark:bg-red-900/30 dark:text-red-100">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        {!loaded ? (
          <p className="p-4 text-sm text-slate-600 dark:text-slate-300">Choose two PDFs and press Compare.</p>
        ) : tab === 'text' ? (
          <TextPanel loaded={loaded} />
        ) : (
          <VisualPanel loaded={loaded} />
        )}
      </div>
    </div>
  );
}

function pageLabel(p: number | null): string {
  return p === null ? 'no page' : `Page ${p + 1}`;
}

function TextPanel({ loaded }: { loaded: Loaded }) {
  const { text } = loaded;
  const { counts, changes, pairs } = text;
  const [current, setCurrent] = useState(-1);
  const box = useRef<HTMLDivElement>(null);

  const go = (delta: 1 | -1) => {
    if (!changes.length) return;
    const next = current < 0 ? (delta === 1 ? 0 : changes.length - 1) : (current + delta + changes.length) % changes.length;
    setCurrent(next);
    const el = box.current?.querySelector(`[data-change="${next}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const col = (idx: 'a' | 'b', page: number | null): ReactNode => {
    if (page === null) return <p className="italic text-slate-500">No matching page</p>;
    const index = text[idx];
    const changeOf = idx === 'a' ? text.changeOfA : text.changeOfB;
    const runs = wordRuns(index, changeOf, index.pageStart[page]!, index.pageStart[page + 1]!);
    if (!runs.length) return <p className="italic text-slate-500">No text on this page</p>;
    const cls = idx === 'a' ? 'bg-red-200 text-red-900 line-through dark:bg-red-900/60 dark:text-red-100' : 'bg-green-200 text-green-900 dark:bg-green-900/60 dark:text-green-100';
    return (
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
        {runs.map((r, i) =>
          r.change < 0 ? (
            <span key={i}>{r.text} </span>
          ) : (
            <span key={i} data-change={r.change} className={`rounded px-0.5 ${cls} ${r.change === current ? 'ring-2 ring-blue-500' : ''}`}>
              {r.text}{' '}
            </span>
          ),
        )}
      </p>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 text-sm dark:border-slate-700" role="status">
        {counts.identical ? (
          <strong>No text differences.</strong>
        ) : (
          <>
            <span className="text-green-700 dark:text-green-300">+{counts.inserted} added</span>
            <span className="text-red-700 dark:text-red-300">-{counts.deleted} removed</span>
            <span>{counts.changes} change{counts.changes === 1 ? '' : 's'}</span>
          </>
        )}
        <span className="text-slate-500">
          {text.a.pageStart.length - 1} vs {text.b.pageStart.length - 1} pages
        </span>
        <span className="ml-auto flex items-center gap-2">
          {changes.length > 0 && <span>{current < 0 ? '-' : current + 1} / {changes.length}</span>}
          <button type="button" disabled={!changes.length} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-50 dark:border-slate-600" onClick={() => go(-1)}>
            Previous change
          </button>
          <button type="button" disabled={!changes.length} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-50 dark:border-slate-600" onClick={() => go(1)}>
            Next change
          </button>
        </span>
      </div>
      <div ref={box} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {pairs.map((pair: PagePair, i) => (
          <section key={i} className="grid grid-cols-1 gap-3 md:grid-cols-2" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 300px' }}>
            <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
              <h3 className="mb-1 text-xs font-semibold text-slate-500">{loaded.nameA} - {pageLabel(pair.a)}</h3>
              {col('a', pair.a)}
            </div>
            <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
              <h3 className="mb-1 text-xs font-semibold text-slate-500">{loaded.nameB} - {pageLabel(pair.b)}</h3>
              {col('b', pair.b)}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

async function renderPage(pdf: PDFDocumentProxy, pageNumber: number | null, scale: number): Promise<ImageDataLike | null> {
  if (pageNumber === null) return null;
  const page = await pdf.getPage(pageNumber + 1);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  page.cleanup();
  return img;
}

async function pageSize(pdf: PDFDocumentProxy, n: number | null): Promise<{ w: number; h: number } | null> {
  if (n === null) return null;
  const v = (await pdf.getPage(n + 1)).getViewport({ scale: 1 });
  return { w: v.width, h: v.height };
}

function VisualPanel({ loaded }: { loaded: Loaded }) {
  const pairs = loaded.text.pairs;
  const [index, setIndex] = useState(0);
  const [threshold, setThreshold] = useState(32);
  const [mode, setMode] = useState<Mode>('overlay');
  const [rendered, setRendered] = useState<{ pair: PagePair; a: ImageDataLike | null; b: ImageDataLike | null; error?: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pair = pairs[index];

  useEffect(() => {
    let cancelled = false;
    if (!pair) return;
    void (async () => {
      try {
        const scale = commonScale([await pageSize(loaded.pdfA, pair.a), await pageSize(loaded.pdfB, pair.b)]);
        const next = { a: await renderPage(loaded.pdfA, pair.a, scale), b: await renderPage(loaded.pdfB, pair.b, scale) };
        if (!cancelled) setRendered({ pair, ...next });
      } catch (e) {
        if (!cancelled) setRendered({ pair, a: null, b: null, error: friendly(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loaded, pair]);

  const imgs = rendered && rendered.pair === pair && !rendered.error ? rendered : null;
  const error = rendered && rendered.pair === pair ? (rendered.error ?? null) : null;
  const diff = useMemo(() => (imgs ? diffImages(imgs.a, imgs.b, threshold) : null), [imgs, threshold]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !imgs || !diff || diff.width === 0) return;
    const out = renderOverlay(imgs.a, imgs.b, diff, mode);
    c.width = out.width;
    c.height = out.height;
    c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
  }, [imgs, diff, mode]);

  if (!pair) return <p className="p-4 text-sm">There are no pages to compare.</p>;
  const pct = diff && diff.width * diff.height > 0 ? ((diff.changed / (diff.width * diff.height)) * 100).toFixed(2) : '0';
  const modeBtn = (m: Mode, label: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      className={`rounded border px-2 py-1 text-sm ${mode === m ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/40' : 'border-slate-300 dark:border-slate-600'}`}
      onClick={() => setMode(m)}
    >
      {label}
    </button>
  );
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 text-sm dark:border-slate-700">
        <button type="button" disabled={index === 0} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-50 dark:border-slate-600" onClick={() => setIndex(index - 1)}>
          Previous page
        </button>
        <span>
          {index + 1} / {pairs.length} ({pageLabel(pair.a)} vs {pageLabel(pair.b)})
        </span>
        <button type="button" disabled={index >= pairs.length - 1} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-50 dark:border-slate-600" onClick={() => setIndex(index + 1)}>
          Next page
        </button>
        <label className="flex items-center gap-2">
          Sensitivity
          <input type="range" min={1} max={128} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} aria-label="Difference threshold" />
          <span className="w-8 tabular-nums">{threshold}</span>
        </label>
        <span className="flex gap-1">
          {modeBtn('overlay', 'Differences')}
          {modeBtn('before', 'Left')}
          {modeBtn('after', 'Right')}
        </span>
        <span role="status" className="ml-auto">
          {diff ? (diff.changed === 0 ? 'Pages look identical' : `${pct}% of pixels differ`) : 'Rendering...'}
        </span>
      </div>
      {error && <div role="alert" className="m-4 text-sm text-red-700">{error}</div>}
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-800">
        <canvas ref={canvas} className="mx-auto block h-auto max-w-full bg-white shadow" aria-label="Page difference" />
      </div>
    </div>
  );
}
