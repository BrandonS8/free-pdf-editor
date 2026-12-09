import { describe, expect, it } from 'vitest';
import type { SavedSignature } from './types';
import { boxAtPoint, cornerBox, dateObject, fitToTarget, naturalSize, signatureObject } from './place';

const sig = (over: Partial<SavedSignature> = {}): SavedSignature => ({
  id: 's',
  kind: 'signature',
  createdAt: 1,
  color: '#111111',
  width: 200,
  height: 50,
  svgPath: 'M0 0L200 50',
  ...over,
});

describe('naturalSize', () => {
  it('keeps aspect at the default width per kind', () => {
    expect(naturalSize(sig())).toEqual({ w: 150, h: 37.5 });
    expect(naturalSize(sig({ kind: 'initials', width: 40, height: 40 }))).toEqual({ w: 60, h: 60 });
  });
});

describe('fitToTarget', () => {
  it('bottom-aligns on an underline, left-aligned, never wider than the line', () => {
    const line = { rect: { x: 100, y: 190, w: 120, h: 10 }, shape: 'underline' as const };
    const b = fitToTarget({ w: 150, h: 37.5 }, line, 'signature');
    expect(b.w).toBeLessThanOrEqual(120);
    expect(b.h / b.w).toBeCloseTo(0.25, 5);
    expect(b.x).toBeGreaterThanOrEqual(100);
    expect(b.x + b.w).toBeLessThanOrEqual(220);
    // bottom edge sits on (just over) the line at y=200
    expect(b.y + b.h).toBeGreaterThanOrEqual(200);
    expect(b.y + b.h).toBeLessThanOrEqual(202.1);
  });

  it('limits height on a very long underline and does not blow up past 1.5x default', () => {
    const line = { rect: { x: 0, y: 90, w: 500, h: 10 }, shape: 'underline' as const };
    const b = fitToTarget({ w: 150, h: 75 }, line, 'signature');
    expect(b.h).toBeLessThanOrEqual(44.0001);
    expect(b.w).toBeLessThanOrEqual(225.0001);
  });

  it('centres inside a box with a margin and keeps aspect', () => {
    const box = { rect: { x: 50, y: 50, w: 40, h: 40 }, shape: 'box' as const };
    const b = fitToTarget({ w: 60, h: 30 }, box, 'initials');
    expect(b.w).toBeLessThan(40);
    expect(b.h / b.w).toBeCloseTo(0.5, 5);
    expect(b.x + b.w / 2).toBeCloseTo(70, 5);
    expect(b.y + b.h / 2).toBeCloseTo(70, 5);
  });

  it('fits a tall box by height', () => {
    const box = { rect: { x: 0, y: 0, w: 200, h: 20 }, shape: 'widget' as const };
    const b = fitToTarget({ w: 100, h: 50 }, box, 'signature');
    expect(b.h).toBeLessThanOrEqual(20);
  });
});

describe('placement boxes', () => {
  it('boxAtPoint centres and clamps to the page', () => {
    const page = { width: 600, height: 800 };
    expect(boxAtPoint({ w: 100, h: 40 }, { x: 300, y: 400 }, page)).toEqual({ x: 250, y: 380, w: 100, h: 40 });
    expect(boxAtPoint({ w: 100, h: 40 }, { x: 5, y: 5 }, page)).toMatchObject({ x: 0, y: 0 });
    expect(boxAtPoint({ w: 100, h: 40 }, { x: 599, y: 799 }, page)).toMatchObject({ x: 500, y: 760 });
  });

  it('cornerBox honours margin for each corner', () => {
    const page = { width: 600, height: 800 };
    const s = { w: 60, h: 30 };
    expect(cornerBox(s, 'bottom-right', 24, page)).toEqual({ x: 516, y: 746, w: 60, h: 30 });
    expect(cornerBox(s, 'top-left', 10, page)).toEqual({ x: 10, y: 10, w: 60, h: 30 });
    expect(cornerBox(s, 'top-right', 10, page)).toMatchObject({ x: 530, y: 10 });
    expect(cornerBox(s, 'bottom-left', 10, page)).toMatchObject({ x: 10, y: 760 });
  });
});

describe('object builders', () => {
  it('vector signature keeps svgPath + viewBox', () => {
    const o = signatureObject(sig(), 'p1', { x: 10, y: 20, w: 100, h: 25 }, { id: 'a', now: 5 });
    expect(o).toMatchObject({ type: 'signature', svgPath: 'M0 0L200 50', viewBox: { w: 200, h: 50 }, w: 100, h: 25, createdAt: 5 });
    expect(o.ink).toBeUndefined();
  });

  it('ink signature scales natural strokes into the box', () => {
    const ink = [[{ x: 0, y: 0, p: 0.5 }, { x: 200, y: 50, p: 0.5 }]];
    const o = signatureObject(sig({ svgPath: undefined, ink }), 'p1', { x: 10, y: 20, w: 100, h: 25 }, { id: 'a' });
    expect(o.ink![0]![0]).toEqual({ x: 10, y: 20, p: 0.5 });
    expect(o.ink![0]![1]).toEqual({ x: 110, y: 45, p: 0.5 });
  });

  it('image signature carries the data url', () => {
    const o = signatureObject(sig({ svgPath: undefined, dataUrl: 'data:image/png;base64,AA' }), 'p1', { x: 0, y: 0, w: 10, h: 5 });
    expect(o.dataUrl).toBe('data:image/png;base64,AA');
  });

  it('date text sits on the given baseline with a Helvetica run', () => {
    const o = dateObject('01/02/2026', 'p1', { x: 100, baselineY: 200 }, { fontSize: 10 });
    expect(o.runs[0]).toMatchObject({ text: '01/02/2026', fontFamily: 'Helvetica', fontSize: 10 });
    expect(o.y + 10 * 0.946).toBeCloseTo(200, 5);
    expect(o.x).toBe(100);
    expect(o.w).toBeGreaterThan(20);
  });
});
