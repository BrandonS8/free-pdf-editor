// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { displayedSize, effectiveDpi, maxUse, targetPixelSize } from './placements';

describe('placement DPI math', () => {
  it('reads displayed size from the matrix', () => {
    expect(displayedSize([200, 0, 0, 100, 10, 10])).toEqual({ w: 200, h: 100 });
    const r = displayedSize([0, 144, -72, 0, 0, 0]); // rotated 90 degrees
    expect(r.w).toBeCloseTo(144);
    expect(r.h).toBeCloseTo(72);
  });

  it('computes effective dpi', () => {
    expect(effectiveDpi(1200, 288)).toBeCloseTo(300);
    expect(effectiveDpi(100, 0)).toBe(Infinity);
  });

  it('uses the largest placement of an image', () => {
    expect(maxUse([{ w: 100, h: 50 }, { w: 300, h: 20 }])).toEqual({ w: 300, h: 50 });
  });

  it('downsamples to the target dpi', () => {
    // 3000x2000 px shown at 5x(10/3) inch -> 600 dpi; target 150 -> 750x500
    const t = targetPixelSize(3000, 2000, { w: 360, h: 240 }, 150);
    expect(t).toEqual({ width: 750, height: 500, changed: true });
  });

  it('never upscales and skips marginal reductions', () => {
    expect(targetPixelSize(100, 100, { w: 720, h: 720 }, 150).changed).toBe(false);
    expect(targetPixelSize(100, 100, { w: 720, h: 720 }, 150).width).toBe(100);
    // 160 dpi image, target 150: under 10% reduction, left alone
    expect(targetPixelSize(160, 160, { w: 72, h: 72 }, 150).changed).toBe(false);
  });

  it('keeps images with unknown placement size', () => {
    expect(targetPixelSize(500, 500, { w: 0, h: 0 }, 96).changed).toBe(false);
  });
});
