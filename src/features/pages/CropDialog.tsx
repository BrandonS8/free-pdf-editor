import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { rotatedSize } from '../../core/geometry';
import { useEditorStore } from '../../model/store';
import type { PageRef } from '../../model/types';
import { parsePageRange } from '../save/filename';
import { MIN_CROP, clampCrop, displayRectToModel, modelRectToDisplay, resizeTarget, visibleRect } from './crop';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from './Modal';
import { PageCanvas } from './PageCanvas';
import { PAGE_SIZES, setCrop, setResize } from './pageOps';
import type { PageSizeKey } from './pageOps';
import { usePagesUi } from './pagesUi';

type Rect = { x: number; y: number; w: number; h: number };
type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type DragState = { mode: 'move' | 'new' | Handle; sx: number; sy: number; r0: Rect };

const HANDLES: { id: Handle; cls: string }[] = [
  { id: 'nw', cls: 'left-0 top-0 cursor-nwse-resize' },
  { id: 'n', cls: 'left-1/2 top-0 cursor-ns-resize' },
  { id: 'ne', cls: 'left-full top-0 cursor-nesw-resize' },
  { id: 'e', cls: 'left-full top-1/2 cursor-ew-resize' },
  { id: 'se', cls: 'left-full top-full cursor-nwse-resize' },
  { id: 's', cls: 'left-1/2 top-full cursor-ns-resize' },
  { id: 'sw', cls: 'left-0 top-full cursor-nesw-resize' },
  { id: 'w', cls: 'left-0 top-1/2 cursor-ew-resize' },
];

const round = (n: number) => Math.round(n * 10) / 10;

/** Display-space rect (points) for a page's current crop (or the whole page). */
const initialRect = (p: PageRef): Rect => {
  const g = { width: p.width, height: p.height, rotation: p.rotation };
  return modelRectToDisplay(visibleRect(p), g);
};

/**
 * Crop (drag a rectangle on the page) and resize (scale content to a standard size) for one page,
 * the selection, a range or all pages.
 */
