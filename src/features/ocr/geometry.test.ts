import { describe, expect, it } from 'vitest';
import { displayToModel, pixelBoxToModel, placeWord, wordsOutside } from './geometry';

// 200 x 100 pt page; 2 px per point.
const W = 200;
const H = 100;
const monospace = (t: string, size: number): number => t.length * size * 0.5;

describe('pixelBoxToModel', () => {
  it('scales pixels to points (rotation 0)', () => {
    expect(pixelBoxToModel({ x0: 20, y0: 10, x1: 120, y1: 50 }, 2, 2, 0, W, H)).toEqual({ x: 10, y: 5, w: 50, h: 20 });
  });
  it('maps a 90 degree display back to the unrotated page', () => {
    // Displayed page is 100 wide x 200 tall. Top-left display corner is the model's bottom-left.
    expect(displayToModel(0, 0, 90, W, H)).toEqual({ x: 0, y: H });
    const b = pixelBoxToModel({ x0: 0, y0: 0, x1: 20, y1: 40 }, 2, 2, 90, W, H);
    expect(b).toEqual({ x: 0, y: 90, w: 20, h: 10 });
  });
  it('maps 180 and 270', () => {
    expect(displayToModel(10, 20, 180, W, H)).toEqual({ x: 190, y: 80 });
    expect(displayToModel(0, 0, 270, W, H)).toEqual({ x: W, y: 0 });
    expect(displayToModel(100, 200, 270, W, H)).toEqual({ x: 0, y: 100 });
  });
});

describe('placeWord', () => {
  const cb = { x: 0, y: 0, width: W, height: H };
  it('fits font size to the box height and Tz to its width', () => {
    const p = placeWord({ x: 10, y: 20, w: 50, h: 9 }, 'hello', cb, monospace)!;
    expect(p.fontSize).toBeCloseTo(10, 5); // 9 / 0.9
    expect(p.hScale).toBeCloseTo((50 / (5 * 10 * 0.5)) * 100, 5); // natural width 25 -> 200 %
    expect(p.angle).toBe(0);
    expect(p.x).toBe(10);
    // y flipped: bottom of the box is at model y 29 -> PDF y 71, raised by the descender allowance
    expect(p.y).toBeCloseTo(71 + 10 * 0.18, 5);
  });
  it('honours a CropBox that is not at the origin', () => {
    const p = placeWord({ x: 10, y: 20, w: 50, h: 9 }, 'hello', { x: 30, y: 40, width: W, height: H }, monospace)!;
    expect(p.x).toBe(40);
    expect(p.y).toBeCloseTo(40 + 71 + 1.8, 5);
  });
  it('rotated text runs along the box height', () => {
    const p = placeWord({ x: 10, y: 20, w: 9, h: 50, rot: 90 }, 'hello', cb, monospace)!;
    expect(p.angle).toBe(90);
    expect(p.fontSize).toBeCloseTo(10, 5);
    expect(p.hScale).toBeCloseTo(200, 5);
    expect(p.x).toBeCloseTo(19 - 1.8, 5); // right edge, raised towards -x
    expect(p.y).toBeCloseTo(100 - 70, 5); // bottom of the box
    const q = placeWord({ x: 10, y: 20, w: 50, h: 9, rot: 180 }, 'hello', cb, monospace)!;
    expect(q.x).toBe(60);
    const r = placeWord({ x: 10, y: 20, w: 9, h: 50, rot: 270 }, 'hello', cb, monospace)!;
    expect(r.angle).toBe(270);
    expect(r.y).toBeCloseTo(100 - 20, 5); // top of the box
  });
  it('clamps extreme scaling and rejects empty boxes', () => {
    expect(placeWord({ x: 0, y: 0, w: 1000, h: 5 }, 'a', cb, monospace)!.hScale).toBe(2000);
    expect(placeWord({ x: 0, y: 0, w: 0, h: 5 }, 'a', cb, monospace)).toBeNull();
    expect(placeWord({ x: 0, y: 0, w: 5, h: 5 }, '', cb, monospace)).toBeNull();
  });
});

describe('wordsOutside', () => {
  it('drops words touching a box', () => {
    const words = [
      { text: 'a', x: 0, y: 0, w: 10, h: 10, conf: 90 },
      { text: 'b', x: 50, y: 50, w: 10, h: 10, conf: 90 },
    ];
    expect(wordsOutside(words, [{ x: 5, y: 5, w: 10, h: 10 }]).map((w) => w.text)).toEqual(['b']);
    expect(wordsOutside(words, [])).toBe(words);
  });
});
