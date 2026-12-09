import { normalizeRotation, pdfToScreen, rotatedSize } from '../../core/geometry';
import type { PageGeometry, Rotation } from '../../core/geometry';
import type { PageRef } from '../../model/types';

/** Gap between pages and padding around them, in PDF points (scales with zoom). */
export const PAGE_GAP_PTS = 12;

/** Rotation actually displayed: the page's own rotation plus the view-only rotation. */
export function displayRotation(page: PageRef, viewRotation: number): Rotation {
  return normalizeRotation(page.rotation + viewRotation);
}

export function displayGeometry(page: PageRef, viewRotation: number): PageGeometry {
  return { width: page.width, height: page.height, rotation: displayRotation(page, viewRotation) };
}

/** Displayed size of a page in points (after rotation). */
export function displaySize(page: PageRef, viewRotation: number) {
  return rotatedSize(displayGeometry(page, viewRotation));
}

/**
 * Displayed size of the VISIBLE part of a page (its crop, if any) in points. Layout (slots, fit
 * zoom) uses this; pointer mapping uses {@link displaySize} because the full page is still laid
 * out inside the clipped frame (see PageView).
 */
export function visibleSize(page: PageRef, viewRotation: number) {
  const g = displayGeometry(page, viewRotation);
  const c = page.crop;
  return c ? rotatedSize({ width: c.w, height: c.h, rotation: g.rotation }) : rotatedSize(g);
}

/** Top-left of the visible region inside the full displayed page, in display points. */
export function visibleOffset(page: PageRef, viewRotation: number): { x: number; y: number } {
  const c = page.crop;
  if (!c) return { x: 0, y: 0 };
  const g = displayGeometry(page, viewRotation);
  const a = pdfToScreen({ x: c.x, y: c.y }, g, 1);
  const b = pdfToScreen({ x: c.x + c.w, y: c.y + c.h }, g, 1);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
}

export interface PageSlot {
  top: number;
  height: number;
}

/** Vertical layout (CSS px) of every page for the given zoom. */
export function pageSlots(pages: PageRef[], zoom: number, viewRotation: number): PageSlot[] {
  const gap = PAGE_GAP_PTS * zoom;
  let top = gap;
  return pages.map((p) => {
    const height = visibleSize(p, viewRotation).height * zoom;
    const slot = { top, height };
    top += height + gap;
    return slot;
  });
}

/** Index of the page occupying most of the viewport (ties/none: nearest to its centre). */
export function currentPageIndex(
  slots: PageSlot[],
  scrollTop: number,
  viewportHeight: number,
): number {
  if (slots.length === 0) return -1;
  const bottom = scrollTop + viewportHeight;
  const mid = scrollTop + viewportHeight / 2;
  let best = 0;
  let bestVisible = -1;
  let bestDist = Infinity;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    const visible = Math.min(bottom, s.top + s.height) - Math.max(scrollTop, s.top);
    const dist = Math.abs(s.top + s.height / 2 - mid);
    if (visible > bestVisible + 0.5 || (Math.abs(visible - bestVisible) <= 0.5 && dist < bestDist)) {
      best = i;
      bestVisible = visible;
      bestDist = dist;
    }
    if (s.top > bottom) break;
  }
  return best;
}

/**
 * Canvas backing-store scale: devicePixelRatio, reduced so the canvas stays within
 * `maxPixels` (iOS Safari refuses canvases much above ~16M pixels).
 */
export function canvasOutputScale(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  maxPixels = 16_777_216,
): number {
  const base = Math.max(1, dpr);
  const area = cssWidth * cssHeight;
  if (area <= 0) return base;
  const limit = Math.sqrt(maxPixels / area);
  return Math.min(base, limit);
}

/**
 * SVG matrix mapping model space (unrotated points, y-down) into the rotated page in points.
 * The overlay `<g>` uses it so objects can be authored in model coordinates.
 */
export function modelToDisplayMatrix(
  geometry: PageGeometry,
): [number, number, number, number, number, number] {
  const o = pdfToScreen({ x: 0, y: 0 }, geometry, 1);
  const ex = pdfToScreen({ x: 1, y: 0 }, geometry, 1);
  const ey = pdfToScreen({ x: 0, y: 1 }, geometry, 1);
  const r = (n: number) => (Object.is(n, -0) ? 0 : n);
  return [r(ex.x - o.x), r(ex.y - o.y), r(ey.x - o.x), r(ey.y - o.y), r(o.x), r(o.y)];
}
