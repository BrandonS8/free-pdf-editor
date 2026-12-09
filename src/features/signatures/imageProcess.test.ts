import { describe, expect, it } from 'vitest';
import { cropBounds, cropData, estimatePaperLevel, processPixels, removeBackground, tint } from './imageProcess';

/** w x h image of `paper` with a dark rectangle of ink. */
function synth(w: number, h: number, ink: { x: number; y: number; w: number; h: number }, paper = 245, inkVal = 30) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = x >= ink.x && x < ink.x + ink.w && y >= ink.y && y < ink.y + ink.h;
      const v = inside ? inkVal : paper;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}
const alphaAt = (d: Uint8ClampedArray, w: number, x: number, y: number): number => d[(y * w + x) * 4 + 3]!;

describe('removeBackground', () => {
  const W = 40;
  const H = 30;
  const src = synth(W, H, { x: 10, y: 8, w: 12, h: 6 });

  it('estimates the paper level from the bright majority', () => {
    expect(estimatePaperLevel(src)).toBe(245);
  });

  it('makes paper transparent and keeps ink opaque', () => {
    const out = removeBackground(src);
    expect(alphaAt(out, W, 0, 0)).toBe(0);
    expect(alphaAt(out, W, 39, 29)).toBe(0);
    expect(alphaAt(out, W, 15, 10)).toBe(255);
  });

  it('treats near-white shadows (slightly grey paper) as background', () => {
    const grey = synth(W, H, { x: 10, y: 8, w: 12, h: 6 }, 225);
    const out = removeBackground(grey);
    expect(alphaAt(out, W, 1, 1)).toBe(0);
    expect(alphaAt(out, W, 15, 10)).toBe(255);
  });

  it('does not modify its input', () => {
    const copy = src.slice();
    removeBackground(src);
    expect(src).toEqual(copy);
  });

  it('contrast boost darkens ink', () => {
    const mid = synth(W, H, { x: 10, y: 8, w: 12, h: 6 }, 245, 90);
    const a = removeBackground(mid, { contrast: 1 });
    const b = removeBackground(mid, { contrast: 2 });
    const idx = (10 * W + 15) * 4;
    expect(b[idx]!).toBeLessThan(a[idx]!);
  });

  it('respects existing transparency', () => {
    const t = src.slice();
    t[(10 * W + 15) * 4 + 3] = 0;
    expect(alphaAt(removeBackground(t), W, 15, 10)).toBe(0);
  });
});

describe('cropBounds', () => {
  const W = 40;
  const H = 30;
  const cleaned = removeBackground(synth(W, H, { x: 10, y: 8, w: 12, h: 6 }));

  it('finds the ink bounding box', () => {
    expect(cropBounds(cleaned, W, H)).toEqual({ x: 10, y: 8, w: 12, h: 6 });
  });

  it('pads and clamps to the image', () => {
    expect(cropBounds(cleaned, W, H, 24, 3)).toEqual({ x: 7, y: 5, w: 18, h: 12 });
    expect(cropBounds(cleaned, W, H, 24, 100)).toEqual({ x: 0, y: 0, w: W, h: H });
  });

  it('returns null for an empty image', () => {
    expect(cropBounds(new Uint8ClampedArray(W * H * 4), W, H)).toBeNull();
  });

  it('cropData copies the right pixels', () => {
    const box = cropBounds(cleaned, W, H)!;
    const c = cropData(cleaned, W, box);
    expect(c.length).toBe(12 * 6 * 4);
    expect(c[3]).toBe(255);
  });
});

describe('processPixels / tint', () => {
  it('removes background, crops with padding and can recolour', () => {
    const W = 40;
    const H = 30;
    const r = processPixels(synth(W, H, { x: 10, y: 8, w: 12, h: 6 }), W, H, { pad: 2, recolor: '#1d4ed8' })!;
    expect(r.width).toBe(16);
    expect(r.height).toBe(10);
    const mid = ((5 * r.width) + 8) * 4;
    expect([r.data[mid], r.data[mid + 1], r.data[mid + 2], r.data[mid + 3]]).toEqual([0x1d, 0x4e, 0xd8, 255]);
  });

  it('returns null when there is no ink', () => {
    const blank = synth(10, 10, { x: 0, y: 0, w: 0, h: 0 });
    expect(processPixels(blank, 10, 10)).toBeNull();
  });

  it('tint ignores a bad colour', () => {
    const d = new Uint8ClampedArray([1, 2, 3, 4]);
    expect(tint(d, 'nope')).toBe(d);
  });
});
