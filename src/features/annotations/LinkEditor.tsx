import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import type { EditorObject, LinkObject } from '../../model/types';
import { IconButton } from '../../ui/IconButton';
import { parseLinkTarget } from './links';
import { BTN, BTN_PRIMARY, INPUT } from './parts';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';

const store = () => useEditorStore.getState();

function LinkBody({ o }: { o: LinkObject }) {
  const pageCount = useEditorStore((s) => s.doc.pages.length);
  const [url, setUrl] = useState(o.url ?? '');
  const [page, setPage] = useState(o.page !== undefined ? String(o.page + 1) : '');
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const close = (): void => useAnnotateUi.getState().openLinkEditor(null);

  useEffect(() => ref.current?.focus(), []);

  const save = (): void => {
    const r = parseLinkTarget(url, page, pageCount);
    if (!r.ok) {
      setError(r.error === 'url' ? t.link.errUrl : r.error === 'page' ? t.link.errPage(pageCount) : t.link.errEmpty);
      return;
    }
    store().updateObject(o.id, r.patch as Partial<EditorObject>, 'Edit link');
    close();
  };

  return (
    <div
      role="dialog"
      aria-label={t.link.label}
      data-no-tool
      data-testid="link-editor"
      className="fixed inset-x-3 bottom-[calc(var(--dock-h,0px)+0.75rem)] z-40 flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-xl sm:inset-x-auto sm:bottom-[calc(var(--dock-h,0px)+1.5rem)] sm:left-1/2 sm:w-96 sm:-translate-x-1/2 dark:border-slate-700 dark:bg-slate-800"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex items-center">
        <div className="flex-1 font-semibold">{t.link.label}</div>
        <IconButton label={t.link.close} className="size-8 md:size-8" onClick={close}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-slate-600 dark:text-slate-300">{t.link.url}</span>
        <input
          ref={ref}
          className={INPUT}
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t.link.urlPlaceholder}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-slate-600 dark:text-slate-300">{t.link.page}</span>
        <input
          className={INPUT}
          type="number"
          min={1}
          max={pageCount}
          placeholder={t.link.pagePlaceholder}
          value={page}
          onChange={(e) => {
            setPage(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      </label>
      {error && (
        <p role="alert" className="text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={BTN_PRIMARY} onClick={save}>
          {t.link.save}
        </button>
        <button
          type="button"
          className={BTN}
          onClick={() => {
            store().removeObjects([o.id], 'Remove link');
            close();
          }}
        >
          {t.link.remove}
        </button>
      </div>
    </div>
  );
}

/** Popover to set a link region's target (validated http/https/mailto URL or page number). */
export function LinkEditor() {
  const id = useAnnotateUi((s) => s.linkEditId);
  const obj = useEditorStore((s) => (id ? s.doc.objects[id] : undefined));
  if (!id || !obj || obj.type !== 'link') return null;
  return <LinkBody key={id} o={obj} />;
}

/** "Open external link?" confirmation for links in the PDF. The target opens with `noopener`. */
export function ExternalLinkConfirm() {
  const url = useAnnotateUi((s) => s.pendingExternal);
  if (!url) return null;
  const close = (): void => useAnnotateUi.getState().askExternal(null);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" data-no-tool role="presentation" onClick={close}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ext-link-title"
        className="w-full max-w-sm rounded-xl bg-white p-4 text-sm shadow-xl dark:bg-slate-800"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <h2 id="ext-link-title" className="mb-1 text-base font-semibold">
          {t.link.openTitle}
        </h2>
        <p className="text-slate-600 dark:text-slate-300">{t.link.openBody}</p>
        <p className="mb-3 break-all rounded bg-slate-100 p-2 font-mono text-xs dark:bg-slate-900">{url}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN} onClick={close}>
            {t.link.openCancel}
          </button>
          <button
            type="button"
            autoFocus
            className={BTN_PRIMARY}
            onClick={() => {
              window.open(url, '_blank', 'noopener,noreferrer');
              close();
            }}
          >
            {t.link.openConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}
