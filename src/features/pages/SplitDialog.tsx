import { zipSync } from 'fflate';
import { useEffect, useMemo, useState } from 'react';
import { getCachedPdf } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import { resolveDestination } from '../viewer/Outline';
import { downloadBlob } from '../save/deliver';
import { docBase, exportPart } from './actions';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from './Modal';
import { splitByBookmarks, splitByRanges, splitEveryN, splitFileNames } from './split';
import type { BookmarkEntry, SplitGroup } from './split';
import { usePagesUi } from './pagesUi';
import { extractDoc } from './pageOps';

type Mode = 'ranges' | 'every' | 'bookmarks';
type Output = 'zip' | 'files';

/** Top-level bookmarks of the first page's source, mapped to pages in the current order. */
export async function readTopLevelBookmarks(): Promise<BookmarkEntry[]> {
  const { pages } = useEditorStore.getState().doc;
  const sourceId = pages.find((p) => p.source)?.source;
  const pdf = sourceId ? getCachedPdf(sourceId) : undefined;
  if (!sourceId || !pdf) return [];
  const outline = await pdf.getOutline();
  if (!outline) return [];
  const entries: BookmarkEntry[] = [];
  for (const node of outline) {
    const idx = await resolveDestination(pdf, node.dest as string | unknown[] | null);
    if (idx === null) continue;
    const pageIndex = pages.findIndex((p) => p.source === sourceId && p.sourceIndex === idx);
    if (pageIndex >= 0) entries.push({ title: node.title, pageIndex });
  }
  return entries;
}

export function SplitDialog() {
  const close = usePagesUi((s) => s.close);
  const total = useEditorStore((s) => s.doc.pages.length);
  const [mode, setMode] = useState<Mode>('ranges');
  const [ranges, setRanges] = useState('');
  const [every, setEvery] = useState(1);
  const [output, setOutput] = useState<Output>('zip');
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void readTopLevelBookmarks()
      .then((b) => alive && setBookmarks(b))
      .catch(() => alive && setBookmarks([]));
    return () => {
      alive = false;
    };
  }, []);

  const plan = useMemo((): { groups: SplitGroup[]; error: string | null } => {
    if (mode === 'ranges') {
      if (!ranges.trim()) return { groups: [], error: null };
      const r = splitByRanges(ranges, total);
      return r.ok ? { groups: r.groups, error: null } : { groups: [], error: r.error };
    }
    if (mode === 'every') return { groups: splitEveryN(every, total), error: null };
    if (!bookmarks) return { groups: [], error: null };
    const groups = splitByBookmarks(bookmarks, total);
    return { groups, error: groups.length === 0 ? 'This document has no usable top-level bookmarks.' : null };
  }, [mode, ranges, every, bookmarks, total]);

  const run = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const doc = useEditorStore.getState().doc;
      const base = docBase(doc);
      const names = splitFileNames(base, plan.groups);
      const files: Record<string, Uint8Array> = {};
      for (let i = 0; i < plan.groups.length; i++) {
        const ids = plan.groups[i]!.pages.map((p) => doc.pages[p]!.id);
        files[`${names[i]}.pdf`] = await exportPart(extractDoc(doc, ids), base);
      }
      if (output === 'zip') {
        downloadBlob(zipSync(files, { level: 0 }), `${base}-split.zip`, 'application/zip');
      } else {
        for (const [name, bytes] of Object.entries(files)) downloadBlob(bytes, name, 'application/pdf');
      }
      setMessage({ kind: 'ok', text: `Created ${plan.groups.length} file${plan.groups.length === 1 ? '' : 's'}.` });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const radio = (m: Mode, text: string) => (
    <label className="flex items-center gap-2 text-sm font-medium">
      <input type="radio" name="split-mode" checked={mode === m} onChange={() => setMode(m)} />
      {text}
    </label>
  );

  return (
    <Modal
      title="Split document"
      size="md"
      onClose={close}
      testId="split-dialog"
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={close}>
            Close
          </button>
          <button type="button" className={primaryBtn} disabled={busy || plan.groups.length === 0} onClick={() => void run()}>
            {busy ? 'Working...' : `Split into ${plan.groups.length || '...'} file${plan.groups.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-2">
          {radio('ranges', 'By page ranges')}
          {mode === 'ranges' && (
            <input
              className={fieldCls}
              aria-label="Page ranges"
              placeholder={`e.g. 1-3, 4-6, 7-  (document has ${total} pages)`}
              value={ranges}
              onChange={(e) => setRanges(e.target.value)}
            />
          )}
          {radio('every', 'Every N pages')}
          {mode === 'every' && (
            <input
              type="number"
              min={1}
              max={Math.max(1, total)}
              className={`${fieldCls} w-28`}
              aria-label="Pages per file"
              value={every}
              onChange={(e) => setEvery(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
            />
          )}
          {radio('bookmarks', 'By top-level bookmarks')}
          {mode === 'bookmarks' && bookmarks && bookmarks.length === 0 && (
            <p className="text-sm text-slate-600 dark:text-slate-300">This document has no bookmarks.</p>
          )}
        </div>

        {plan.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {plan.error}
          </p>
        )}
        {plan.groups.length > 0 && (
          <ol className="max-h-40 list-inside list-decimal overflow-y-auto rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-900">
            {plan.groups.map((g, i) => (
              <li key={i} className="truncate">
                {g.title} <span className="text-slate-500">({g.pages.length} page{g.pages.length === 1 ? '' : 's'})</span>
              </li>
            ))}
          </ol>
        )}

        <fieldset className="flex flex-wrap items-center gap-4 text-sm">
          <legend className="mb-1 font-medium">Output</legend>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="split-out" checked={output === 'zip'} onChange={() => setOutput('zip')} />
            One ZIP file
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="split-out" checked={output === 'files'} onChange={() => setOutput('files')} />
            Separate PDFs (your browser may ask to allow multiple downloads)
          </label>
        </fieldset>
        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
            {message.text}
          </p>
        )}
      </div>
    </Modal>
  );
}
