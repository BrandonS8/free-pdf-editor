import { describe, expect, it } from 'vitest';
import type { InkObject, InkPoint } from '../../model/types';
import {
  appendSample,
  buildInkObject,
  canMergeInto,
  inkBounds,
  pressureFor,
  shouldMerge,
  smoothPoints,
  straightStroke,
  withStrokes,
} from './ink';

const pt = (x: number, y: number, p = 0.5): InkPoint => ({ x, y, p });
const style = { color: '#000000', width: 4, opacity: 1, mode: 'pen' as const };

describe('ink bounds and normalization', () => {
  it('grows the points bbox by half the width', () => {
    const b = inkBounds([[pt(10, 20), pt(30, 50)]], 4);
    expect(b).toEqual({ x: 8, y: 18, w: 24, h: 34 });
  });

  it('covers every stroke', () => {
    const b = inkBounds([[pt(0, 0), pt(5, 5)], [pt(100, -10)]], 2);
    expect(b).toEqual({ x: -1, y: -11, w: 102, h: 17 });
  });

  it('is empty for no points', () => {
    expect(inkBounds([], 3)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(inkBounds([[]], 3)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('a single dot still has a box of the stroke width', () => {
    expect(inkBounds([[pt(10, 10)]], 6)).toEqual({ x: 7, y: 7, w: 6, h: 6 });
  });

  it('builds an InkObject with absolute points, unrotated', () => {
    const strokes = [[pt(10, 20), pt(30, 50)]];
    const o = buildInkObject({ id: 'a', pageId: 'p', strokes, style, createdAt: 1 });
    expect(o).toMatchObject({ type: 'ink', x: 8, y: 18, w: 24, h: 34, rotation: 0, opacity: 1, mode: 'pen', width: 4 });
    expect(o.points).toBe(strokes);
    expect(o.points[0]![0]).toEqual(pt(10, 20));
  });

  it('withStrokes recomputes the box', () => {
    const o = buildInkObject({ id: 'a', pageId: 'p', strokes: [[pt(0, 0), pt(10, 10)]], style, createdAt: 1 });
    const o2 = withStrokes(o, [...o.points, [pt(50, 50), pt(60, 60)]]);
    expect(o2).toMatchObject({ x: -2, y: -2, w: 64, h: 64 });
    expect(o2.points).toHaveLength(2);
  });
});

describe('stroke merge timing', () => {
  it('merges within the window and not after', () => {
    expect(shouldMerge(1000, 1500, 1500)).toBe(true);
    expect(shouldMerge(1000, 2500, 1500)).toBe(true); // exactly 1.5 s
    expect(shouldMerge(1000, 2501, 1500)).toBe(false);
  });
  it('never merges without a previous stroke or when time goes backwards', () => {
    expect(shouldMerge(null, 10, 1500)).toBe(false);
    expect(shouldMerge(2000, 1000, 1500)).toBe(false);
    expect(shouldMerge(Number.NaN, 1000, 1500)).toBe(false);
  });
  it('only merges into an unrotated, unlocked object of the same page and style', () => {
    const o: InkObject = buildInkObject({ id: 'a', pageId: 'p', strokes: [[pt(0, 0)]], style, createdAt: 1 });
    expect(canMergeInto(o, 'p', style)).toBe(true);
    expect(canMergeInto(o, 'other', style)).toBe(false);
    expect(canMergeInto(o, 'p', { ...style, color: '#ff0000' })).toBe(false);
    expect(canMergeInto(o, 'p', { ...style, width: 5 })).toBe(false);
    expect(canMergeInto({ ...o, rotation: 10 }, 'p', style)).toBe(false);
    expect(canMergeInto({ ...o, locked: true }, 'p', style)).toBe(false);
    expect(canMergeInto(undefined, 'p', style)).toBe(false);
  });
});

describe('capture helpers', () => {
  it('pressure: pens keep real pressure, others are constant 0.5', () => {
    expect(pressureFor('pen', 0.8)).toBe(0.8);
    expect(pressureFor('pen', 0)).toBe(0.5);
    expect(pressureFor('mouse', 0.9)).toBe(0.5);
    expect(pressureFor('touch', 0.9)).toBe(0.5);
  });

  it('drops samples that are too close', () => {
    const list: InkPoint[] = [pt(0, 0)];
    expect(appendSample(list, pt(0.1, 0), 0.5)).toBe(false);
    expect(appendSample(list, pt(1, 0), 0.5)).toBe(true);
    expect(list).toHaveLength(2);
  });

  it('smoothing keeps the end points and shortens corners', () => {
    const raw = [pt(0, 0), pt(10, 0), pt(10, 10), pt(20, 10)];
    const s = smoothPoints(raw, 0.8);
    expect(s[0]).toEqual(raw[0]);
    expect(s[3]).toEqual(raw[3]);
    expect(s[2]!.x).toBeLessThan(10);
    expect(smoothPoints(raw, 0)).toEqual(raw);
    expect(raw[1]).toEqual(pt(10, 0)); // input untouched
  });

  it('straight stroke has two points', () => {
    expect(straightStroke({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual([pt(1, 2), pt(3, 4)]);
  });
});
