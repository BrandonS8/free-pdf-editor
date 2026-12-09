import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEditorStore } from '../../model/store';
import type { PageRef } from '../../model/types';
import { safeUrl } from '../../core/url';
import { resolveDestination } from '../viewer/Outline';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';

/** A link annotation of the opened PDF, in display points (page rotated + view rotation applied). */
interface LinkBox {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  url: string | null;
  dest: string | unknown[] | null;
}

interface RawLink {
  id?: string;
  subtype?: string;
  rect?: ArrayLike<number>;
  url?: string;
  unsafeUrl?: string;
  dest?: string | unknown[] | null;
}

type Matrix = [number, number, number, number, number, number];

/** Scroll the viewer to page `index` (0-based, current order). */
export function scrollToPageIndex(index: number): void {
  document.querySelector(`[data-page-index="${index}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/**
 * Minimal clickable layer for the links already in the PDF (the canvas shows them but cannot be
 * clicked). Internal destinations scroll; external ones ask "Open external link?" first. Only
 * active with the select or hand tool so it never gets in the way of other tools.
 */
export function PageLinksLayer({
  page,
  pdf,
  active,
  zoom,
  matrix,
}: {
  page: PageRef;
  pdf: PDFDocumentProxy | undefined;
  active: boolean;
  zoom: number;
  matrix: Matrix;
}) {
  const tool = useEditorStore((s) => s.ui.tool);
  const [raw, setRaw] = useState<{ index: number; links: { key: string; rect: [number, number, number, number]; url: string | null; dest: string | unknown[] | null }[] } | null>(null);

  useEffect(() => {
    if (!active || !pdf || page.source === null) return;
    let cancelled = false;
    void (async () => {
      try {
        const p = await pdf.getPage(page.sourceIndex + 1);
        const annots = (await p.getAnnotations()) as unknown as RawLink[];
        const vp = p.getViewport({ scale: 1, rotation: 0 });
        const links = annots
          .filter((a) => a.subtype === 'Link' && a.rect && a.rect.length >= 4 && (a.url || a.unsafeUrl || a.dest))
          .map((a, i) => {
            const p0 = vp.convertToViewportPoint(a.rect![0]!, a.rect![1]!) as [number, number];
            const p1 = vp.convertToViewportPoint(a.rect![2]!, a.rect![3]!) as [number, number];
            const rect: [number, number, number, number] = [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])];
            const url = a.url || a.unsafeUrl ? safeUrl(a.url ?? a.unsafeUrl) : null;
            return { key: `${a.id ?? i}`, rect, url, dest: url ? null : (a.dest ?? null) };
          })
          .filter((l) => l.url || l.dest);
        if (!cancelled) setRaw({ index: page.sourceIndex, links });
      } catch {
        if (!cancelled) setRaw({ index: page.sourceIndex, links: [] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, pdf, page.sourceIndex, page.source]);

  if (!raw || raw.index !== page.sourceIndex || (tool !== 'select' && tool !== 'hand')) return null;

  const [a, b, c, d, e, f] = matrix;
  const boxes: LinkBox[] = raw.links.map((l) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [x, y] of [
      [l.rect[0], l.rect[1]],
      [l.rect[2], l.rect[1]],
      [l.rect[2], l.rect[3]],
      [l.rect[0], l.rect[3]],
    ] as const) {
      xs.push(a * x + c * y + e);
      ys.push(b * x + d * y + f);
    }
    const left = Math.min(...xs) * zoom;
    const top = Math.min(...ys) * zoom;
    return { key: l.key, left, top, width: (Math.max(...xs) - Math.min(...xs)) * zoom, height: (Math.max(...ys) - Math.min(...ys)) * zoom, url: l.url, dest: l.dest };
  });

  const go = async (box: LinkBox): Promise<void> => {
    if (box.url) {
      useAnnotateUi.getState().askExternal(box.url);
      return;
    }
    if (!pdf || box.dest == null) return;
    const srcIndex = await resolveDestination(pdf, box.dest);
    if (srcIndex == null) return;
    const idx = useEditorStore.getState().doc.pages.findIndex((p) => p.source === page.source && p.sourceIndex === srcIndex);
    if (idx >= 0) scrollToPageIndex(idx);
  };

  return (
    <div data-links-layer className="pointer-events-none absolute inset-0" style={{ zIndex: 'var(--z-page-links)' }}>
      {boxes.map((box) => (
        <button
          key={box.key}
          type="button"
          data-no-tool
          aria-label={box.url ? `${t.link.external}: ${box.url}` : t.link.label}
          title={box.url ?? t.link.label}
          onClick={() => void go(box)}
          className="pointer-events-auto absolute cursor-pointer border-0 bg-transparent p-0 hover:bg-blue-500/10 focus-visible:outline-2 focus-visible:outline-blue-500"
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        />
      ))}
    </div>
  );
}
