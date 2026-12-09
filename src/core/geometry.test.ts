import { describe, expect, it } from 'vitest';
import {
  normalizeRotation,
  pdfToScreen,
  rotatedSize,
  screenToPdf,
  toPdfLibY,
  type PageGeometry,
  type Rotation,
} from './geometry';

const W = 600;
const H = 800;
const page = (rotation: Rotation): PageGeometry => ({ width: W, height: H, rotation });

describe('pdfToScreen', () => {
  it('rotation 0 only scales', () => {
    expect(pdfToScreen({ x: 10, y: 20 }, page(0), 2)).toEqual({ x: 20, y: 40 });
  });

  it('maps page corners for rotation 0', () => {
    expect(pdfToScreen({ x: 0, y: 0 }, page(0), 1)).toEqual({ x: 0, y: 0 });
    expect(pdfToScreen({ x: W, y: H }, page(0), 1)).toEqual({ x: W, y: H });
  });

  it('maps corners for rotation 90 (clockwise)', () => {
    // top-left goes to top-right, bottom-left goes to top-left
    expect(pdfToScreen({ x: 0, y: 0 }, page(90), 1)).toEqual({ x: H, y: 0 });
    expect(pdfToScreen({ x: 0, y: H }, page(90), 1)).toEqual({ x: 0, y: 0 });
    expect(pdfToScreen({ x: W, y: 0 }, page(90), 1)).toEqual({ x: H, y: W });
    expect(pdfToScreen({ x: W, y: H }, page(90), 1)).toEqual({ x: 0, y: W });
  });

  it('maps corners for rotation 180', () => {
    expect(pdfToScreen({ x: 0, y: 0 }, page(180), 1)).toEqual({ x: W, y: H });
    expect(pdfToScreen({ x: W, y: H }, page(180), 1)).toEqual({ x: 0, y: 0 });
  });

  it('maps corners for rotation 270', () => {
    // top-left goes to bottom-left, top-right goes to top-left
    expect(pdfToScreen({ x: 0, y: 0 }, page(270), 1)).toEqual({ x: 0, y: W });
    expect(pdfToScreen({ x: W, y: 0 }, page(270), 1)).toEqual({ x: 0, y: 0 });
    expect(pdfToScreen({ x: 0, y: H }, page(270), 1)).toEqual({ x: H, y: W });
  });

  it('applies zoom after rotation', () => {
    expect(pdfToScreen({ x: 100, y: 50 }, page(90), 1.5)).toEqual({
      x: (H - 50) * 1.5,
      y: 100 * 1.5,
    });
  });

  it('keeps rotated points inside the rotated page bounds', () => {
    for (const r of [0, 90, 180, 270] as const) {
      const size = rotatedSize(page(r));
      for (const p of [
        { x: 0, y: 0 },
        { x: W, y: 0 },
        { x: 0, y: H },
        { x: W, y: H },
        { x: W / 2, y: H / 2 },
      ]) {
        const s = pdfToScreen(p, page(r), 1);
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(size.width);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThanOrEqual(size.height);
      }
    }
  });
});

describe('screenToPdf', () => {
  it('round-trips for every rotation and several scales', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 12.5, y: 700.25 },
      { x: W, y: H },
      { x: 301, y: 399 },
    ];
    for (const r of [0, 90, 180, 270] as const) {
      for (const scale of [0.25, 1, 1.5, 4]) {
        for (const p of points) {
          const back = screenToPdf(pdfToScreen(p, page(r), scale), page(r), scale);
          expect(back.x).toBeCloseTo(p.x, 9);
          expect(back.y).toBeCloseTo(p.y, 9);
        }
      }
    }
  });

  it('round-trips from screen space too', () => {
    for (const r of [0, 90, 180, 270] as const) {
      const s = { x: 123, y: 456 };
      const back = pdfToScreen(screenToPdf(s, page(r), 2), page(r), 2);
      expect(back.x).toBeCloseTo(s.x, 9);
      expect(back.y).toBeCloseTo(s.y, 9);
    }
  });

  it('divides by zoom for rotation 0', () => {
    expect(screenToPdf({ x: 150, y: 300 }, page(0), 1.5)).toEqual({ x: 100, y: 200 });
  });

  it('maps the screen origin to the right page corner per rotation', () => {
    expect(screenToPdf({ x: 0, y: 0 }, page(90), 1)).toEqual({ x: 0, y: H });
    expect(screenToPdf({ x: 0, y: 0 }, page(180), 1)).toEqual({ x: W, y: H });
    expect(screenToPdf({ x: 0, y: 0 }, page(270), 1)).toEqual({ x: W, y: 0 });
  });
});

describe('rotation helpers', () => {
  it('normalizes angles', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(-180)).toBe(180);
    expect(normalizeRotation(269)).toBe(270);
  });

  it('swaps displayed size for quarter turns', () => {
    expect(rotatedSize(page(0))).toEqual({ width: W, height: H });
    expect(rotatedSize(page(90))).toEqual({ width: H, height: W });
    expect(rotatedSize(page(180))).toEqual({ width: W, height: H });
    expect(rotatedSize(page(270))).toEqual({ width: H, height: W });
  });
});

describe('toPdfLibY', () => {
  it('flips a point', () => {
    expect(toPdfLibY(0, 0, 800)).toBe(800);
    expect(toPdfLibY(800, 0, 800)).toBe(0);
    expect(toPdfLibY(200, 0, 800)).toBe(600);
  });

  it('returns the bottom edge of a box in y-up space', () => {
    expect(toPdfLibY(100, 50, 800)).toBe(650);
    expect(toPdfLibY(0, 800, 800)).toBe(0);
    expect(toPdfLibY(750, 50, 800)).toBe(0);
  });
});
