// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { commonScale, diffImages, renderOverlay } from './pixelDiff';
import type { ImageDataLike } from './pixelDiff';

function solid(w: number, h: number, v: number): ImageDataLike {
  const data = new Uint8ClampedArray(w * h * 4).fill(v);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: w, height: h, data };
}
function setPx(img: ImageDataLike, x: number, y: number, v: number) {
  const o = (y * img.width + x) * 4;
  img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
}

describe('pixel diff', () => {
  it('finds nothing in identical images', () => {
    const d = diffImages(solid(10, 10, 200), solid(10, 10, 200), 0);
    expect(d.changed).toBe(0);
  });

  it('flags changed pixels above the threshold only', () => {
    const a = solid(4, 4, 255);
    const b = solid(4, 4, 255);
    setPx(b, 1, 1, 200); // delta 55
    setPx(b, 2, 2, 240); // delta 15
    expect(diffImages(a, b, 10).changed).toBe(2);
    expect(diffImages(a, b, 20).changed).toBe(1);
    expect(diffImages(a, b, 60).changed).toBe(0);
    const d = diffImages(a, b, 20);
    expect(d.mask[1 * 4 + 1]).toBe(1);
  });

  it('handles different sizes: the uncovered area is white paper', () => {
    const a = solid(4, 4, 255);
    const b = solid(6, 4, 255);
    expect(diffImages(a, b, 10).changed).toBe(0); // extra area is white on both sides
    const c = solid(6, 4, 0); // black page, bigger
    const d = diffImages(a, c, 10);
    expect(d.width).toBe(6);
    expect(d.changed).toBe(6 * 4); // all of it differs from white
  });

  it('treats a missing page as blank', () => {
    expect(diffImages(null, solid(3, 3, 0), 10).changed).toBe(9);
    expect(diffImages(null, null, 10)).toMatchObject({ width: 0, height: 0, changed: 0 });
  });

  it('draws changed pixels in magenta and the rest faded', () => {
    const a = solid(2, 1, 255);
    const b = solid(2, 1, 255);
    setPx(b, 0, 0, 0);
    const d = diffImages(a, b, 10);
    const o = renderOverlay(a, b, d);
    expect([...o.data.slice(0, 4)]).toEqual([255, 0, 255, 255]);
    expect([...o.data.slice(4, 8)]).toEqual([255, 255, 255, 255]);
    expect([...renderOverlay(a, b, d, 'after').data.slice(0, 3)]).toEqual([0, 0, 0]);
  });

  it('picks one scale for both pages', () => {
    expect(commonScale([{ w: 500, h: 700 }, { w: 1000, h: 700 }])).toBeCloseTo(1);
    expect(commonScale([{ w: 100, h: 100 }, null])).toBe(2);
  });
});
