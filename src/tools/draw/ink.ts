import type { InkObject, InkPoint, Point } from '../../model/types';

/**
 * Pure helpers for ink capture. Convention (shared with the renderer, hit-testing and export):
 * stroke points are stored in absolute page coordinates (points, y-down); the object's box
 * (x, y, w, h) is their bounding box grown by half the stroke width, and rotation starts at 0.
 */

export interface InkBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bounding box of every stroke point, grown by `width / 2` on each side. */
export function inkBounds(strokes: readonly (readonly InkPoint[])[], width: number): InkBounds {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of strokes) {
    for (const p of s) {
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  const pad = Math.max(width, 0) / 2;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}

export interface InkStyle {
  color: string;
  width: number;
  opacity: number;
  mode: 'pen' | 'highlighter';
}

export function buildInkObject(args: {
  id: string;
  pageId: string;
  strokes: InkPoint[][];
  style: InkStyle;
  createdAt: number;
}): InkObject {
  const { id, pageId, strokes, style, createdAt } = args;
  const b = inkBounds(strokes, style.width);
  return {
    id,
    pageId,
    type: 'ink',
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
    rotation: 0,
    opacity: style.opacity,
    createdAt,
    points: strokes,
    color: style.color,
    width: style.width,
    mode: style.mode,
  };
}

/** Replace the strokes of an ink object and recompute its box (rotation is kept at 0). */
export function withStrokes(o: InkObject, strokes: InkPoint[][]): InkObject {
  const b = inkBounds(strokes, o.width);
  return { ...o, points: strokes, x: b.x, y: b.y, w: b.w, h: b.h };
}

/** Should a stroke starting at `now` be merged into an object whose last stroke ended at `lastEnd`? */
export function shouldMerge(lastEnd: number | null, now: number, windowMs: number): boolean {
  if (lastEnd === null || !Number.isFinite(lastEnd)) return false;
  const dt = now - lastEnd;
  return dt >= 0 && dt <= windowMs;
}

/** Can `o` still take another stroke of this style? (Unmoved, unrotated, same page and style.) */
export function canMergeInto(o: InkObject | undefined, pageId: string, style: InkStyle): o is InkObject {
  return (
    !!o &&
    o.type === 'ink' &&
    !o.locked &&
    o.pageId === pageId &&
    o.rotation === 0 &&
    o.mode === style.mode &&
    o.color === style.color &&
    o.width === style.width &&
    o.opacity === style.opacity
  );
}

/**
 * Exponential smoothing of raw samples. `strength` 0 keeps the input; 1 is very smooth. The first
 * and last points stay exact so the stroke begins and ends where the pointer did.
 */
export function smoothPoints(points: readonly InkPoint[], strength: number): InkPoint[] {
  const s = Math.min(1, Math.max(0, strength));
  if (points.length < 3 || s === 0) return points.map((p) => ({ ...p }));
  const alpha = 1 - 0.8 * s;
  const out: InkPoint[] = [{ ...points[0]! }];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[i - 1]!;
    const p = points[i]!;
    out.push({ x: prev.x + (p.x - prev.x) * alpha, y: prev.y + (p.y - prev.y) * alpha, p: p.p });
  }
  out.push({ ...points[points.length - 1]! });
  return out;
}

/** Append a sample unless it is closer than `minDist` to the previous point. Returns true if added. */
export function appendSample(list: InkPoint[], pt: InkPoint, minDist: number): boolean {
  const last = list[list.length - 1];
  if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < minDist) return false;
  list.push(pt);
  return true;
}

/** Pressure to store for a pointer: real pressure for pens, constant 0.5 otherwise (simulated by the renderer). */
export function pressureFor(pointerType: 'mouse' | 'pen' | 'touch', pressure: number): number {
  if (pointerType !== 'pen') return 0.5;
  return pressure > 0 && pressure <= 1 ? pressure : 0.5;
}

/** Two-point stroke for the highlighter's straight-line mode. */
export function straightStroke(start: Point, end: Point): InkPoint[] {
  return [
    { x: start.x, y: start.y, p: 0.5 },
    { x: end.x, y: end.y, p: 0.5 },
  ];
}
