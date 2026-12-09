import { useRef, useState } from 'react';
import { createCanvasImageProcessor } from '../../core/content';
import { exportPdf } from '../../core/export';
import { fontResolver } from '../../core/fonts/service';
import { useEditorStore } from '../../model/store';
import type { DocState } from '../../model/types';
import { markClean } from '../../storage/dirty';
import {
  canShareFile,
  canUseFilePicker,
  deliverFile,
  hasRememberedHandle,
  printPdf,
  rememberedFileName,
  shareFile,
} from './deliver';
import { exportImages } from './exportImages';
import type { ImageFormat } from './exportImages';
import { baseName, editedName, parsePageRange, sanitizeFileName } from './filename';
import { getPendingExportOptions, useSecurityStore } from '../security/securityStore';
import { useSaveUi } from './saveStore';
import { saveStrings as t } from './strings';

type Mode = 'editable' | 'flatten';
type PagesChoice = 'all' | 'current' | 'range';

/** Re-encodes images under redactions (browser canvas) - only needed when the document has any. */
const imageProcessorFor = (doc: DocState) =>
  Object.values(doc.objects).some((o) => o.type === 'redact') ? createCanvasImageProcessor() : undefined;

const hasRedactions = (doc: DocState): boolean => Object.values(doc.objects).some((o) => o.type === 'redact');

/** Blocking confirmation when redaction failed on some page: the file may still contain the text. */
const confirmRedactionFailure = (b: { redactionFailedPages: number[] }): boolean =>
  b.redactionFailedPages.length === 0 || window.confirm(t.redactionFailedConfirm(b.redactionFailedPages));

const docKeyOf = (doc: DocState): string => doc.pages[0]?.source ?? 'blank';
const originalName = (doc: DocState): string => {
  const p = doc.pages.find((x) => x.source && doc.sources[x.source]);
  return (p?.source && doc.sources[p.source]?.name) || 'document.pdf';
};

interface Built {
  doc: DocState;
  mode: Mode;
  /** Pending security options the bytes were built with (part of the cache key). */
  secKey: string;
  bytes: Uint8Array;
  warnings: string[];
  infos: string[];
  redactionFailedPages: number[];
}

const field =
  'h-10 rounded-md border border-slate-300 bg-white px-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const primaryBtn =
  'min-h-10 rounded-lg bg-blue-600 px-4 font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50';
const secondaryBtn =
  'min-h-10 rounded-lg border border-slate-300 px-4 font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';

