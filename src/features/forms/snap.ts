/**
 * Snapping of text objects to detected field targets. Pure math, model coordinates (points).
 */
import { approxTextWidth, clamp, fitFontSizeToHeight, MIN_FONT_SIZE } from './metrics';
import type { FieldTarget, Rect } from './types';

export type TextMeasurer = (text: string, fontSize: number) => number;

export interface SnapOptions {
  /** Screen px per point; converts the pixel threshold to points. */
  zoom: number;
  /** Snap distance in screen px (default 14). */
  thresholdPx?: number;
  /** Text to be placed (enables shrink-to-fit and comb positioning). */
  text?: string;
  /** Shrink the font until `text` fits the target width (default false). */
  shrinkToFit?: boolean;
  /** Width measurer; defaults to an average-glyph approximation. */
  measure?: TextMeasurer;
  /** Font size the user would otherwise use; the result never exceeds the target's suggestion. */
  preferredFontSize?: number;
}

export interface SnapResult {
  target: FieldTarget;
  /** Distance (points) between the subject and the target; 0 when overlapping. */
  distance: number;
  fontSize: number;
  /** Model-space baseline y for the text. */
  baselineY: number;
  /** Left edge for left-aligned text (includes padding). For comb targets: the first cell's glyph x. */
  x: number;
  /** Horizontal padding applied inside the target. */
  padX: number;
  /** Width available for text (target width minus padding). */
  maxWidth: number;
  /** Suggested box for a text object: x/y top-left, width = maxWidth, height = 1.25 x font size. */
  rect: Rect;
  /** Checkboxes: place a centered mark instead of text. */
  center?: { x: number; y: number };
  /** Comb targets only. */
  comb?: { cells: number; cellWidth: number; maxChars: number };
  /** Extra advance per glyph so average glyphs land one per cell (comb targets). */
  letterSpacing?: number;
  /** True when `text` still overflows at the minimum font size. */
  overflow: boolean;
}

/** Distance from a rect (or point, w=h=0) to a target rect; 0 when they overlap. */
export function rectDistance(a: Rect, b: Rect): number {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  return Math.hypot(dx, dy);
}

const overlapArea = (a: Rect, b: Rect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/**
 * Pick the target a subject (a point or the rect of the text being placed/dragged) should snap to,
 * or null when nothing is within the threshold.
 */
export function findSnapTarget(
  subject: { x: number; y: number; w?: number; h?: number },
  targets: readonly FieldTarget[],
  opts: Pick<SnapOptions, 'zoom' | 'thresholdPx'>,
): { target: FieldTarget; distance: number } | null {
  const threshold = (opts.thresholdPx ?? 14) / Math.max(opts.zoom, 1e-6);
  const s: Rect = { x: subject.x, y: subject.y, w: subject.w ?? 0, h: subject.h ?? 0 };
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  let best: { target: FieldTarget; distance: number } | null = null;
  let bestScore = Infinity;
  for (const t of targets) {
    const distance = rectDistance(s, t.rect);
    if (distance > threshold) continue;
    // Closer first; among overlapping targets prefer the one whose center is nearest the subject.
    const tcx = t.rect.x + t.rect.w / 2;
    const tcy = t.rect.y + t.rect.h / 2;
    const centerDist = Math.hypot(cx - tcx, cy - tcy);
    const area = overlapArea(s, t.rect);
    const score = distance * 1000 + centerDist - Math.min(area, 1e4) * 0.001;
    if (score < bestScore) {
      bestScore = score;
      best = { target: t, distance };
    }
  }
  return best;
}

/** Compute the placement of text inside `target`. */
export function snapToTarget(target: FieldTarget, opts: SnapOptions, distance = 0): SnapResult {
  const measure = opts.measure ?? approxTextWidth;
  const r = target.rect;
  const text = opts.text ?? '';
  let fontSize = Math.min(
    target.suggestedFontSize,
    fitFontSizeToHeight(r.h, opts.preferredFontSize ?? target.suggestedFontSize),
  );
  fontSize = Math.max(MIN_FONT_SIZE, fontSize);

  const base = { target, distance, baselineY: target.baselineY } as const;
  const boxFor = (x: number, w: number, fs: number): Rect => ({ x, y: target.baselineY - fs * 0.95, w, h: fs * 1.25 });

  if (target.shape === 'checkbox') {
    const fs = clamp(r.h * 0.85, MIN_FONT_SIZE, 14);
    const center = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    return {
      ...base,
      fontSize: fs,
      x: r.x,
      padX: 0,
      maxWidth: r.w,
      rect: { x: r.x, y: r.y, w: r.w, h: r.h },
      center,
      overflow: false,
    };
  }

  if (target.shape === 'comb' && target.comb) {
    const cells = target.comb;
    const cellWidth = r.w / cells;
    fontSize = Math.min(fontSize, cellWidth * 0.85);
    fontSize = Math.max(MIN_FONT_SIZE, fontSize);
    const glyph = measure('0', fontSize);
    const first = text.charAt(0) ? measure(text.charAt(0), fontSize) : glyph;
    return {
      ...base,
      fontSize,
      x: r.x + (cellWidth - first) / 2,
      padX: 0,
      maxWidth: r.w,
      rect: boxFor(r.x, r.w, fontSize),
      comb: { cells, cellWidth, maxChars: cells },
      letterSpacing: cellWidth - glyph,
      overflow: text.length > cells,
    };
  }

  const padX = target.shape === 'underline' ? 1.5 : 3;
  const maxWidth = Math.max(0, r.w - padX * 2);
  let overflow = false;
  if (opts.shrinkToFit && text) {
    const w = measure(text, fontSize);
    if (w > maxWidth && w > 0) {
      fontSize = Math.max(MIN_FONT_SIZE, (fontSize * maxWidth) / w);
      overflow = measure(text, fontSize) > maxWidth + 0.01;
    }
  } else if (text) {
    overflow = measure(text, fontSize) > maxWidth;
  }
  return {
    ...base,
    fontSize,
    x: r.x + padX,
    padX,
    maxWidth,
    rect: boxFor(r.x + padX, maxWidth, fontSize),
    overflow,
  };
}

/** Find the target near `subject` and compute the snap in one go. */
export function snap(
  subject: { x: number; y: number; w?: number; h?: number },
  targets: readonly FieldTarget[],
  opts: SnapOptions,
): SnapResult | null {
  const hit = findSnapTarget(subject, targets, opts);
  return hit ? snapToTarget(hit.target, opts, hit.distance) : null;
}

/**
 * Left x of each character of `text` so that glyphs are centered in the comb cells.
 * Characters beyond the cell count are dropped.
 */
export function combGlyphPositions(
  text: string,
  target: Pick<FieldTarget, 'rect' | 'comb'>,
  fontSize: number,
  measure: TextMeasurer = approxTextWidth,
): { char: string; x: number }[] {
  const cells = target.comb ?? 1;
  const cellWidth = target.rect.w / cells;
  const out: { char: string; x: number }[] = [];
  const chars = Array.from(text).slice(0, cells);
  chars.forEach((ch, i) => {
    out.push({ char: ch, x: target.rect.x + i * cellWidth + (cellWidth - measure(ch, fontSize)) / 2 });
  });
  return out;
}
