import type { Point } from '../../model/types';

/**
 * Pure state machine for the click-by-click polygon / polyline tools. The tool feeds it clicks
 * and key presses; it decides what happens to the point list.
 */

export interface PolyConfig {
  /** Polygon (closed) vs polyline (open). */
  closed: boolean;
  /** Distance (points) within which a click on the first point closes a polygon. */
  closeTol: number;
  /** Clicks closer than this to the previous point are duplicates and ignored. */
  dupTol: number;
}

export type ClickOutcome = 'added' | 'ignored' | 'finish';

export interface ClickResult {
  points: Point[];
  outcome: ClickOutcome;
}

export const minPoints = (closed: boolean): number => (closed ? 3 : 2);

const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Is this click the second of a double click/tap (close in time and space to the previous)? */
export function isDoubleClick(
  prev: { t: number; p: Point } | null,
  t: number,
  p: Point,
  windowMs: number,
  tol: number,
): boolean {
  return !!prev && t - prev.t <= windowMs && t - prev.t >= 0 && dist(prev.p, p) <= tol;
}

/**
 * A click at `pt`.
 * - double click: finish (the first click of the pair already added the point);
 * - polygon with >= 3 points, click on the first point: finish (closes);
 * - click on the previous point: ignored;
 * - otherwise the point is appended.
 */
export function polyClick(points: readonly Point[], pt: Point, cfg: PolyConfig, double: boolean): ClickResult {
  if (double) return { points: [...points], outcome: 'finish' };
  const first = points[0];
  if (cfg.closed && first && points.length >= minPoints(true) && dist(first, pt) <= cfg.closeTol) {
    return { points: [...points], outcome: 'finish' };
  }
  const last = points[points.length - 1];
  if (last && dist(last, pt) <= cfg.dupTol) return { points: [...points], outcome: 'ignored' };
  return { points: [...points, { x: pt.x, y: pt.y }], outcome: 'added' };
}

/** Points to commit for Enter / double click, or null when there are too few to make a shape. */
export function polyFinish(points: readonly Point[], closed: boolean): Point[] | null {
  return points.length >= minPoints(closed) ? points.map((p) => ({ x: p.x, y: p.y })) : null;
}

/** Backspace: drop the last point. */
export const polyBackspace = (points: readonly Point[]): Point[] => points.slice(0, -1);
