import { useEffect, useState } from 'react';
import { getPdfForSource } from '../../core/pdfjs';
import { useEditorStore } from '../../model/store';
import { useSecurityStore } from './securityStore';

interface FileInfo {
  producer?: string;
  creator?: string;
  created?: string;
  modified?: string;
  pdfVersion?: string;
  pageSize?: string;
  fileSize: string;
  pageCount: number;
}

/** "D:20240131120000+01'00'" -> "2024-01-31 12:00:00" (timezone kept as written, not converted). */
export function formatPdfDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(raw);
  if (!m) return raw;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00'] = m;
  return `${y}-${mo}-${d} ${h}:${mi}:${s}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/** Page size in points with a common-name hint when it matches. */
export function describePageSize(w: number, h: number): string {
  const pw = Math.round(Math.min(w, h));
  const ph = Math.round(Math.max(w, h));
  const names: [number, number, string][] = [
    [612, 792, 'Letter'],
    [595, 842, 'A4'],
    [420, 595, 'A5'],
    [842, 1191, 'A3'],
  ];
  const hit = names.find(([a, b]) => Math.abs(a - pw) <= 1 && Math.abs(b - ph) <= 1);
  return `${Math.round(w)} x ${Math.round(h)} pt${hit ? ` (${hit[2]})` : ''}`;
}

/** Read-only file facts via pdf.js (first source's document). */
async function readFileInfo(): Promise<FileInfo | null> {
  const src = Object.values(useEditorStore.getState().doc.sources)[0];
  if (!src) return null;
  const pdf = await getPdfForSource(src);
  const { info } = await pdf.getMetadata();
  const data = info as Record<string, unknown>;
  const page = await pdf.getPage(1);
  const [x0, y0, x1, y1] = page.view as [number, number, number, number];
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  return {
    producer: str(data.Producer),
    creator: str(data.Creator),
    created: formatPdfDate(data.CreationDate),
    modified: formatPdfDate(data.ModDate),
    pdfVersion: str(data.PDFFormatVersion),
    pageSize: describePageSize(x1 - x0, y1 - y0),
    fileSize: formatBytes(src.bytes.byteLength),
    pageCount: pdf.numPages,
  };
}

const input =
  'w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900';

export function MetadataDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <MetadataDialogBody onClose={onClose} />;
}

function MetadataDialogBody({ onClose }: { onClose: () => void }) {
  const metadata = useEditorStore((s) => s.doc.metadata);
  const commit = useEditorStore((s) => s.commit);
  const stripMetadata = useSecurityStore((s) => s.stripMetadata);
  const updateSecurity = useSecurityStore((s) => s.update);

  const [title, setTitle] = useState(metadata.title ?? '');
  const [author, setAuthor] = useState(metadata.author ?? '');
  const [subject, setSubject] = useState(metadata.subject ?? '');
  const [keywords, setKeywords] = useState(metadata.keywords ?? '');
  const [info, setInfo] = useState<FileInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    readFileInfo()
      .then((i) => !cancelled && setInfo(i))
      .catch((e: unknown) => !cancelled && setInfoError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  const save = () => {
    commit('Edit document properties', (doc) => ({
      ...doc,
      metadata: { ...doc.metadata, title, author, subject, keywords },
    }));
    onClose();
  };

  const rows: [string, string | undefined][] = info
    ? [
        ['Producer', info.producer],
        ['Creator', info.creator],
        ['Created', info.created],
        ['Modified', info.modified],
        ['PDF version', info.pdfVersion],
        ['Page size (first page)', info.pageSize],
        ['Pages', String(info.pageCount)],
        ['File size', info.fileSize],
      ]
    : [];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="meta-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-neutral-800">
        <h2 id="meta-title" className="mb-3 text-lg font-semibold">Document properties</h2>

        <div className="space-y-3">
          <Field id="meta-title-input" label="Title" value={title} onChange={setTitle} />
          <Field id="meta-author" label="Author" value={author} onChange={setAuthor} />
          <Field id="meta-subject" label="Subject" value={subject} onChange={setSubject} />
          <Field id="meta-keywords" label="Keywords (comma separated)" value={keywords} onChange={setKeywords} />
        </div>

        <h3 className="mt-5 mb-2 text-sm font-medium">File information</h3>
        {infoError && <p className="text-sm text-red-600">Could not read file details: {infoError}</p>}
        {!info && !infoError && <p className="text-sm text-neutral-500">Reading file details...</p>}
        {info && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {rows.map(([k, v]) => (
              <Row key={k} label={k} value={v ?? '-'} />
            ))}
          </dl>
        )}

        <label className="mt-5 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={stripMetadata}
            onChange={(e) => updateSecurity({ stripMetadata: e.target.checked })}
          />
          <span>
            Remove hidden metadata on save
            <span className="block text-neutral-600 dark:text-neutral-400">
              Deletes the file's internal author, company, tool and history fields and its XMP metadata block. Title,
              author and the other fields above are kept only if you leave them filled in.
            </span>
          </span>
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="rounded border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-600" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white" onClick={save}>
            Save properties
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium" htmlFor={id}>{label}</label>
      <input id={id} className={input} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-neutral-600 dark:text-neutral-400">{label}</dt>
      <dd className="break-all">{value}</dd>
    </>
  );
}
