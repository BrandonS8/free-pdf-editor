import { memo, useEffect, useRef, useState } from 'react';
import { getCachedPdf } from '../../core/pdfjs';
import { rotatedSize } from '../../core/geometry';
import { useEditorStore } from '../../model/store';
import type { ImageObject, PageRef } from '../../model/types';
import { canvasOutputScale } from '../viewer/layout';

/** Page size as displayed (own rotation only) at a given CSS width. */
export function thumbSize(page: PageRef, width: number): { width: number; height: number } {
  const d = rotatedSize({ width: page.width, height: page.height, rotation: page.rotation });
  return { width, height: (width * d.height) / d.width };
}

/**
 * Pictures on blank pages (image-to-page, inserted images) are objects, not page content, so
 * thumbnails draw them themselves. Positioned in unrotated space and rotated with the page.
 */
export const BlankPageObjects = memo(function BlankPageObjects({ page, width }: { page: PageRef; width: number }) {
  const objects = useEditorStore((s) => (page.source ? undefined : s.doc.objects));
  if (!objects) return null;
  const images = Object.values(objects).filter((o): o is ImageObject => o.type === 'image' && o.pageId === page.id);
  if (images.length === 0) return null;
  const rotated = page.rotation === 90 || page.rotation === 270;
  const unrotatedW = rotated ? thumbSize(page, width).height : width;
  const k = unrotatedW / page.width;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-1/2"
      style={{
        width: page.width * k,
        height: page.height * k,
        transform: `translate(-50%, -50%) rotate(${page.rotation}deg)`,
      }}
    >
      {images.map((o) => (
        <img
          key={o.id}
          src={o.dataUrl}
          alt=""
          draggable={false}
          className="absolute select-none"
          style={{ left: o.x * k, top: o.y * k, width: o.w * k, height: o.h * k, opacity: o.opacity }}
        />
      ))}
    </div>
  );
});

interface PageCanvasProps {
  page: PageRef;
  /** CSS width of the thumbnail. */
  width: number;
  /** Scroll root for lazy rendering (IntersectionObserver); omit to render immediately. */
  root?: HTMLElement | null;
  className?: string;
}

/** A page rendered with pdf.js at thumbnail size (white for blank pages). */
export const PageCanvas = memo(function PageCanvas({ page, width, root, className = '' }: PageCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(root === undefined);
  const size = thumbSize(page, width);

  useEffect(() => {
    if (root === undefined) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => setVisible(e.isIntersecting)), {
      root,
      rootMargin: '300px 0px',
    });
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
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const out = canvasOutputScale(size.width, size.height, dpr);
        const unscaled = pdfPage.getViewport({ scale: 1, rotation: page.rotation });
        const viewport = pdfPage.getViewport({ scale: (size.width / unscaled.width) * out, rotation: page.rotation });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        task = pdfPage.render({ canvas, viewport });
        await task.promise;
      } catch {
        // Cancelled or failed: the white placeholder stays.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, page.source, page.sourceIndex, page.rotation, size.width, size.height]);

  return (
    <div
      ref={wrapRef}
      className={`relative overflow-hidden bg-white shadow ${className}`}
      style={{ width: size.width, height: size.height }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      <BlankPageObjects page={page} width={size.width} />
    </div>
  );
});
