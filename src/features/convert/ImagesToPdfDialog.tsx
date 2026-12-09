import { useEffect, useMemo, useRef, useState } from 'react';
import { openPdfBytes } from '../../model/openDocument';
import { buildImagesPdf, prepareImageFile, type PageSizeOption, type PreparedImage } from './imagesToPdf';

interface Item {
  id: number;
  file: File;
  url: string;
}

const ACCEPT = 'image/*,.heic,.heif';

const input =
  'rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900';

/** Combine several images into a new PDF (one image per page) and open it in the editor. */
export function ImagesToPdfDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <ImagesToPdfBody onClose={onClose} />;
}

function ImagesToPdfBody({ onClose }: { onClose: () => void }) {
  const nextId = useRef(1);
  const [items, setItems] = useState<Item[]>([]);
  const [size, setSize] = useState<PageSizeOption>('fit');
  const [margin, setMargin] = useState(36);
  const [append, setAppend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('Images');

  // Revoke thumbnail URLs on removal and unmount.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const set = urls.current;
    return () => {
      for (const u of set) URL.revokeObjectURL(u);
      set.clear();
    };
  }, []);

  const addFiles = (files: FileList | File[]) => {
    const added: Item[] = [];
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      added.push({ id: nextId.current++, file, url });
    }
    setItems((prev) => [...prev, ...added]);
    setError(null);
  };

  const move = (index: number, delta: -1 | 1) => {
    setItems((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target]!, copy[index]!];
      return copy;
    });
  };

  const remove = (id: number) => {
    setItems((prev) => {
      const gone = prev.find((i) => i.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const canCreate = items.length > 0 && !busy;
  const summary = useMemo(() => `${items.length} image${items.length === 1 ? '' : 's'}`, [items.length]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const prepared: PreparedImage[] = [];
      for (let i = 0; i < items.length; i++) {
        setProgress(`Preparing ${i + 1} of ${items.length}...`);
        prepared.push(await prepareImageFile(items[i]!.file));
      }
      setProgress('Building PDF...');
      const bytes = await buildImagesPdf(prepared, { size, marginPt: margin });
      const fileName = `${name.trim() || 'Images'}.pdf`;
      await openPdfBytes(bytes, fileName, { append });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="img-pdf-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-full w-full max-w-lg flex-col rounded-lg bg-white p-5 shadow-xl dark:bg-neutral-800">
        <h2 id="img-pdf-title" className="mb-3 text-lg font-semibold">Images to PDF</h2>

        <label className="mb-3 inline-flex cursor-pointer items-center gap-2 self-start rounded border border-dashed border-neutral-400 px-3 py-2 text-sm">
          <span>Choose images</span>
          <input
            type="file"
            accept={ACCEPT}
            multiple
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>

        <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto" aria-label="Pages in order">
          {items.length === 0 && <li className="text-sm text-neutral-500">No images yet.</li>}
          {items.map((item, index) => (
            <li key={item.id} className="flex items-center gap-2 rounded border border-neutral-200 p-2 dark:border-neutral-700">
              <img src={item.url} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />
              <span className="min-w-0 flex-1 truncate text-sm">{index + 1}. {item.file.name}</span>
              <button type="button" aria-label={`Move ${item.file.name} up`} className="px-2 py-1 text-sm" disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
              <button type="button" aria-label={`Move ${item.file.name} down`} className="px-2 py-1 text-sm" disabled={index === items.length - 1} onClick={() => move(index, 1)}>↓</button>
              <button type="button" aria-label={`Remove ${item.file.name}`} className="px-2 py-1 text-sm text-red-600" onClick={() => remove(item.id)}>✕</button>
            </li>
          ))}
        </ol>

        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Page size
            <select className={input} value={size} onChange={(e) => setSize(e.target.value as PageSizeOption)}>
              <option value="fit">Fit image</option>
              <option value="letter">US Letter</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Margin (pt)
            <input
              type="number"
              min={0}
              max={200}
              className={input}
              value={margin}
              onChange={(e) => setMargin(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            File name
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="col-span-2 flex items-center gap-2">
            <input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} />
            Add to the open document instead of replacing it
          </label>
        </div>

        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        {busy && <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{progress}</p>}

        <div className="mt-4 flex items-center justify-between">
          <span className="text-sm text-neutral-600 dark:text-neutral-400">{summary}</span>
          <div className="flex gap-2">
            <button type="button" className="rounded border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-600" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={!canCreate} onClick={create}>
              Create PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
