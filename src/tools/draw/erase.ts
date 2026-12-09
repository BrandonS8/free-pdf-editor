import type { InkObject, InkPoint, Point } from '../../model/types';
import { toObjectSpace } from '../select/math';
import { withStrokes } from './ink';

/** Pure geometry for the eraser. */

const lerpPoint = (a: InkPoint, b: InkPoint, t: number): InkPoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  p: a.p + (b.p - a.p) * t,
});

/**
 * Cut the part of `stroke` that lies within distance `r` of `c`. Segments are intersected with
 * the circle exactly (not just their vertices), so sparse samples still get cleanly cut with
 * interpolated end points. Returns `[stroke]` (same reference) when nothing is touched, `[]` when
 * the whole stroke is erased, otherwise the surviving pieces (each with at least two points).
 */
export function splitStroke(stroke: readonly InkPoint[], c: Point, r: number): InkPoint[][] {
  const unchanged = stroke as InkPoint[];
  if (stroke.length === 0) return [];
  const inside = (p: InkPoint): boolean => Math.hypot(p.x - c.x, p.y - c.y) <= r;
  if (stroke.length === 1) return inside(stroke[0]!) ? [] : [unchanged];

  const pieces: InkPoint[][] = [];
  let cur: InkPoint[] | null = inside(stroke[0]!) ? null : [stroke[0]!];
  let touched = cur === null;

  for (let i = 0; i < stroke.length - 1; i++) {
    const a = stroke[i]!;
    const b = stroke[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const fx = a.x - c.x;
    const fy = a.y - c.y;
    const A = dx * dx + dy * dy;
    let t0 = 0;
    let t1 = 1;
    let hit = false;
    if (A < 1e-12) {
      hit = fx * fx + fy * fy <= r * r;
    } else {
      const B = 2 * (fx * dx + fy * dy);
      const C = fx * fx + fy * fy - r * r;
      const disc = B * B - 4 * A * C;
      if (disc > 0) {
        const sq = Math.sqrt(disc);
        const lo = (-B - sq) / (2 * A);
        const hi = (-B + sq) / (2 * A);
        if (hi >= 0 && lo <= 1) {
          t0 = Math.max(0, lo);
          t1 = Math.min(1, hi);
          hit = true;
        }
      }
    }
    if (!hit) {
      if (cur) cur.push(b);
      continue;
    }
    touched = true;
    if (cur) {
      if (t0 > 0) cur.push(lerpPoint(a, b, t0));
      if (cur.length >= 2) pieces.push(cur);
      cur = null;
    }
    if (t1 < 1) cur = [lerpPoint(a, b, t1), b];
  }
  if (cur && cur.length >= 2) pieces.push(cur);
  return touched ? pieces : [unchanged];
}

export interface EraseResult {
  /** Objects that replace the original (empty = the whole object was erased). */
  objects: InkObject[];
}

/**
 * Erase around page point `pt` (eraser radius `r`, in points) from an ink object.
 * Returns null when nothing was touched. A stroke that is cut in two keeps its first piece in
 * the original object; every further piece becomes a new InkObject (fresh id via `newId`) with
 * the same style, so separated parts can be selected and moved independently. Strokes that are
 * only trimmed at an end stay in place.
 */
export function eraseInkAt(o: InkObject, pt: Point, r: number, newId: () => string): EraseResult | null {
  const q = toObjectSpace(o, pt);
  const reach = r + o.width / 2;
  if (q.x < o.x - reach || q.x > o.x + o.w + reach || q.y < o.y - reach || q.y > o.y + o.h + reach) return null;

  const kept: InkPoint[][] = [];
  const extra: InkPoint[][] = [];
  let changed = false;
  for (const stroke of o.points) {
    const res = splitStroke(stroke, q, reach);
    if (res.length === 1 && res[0] === stroke) {
      kept.push(stroke);
      continue;
    }
    changed = true;
    if (res.length > 0) kept.push(res[0]!);
    for (let i = 1; i < res.length; i++) extra.push(res[i]!);
  }
  if (!changed) return null;

  const out: InkObject[] = [];
  if (kept.length > 0) out.push(withStrokes(o, kept));
  for (const piece of extra) out.push({ ...withStrokes(o, [piece]), id: newId() });
  return { objects: out };
}

/** Points along a→b at most `step` apart (excluding `a`, including `b`), capped for safety. */
export function sweepPoints(a: Point, b: Point, step: number, cap = 400): Point[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.min(cap, Math.max(1, Math.ceil(len / Math.max(step, 1e-6))));
  const out: Point[] = [];
  for (let i = 1; i <= n; i++) out.push({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
  return out;
}