export function SaveDialog() {
  const { tab, saveAs } = useSaveUi.getState();
  const close = useSaveUi((s) => s.closeDialog);
  const [activeTab, setActiveTab] = useState(tab);
  const initial = useEditorStore.getState().doc;
  const docKey = docKeyOf(initial);
  const remembered = rememberedFileName(docKey);

  const [name, setName] = useState(remembered ?? editedName(originalName(initial)));
  const [mode, setMode] = useState<Mode>('editable');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [infos, setInfos] = useState<string[]>([]);
  const built = useRef<Built | null>(null);
  const willEncrypt = useSecurityStore((s) => s.protect);

  const [format, setFormat] = useState<ImageFormat>('png');
  const [dpi, setDpi] = useState(150);
  const [pagesChoice, setPagesChoice] = useState<PagesChoice>('all');
  const [range, setRange] = useState('');

  const fileName = sanitizeFileName(name, '.pdf');
  const canShare = canShareFile(fileName);
  const picker = canUseFilePicker();
  const hasHandle = hasRememberedHandle(docKey);

  /** Export (or reuse the last export if nothing changed). */
  const build = async (): Promise<Built> => {
    const doc = useEditorStore.getState().doc;
    const prev = built.current;
    const sec = getPendingExportOptions();
    // Encryption uses a random owner password when none is typed: key on the typed settings instead.
    const s = useSecurityStore.getState();
    const secKey = JSON.stringify([s.protect, s.userPassword, s.ownerPassword, s.permissions, s.stripMetadata]);
    if (prev && prev.doc === doc && prev.mode === mode && prev.secKey === secKey) return prev;
    const flatten = mode === 'flatten';
    const res = await exportPdf(doc, {
      flatten,
      embedState: !flatten && !hasRedactions(doc),
      fontResolver,
      imageProcessor: imageProcessorFor(doc),
      ...sec,
    });
    const next = {
      doc,
      mode,
      secKey,
      bytes: res.bytes,
      warnings: res.warnings,
      infos: res.infos,
      redactionFailedPages: res.redactionFailedPages,
    };
    built.current = next;
    return next;
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    setProgress(null);
    try {
      await job();
    } catch (e) {
      if ((e as { name?: string } | null)?.name !== 'AbortError') {
        setMessage({ kind: 'error', text: t.failed(e instanceof Error ? e.message : String(e)) });
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const savePdf = (forceAs: boolean) =>
    run(async () => {
      const b = await build();
      setWarnings(b.warnings);
      setInfos(b.infos);
      if (!confirmRedactionFailure(b)) return;
      const result = await deliverFile(b.bytes, fileName, { docKey, saveAs: forceAs });
      if (result === 'cancelled') return;
      markClean(b.doc);
      setMessage({ kind: 'ok', text: result === 'saved' ? t.saved(fileName) : t.downloaded(fileName) });
    });

  const share = () =>
    run(async () => {
      const cached = built.current;
      const sc = useSecurityStore.getState();
      const fresh =
        cached &&
        cached.doc === useEditorStore.getState().doc &&
        cached.mode === mode &&
        cached.secKey === JSON.stringify([sc.protect, sc.userPassword, sc.ownerPassword, sc.permissions, sc.stripMetadata]);
      const b = await build();
      setWarnings(b.warnings);
      setInfos(b.infos);
      if (!confirmRedactionFailure(b)) return;
      if (!fresh) {
        // Safari drops the user gesture during a long export; the next tap uses the cached bytes.
        try {
          await shareFile(b.bytes, fileName);
        } catch (e) {
          if ((e as { name?: string }).name === 'NotAllowedError') {
            setMessage({ kind: 'ok', text: t.shareAgain });
            return;
          }
          throw e;
        }
      } else {
        const r = await shareFile(b.bytes, fileName);
        if (r === 'cancelled') return;
      }
      markClean(b.doc);
      setMessage({ kind: 'ok', text: t.shared });
    });

  const print = () =>
    run(async () => {
      // Printing always uses a flattened copy so every viewer prints what the editor shows.
      const doc = useEditorStore.getState().doc;
      const res = await exportPdf(doc, { flatten: true, embedState: false, fontResolver, imageProcessor: imageProcessorFor(doc) });
      setWarnings(res.warnings);
      setInfos(res.infos);
      if (!confirmRedactionFailure(res)) return;
      printPdf(res.bytes);
    });

  const rangeResult = parsePageRange(range, initial.pages.length);
  const exportZip = () =>
    run(async () => {
      const doc = useEditorStore.getState().doc;
      let pages: number[];
      if (pagesChoice === 'all') pages = doc.pages.map((_, i) => i);
      else if (pagesChoice === 'current') {
        const cur = useEditorStore.getState().ui.currentPageId;
        pages = [Math.max(0, doc.pages.findIndex((p) => p.id === cur))];
      } else {
        const r = parsePageRange(range, doc.pages.length);
        if (!r.ok) {
          setMessage({ kind: 'error', text: r.error });
          return;
        }
        pages = r.pages;
      }
      const orig = originalName(doc);
      const res = await exportImages(doc, {
        format,
        dpi,
        pages,
        name: orig,
        onProgress: setProgress,
      });
      setWarnings(res.warnings);
      const zipName = `${baseName(orig)}-images.zip`;
      const r = await deliverFile(res.zip, zipName, { mime: 'application/zip', saveAs: true });
      if (r === 'cancelled') return;
      setMessage({ kind: 'ok', text: t.imagesExported(res.fileCount) });
    });

  const tabBtn = (id: 'pdf' | 'images', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === id}
      onClick={() => setActiveTab(id)}
      className={`min-h-10 flex-1 border-b-2 px-3 font-medium ${
        activeTab === id ? 'border-blue-600 text-blue-700 dark:text-blue-300' : 'border-transparent'
      }`}
    >
      {label}
    </button>
  );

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
        aria-labelledby="save-title"
        aria-busy={busy}
        className="max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl dark:bg-slate-800 dark:text-slate-100"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) close();
        }}
      >
        <h2 id="save-title" className="text-lg font-semibold">
          {t.title}
        </h2>
        <div role="tablist" className="flex border-b border-slate-200 dark:border-slate-700">
          {tabBtn('pdf', t.tabPdf)}
          {tabBtn('images', t.tabImages)}
        </div>

        {activeTab === 'pdf' ? (
          <div className="space-y-4">
            <label className="block text-sm font-medium">
              {t.fileName}
              <input
                autoFocus
                className={`${field} mt-1 w-full`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !busy) void savePdf(saveAs);
                }}
              />
            </label>
            <fieldset className="space-y-2">
              <legend className="sr-only">{t.mode}</legend>
              {(
                [
                  ['editable', t.keepEditable, t.keepEditableHint],
                  ['flatten', t.flatten, t.flattenHint],
                ] as const
              ).map(([id, label, hint]) => (
                <label key={id} className="flex cursor-pointer items-start gap-2">
                  <input
                    type="radio"
                    name="save-mode"
                    className="mt-1"
                    checked={mode === id}
                    onChange={() => setMode(id)}
                  />
                  <span>
                    <span className="block font-medium">{label}</span>
                    <span className="block text-sm text-slate-600 dark:text-slate-300">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {willEncrypt && (
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400" data-testid="save-encrypted-note">
                🔒 Will be password-protected
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primaryBtn}
                disabled={busy}
                onClick={() => void savePdf(saveAs)}
              >
                {t.save}
              </button>
              {picker && hasHandle && !saveAs && (
                <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void savePdf(true)}>
                  {t.saveAs}
                </button>
              )}
              {canShare && (
                <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void share()}>
                  {t.share}
                </button>
              )}
              <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void print()}>
                {t.print}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex gap-3">
              <label className="flex-1 text-sm font-medium">
                {t.imageFormat}
                <select
                  className={`${field} mt-1 w-full`}
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ImageFormat)}
                >
                  <option value="png">PNG</option>
                  <option value="jpg">JPG</option>
                </select>
              </label>
              <label className="flex-1 text-sm font-medium">
                {t.dpi}
                <select
                  className={`${field} mt-1 w-full`}
                  value={dpi}
                  onChange={(e) => setDpi(Number(e.target.value))}
                >
                  {[72, 96, 150, 200, 300].map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t.pagesLabel}</legend>
              {(
                [
                  ['all', t.pagesAll],
                  ['current', t.pagesCurrent],
                  ['range', t.pagesRange],
                ] as const
              ).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="img-pages"
                    checked={pagesChoice === id}
                    onChange={() => setPagesChoice(id)}
                  />
                  {label}
                </label>
              ))}
              {pagesChoice === 'range' && (
                <>
                  <input
                    aria-label={t.rangeLabel}
                    aria-invalid={!rangeResult.ok}
                    placeholder={t.rangePlaceholder}
                    className={`${field} w-full`}
                    value={range}
                    onChange={(e) => setRange(e.target.value)}
                  />
                  {range && !rangeResult.ok && (
                    <p className="text-sm text-red-700 dark:text-red-400">{rangeResult.error}</p>
                  )}
                </>
              )}
            </fieldset>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t.imagesFlattenNote}</p>
            <button
              type="button"
              className={primaryBtn}
              disabled={busy || (pagesChoice === 'range' && !rangeResult.ok)}
              onClick={() => void exportZip()}
            >
              {t.exportImages}
            </button>
          </div>
        )}

        {busy && (
          <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
            {progress === null ? t.preparing : t.rendering(progress)}
          </p>
        )}
        {message && (
          <p
            role={message.kind === 'error' ? 'alert' : 'status'}
            className={`text-sm ${message.kind === 'error' ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}
          >
            {message.text}
          </p>
        )}
        {infos.length > 0 && (
          <div
            className="rounded-md bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100"
            data-testid="save-infos"
          >
            <p className="font-medium">{t.infosTitle}</p>
            <ul className="list-disc pl-5">
              {infos.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {warnings.length > 0 && (
          <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <p className="font-medium">{t.warningsTitle}</p>
            <ul className="list-disc pl-5">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex justify-end">
          <button type="button" className={secondaryBtn} disabled={busy} onClick={close}>
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
