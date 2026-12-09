import { describe, expect, it } from 'vitest';
import type { PageRef } from '../../model/types';
import {
  canvasOutputScale,
  currentPageIndex,
  displaySize,
  modelToDisplayMatrix,
  pageSlots,
} from './layout';
import { pdfToScreen } from '../../core/geometry';

const page = (over: Partial<PageRef> = {}): PageRef => ({
  id: 'p',
  source: 's',
  sourceIndex: 0,
  width: 600,
  height: 800,
  rotation: 0,
  ...over,
});

describe('layout', () => {
  it('swaps size for 90/270 including view rotation', () => {
    expect(displaySize(page(), 0)).toEqual({ width: 600, height: 800 });
    expect(displaySize(page(), 90)).toEqual({ width: 800, height: 600 });
    expect(displaySize(page({ rotation: 90 }), 90)).toEqual({ width: 600, height: 800 });
  });

  it('lays pages out with proportional gaps', () => {
    const slots = pageSlots([page(), page()], 2, 0);
    expect(slots[0]).toEqual({ top: 24, height: 1600 });
    expect(slots[1]).toEqual({ top: 24 + 1600 + 24, height: 1600 });
  });

  it('finds the page with most visible area', () => {
    const slots = pageSlots([page(), page(), page()], 1, 0);
    expect(currentPageIndex(slots, 0, 600)).toBe(0);
    expect(currentPageIndex(slots, slots[1]!.top, 600)).toBe(1);
    expect(currentPageIndex(slots, slots[2]!.top + 700, 600)).toBe(2);
    expect(currentPageIndex([], 0, 600)).toBe(-1);
  });

  it('caps canvas pixels', () => {
    expect(canvasOutputScale(600, 800, 2)).toBe(2);
    const s = canvasOutputScale(4800, 6400, 2);
    expect(s).toBeLessThan(2);
    expect(4800 * s * 6400 * s).toBeLessThanOrEqual(16_777_216 + 1);
    expect(canvasOutputScale(600, 800, 0.5)).toBe(1);
  });

  it('overlay matrix agrees with pdfToScreen for every rotation', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      const g = { width: 600, height: 800, rotation };
      const [a, b, c, d, e, f] = modelToDisplayMatrix(g);
      const pt = { x: 123, y: 45 };
      const want = pdfToScreen(pt, g, 1);
      expect(a * pt.x + c * pt.y + e).toBeCloseTo(want.x);
      expect(b * pt.x + d * pt.y + f).toBeCloseTo(want.y);
    }
  });
});
