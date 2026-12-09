import { ScanText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditorStore } from '../../model/store';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from '../pages/Modal';
import { detectPages } from './detect';
import { createOcrEngine, OCR_DOWNLOAD_MB, OCR_LANGUAGES } from './engine';
import type { OcrEngine } from './engine';
import { needsOcr, selectPages } from './pages';
import type { PageSelectionMode, PageTextInfo } from './pages';
import { disposeRendered, renderPageForOcr } from './render';
import { ocrText, runOcr, summarize } from './run';
import type { OcrRunResult } from './run';

const outlined =
  'flex min-h-12 min-w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] leading-tight text-slate-700 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-200 dark:hover:bg-slate-700';

/** "Recognize text" button for the More menu (same look as the tool strip buttons) plus its dialog. */
export function OcrButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" title="Recognize text in scanned pages (OCR)" aria-label="Recognize text (OCR)" onClick={() => setOpen(true)} className={outlined}>
        <ScanText size={20} aria-hidden="true" />
        <span className="max-w-20 truncate">OCR</span>
      </button>
      <OcrDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function OcrDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <OcrBody onClose={onClose} />;
}

type Phase = 'idle' | 'running' | 'done';

function OcrBody({ onClose }: { onClose: () => void }) {
  const pages = useEditorStore((s) => s.doc.pages);
  const ocrLayers = useEditorStore((s) => s.doc.ocrLayers);
  const [info, setInfo] = useState<PageTextInfo[] | null>(null);
  const [mode, setMode] = useState<PageSelectionMode>('missing');
  const [range, setRange] = useState('');
  const [lang, setLang] = useState(OCR_LANGUAGES[0]!.code);
  const [enhance, setEnhance] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState('');
  const [fraction, setFraction] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OcrRunResult | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const engineRef = useRef<OcrEngine | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    void detectPages(useEditorStore.getState().doc, ctl.signal).then(
      (i) => {
        setInfo(i);
        setMode(i.some(needsOcr) ? 'missing' : 'all');
      },
      () => undefined,
    );
    return () => {
      ctl.abort();
      abort.current?.abort();
      void engineRef.current?.terminate();
    };
  }, []);

  const missing = useMemo(() => info?.filter(needsOcr).length ?? 0, [info]);
  const selection = useMemo(() => (info ? selectPages(mode, info, range) : null), [info, mode, range]);
  const recognizedCount = Object.values(ocrLayers ?? {}).filter((w) => w.length > 0).length;

  const start = async () => {
    if (!info || !selection || !selection.ok) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setPhase('running');
    setError(null);
    setResult(null);
    setFraction(0);
    setStatus('Loading the recognition engine…');
    const cancelled = new Promise<never>((_, reject) =>
      ctl.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError'))),
    );
    cancelled.catch(() => undefined);
    try {
      const engine = await Promise.race([createOcrEngine({ languages: [lang] }), cancelled]);
      engineRef.current = engine;
      const doc = useEditorStore.getState().doc;
      const res = await Promise.race([
        runOcr({
          doc,
          pages: selection.pages,
          engine,
          render: (i) => renderPageForOcr(doc, i, { enhance }),
          dispose: disposeRendered,
          signal: ctl.signal,
          onProgress: (p) => {
            setFraction(p.fraction);
            setStatus(`Recognizing page ${p.pageIndex + 1} (${Math.min(p.done + 1, p.total)} of ${p.total})…`);
          },
        }),
        cancelled,
      ]);
      if (Object.keys(res.layers).length > 0) {
        useEditorStore.getState().commit('Recognize text', (d) => ({ ...d, ocrLayers: { ...d.ocrLayers, ...res.layers } }));
      }
      setResult(res);
      setPhase('done');
    } catch (e) {
      setPhase('idle');
      if ((e as { name?: string } | null)?.name !== 'AbortError') {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      const engine = engineRef.current;
      engineRef.current = null;
      void engine?.terminate().catch(() => undefined);
      abort.current = null;
    }
  };

  const cancel = () => {
    abort.current?.abort();
    void engineRef.current?.terminate().catch(() => undefined);
  };

  const copyAll = async () => {
    const text = ocrText(useEditorStore.getState().doc);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('The browser did not allow copying to the clipboard.');
    }
  };

  const clearAll = () => {
    useEditorStore.getState().commit('Remove recognized text', (d) => ({ ...d, ocrLayers: undefined }));
    setResult(null);
    setPhase('idle');
  };

  const running = phase === 'running';
  const stats = result?.stats ?? summarize(ocrLayers ?? {});

  return (
    <Modal
      title="Recognize text (OCR)"
      onClose={running ? cancel : onClose}
      testId="ocr-dialog"
      footer={
        running ? (
          <button type="button" className={secondaryBtn} onClick={cancel}>
            Cancel
          </button>
        ) : (
          <>
            <button type="button" className={secondaryBtn} onClick={onClose}>
              Close
            </button>
            <button type="button" className={primaryBtn} disabled={!selection?.ok} onClick={() => void start()}>
              {phase === 'done' ? 'Recognize again' : 'Recognize text'}
            </button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4 p-4 text-sm">
        <p>
          Turns scanned pages into searchable, selectable text. Everything runs on your device; your document is never
          uploaded. The first run loads about {OCR_DOWNLOAD_MB} MB of recognition data from this site (then it is
          cached). Save the PDF afterwards to keep the text.
        </p>

        <fieldset className="flex flex-col gap-2" disabled={running}>
          <legend className="mb-1 font-medium">Pages</legend>
          {info === null ? (
            <p className="text-slate-500">Checking pages…</p>
          ) : (
            <>
              <label className="flex items-center gap-2">
                <input type="radio" name="ocr-mode" checked={mode === 'missing'} onChange={() => setMode('missing')} />
                Pages without text ({missing})
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="ocr-mode" checked={mode === 'all'} onChange={() => setMode('all')} />
                All pages ({info.filter((p) => p.renderable).length})
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="ocr-mode" checked={mode === 'range'} onChange={() => setMode('range')} />
                Page range
                <input
                  aria-label="Page range"
                  className={`${fieldCls} w-32`}
                  placeholder="e.g. 1-3,5"
                  value={range}
                  onFocus={() => setMode('range')}
                  onChange={(e) => setRange(e.target.value)}
                />
              </label>
              {selection && !selection.ok && <p className="text-amber-700 dark:text-amber-400">{selection.error}</p>}
              {selection?.ok && (
                <p className="text-slate-500">
                  {selection.pages.length} page{selection.pages.length === 1 ? '' : 's'} selected
                  {pages.length !== selection.pages.length ? ` of ${pages.length}` : ''}.
                </p>
              )}
            </>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2" disabled={running}>
          <legend className="mb-1 font-medium">Options</legend>
          <label className="flex items-center gap-2">
            Language
            <select className={fieldCls} value={lang} onChange={(e) => setLang(e.target.value)}>
              {OCR_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-slate-500">Only English is included for now.</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)} />
            Boost contrast (for faint or grey scans)
          </label>
        </fieldset>

        {running && (
          <div role="status" aria-live="polite" className="flex flex-col gap-1">
            <div className="h-2 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
              <div className="h-full bg-blue-600 transition-[width]" style={{ width: `${Math.round(fraction * 100)}%` }} />
            </div>
            <span>{status}</span>
          </div>
        )}

        {error && (
          <p role="alert" className="text-red-700 dark:text-red-400">
            {error}
          </p>
        )}

        {!running && (result || recognizedCount > 0) && (
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-600" data-testid="ocr-summary">
            <p>
              <strong>{stats.words.toLocaleString()}</strong> words on <strong>{stats.pages}</strong> page
              {stats.pages === 1 ? '' : 's'} recognized, average confidence <strong>{Math.round(stats.avgConfidence)}%</strong>.
            </p>
            {result?.failed.map((f) => (
              <p key={f.pageIndex} className="text-red-700 dark:text-red-400">
                Page {f.pageIndex + 1} failed: {f.error}
              </p>
            ))}
            {result?.warnings.map((w) => (
              <p key={w} className="text-amber-700 dark:text-amber-400">
                {w}
              </p>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryBtn} onClick={() => void copyAll()}>
                {copied ? 'Copied' : 'Copy all text'}
              </button>
              <button type="button" className={secondaryBtn} onClick={clearAll}>
                Remove recognized text
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
