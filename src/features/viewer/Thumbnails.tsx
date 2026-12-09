import { memo, useEffect, useRef, useState } from 'react';
import { getCachedPdf } from '../../core/pdfjs';
import type { PageRef } from '../../model/types';
import { useEditorStore } from '../../model/store';
import { canvasOutputScale, displayRotation, displaySize } from './layout';
import { useViewerStore } from './viewerStore';

const THUMB_WIDTH = 132;

interface ThumbProps {
  page: PageRef;
  index: number;
  current: boolean;
  viewRotation: number;
  root: HTMLElement | null;
  onSelect: (index: number) => void;
}

const Thumb = memo(function Thumb({ page, index, current, viewRotation, root, onSelect }: ThumbProps) {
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
      onClick={() => onSelect(index)}
      aria-label={`Go to page ${index + 1}`}
      aria-current={current ? 'page' : undefined}
      className={`flex flex-col items-center gap-1 rounded-md p-1.5 focus-visible:outline-2 focus-visible:outline-blue-500 ${
        current
          ? 'bg-blue-100 ring-2 ring-blue-500 dark:bg-blue-950'
          : 'hover:bg-slate-200 dark:hover:bg-slate-700'
      }`}
    >
      <span
        className="block bg-white shadow"
        style={{ width: THUMB_WIDTH, height: cssH }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      </span>
      <span className="text-xs text-slate-600 dark:text-slate-300">{index + 1}</span>
    </button>
  );
});

export function Thumbnails({ onSelect }: { onSelect: (index: number) => void }) {
  const pages = useEditorStore((s) => s.doc.pages);
  const currentId = useEditorStore((s) => s.ui.currentPageId);
  const viewRotation = useViewerStore((s) => s.viewRotation);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const currentRef = useRef<string | null>(null);

  // Keep the current thumbnail in view in the sidebar.
  useEffect(() => {
    if (!root || !currentId || currentRef.current === currentId) return;
    currentRef.current = currentId;
    const el = root.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [root, currentId]);

  return (
    <div
      ref={setRoot}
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
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
