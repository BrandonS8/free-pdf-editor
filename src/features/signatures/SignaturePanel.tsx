import { useEffect } from 'react';
import { CalendarDays, FileSignature, Plus, Star, Trash2, WandSparkles, X } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import { SIGN_TOOL_ID } from '../../tools/signature/signatureTool';
import type { DateStyle } from '../forms/autofill';
import { formatToday } from './autoSign';
import { sigStrings as t } from './strings';
import { useSignatureUi } from './store';
import { SignatureThumb } from './SignatureThumb';
import type { SavedSignature, SignatureKind } from './types';

const itemBtn =
  'flex min-h-11 flex-1 items-center gap-2 rounded-lg border px-2 py-1 text-left text-sm focus-visible:outline-2 focus-visible:outline-blue-500';
const actionBtn =
  'inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:hover:bg-slate-700';

function Group({ kind, list }: { kind: SignatureKind; list: SavedSignature[] }) {
  const armed = useSignatureUi((s) => s.armed);
  const { arm, remove, makeDefault, open } = useSignatureUi.getState();
  return (
    <section aria-label={kind === 'signature' ? t.signatures : t.initials} className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {kind === 'signature' ? t.signatures : t.initials}
      </h3>
      {list.length === 0 && <p className="text-xs text-slate-500">{t.none}</p>}
      {list.map((s) => {
        const on = armed?.type === 'signature' && armed.sig.id === s.id;
        return (
          <div key={s.id} className="flex items-stretch gap-1">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => arm({ type: 'signature', sig: s })}
              className={`${itemBtn} ${on ? 'border-blue-500 bg-blue-50 dark:bg-slate-700' : 'border-slate-200 dark:border-slate-600'}`}
            >
              <span className="flex h-9 w-28 items-center justify-center overflow-hidden rounded bg-white">
                <SignatureThumb sig={s} height={Math.min(34, 112 * (s.height / Math.max(1, s.width)))} className="max-w-full" />
              </span>
              {s.isDefault && <span className="text-xs text-slate-500">{t.isDefault}</span>}
            </button>
            <button
              type="button"
              aria-label={t.setDefault}
              title={t.setDefault}
              aria-pressed={!!s.isDefault}
              onClick={() => void makeDefault(s.id)}
              className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
            >
              <Star size={16} aria-hidden="true" className={s.isDefault ? 'fill-amber-400 text-amber-500' : ''} />
            </button>
            <button
              type="button"
              aria-label={t.removeNamed(kind)}
              title={t.remove}
              onClick={() => void remove(s.id)}
              className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button type="button" className={actionBtn} onClick={() => open({ kind: 'create', sigKind: kind, arm: true })}>
        <Plus size={16} aria-hidden="true" />
        {kind === 'signature' ? t.addSignature : t.addInitials}
      </button>
    </section>
  );
}

/** Popover shown while the Sign tool is active: saved signatures, date, auto-sign, initial-every-page. */
export function SignaturePanel() {
  const tool = useEditorStore((s) => s.ui.tool);
  const signatures = useSignatureUi((s) => s.signatures);
  const armed = useSignatureUi((s) => s.armed);
  const dateStyle = useSignatureUi((s) => s.dateStyle);
  const hasDoc = useEditorStore((s) => s.doc.pages.length > 0);
  const { load, open, arm, setDateStyle } = useSignatureUi.getState();

  useEffect(() => {
    if (tool === SIGN_TOOL_ID) void load();
  }, [tool, load]);

  if (tool !== SIGN_TOOL_ID) return null;

  return (
    <aside
      role="region"
      aria-label={t.panelLabel}
      data-testid="signature-panel"
      className="fixed inset-x-0 bottom-[var(--dock-h,0px)] z-20 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-t-xl border border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-slate-900 shadow-xl md:absolute md:inset-x-auto md:bottom-auto md:left-1/2 md:top-4 md:w-80 md:-translate-x-1/2 md:rounded-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <FileSignature size={16} aria-hidden="true" />
          {t.tool}
        </div>
        <button
          type="button"
          aria-label={t.close}
          onClick={() => useEditorStore.getState().setTool('select')}
          className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {armed && <p className="text-xs text-blue-700 dark:text-blue-300">{t.armedHint}</p>}

      <Group kind="signature" list={signatures.filter((s) => s.kind === 'signature')} />
      <Group kind="initials" list={signatures.filter((s) => s.kind === 'initials')} />

      <section aria-label={t.date} className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={armed?.type === 'date'}
          className={`${actionBtn} ${armed?.type === 'date' ? 'border-blue-500 bg-blue-50 dark:bg-slate-700' : ''}`}
          onClick={() => arm({ type: 'date' })}
        >
          <CalendarDays size={16} aria-hidden="true" />
          {t.date}: {formatToday(dateStyle)}
        </button>
        <label className="flex items-center gap-1 text-xs">
          <span className="sr-only">{t.dateFormat}</span>
          <select
            aria-label={t.dateFormat}
            value={dateStyle}
            onChange={(e) => setDateStyle(e.target.value as DateStyle)}
            className="h-10 rounded-md border border-slate-300 bg-white px-1 text-sm dark:border-slate-600 dark:bg-slate-900"
          >
            <option value="numeric">{t.dateNumeric}</option>
            <option value="long">{t.dateLong}</option>
            <option value="iso">{t.dateIso}</option>
          </select>
        </label>
      </section>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={actionBtn} disabled={!hasDoc} onClick={() => open({ kind: 'auto' })}>
          <WandSparkles size={16} aria-hidden="true" />
          {t.autoSign}
        </button>
        <button type="button" className={actionBtn} disabled={!hasDoc} onClick={() => open({ kind: 'every' })}>
          {t.initialEvery}
        </button>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">{t.localNote}</p>
    </aside>
  );
}
