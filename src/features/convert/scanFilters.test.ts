import { describe, expect, it } from 'vitest';
import { adaptiveThreshold, applyScanFilter, enhanceContrast, toGrayscale } from './scanFilters';
import type { RgbaImage } from './perspective';

function solid(width: number, height: number, rgb: [number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data.set([...rgb, 255], i * 4);
  }
  return { width, height, data };
}

describe('toGrayscale', () => {
  it('uses Rec. 601 luma weights', () => {
    const g = toGrayscale(solid(1, 1, [255, 0, 0]));
    expect(g[0]).toBe(76);
    expect(toGrayscale(solid(1, 1, [255, 255, 255]))[0]).toBe(255);
  });
});

describe('adaptiveThreshold', () => {
  it('keeps a lit background white under a lighting gradient and blacks out a dark stroke', () => {
    const w = 12;
    const h = 12;
    const gray = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) gray[y * w + x] = 200 - x * 5;
    }
    gray[6 * w + 6] = 20; // one dark "ink" pixel

    const out = adaptiveThreshold(gray, w, h, 5, 10);
    expect(out[6 * w + 6]).toBe(0);
    expect(out[0]).toBe(255); // left edge, bright
    expect(out[2 * w + 3]).toBe(255);
    expect(out[11 * w + 11]).toBe(255); // right edge is darker overall but still background
    expect(new Set(out)).toEqual(new Set([0, 255]));
  });

  it('is exact on a uniform image (every pixel equals its mean, within C, so white)', () => {
    const gray = new Uint8Array(25).fill(128);
    const out = adaptiveThreshold(gray, 5, 5, 3, 10);
    expect(Array.from(out).every((v) => v === 255)).toBe(true);
  });
});

describe('enhanceContrast', () => {
  it('stretches a narrow luma range to the full 0..255 span', () => {
    const img = solid(2, 1, [100, 100, 100]);
    img.data.set([150, 150, 150, 255], 4);
    const out = enhanceContrast(img);
    expect(out.data[0]).toBe(0);
    expect(out.data[4]).toBe(255);
  });
});

describe('applyScanFilter', () => {
  it('produces opaque output of the same size for every filter', () => {
    const img = solid(3, 2, [30, 60, 90]);
    for (const f of ['original', 'gray', 'bw', 'enhance'] as const) {
      const out = applyScanFilter(img, f);
      expect(out.width).toBe(3);
      expect(out.height).toBe(2);
      for (let i = 3; i < out.data.length; i += 4) expect(out.data[i]).toBe(255);
    }
  });

  it('gray makes R = G = B', () => {
    const out = applyScanFilter(solid(1, 1, [200, 10, 40]), 'gray');
    expect(out.data[0]).toBe(out.data[1]);
    expect(out.data[1]).toBe(out.data[2]);
  });
});
