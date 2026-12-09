import { describe, expect, it } from 'vitest';
import type { Point } from '../../model/types';
import { isDoubleClick, minPoints, polyBackspace, polyClick, polyFinish } from './polygon';

const cfg = { closed: true, closeTol: 5, dupTol: 1 };
const P = (x: number, y: number): Point => ({ x, y });

describe('polygon creation state machine', () => {
  it('appends clicked points', () => {
    let pts: Point[] = [];
    for (const p of [P(0, 0), P(100, 0), P(100, 100)]) {
      const r = polyClick(pts, p, cfg, false);
      expect(r.outcome).toBe('added');
      pts = r.points;
    }
    expect(pts).toEqual([P(0, 0), P(100, 0), P(100, 100)]);
  });

  it('clicking the first point closes a polygon with at least 3 points', () => {
    const pts = [P(0, 0), P(100, 0), P(100, 100)];
    const r = polyClick(pts, P(2, 3), cfg, false);
    expect(r.outcome).toBe('finish');
    expect(r.points).toEqual(pts); // the closing click does not add a vertex
  });

  it('clicking near the first point with only 2 points just adds a point', () => {
    const r = polyClick([P(0, 0), P(100, 0)], P(1, 1), cfg, false);
    expect(r.outcome).toBe('added');
    expect(r.points).toHaveLength(3);
  });

  it('a polyline is not closed by clicking its first point', () => {
    const open = { ...cfg, closed: false };
    const r = polyClick([P(0, 0), P(100, 0), P(100, 100)], P(1, 1), open, false);
    expect(r.outcome).toBe('added');
  });

  it('ignores duplicate clicks on the last point', () => {
    const r = polyClick([P(0, 0), P(50, 50)], P(50.4, 50.4), cfg, false);
    expect(r.outcome).toBe('ignored');
    expect(r.points).toHaveLength(2);
  });

  it('a double click finishes without adding a point', () => {
    const pts = [P(0, 0), P(100, 0), P(100, 100)];
    const r = polyClick(pts, P(100, 100), cfg, true);
    expect(r.outcome).toBe('finish');
    expect(r.points).toEqual(pts);
  });

  it('detects double clicks by time and distance', () => {
    const prev = { t: 1000, p: P(10, 10) };
    expect(isDoubleClick(prev, 1300, P(11, 10), 400, 5)).toBe(true);
    expect(isDoubleClick(prev, 1500, P(11, 10), 400, 5)).toBe(false);
    expect(isDoubleClick(prev, 1300, P(40, 10), 400, 5)).toBe(false);
    expect(isDoubleClick(null, 1300, P(10, 10), 400, 5)).toBe(false);
  });

  it('finish needs enough points', () => {
    expect(minPoints(true)).toBe(3);
    expect(minPoints(false)).toBe(2);
    expect(polyFinish([P(0, 0), P(1, 1)], true)).toBeNull();
    expect(polyFinish([P(0, 0), P(1, 1)], false)).toHaveLength(2);
    expect(polyFinish([P(0, 0), P(1, 1), P(2, 0)], true)).toHaveLength(3);
  });

  it('backspace removes the last point; escape = discard the list', () => {
    expect(polyBackspace([P(0, 0), P(1, 1)])).toEqual([P(0, 0)]);
    expect(polyBackspace([])).toEqual([]);
  });
});
