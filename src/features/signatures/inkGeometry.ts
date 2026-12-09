import type { InkPoint } from '../../model/types';

export interface InkBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function inkBounds(strokes: readonly (readonly InkPoint[])[]): InkBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const p of s) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/**
 * Pad-pixel scale of a stored signature: the drawing pen is ~5 px wide on screen, and ink
 * signatures render with a 2.5 pt pen, so one pad pixel becomes half a point.
 */
export const PAD_TO_NATURAL = 0.5;

/**
 * Translate/scale pad strokes so their bounds start at (0,0), at "natural" size (points at 1:1).
 * Pen width is padded in so strokes at the edge are not clipped. Returns null for empty input.
 */
export function normalizeInk(
  strokes: readonly (readonly InkPoint[])[],
  scale = PAD_TO_NATURAL,
  margin = 1.5,
): { ink: InkPoint[][]; width: number; height: number } | null {
  const b = inkBounds(strokes);
  if (!b) return null;
  const ink = strokes
    .filter((s) => s.length > 0)
    .map((s) => s.map((p) => ({ x: (p.x - b.minX) * scale + margin, y: (p.y - b.minY) * scale + margin, p: p.p })));
  return { ink, width: (b.maxX - b.minX) * scale + margin * 2, height: (b.maxY - b.minY) * scale + margin * 2 };
}
