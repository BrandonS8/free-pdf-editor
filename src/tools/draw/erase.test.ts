import { describe, expect, it } from 'vitest';
import type { InkPoint } from '../../model/types';
import { eraseInkAt, splitStroke, sweepPoints } from './erase';
import { buildInkObject } from './ink';

const pt = (x: number, y: number, p = 0.5): InkPoint => ({ x, y, p });
const last = <T,>(a: readonly T[]): T => a[a.length - 1]!;
const line = (x0: number, x1: number, y = 0): InkPoint[] => [pt(x0, y, 0.2), pt(x1, y, 0.8)];

describe('splitStroke', () => {
  it('returns the same stroke when untouched', () => {
    const s = line(0, 100);
    const res = splitStroke(s, { x: 50, y: 30 }, 5);
    expect(res).toHaveLength(1);
    expect(res[0]).toBe(s);
  });

  it('splits a sparse segment in the middle with interpolated ends', () => {
    const res = splitStroke(line(0, 100), { x: 50, y: 0 }, 10);
    expect(res).toHaveLength(2);
    expect(last(res[0]!).x).toBeCloseTo(40);
    expect(res[1]![0]!.x).toBeCloseTo(60);
    // pressure is interpolated at the cut
    expect(last(res[0]!).p).toBeCloseTo(0.2 + 0.6 * 0.4);
    expect(res[1]![0]!.p).toBeCloseTo(0.2 + 0.6 * 0.6);
  });

  it('cuts even when the eraser only grazes between vertices (no vertex inside)', () => {
    const res = splitStroke(line(0, 100), { x: 50, y: 6 }, 10);
    expect(res).toHaveLength(2);
    expect(last(res[0]!).x).toBeCloseTo(50 - 8);
    expect(res[1]![0]!.x).toBeCloseTo(50 + 8);
  });

  it('trims an end', () => {
    const res = splitStroke(line(0, 100), { x: 0, y: 0 }, 10);
    expect(res).toHaveLength(1);
    expect(res[0]![0]!.x).toBeCloseTo(10);
    expect(last(res[0]!).x).toBe(100);
  });

  it('erases a stroke entirely', () => {
    expect(splitStroke(line(0, 10), { x: 5, y: 0 }, 20)).toEqual([]);
    expect(splitStroke([pt(3, 3)], { x: 3, y: 3 }, 1)).toEqual([]);
  });

  it('splits a polyline into three pieces with two passes', () => {
    const s = [pt(0, 0), pt(30, 0), pt(60, 0), pt(90, 0), pt(120, 0)];
    const once = splitStroke(s, { x: 30, y: 0 }, 5);
    expect(once).toHaveLength(2);
    const second = once.flatMap((p) => splitStroke(p, { x: 90, y: 0 }, 5));
    expect(second).toHaveLength(3);
    expect(second.every((p) => p.length >= 2)).toBe(true);
  });
});

describe('eraseInkAt', () => {
  const ids = (): (() => string) => {
    let n = 0;
    return () => `new${++n}`;
  };
  const obj = (strokes: InkPoint[][], width = 2) =>
    buildInkObject({ id: 'ink', pageId: 'p', strokes, style: { color: '#000', width, opacity: 1, mode: 'pen' }, createdAt: 5 });

  it('returns null when the eraser misses', () => {
    expect(eraseInkAt(obj([line(0, 100)]), { x: 50, y: 50 }, 5, ids())).toBeNull();
    expect(eraseInkAt(obj([line(0, 100)]), { x: 500, y: 0 }, 5, ids())).toBeNull();
  });

  it('splits one stroke into the original object plus a new InkObject', () => {
    const res = eraseInkAt(obj([line(0, 100)]), { x: 50, y: 0 }, 5, ids())!;
    expect(res.objects).toHaveLength(2);
    const [a, b] = res.objects;
    expect(a!.id).toBe('ink');
    expect(b!.id).toBe('new1');
    expect(b).toMatchObject({ type: 'ink', pageId: 'p', width: 2, color: '#000', createdAt: 5 });
    expect(a!.x + a!.w).toBeLessThan(b!.x); // boxes recomputed, with a gap between them
  });

  it('keeps untouched strokes and trimmed strokes in the original object', () => {
    const res = eraseInkAt(obj([line(0, 100), line(0, 100, 50)]), { x: 0, y: 0 }, 5, ids())!;
    expect(res.objects).toHaveLength(1);
    expect(res.objects[0]!.points).toHaveLength(2);
  });

  it('removes the object when everything is erased', () => {
    const res = eraseInkAt(obj([[pt(5, 5)]]), { x: 5, y: 5 }, 5, ids())!;
    expect(res.objects).toEqual([]);
  });

  it('accounts for the stroke width', () => {
    const thin = eraseInkAt(obj([line(0, 100)], 2), { x: 50, y: 7 }, 5, ids());
    const thick = eraseInkAt(obj([line(0, 100)], 20), { x: 50, y: 7 }, 5, ids());
    expect(thin).toBeNull();
    expect(thick).not.toBeNull();
  });

  it('works in the frame of a rotated object', () => {
    const o = { ...obj([line(0, 100, 0)]), rotation: 90 };
    // 90deg about the centre (50, 0): the stroke is now vertical at x = 50.
    const res = eraseInkAt(o, { x: 50, y: 0 }, 5, ids());
    expect(res).not.toBeNull();
    expect(res!.objects).toHaveLength(2);
  });
});

describe('sweepPoints', () => {
  it('steps along the segment and ends on the target', () => {
    const pts = sweepPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 2.5);
    expect(pts).toHaveLength(4);
    expect(last(pts)).toEqual({ x: 10, y: 0 });
  });
  it('gives at least the target for a zero-length move', () => {
    expect(sweepPoints({ x: 1, y: 1 }, { x: 1, y: 1 }, 2)).toEqual([{ x: 1, y: 1 }]);
  });
});
