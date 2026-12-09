/** Crop and resize helpers (pure). Crop rects are in model coordinates (unrotated, y-down). */
import { pdfToScreen, screenToPdf } from '../../core/geometry';
import type { PageGeometry } from '../../core/geometry';
import type { PageRef } from '../../model/types';
import { PAGE_SIZES } from './pageOps';
import type { PageSizeKey } from './pageOps';

export type CropRect = { x: number; y: number; w: number; h: number };

export const MIN_CROP = 12;

/** Visible model rect of a page: its crop, or the whole view box. */
export const visibleRect = (page: Pick<PageRef, 'width' | 'height' | 'crop'>): CropRect =>
  page.crop ?? { x: 0, y: 0, w: page.width, h: page.height };

/** Clamp a rect into the page and enforce a minimum size. */
export function clampCrop(r: CropRect, width: number, height: number): CropRect {
  const w = Math.min(width, Math.max(MIN_CROP, r.w));
  const h = Math.min(height, Math.max(MIN_CROP, r.h));
  const x = Math.min(width - w, Math.max(0, r.x));
  const y = Math.min(height - h, Math.max(0, r.y));
  return { x, y, w, h };
}

/**
 * Convert a rect drawn on the displayed (rotated) page, in display points, to model coordinates.
 */
export function displayRectToModel(
  r: { x: number; y: number; w: number; h: number },
  geometry: PageGeometry,
): CropRect {
  const a = screenToPdf({ x: r.x, y: r.y }, geometry, 1);
  const b = screenToPdf({ x: r.x + r.w, y: r.y + r.h }, geometry, 1);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** Inverse of {@link displayRectToModel}: model rect -> display rect (points). */
export function modelRectToDisplay(r: CropRect, geometry: PageGeometry): { x: number; y: number; w: number; h: number } {
  const a = pdfToScreen({ x: r.x, y: r.y }, geometry, 1);
  const b = pdfToScreen({ x: r.x + r.w, y: r.y + r.h }, geometry, 1);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/**
 * Target page size for "resize page": the preset in the same orientation as the page (a
 * landscape page resizes to landscape Letter/A4).
 */
export function resizeTarget(page: Pick<PageRef, 'width' | 'height' | 'crop'>, key: PageSizeKey): { width: number; height: number } {
  const v = visibleRect(page);
  const s = PAGE_SIZES[key];
  return v.w > v.h ? { width: s.height, height: s.width } : { width: s.width, height: s.height };
}
