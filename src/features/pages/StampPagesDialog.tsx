import { nanoid } from 'nanoid';
import { useEffect, useRef, useState } from 'react';
import { STAMP_POSITIONS } from '../../core/export/pageStamps';
import { useEditorStore } from '../../model/store';
import type { PageStamp, StampPosition } from '../../model/types';
import { parsePageRange } from '../save/filename';
import { isImageFile, pickFiles, readImageFile } from './images';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from './Modal';
import { usePagesUi } from './pagesUi';

const POSITION_LABEL: Record<StampPosition, string> = {
  'top-left': 'Top left',
  'top-center': 'Top centre',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-center': 'Bottom centre',
  'bottom-right': 'Bottom right',
};

export const newTextStamp = (over: Partial<PageStamp> = {}): PageStamp => ({
  id: nanoid(),
  kind: 'text',
  text: 'Page {page} of {pages}',
  position: 'bottom-center',
  margin: 28,
  font: 'Helvetica',
  bold: false,
  italic: false,
  size: 10,
  color: '#000000',
  opacity: 1,
  range: '',
  behind: false,
  angle: 45,
  ...over,
});

export const newWatermark = (over: Partial<PageStamp> = {}): PageStamp =>
  newTextStamp({
    kind: 'watermark-text',
    text: 'DRAFT',
    size: 96,
    color: '#888888',
    opacity: 0.3,
    behind: false,
    bold: true,
    imageScale: 0.5,
    ...over,
  });

const summary = (s: PageStamp): string =>
  s.kind === 'watermark-image' ? 'Image watermark' : s.kind === 'watermark-text' ? `Watermark: ${s.text}` : `${POSITION_LABEL[s.position]}: ${s.text}`;

/** Show `draft` on the pages as a transient (non-history) change. */
function showDraft(draft: PageStamp): void {
  useEditorStore.getState().preview((doc) => ({
    ...doc,
    pageStamps: [...(doc.pageStamps ?? []).filter((s) => s.id !== draft.id), draft],
  }));
}

/**
 * Page numbers, headers/footers, Bates numbering and watermarks. A docked panel: the page stays
 * visible and previews the stamp live. Apply stores it in `doc.pageStamps` as one undo step.
 */
