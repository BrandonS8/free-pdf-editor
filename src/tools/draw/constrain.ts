import type { Point } from '../../model/types';

/** Shift/alt constraint math for drag-to-create shapes. All pure. */

export interface DragRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const sign = (v: number): number => (v < 0 ? -1 : 1);

/** `b` moved so the rectangle a-b is a square (the longer side wins, direction is kept). */
export function squareEnd(a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: a.x + sign(dx) * s, y: a.y + sign(dy) * s };
}

/** `b` rotated about `a` to the nearest multiple of `stepDeg` (length preserved). */
export function snapAngle(a: Point, b: Point, stepDeg = 45): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: b.x, y: b.y };
  const step = (stepDeg * Math.PI) / 180;
  const ang = Math.round(Math.atan2(dy, dx) / step) * step;
  // Round away floating-point dust so axis-aligned results are exact.
  const clean = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : v);
  return { x: a.x + clean(Math.cos(ang)) * len, y: a.y + clean(Math.sin(ang)) * len };
}

/**
 * Rectangle for a drag from `a` to `b`. `square` (shift) forces equal sides; `center` (alt)
 * treats `a` as the centre instead of a corner.
 */
export function dragRect(a: Point, b: Point, opts: { square?: boolean; center?: boolean } = {}): DragRect {
  if (opts.center) {
    let hw = Math.abs(b.x - a.x);
    let hh = Math.abs(b.y - a.y);
    if (opts.square) hw = hh = Math.max(hw, hh);
    return { x: a.x - hw, y: a.y - hh, w: hw * 2, h: hh * 2 };
  }
  const e = opts.square ? squareEnd(a, b) : b;
  return { x: Math.min(a.x, e.x), y: Math.min(a.y, e.y), w: Math.abs(e.x - a.x), h: Math.abs(e.y - a.y) };
}

/** End point of a line drag: 45-degree snapping with shift. */
export function lineEnd(a: Point, b: Point, shift: boolean): Point {
  return shift ? snapAngle(a, b, 45) : b;
}
