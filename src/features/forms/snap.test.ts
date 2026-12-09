import { describe, expect, it } from 'vitest';
import { combGlyphPositions, findSnapTarget, rectDistance, snap, snapToTarget } from './snap';
import type { FieldTarget } from './types';

const mk = (over: Partial<FieldTarget>): FieldTarget => ({
  id: 't',
  pageIndex: 0,
  rect: { x: 100, y: 100, w: 200, h: 16 },
  shape: 'underline',
  kind: 'name',
  label: 'Name',
  baselineY: 114,
  suggestedFontSize: 11,
  ...over,
});

describe('snap', () => {
  it('converts the pixel threshold by zoom', () => {
    const t = mk({});
    const subject = { x: 150, y: 130 }; // 14pt below the strip
    expect(findSnapTarget(subject, [t], { zoom: 1, thresholdPx: 14 })).not.toBeNull();
    expect(findSnapTarget(subject, [t], { zoom: 2, thresholdPx: 14 })).toBeNull(); // 7pt reach
    expect(findSnapTarget(subject, [t], { zoom: 0.5, thresholdPx: 14 })).not.toBeNull(); // 28pt reach
  });

  it('prefers the nearest / overlapping target', () => {
    const a = mk({ id: 'a' });
    const b = mk({ id: 'b', rect: { x: 100, y: 130, w: 200, h: 16 }, baselineY: 144 });
    expect(findSnapTarget({ x: 120, y: 135, w: 40, h: 10 }, [a, b], { zoom: 1 })!.target.id).toBe('b');
    expect(findSnapTarget({ x: 120, y: 98, w: 40, h: 10 }, [a, b], { zoom: 1 })!.target.id).toBe('a');
    expect(rectDistance({ x: 0, y: 0, w: 10, h: 10 }, { x: 13, y: 14, w: 5, h: 5 })).toBe(5);
  });

  it('aligns baseline, pads x and fits font size', () => {
    const r = snapToTarget(mk({}), { zoom: 1 });
    expect(r.baselineY).toBe(114);
    expect(r.x).toBe(101.5);
    expect(r.padX).toBe(1.5);
    expect(r.fontSize).toBeLessThanOrEqual(11);
    expect(r.maxWidth).toBe(197);
    expect(r.rect.y).toBeLessThan(r.baselineY);
    const tiny = snapToTarget(mk({ rect: { x: 0, y: 0, w: 100, h: 9 }, suggestedFontSize: 12 }), { zoom: 1 });
    expect(tiny.fontSize).toBeLessThan(7);
  });

  it('shrinks to fit width when asked', () => {
    const text = 'A very long value that cannot fit in the box at all, really';
    const plain = snapToTarget(mk({}), { zoom: 1, text });
    expect(plain.overflow).toBe(true);
    expect(plain.fontSize).toBe(11);
    const shrunk = snapToTarget(mk({}), { zoom: 1, text, shrinkToFit: true });
    expect(shrunk.fontSize).toBeLessThan(11);
    expect(shrunk.fontSize).toBeGreaterThanOrEqual(6);
    const w = text.length * shrunk.fontSize * 0.52;
    if (!shrunk.overflow) expect(w).toBeLessThanOrEqual(shrunk.maxWidth + 0.01);
    expect(snapToTarget(mk({}), { zoom: 1, text: 'Jo', shrinkToFit: true }).fontSize).toBe(11);
  });

  it('comb: cell width, spacing and glyph centering', () => {
    const comb = mk({ shape: 'comb', comb: 6, rect: { x: 170, y: 244, w: 140, h: 24 }, baselineY: 262, suggestedFontSize: 12 });
    const r = snapToTarget(comb, { zoom: 1, text: '12345' });
    expect(r.comb).toEqual({ cells: 6, cellWidth: 140 / 6, maxChars: 6 });
    expect(r.letterSpacing).toBeCloseTo(140 / 6 - r.fontSize * 0.52, 5);
    expect(r.overflow).toBe(false);
    expect(snapToTarget(comb, { zoom: 1, text: '1234567' }).overflow).toBe(true);
    const pos = combGlyphPositions('123', comb, 12);
    expect(pos).toHaveLength(3);
    expect(pos[1]!.x - pos[0]!.x).toBeCloseTo(140 / 6);
    expect(combGlyphPositions('1234567890', comb, 12)).toHaveLength(6);
  });

  it('checkbox: centered mark', () => {
    const cb = mk({ shape: 'checkbox', rect: { x: 10, y: 20, w: 10, h: 10 }, baselineY: 28, suggestedFontSize: 8 });
    expect(snapToTarget(cb, { zoom: 1 }).center).toEqual({ x: 15, y: 25 });
  });

  it('snap() combines find + compute', () => {
    expect(snap({ x: 500, y: 500 }, [mk({})], { zoom: 1 })).toBeNull();
    const r = snap({ x: 120, y: 105, w: 30, h: 12 }, [mk({})], { zoom: 1 });
    expect(r!.target.id).toBe('t');
    expect(r!.distance).toBe(0);
  });
});