export function CropDialog() {
  const close = usePagesUi((s) => s.close);
  const pages = useEditorStore((s) => s.doc.pages);
  const currentId = useEditorStore((s) => s.ui.currentPageId);
  const [index, setIndex] = useState(Math.max(0, pages.findIndex((p) => p.id === currentId)));
  const page = pages[Math.min(index, pages.length - 1)]!;
  const [rect, setRect] = useState<Rect>(() => initialRect(page));
  const [applyTo, setApplyTo] = useState<'page' | 'selected' | 'all' | 'range'>('page');
  const [range, setRange] = useState('');
  const [size, setSize] = useState<PageSizeKey | 'keep'>(page.resize ? matchPreset(page) : 'keep');
  const [error, setError] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const selected = usePagesUi((s) => s.selection.selected);

  const geom = { width: page.width, height: page.height, rotation: page.rotation };
  const disp = rotatedSize(geom);
  const previewW = Math.min(420, Math.max(220, (typeof window === 'undefined' ? 420 : window.innerWidth) - 56));
  const k = previewW / disp.width;
  const previewH = disp.height * k;

  const goTo = (i: number) => {
    const n = Math.min(pages.length - 1, Math.max(0, i));
    setIndex(n);
    setRect(initialRect(pages[n]!));
    setSize(pages[n]!.resize ? matchPreset(pages[n]!) : 'keep');
  };

  const toPoints = (e: ReactPointerEvent): { x: number; y: number } => {
    const r = overlayRef.current!.getBoundingClientRect();
    return { x: Math.min(disp.width, Math.max(0, (e.clientX - r.left) / k)), y: Math.min(disp.height, Math.max(0, (e.clientY - r.top) / k)) };
  };

  // One handler for the whole surface: the target decides between resizing, moving and drawing.
  const onDown = (e: ReactPointerEvent) => {
    const el = e.target as HTMLElement;
    const handle = el.closest<HTMLElement>('[data-handle]')?.dataset['handle'] as Handle | undefined;
    const mode: DragState['mode'] = handle ?? (el.closest('[data-crop-box]') ? 'move' : 'new');
    overlayRef.current?.setPointerCapture(e.pointerId);
    const p = toPoints(e);
    drag.current = { mode, sx: p.x, sy: p.y, r0: rect };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toPoints(e);
    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    const { r0 } = d;
    if (d.mode === 'new') {
      setRect({ x: Math.min(d.sx, p.x), y: Math.min(d.sy, p.y), w: Math.abs(p.x - d.sx), h: Math.abs(p.y - d.sy) });
    } else if (d.mode === 'move') {
      setRect({
        ...r0,
        x: Math.min(disp.width - r0.w, Math.max(0, r0.x + dx)),
        y: Math.min(disp.height - r0.h, Math.max(0, r0.y + dy)),
      });
    } else {
      let l = r0.x;
      let t = r0.y;
      let r = r0.x + r0.w;
      let b = r0.y + r0.h;
      if (d.mode.includes('w')) l = Math.min(r - MIN_CROP, Math.max(0, l + dx));
      if (d.mode.includes('e')) r = Math.max(l + MIN_CROP, Math.min(disp.width, r + dx));
      if (d.mode.includes('n')) t = Math.min(b - MIN_CROP, Math.max(0, t + dy));
      if (d.mode.includes('s')) b = Math.max(t + MIN_CROP, Math.min(disp.height, b + dy));
      setRect({ x: l, y: t, w: r - l, h: b - t });
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.mode === 'new') {
      // A click without dragging keeps the previous rectangle.
      setRect((r) => (r.w < MIN_CROP || r.h < MIN_CROP ? d.r0 : r));
    }
  };

  const margins = {
    top: rect.y,
    left: rect.x,
    right: disp.width - rect.x - rect.w,
    bottom: disp.height - rect.y - rect.h,
  };
  const setMargin = (side: keyof typeof margins, raw: string) => {
    const v = Math.max(0, Number.parseFloat(raw) || 0);
    const m = { ...margins, [side]: v };
    const r: Rect = { x: m.left, y: m.top, w: disp.width - m.left - m.right, h: disp.height - m.top - m.bottom };
    if (r.w >= MIN_CROP && r.h >= MIN_CROP) setRect(r);
  };

  const targetPages = useMemo((): PageRef[] | string => {
    if (applyTo === 'page') return [page];
    if (applyTo === 'all') return pages;
    if (applyTo === 'selected') {
      const set = new Set(selected);
      const list = pages.filter((p) => set.has(p.id));
      return list.length > 0 ? list : 'No pages are selected in the sidebar or organizer.';
    }
    const r = parsePageRange(range, pages.length);
    return r.ok ? r.pages.map((i) => pages[i]!) : r.error;
  }, [applyTo, range, page, pages, selected]);

  const apply = () => {
    if (typeof targetPages === 'string') return setError(targetPages);
    setError(null);
    const full = rect.x < 0.5 && rect.y < 0.5 && Math.abs(rect.w - disp.width) < 0.5 && Math.abs(rect.h - disp.height) < 0.5;
    const model = displayRectToModel(rect, geom);
    useEditorStore.getState().commit('Crop / resize pages', (doc) => {
      let next = doc;
      for (const p of targetPages) {
        // The crop is expressed in the edited page's own geometry; other pages get the same
        // rectangle clamped to their size.
        const c = full ? null : clampCrop({ x: round(model.x), y: round(model.y), w: round(model.w), h: round(model.h) }, p.width, p.height);
        next = setCrop(next, [p.id], c);
        const current = next.pages.find((x) => x.id === p.id)!;
        next = setResize(next, [p.id], size === 'keep' ? null : resizeTarget(current, size));
      }
      return next;
    });
    close();
  };

  const reset = () => {
    if (typeof targetPages === 'string') return setError(targetPages);
    const ids = targetPages.map((p) => p.id);
    useEditorStore.getState().commit('Reset crop / size', (doc) => setResize(setCrop(doc, ids, null), ids, null));
    close();
  };

  const px = { left: rect.x * k, top: rect.y * k, width: rect.w * k, height: rect.h * k };
  const num = `${fieldCls} w-20 text-sm`;
  return (
    <Modal
      title="Crop and resize pages"
      size="md"
      onClose={close}
      testId="crop-dialog"
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={reset}>
            Remove crop and size
          </button>
          <button type="button" className={secondaryBtn} onClick={close}>
            Cancel
          </button>
          <button type="button" className={primaryBtn} onClick={apply}>
            Apply
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-center gap-2 text-sm">
          <button type="button" aria-label="Previous page" disabled={index === 0} onClick={() => goTo(index - 1)} className="inline-flex size-9 items-center justify-center rounded hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700">
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <span>
            Page {index + 1} of {pages.length}
          </span>
          <button type="button" aria-label="Next page" disabled={index >= pages.length - 1} onClick={() => goTo(index + 1)} className="inline-flex size-9 items-center justify-center rounded hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700">
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="flex justify-center">
          <div className="relative" style={{ width: previewW, height: previewH }}>
            <PageCanvas page={page} width={previewW} />
            <div
              ref={overlayRef}
              data-testid="crop-surface"
              className="absolute inset-0 touch-none overflow-hidden"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              {/* Dim everything outside the crop with a huge outline. */}
              <div
                className="absolute cursor-move border border-blue-500 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"
                style={px}
                data-crop-box
              >
                {HANDLES.map((h) => (
                  <span
                    key={h.id}
                    data-handle={h.id}
                    className={`absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-white bg-blue-600 before:absolute before:-inset-2.5 before:content-[''] ${h.cls}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
        <p className="text-center text-xs text-slate-500 dark:text-slate-400">
          Drag on the page to draw a new area, or move and resize the box. Values are in points (72 per inch).
        </p>

        <div className="flex flex-wrap items-end justify-center gap-3 text-sm">
          {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
            <label key={side} className="flex flex-col gap-1">
              <span className="capitalize">{side}</span>
              <input type="number" min={0} step={1} className={num} value={round(margins[side])} onChange={(e) => setMargin(side, e.target.value)} />
            </label>
          ))}
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Resize page content to
          <select className={fieldCls} value={size} onChange={(e) => setSize(e.target.value as PageSizeKey | 'keep')}>
            <option value="keep">Keep the page size</option>
            {(Object.keys(PAGE_SIZES) as PageSizeKey[]).map((key) => (
              <option key={key} value={key}>
                {PAGE_SIZES[key].label}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
            Applied when saving. The content is scaled to fit and centred; links and form fields on resized pages are flattened or removed.
          </span>
        </label>

        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <legend className="mb-1 font-medium">Apply to</legend>
          {(
            [
              ['page', 'This page'],
              ['selected', 'Selected pages'],
              ['all', 'All pages'],
              ['range', 'Range'],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="radio" name="crop-scope" checked={applyTo === v} onChange={() => setApplyTo(v)} />
              {label}
            </label>
          ))}
          {applyTo === 'range' && (
            <input className={`${fieldCls} w-32 text-sm`} aria-label="Page range" placeholder="e.g. 2-5" value={range} onChange={(e) => setRange(e.target.value)} />
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function matchPreset(p: PageRef): PageSizeKey | 'keep' {
  const r = p.resize;
  if (!r) return 'keep';
  for (const key of Object.keys(PAGE_SIZES) as PageSizeKey[]) {
    const s = PAGE_SIZES[key];
    if ((Math.abs(r.width - s.width) < 1 && Math.abs(r.height - s.height) < 1) || (Math.abs(r.width - s.height) < 1 && Math.abs(r.height - s.width) < 1)) return key;
  }
  return 'keep';
}
