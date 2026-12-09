import { getStroke } from 'perfect-freehand';
import type { InkPoint } from '../../model/types';
import type { PathCmd } from './path';

export type InkMode = 'pen' | 'highlighter';

/** perfect-freehand options; identical for screen and export. */
export function inkStrokeOptions(width: number, mode: InkMode, constantPressure: boolean) {
  const size = Math.max(0.1, width);
  return {
    size,
    thinning: mode === 'highlighter' ? 0 : 0.5,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: constantPressure,
    last: true,
    ...(mode === 'highlighter' ? { start: { cap: false }, end: { cap: false } } : {}),
  };
}

/** Closed outline polygon -> smooth closed path (quadratic midpoints promoted to cubics). */
export function outlineToPath(outline: number[][]): PathCmd[] {
  const n = outline.length;
  if (n < 3) return [];
  const mid = (a: number[], b: number[]): [number, number] => [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
  const start = mid(outline[n - 1]!, outline[0]!);
  const cmds: PathCmd[] = [['M', start[0], start[1]]];
  let cur = start;
  for (let i = 0; i < n; i++) {
    const p = outline[i]!;
    const end = mid(p, outline[(i + 1) % n]!);
    cmds.push([
      'C',
      cur[0] + (2 / 3) * (p[0]! - cur[0]),
      cur[1] + (2 / 3) * (p[1]! - cur[1]),
      end[0] + (2 / 3) * (p[0]! - end[0]),
      end[1] + (2 / 3) * (p[1]! - end[1]),
      end[0],
      end[1],
    ]);
    cur = end;
  }
  cmds.push(['Z']);
  return cmds;
}

/**
 * Filled outline paths (one per stroke) for ink. `cx`/`cy` is the object's box centre, which is
 * subtracted so the result is in object-local coordinates.
 */
export function inkPaths(
  strokes: readonly (readonly InkPoint[])[],
  width: number,
  mode: InkMode,
  cx: number,
  cy: number,
): PathCmd[][] {
  const out: PathCmd[][] = [];
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const constantPressure = stroke.every((p) => p.p === stroke[0]!.p);
    const pts = stroke.map((p) => [p.x - cx, p.y - cy, p.p] as [number, number, number]);
    const outline = getStroke(pts, inkStrokeOptions(width, mode, constantPressure));
    const path = outlineToPath(outline);
    if (path.length) out.push(path);
  }
  return out;
}
