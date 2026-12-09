import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { getCachedPdf } from '../../core/pdfjs';
import type { PageRef } from '../../model/types';
import { useEditorStore } from '../../model/store';
import { canvasOutputScale, displayRotation, displaySize } from './layout';
import { useViewerStore } from './viewerStore';
import { movePageIds } from '../pages/actions';
import { BlankPageObjects } from '../pages/PageCanvas';
import { usePagesUi } from '../pages/pagesUi';
import { SortOverlay, usePointerSort } from '../pages/usePointerSort';
import { usePageLabel } from '../pages/usePageLabels';

const THUMB_WIDTH = 132;

interface ThumbProps {
  page: PageRef;
  index: number;
  current: boolean;
  viewRotation: number;
  root: HTMLElement | null;
  selected: boolean;
  dragging: boolean;
  bind: ReturnType<typeof usePointerSort>['bind'];
  onSelect: (index: number, mods: { shift: boolean; ctrl: boolean }) => void;
  onMenu: (id: string, x: number, y: number) => void;
}

const Thumb = memo(function Thumb({ page, index, current, viewRotation, root, selected, dragging, bind, onSelect, onMenu }: ThumbProps) {
  const label = usePageLabel(page.source, page.sourceIndex);
  const touchRef = useRef(false);
  const wrapRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const size = displaySize(page, viewRotation);
  const scale = THUMB_WIDTH / size.width;
  const cssH = size.height * scale;
  const rotation = displayRotation(page, viewRotation);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => setVisible(e.isIntersecting)),
      { root, rootMargin: '200px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const pdf = page.source ? getCachedPdf(page.source) : undefined;
    if (!canvas) return;
    if (!visible || !pdf) {
      canvas.width = 0;
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    (async () => {
      try {
        const pdfPage = await pdf.getPage(page.sourceIndex + 1);
        if (cancelled) return;
        const out = canvasOutputScale(THUMB_WIDTH, cssH, Math.min(2, window.devicePixelRatio || 1));
        const viewport = pdfPage.getViewport({ scale: scale * out, rotation });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        task = pdfPage.render({ canvas, viewport });
        await task.promise;
      } catch {
        // Cancelled or failed: the placeholder stays.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, page.source, page.sourceIndex, scale, cssH, rotation]);

  return (
    <button
      ref={wrapRef}
      type="button"
      {...bind(page.id)}
      onPointerDown={(e) => {
        touchRef.current = e.pointerType === 'touch';
        bind(page.id).onPointerDown(e);
      }}
      onClick={(e) => onSelect(index, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(page.id, e.clientX, e.clientY);
      }}
      aria-label={`Go to page ${index + 1}`}
      aria-current={current ? 'page' : undefined}
      aria-selected={selected || undefined}
      className={`flex select-none flex-col items-center gap-1 rounded-md p-1.5 [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-blue-500 ${
        current
          ? 'bg-blue-100 ring-2 ring-blue-500 dark:bg-blue-950'
          : selected
            ? 'bg-blue-50 ring-2 ring-blue-300 dark:bg-slate-700 dark:ring-blue-400'
            : 'hover:bg-slate-200 dark:hover:bg-slate-700'
      } ${dragging ? 'opacity-40' : ''}`}
    >
      <span
        className="relative block overflow-hidden bg-white shadow"
        style={{ width: THUMB_WIDTH, height: cssH }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
        <BlankPageObjects page={page} width={size.width * scale} />
      </span>
      <span className="text-xs text-slate-600 dark:text-slate-300">
        {index + 1}
        {label ? ` (${label})` : ''}
      </span>
    </button>
  );
});

export function Thumbnails({ onSelect }: { onSelect: (index: number) => void }) {
  const selection = usePagesUi((s) => s.selection.selected);
  const scrollRef = useRef<HTMLElement | null>(null);
  const pages = useEditorStore((s) => s.doc.pages);
  const currentId = useEditorStore((s) => s.ui.currentPageId);
  const viewRotation = useViewerStore((s) => s.viewRotation);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const currentRef = useRef<string | null>(null);
  const setScroller = useCallback((el: HTMLElement | null) => {
    scrollRef.current = el;
    setRoot(el);
  }, []);

  const { bind, drag } = usePointerSort({
    scrollRef,
    axis: 'y',
    // Dragging a selected thumbnail moves the whole selection.
    getMoveIds: (id) => {
      const sel = usePagesUi.getState().selection.selected;
      return sel.includes(id) ? useEditorStore.getState().doc.pages.map((p) => p.id).filter((x) => sel.includes(x)) : [id];
    },
    onMove: (ids, to) => movePageIds(ids, to),
    // Touch: long-press opens the page menu (reordering on touch lives in the organizer).
    touchDrag: false,
    onLongPress: (id, at) => usePagesUi.getState().openMenu({ pageId: id, x: at.x, y: at.y, from: 'sidebar' }),
  });

  const handleSelect = useCallback(
    (index: number, mods: { shift: boolean; ctrl: boolean }) => {
      const ui = usePagesUi.getState();
      const order = useEditorStore.getState().doc.pages.map((p) => p.id);
      const id = order[index];
      if (!id) return;
      if (mods.shift || mods.ctrl) {
        // Selecting several pages (for the page menu / drag) does not scroll the viewer.
        ui.click(order, id, mods);
        return;
      }
      ui.setSelection([]);
      onSelect(index);
    },
    [onSelect],
  );
  const handleMenu = useCallback((id: string, x: number, y: number) => {
    usePagesUi.getState().openMenu({ pageId: id, x, y, from: 'sidebar' });
  }, []);

  // Keep the current thumbnail in view in the sidebar.
  useEffect(() => {
    if (!root || !currentId || currentRef.current === currentId) return;
    currentRef.current = currentId;
    const el = root.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [root, currentId]);

  return (
    <div
      ref={setScroller}
      className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto p-2"
      data-testid="thumbnails"
    >
      {pages.map((p, i) => (
        <Thumb
          key={p.id}
          page={p}
          index={i}
          current={p.id === currentId}
          viewRotation={viewRotation}
          root={root}
          selected={selection.includes(p.id)}
          dragging={!!drag && drag.ids.includes(p.id)}
          bind={bind}
          onSelect={handleSelect}
          onMenu={handleMenu}
        />
      ))}
      <SortOverlay drag={drag} />
    </div>
  );
}
