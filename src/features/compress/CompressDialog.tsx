import { useRef, useState } from 'react';
import { openPdfBytes } from '../../model/openDocument';
import { useEditorStore } from '../../model/store';
import { sessionName } from '../../storage/session';
import { baseName, sanitizeFileName } from '../save/filename';
import { deliverFile } from '../save/deliver';
import { createCanvasImageCodec } from './canvasCodec';
import { compressPdf, percentSaved } from './compress';
import { exportCurrentPdf } from './exportCurrent';
import { LEVELS } from './types';
import type { CompressLevel, CompressResult } from './types';

const fmt = (n: number): string =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

const LEVEL_TEXT: Record<CompressLevel, { title: string; hint: string }> = {
  light: { title: 'Light', hint: 'Images above 200 dpi are reduced, high quality. Little visible change.' },
  recommended: { title: 'Recommended', hint: 'Images reduced to 150 dpi, good quality. Best balance.' },
  strong: { title: 'Strong', hint: 'Images reduced to 96 dpi, lower quality, hidden metadata removed. Smallest file.' },
};

/** Shrink the open document: pick a level, see the saving, then download or replace the document. */
export function CompressDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <CompressBody onClose={onClose} />;
}

function CompressBody({ onClose }: { onClose: () => void }) {
  const [level, setLevel] = useState<CompressLevel>('recommended');
  const [flatten, setFlatten] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ f: number; label: string } | null>(null);
  const [result, setResult] = useState<CompressResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const name = sessionName(useEditorStore.getState().doc);
  const outName = sanitizeFileName(`${baseName(name)}-compressed`, '.pdf');

  const guard = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      if ((e as { name?: string } | null)?.name !== 'AbortError') setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const run = () =>
    guard(async () => {
      setResult(null);
      const ctl = new AbortController();
      abort.current = ctl;
      const bytes = await exportCurrentPdf(flatten);
      setResult(
        await compressPdf(bytes, {
          level,
          codec: createCanvasImageCodec(),
          signal: ctl.signal,
          onProgress: (f, label) => setProgress({ f, label }),
        }),
      );
    });

  const download = () =>
    guard(async () => {
      if (!result) return;
      await deliverFile(result.bytes, outName, { saveAs: true });
    });

  const replace = () =>
    guard(async () => {
      if (!result) return;
      await openPdfBytes(result.bytes, outName);
      onClose();
    });

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  const btn = 'rounded px-3 py-2 text-sm disabled:opacity-50';
  const saved = result ? percentSaved(result.originalSize, result.newSize) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="compress-title"
        aria-busy={busy}
        className="max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl dark:bg-slate-800 dark:text-slate-100"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <h2 id="compress-title" className="text-lg font-semibold">
          Compress PDF
        </h2>

        <fieldset className="space-y-2" disabled={busy}>
          <legend className="sr-only">Compression level</legend>
          {(Object.keys(LEVELS) as CompressLevel[]).map((l) => (
            <label key={l} className="flex cursor-pointer items-start gap-2 rounded border border-slate-300 p-2 dark:border-slate-600">
              <input
                type="radio"
                name="compress-level"
                className="mt-1"
                checked={level === l}
                onChange={() => {
                  setLevel(l);
                  setResult(null);
                }}
              />
              <span>
                <span className="block text-sm font-medium">{LEVEL_TEXT[l].title}</span>
                <span className="block text-xs text-slate-600 dark:text-slate-300">{LEVEL_TEXT[l].hint}</span>
              </span>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={flatten}
              onChange={(e) => {
                setFlatten(e.target.checked);
                setResult(null);
              }}
            />
            Flatten edits and form fields into the pages
          </label>
        </fieldset>

        <p className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
          Images may lose quality. Your original file is not changed; check the result before you replace anything.
        </p>

        {progress && (
          <div role="status" className="text-sm">
            {progress.label}... {Math.round(progress.f * 100)}%
          </div>
        )}
        {error && (
          <div role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800 dark:bg-red-900/30 dark:text-red-100">
            {error}
          </div>
        )}
        {result && (
          <div role="status" className="space-y-1 rounded border border-slate-300 p-3 text-sm dark:border-slate-600">
            <div>
              {fmt(result.originalSize)} to <strong>{fmt(result.newSize)}</strong>
              {result.unchanged ? ' (already as small as this tool can make it)' : ` (${saved}% smaller)`}
            </div>
            {!result.unchanged && (
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {result.stats.imagesRecompressed} image(s) re-encoded, {result.stats.streamsDeduped} duplicate(s) merged,{' '}
                {result.stats.objectsRemoved} unused object(s) removed.
              </div>
            )}
            {result.warnings.map((w) => (
              <div key={w} className="text-xs text-amber-800 dark:text-amber-200">
                {w}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={`${btn} border border-slate-300 dark:border-slate-600`} onClick={close}>
            Close
          </button>
          {result && !result.unchanged && (
            <>
              <button type="button" disabled={busy} className={`${btn} border border-slate-300 dark:border-slate-600`} onClick={() => void replace()}>
                Replace current document
              </button>
              <button type="button" disabled={busy} className={`${btn} bg-blue-600 text-white`} onClick={() => void download()}>
                Download
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            className={`${btn} ${result && !result.unchanged ? 'border border-slate-300 dark:border-slate-600' : 'bg-blue-600 text-white'}`}
            onClick={() => void run()}
          >
            {busy ? 'Working...' : result ? 'Compress again' : 'Compress'}
          </button>
        </div>
      </div>
    </div>
  );
}
