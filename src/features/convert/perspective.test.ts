import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  defaultQuad,
  homography,
  invertHomography,
  outputSize,
  warpPerspective,
  type Quad,
  type RgbaImage,
} from './perspective';

const UNIT: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

const SKEWED: Quad = [
  { x: 12, y: 8 },
  { x: 190, y: 30 },
  { x: 175, y: 140 },
  { x: 5, y: 120 },
];

function expectPoint(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

describe('homography', () => {
  it('maps the four source corners exactly onto the destination corners', () => {
    const H = homography(SKEWED, UNIT);
    SKEWED.forEach((p, i) => expectPoint(applyHomography(H, p), UNIT[i]!));
  });

  it('maps the unit square back onto the skewed quad with the inverse', () => {
    const H = homography(SKEWED, UNIT);
    const back = invertHomography(H);
    UNIT.forEach((p, i) => expectPoint(applyHomography(back, p), SKEWED[i]!));
  });

  it('is the identity for identical quads', () => {
    const H = homography(UNIT, UNIT);
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(H[i]).toBeCloseTo(v, 9));
  });

  it('throws on degenerate corners', () => {
    const line: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ];
    expect(() => homography(line, UNIT)).toThrow();
  });
});

describe('outputSize', () => {
  it('uses the longer of each pair of opposite sides', () => {
    const q: Quad = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 40 },
    ];
    expect(outputSize(q)).toEqual({ width: 100, height: 50 });
  });

  it('caps the longest side', () => {
    const q: Quad = [
      { x: 0, y: 0 },
      { x: 6000, y: 0 },
      { x: 6000, y: 3000 },
      { x: 0, y: 3000 },
    ];
    const s = outputSize(q, 3000);
    expect(s.width).toBe(3000);
    expect(s.height).toBe(1500);
  });
});

describe('warpPerspective', () => {
  it('returns the source unchanged when the quad is the whole image', () => {
    const w = 4;
    const h = 3;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = i * 10;
      data[i * 4 + 1] = 0;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    const src: RgbaImage = { width: w, height: h, data };
    const quad: Quad = [
      { x: 0, y: 0 },
      { x: w - 1, y: 0 },
      { x: w - 1, y: h - 1 },
      { x: 0, y: h - 1 },
    ];
    const out = warpPerspective(src, quad, { width: w, height: h });
    expect(Array.from(out.data)).toEqual(Array.from(data));
  });

  it('crops to the quad', () => {
    const w = 10;
    const h = 10;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    // Paint the top-left 5x5 block black.
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    const quad: Quad = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const out = warpPerspective({ width: w, height: h, data }, quad, { width: 5, height: 5 });
    expect(out.width).toBe(5);
    expect(Array.from(out.data).every((v, i) => i % 4 === 3 || v === 0)).toBe(true);
    expect(defaultQuad(w, h, 0)[2]).toEqual({ x: 10, y: 10 });
  });
});