export function StampPagesDialog() {
  const close = usePagesUi((s) => s.close);
  const initialTab = usePagesUi((s) => s.stampTab);
  const stamps = useEditorStore((s) => s.doc.pageStamps ?? []);
  const total = useEditorStore((s) => s.doc.pages.length);
  const [tab, setTab] = useState<'text' | 'watermark'>(initialTab);
  const [draft, setDraft] = useState<PageStamp>(() => (initialTab === 'text' ? newTextStamp() : newWatermark()));
  const [error, setError] = useState<string | null>(null);
  const committed = useRef(false);

  // Live preview: show the draft on the pages without touching history.
  useEffect(() => showDraft(draft), [draft]);
  useEffect(
    () => () => {
      if (!committed.current) useEditorStore.getState().cancelPreview();
    },
    [],
  );

  const set = <K extends keyof PageStamp>(key: K, value: PageStamp[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const switchTab = (t: 'text' | 'watermark') => {
    setTab(t);
    setDraft((d) => (t === 'text' ? newTextStamp({ id: d.id }) : newWatermark({ id: d.id })));
    setError(null);
  };

  const rangeError = draft.range.trim() ? (parsePageRange(draft.range, total).ok ? null : 'Use a range such as 1-3,5.') : null;

  const apply = () => {
    if (rangeError) return setError(rangeError);
    if (draft.kind === 'watermark-image' && !draft.dataUrl) return setError('Choose an image for the watermark.');
    if (draft.kind !== 'watermark-image' && !draft.text.trim()) return setError('Enter the text to stamp.');
    committed.current = true;
    const exists = stamps.some((s) => s.id === draft.id);
    useEditorStore.getState().commit(exists ? 'Edit page stamp' : 'Add page stamp', (doc) => ({
      ...doc,
      pageStamps: [...(doc.pageStamps ?? []).filter((s) => s.id !== draft.id), draft],
    }));
    close();
  };

  const remove = (id: string) => {
    useEditorStore.getState().cancelPreview();
    useEditorStore.getState().commit('Remove page stamp', (doc) => ({
      ...doc,
      pageStamps: (doc.pageStamps ?? []).filter((s) => s.id !== id),
    }));
    if (draft.id === id) setDraft(tab === 'text' ? newTextStamp() : newWatermark());
    else showDraft(draft);
  };

  const pickImage = async () => {
    const [file] = await pickFiles('image/png,image/jpeg,.png,.jpg,.jpeg', false);
    if (!file) return;
    if (!isImageFile(file)) return setError('Choose a PNG or JPEG image.');
    try {
      const img = await readImageFile(file);
      setDraft((d) => ({ ...d, kind: 'watermark-image', dataUrl: img.dataUrl }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const label = 'flex flex-col gap-1 text-sm font-medium';
  const tabBtn = (t: 'text' | 'watermark', text: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      onClick={() => switchTab(t)}
      className={`flex-1 px-3 py-2 text-sm font-medium ${tab === t ? 'border-b-2 border-blue-600 text-blue-700 dark:text-blue-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'}`}
    >
      {text}
    </button>
  );

  return (
    <Modal
      title="Page numbers, headers and watermarks"
      size="md"
      dock
      onClose={close}
      testId="stamp-dialog"
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={close}>
            Cancel
          </button>
          <button type="button" className={primaryBtn} onClick={apply}>
            {stamps.some((s) => s.id === draft.id) ? 'Update' : 'Add to pages'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3 p-3">
        {stamps.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-900" aria-label="Existing stamps">
            {stamps.map((s) => (
              <li key={s.id} className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate" title={summary(s)}>
                  {summary(s)}
                </span>
                <button
                  type="button"
                  className="rounded px-2 py-1 text-blue-700 hover:bg-slate-200 dark:text-blue-300 dark:hover:bg-slate-700"
                  onClick={() => {
                    setTab(s.kind === 'text' ? 'text' : 'watermark');
                    setDraft(s);
                  }}
                >
                  Edit
                </button>
                <button type="button" className="rounded px-2 py-1 text-red-600 hover:bg-slate-200 dark:text-red-400 dark:hover:bg-slate-700" onClick={() => remove(s.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div role="tablist" className="flex border-b border-slate-200 dark:border-slate-700">
          {tabBtn('text', 'Header, footer, numbers')}
          {tabBtn('watermark', 'Watermark')}
        </div>

        {tab === 'text' ? (
          <>
            <div className="flex flex-wrap gap-2 text-sm">
              <button type="button" className={`${secondaryBtn} min-h-8 px-2`} onClick={() => setDraft((d) => newTextStamp({ id: d.id }))}>
                Page numbers
              </button>
              <button
                type="button"
                className={`${secondaryBtn} min-h-8 px-2`}
                onClick={() =>
                  setDraft((d) => newTextStamp({ id: d.id, text: '{bates}', position: 'bottom-right', bates: { prefix: 'DOC-', start: 1, digits: 6 } }))
                }
              >
                Bates numbers
              </button>
              <button type="button" className={`${secondaryBtn} min-h-8 px-2`} onClick={() => setDraft((d) => newTextStamp({ id: d.id, text: '{filename}', position: 'top-center' }))}>
                Header
              </button>
            </div>
            <label className={label}>
              Text
              <input className={fieldCls} value={draft.text} onChange={(e) => set('text', e.target.value)} />
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                Tokens: {'{page}'} {'{pages}'} {'{date}'} {'{filename}'} {'{bates}'}
              </span>
            </label>
            <label className={label}>
              Position
              <select className={fieldCls} value={draft.position} onChange={(e) => set('position', e.target.value as StampPosition)}>
                {STAMP_POSITIONS.map((p) => (
                  <option key={p} value={p}>
                    {POSITION_LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Margin from edge (pt)
              <input type="number" min={0} className={fieldCls} value={draft.margin} onChange={(e) => set('margin', Math.max(0, Number(e.target.value) || 0))} />
            </label>
            {draft.text.includes('{bates}') && (
              <div className="grid grid-cols-3 gap-2">
                <label className={label}>
                  Prefix
                  <input className={fieldCls} value={draft.bates?.prefix ?? ''} onChange={(e) => set('bates', { start: 1, digits: 6, ...draft.bates, prefix: e.target.value })} />
                </label>
                <label className={label}>
                  Start
                  <input type="number" min={0} className={fieldCls} value={draft.bates?.start ?? 1} onChange={(e) => set('bates', { prefix: '', digits: 6, ...draft.bates, start: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                </label>
                <label className={label}>
                  Digits
                  <input type="number" min={1} max={12} className={fieldCls} value={draft.bates?.digits ?? 6} onChange={(e) => set('bates', { prefix: '', start: 1, ...draft.bates, digits: Math.min(12, Math.max(1, Math.trunc(Number(e.target.value) || 1))) })} />
                </label>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="radio" name="wm-kind" checked={draft.kind === 'watermark-text'} onChange={() => set('kind', 'watermark-text')} /> Text
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="wm-kind" checked={draft.kind === 'watermark-image'} onChange={() => set('kind', 'watermark-image')} /> Image
              </label>
            </div>
            {draft.kind === 'watermark-text' ? (
              <label className={label}>
                Text
                <input className={fieldCls} value={draft.text} onChange={(e) => set('text', e.target.value)} />
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <button type="button" className={`${secondaryBtn} self-start`} onClick={() => void pickImage()}>
                  {draft.dataUrl ? 'Change image...' : 'Choose image...'}
                </button>
                <label className={label}>
                  Width ({Math.round((draft.imageScale ?? 0.5) * 100)}% of the page)
                  <input type="range" min={0.1} max={1} step={0.05} value={draft.imageScale ?? 0.5} onChange={(e) => set('imageScale', Number(e.target.value))} />
                </label>
              </div>
            )}
            <label className={label}>
              Angle ({draft.angle} degrees)
              <input type="range" min={-90} max={90} step={5} value={draft.angle} onChange={(e) => set('angle', Number(e.target.value))} />
            </label>
          </>
        )}

        {draft.kind !== 'watermark-image' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label className={label}>
                Font
                <select className={fieldCls} value={draft.font} onChange={(e) => set('font', e.target.value as PageStamp['font'])}>
                  <option value="Helvetica">Helvetica</option>
                  <option value="Times">Times</option>
                  <option value="Courier">Courier</option>
                </select>
              </label>
              <label className={label}>
                Size (pt)
                <input type="number" min={4} max={400} className={fieldCls} value={draft.size} onChange={(e) => set('size', Math.min(400, Math.max(4, Number(e.target.value) || 10)))} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={draft.bold} onChange={(e) => set('bold', e.target.checked)} /> Bold
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={draft.italic} onChange={(e) => set('italic', e.target.checked)} /> Italic
              </label>
              <label className="flex items-center gap-1.5">
                Colour
                <input type="color" aria-label="Colour" value={draft.color} onChange={(e) => set('color', e.target.value)} className="h-9 w-12 rounded border border-slate-300 bg-white dark:border-slate-600" />
              </label>
            </div>
          </>
        )}
        <label className={label}>
          Opacity ({Math.round(draft.opacity * 100)}%)
          <input type="range" min={0.05} max={1} step={0.05} value={draft.opacity} onChange={(e) => set('opacity', Number(e.target.value))} />
        </label>
        <label className={label}>
          Pages
          <input className={fieldCls} placeholder={`All pages (1-${total}), or e.g. 2-5, 8`} value={draft.range} onChange={(e) => set('range', e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.behind} onChange={(e) => set('behind', e.target.checked)} /> Place behind the page content
        </label>
        {(error ?? rangeError) && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error ?? rangeError}
          </p>
        )}
      </div>
    </Modal>
  );
}
