import { ArrowDown, ArrowUp, FilePlus2, Files, FileText, Image as ImageIcon, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { useEditorStore } from '../../model/store';
import { chunkFromFile, insertChunks, loadChunksAsDocument } from './actions';
import type { Chunk } from './actions';
import { IMAGE_ACCEPT, isImageFile, isPdfFile, pickFiles } from './images';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from './Modal';
import type { ImageFit } from './pageOps';
import { SortOverlay, usePointerSort } from './usePointerSort';

interface Entry {
  id: string;
  file: File;
}

const sizeText = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Reorder helper for the file list (`toIndex` is a gap index in the current order). */
export function moveEntries<T extends { id: string }>(list: T[], ids: string[], toIndex: number): T[] {
  const set = new Set(ids);
  const moving = list.filter((x) => set.has(x.id));
  const before = list.slice(0, toIndex).filter((x) => set.has(x.id)).length;
  const rest = list.filter((x) => !set.has(x.id));
  const at = Math.min(Math.max(0, toIndex - before), rest.length);
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

export function MergeDialog({ onClose }: { onClose: () => void }) {
  const hasDoc = useEditorStore((s) => s.doc.pages.length > 0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [target, setTarget] = useState<'current' | 'new'>(hasDoc ? 'current' : 'new');
  const [where, setWhere] = useState<'end' | 'start'>('end');
  const [fit, setFit] = useState<ImageFit>('a4');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const add = (files: File[]) => {
    const ok = files.filter((f) => isPdfFile(f) || isImageFile(f));
    if (ok.length < files.length) setError('Some files were skipped: only PDFs and images can be combined.');
    else setError(null);
    setEntries((cur) => [...cur, ...ok.map((file) => ({ id: nanoid(), file }))]);
  };

  const { bind, drag } = usePointerSort({
    scrollRef: listRef,
    axis: 'y',
    getMoveIds: (id) => [id],
    onMove: (ids, to) => setEntries((cur) => moveEntries(cur, ids, to)),
  });

  const move = (i: number, d: -1 | 1) =>
    setEntries((cur) => {
      const j = i + d;
      if (j < 0 || j >= cur.length) return cur;
      const next = cur.slice();
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  const combine = async () => {
    setBusy(true);
    setError(null);
    try {
      const chunks: Chunk[] = [];
      for (const e of entries) chunks.push(await chunkFromFile(e.file, fit));
      if (target === 'current' && hasDoc) {
        const at = where === 'end' ? useEditorStore.getState().doc.pages.length : 0;
        insertChunks(chunks, at, 'Combine files');
      } else loadChunksAsDocument(chunks);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const needsFit = entries.some((e) => isImageFile(e.file));
  const minFiles = target === 'current' && hasDoc ? 1 : 2;
  return (
    <Modal
      title="Combine files"
      size="lg"
      onClose={onClose}
      testId="merge-dialog"
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={primaryBtn} disabled={busy || entries.length < minFiles} onClick={() => void combine()}>
            {busy ? 'Combining...' : 'Combine'}
          </button>
        </>
      }
    >
      <div
        className="flex flex-col gap-4 p-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(Array.from(e.dataTransfer.files));
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${secondaryBtn} inline-flex items-center gap-1.5`}
            onClick={() => void pickFiles(`application/pdf,.pdf,${IMAGE_ACCEPT}`, true).then(add)}
          >
            <FilePlus2 size={18} aria-hidden="true" /> Add PDFs or images
          </button>
          <span className="text-sm text-slate-600 dark:text-slate-300">
            Drop files here too. Drag rows (or use the arrows) to set the order.
          </span>
        </div>

        {entries.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600 dark:border-slate-600 dark:text-slate-300">
            {hasDoc
              ? 'Add the files to append to (or prepend to) the open document.'
              : 'Add two or more files. They are combined in the order listed.'}
          </p>
        ) : (
          <ul ref={listRef} className="flex flex-col gap-1.5" aria-label="Files to combine">
            {entries.map((e, i) => (
              <li
                key={e.id}
                {...bind(e.id)}
                className={`flex select-none items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900 ${
                  drag?.ids.includes(e.id) ? 'opacity-40' : ''
                }`}
              >
                {isImageFile(e.file) ? <ImageIcon size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate text-sm" title={e.file.name}>
                  {i + 1}. {e.file.name}
                </span>
                <span className="shrink-0 text-xs text-slate-500">{sizeText(e.file.size)}</span>
                <button type="button" data-no-drag aria-label={`Move ${e.file.name} up`} disabled={i === 0} onClick={() => move(i, -1)} className="inline-flex size-9 items-center justify-center rounded hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700">
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button type="button" data-no-drag aria-label={`Move ${e.file.name} down`} disabled={i === entries.length - 1} onClick={() => move(i, 1)} className="inline-flex size-9 items-center justify-center rounded hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700">
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <button type="button" data-no-drag aria-label={`Remove ${e.file.name}`} onClick={() => setEntries((cur) => cur.filter((x) => x.id !== e.id))} className="inline-flex size-9 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-700">
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <legend className="sr-only">Destination</legend>
          {hasDoc && (
            <>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="merge-target" checked={target === 'current'} onChange={() => setTarget('current')} />
                Add to the open document
              </label>
              {target === 'current' && (
                <select aria-label="Position" className={`${fieldCls} h-9 text-sm`} value={where} onChange={(e) => setWhere(e.target.value as 'end' | 'start')}>
                  <option value="end">at the end</option>
                  <option value="start">at the start</option>
                </select>
              )}
              <label className="flex items-center gap-1.5">
                <input type="radio" name="merge-target" checked={target === 'new'} onChange={() => setTarget('new')} />
                Open as a new document (replaces the open one)
              </label>
            </>
          )}
          {needsFit && (
            <label className="flex items-center gap-1.5">
              Images:
              <select className={`${fieldCls} h-9 text-sm`} value={fit} onChange={(e) => setFit(e.target.value as ImageFit)}>
                <option value="a4">fit to A4</option>
                <option value="letter">fit to Letter</option>
                <option value="image">page size of image</option>
              </select>
            </label>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
      <SortOverlay drag={drag} />
    </Modal>
  );
}

/**
 * "Combine files" button with its own dialog. Works with or without an open document, so it can be
 * placed on the landing page and in the toolbar.
 */
export function CombineFilesButton({ className, label = 'Combine files', iconOnly = false }: { className?: string; label?: string; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        className={
          className ??
          'inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:hover:bg-slate-700'
        }
      >
        <Files size={20} aria-hidden="true" />
        {!iconOnly && label}
      </button>
      {open && <MergeDialog onClose={() => setOpen(false)} />}
    </>
  );
}
