import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  anchoredScroll,
  clampZoom,
  fitPageZoom,
  fitWidthZoom,
  stepZoom,
  wheelZoomFactor,
} from './zoom';

describe('zoom helpers', () => {
  it('clamps to 10%..800%', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(50)).toBe(MAX_ZOOM);
    expect(clampZoom(1.5)).toBe(1.5);
    expect(clampZoom(NaN)).toBe(1);
  });

  it('keeps the anchored content point fixed', () => {
    const scroll = 300;
    const anchor = 120;
    const oldZ = 1;
    const newZ = 2;
    const next = anchoredScroll(scroll, anchor, oldZ, newZ);
    // content point under the anchor before and after (in zoom-independent units)
    expect((scroll + anchor) / oldZ).toBeCloseTo((next + anchor) / newZ);
    expect(anchoredScroll(0, 0, 1, 2)).toBe(0);
  });

  it('steps through presets', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(1.1, 1)).toBe(1.25);
    expect(stepZoom(1.1, -1)).toBe(1);
    expect(stepZoom(8, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(0.1, -1)).toBe(MIN_ZOOM);
  });

  it('wheel factor: notches step, small deltas are smooth, direction is right', () => {
    expect(wheelZoomFactor(-100, 0)).toBeCloseTo(1.1);
    expect(wheelZoomFactor(100, 0)).toBeCloseTo(1 / 1.1);
    expect(wheelZoomFactor(-5, 0)).toBeGreaterThan(1);
    expect(wheelZoomFactor(5, 0)).toBeLessThan(1);
    expect(wheelZoomFactor(0, 0)).toBe(1);
  });

  it('fit width / page', () => {
    // 600pt page + 2*12pt padding in a 624px viewport => exactly 1.
    expect(fitWidthZoom(624, 600, 12)).toBeCloseTo(1);
    expect(fitPageZoom(2000, 824, 600, 800, 12)).toBeCloseTo(1);
    expect(fitPageZoom(312, 2000, 600, 800, 12)).toBeCloseTo(0.5);
    expect(fitWidthZoom(0, 600, 12)).toBe(1);
  });
});
