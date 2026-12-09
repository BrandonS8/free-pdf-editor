import { describe, expect, it } from 'vitest';
import { pdfToScreen } from '../../core/geometry';
import type { PageGeometry } from '../../core/geometry';
import { quadCorners } from '../../core/shapes';
import { buildMarkup, clientRectsToQuads, looksVertical, mergeLineRects, quadsBounds, rectQuad, textRotationFor } from './quads';
import type { ScreenRect } from './quads';

const r = (left: number, top: number, right: number, bottom: number): ScreenRect => ({ left, top, right, bottom });

describe('mergeLineRects', () => {
  it('merges word rects on one line and keeps separate lines apart', () => {
    const out = mergeLineRects([r(10, 10, 40, 22), r(44, 10, 80, 22), r(10, 30, 50, 42), r(54, 30, 90, 42)]);
    expect(out).toEqual([r(10, 10, 80, 22), r(10, 30, 90, 42)]);
  });

  it('drops rects nested inside others and tiny slivers', () => {
    const out = mergeLineRects([r(10, 10, 100, 22), r(20, 11, 60, 21), r(30, 10, 30.2, 22)]);
    expect(out).toEqual([r(10, 10, 100, 22)]);
  });

  it('does not bridge a wide gap (columns)', () => {
    const out = mergeLineRects([r(10, 10, 60, 22), r(200, 10, 260, 22)]);
    expect(out).toHaveLength(2);
  });

  it('tolerates slightly different heights on a line (superscripts)', () => {
    const out = mergeLineRects([r(10, 10, 50, 22), r(50, 8, 60, 18)]);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual(r(10, 8, 60, 22));
  });

  it('works for vertical lines of text (view rotated)', () => {
    const rects = [r(10, 10, 22, 40), r(10, 44, 22, 80), r(30, 10, 42, 60)];
    expect(looksVertical(rects)).toBe(true);
    const out = mergeLineRects(rects);
    expect(out).toEqual([r(10, 10, 22, 80), r(30, 10, 42, 60)]);
  });
});

const geometry = (rotation: 0 | 90 | 180 | 270): PageGeometry => ({ width: 200, height: 300, rotation });

describe('clientRectsToQuads', () => {
  it('maps client rects to model space at rotation 0 with an offset page and zoom', () => {
    // page at client (100, 50), 2 screen px per point
    const quads = clientRectsToQuads([r(120, 70, 200, 94)], { pageRect: { left: 100, top: 50 }, geometry: geometry(0), scale: 2 });
    expect(quads).toHaveLength(1);
    expect(quads[0]).toEqual([
      { x: 10, y: 10 },
      { x: 50, y: 10 },
      { x: 50, y: 22 },
      { x: 10, y: 22 },
    ]);
    expect(quadsBounds(quads)).toEqual({ x: 10, y: 10, w: 40, h: 12 });
  });

  it('round-trips through the page transform for every rotation', () => {
    for (const rot of [0, 90, 180, 270] as const) {
      const g = geometry(rot);
      // A model rect, drawn to screen at scale 1.5, then read back.
      const model = rectQuad(30, 40, 60, 12);
      const scr = model.map((p) => pdfToScreen(p, g, 1.5));
      const left = Math.min(...scr.map((p) => p.x));
      const right = Math.max(...scr.map((p) => p.x));
      const top = Math.min(...scr.map((p) => p.y));
      const bottom = Math.max(...scr.map((p) => p.y));
      const quads = clientRectsToQuads([r(left + 20, top + 10, right + 20, bottom + 10)], { pageRect: { left: 20, top: 10 }, geometry: g, scale: 1.5 });
      expect(quads).toHaveLength(1);
      const b = quadsBounds(quads);
      expect(b.x).toBeCloseTo(30, 6);
      expect(b.y).toBeCloseTo(40, 6);
      expect(b.w).toBeCloseTo(60, 6);
      expect(b.h).toBeCloseTo(12, 6);
    }
  });

  it('keeps the baseline edge on the text side for a 90-degree rotated view', () => {
    // Upright text on a page displayed rotated 90 deg: lines run top-to-bottom on screen.
    const g = geometry(90);
    const quads = clientRectsToQuads([r(10, 10, 22, 90)], { pageRect: { left: 0, top: 0 }, geometry: g, scale: 1 });
    const q = quadCorners(quads[0]!);
    // On screen the glyph tops point right, so the model "top" corners are the screen-right ones,
    // and the baseline edge (bl -> br) is the screen-left edge: screen x = 10.
    const blScreen = pdfToScreen(q.bl, g, 1);
    const brScreen = pdfToScreen(q.br, g, 1);
    expect(blScreen.x).toBeCloseTo(10);
    expect(brScreen.x).toBeCloseTo(10);
    expect(Math.abs(blScreen.y - brScreen.y)).toBeCloseTo(80);
  });

  it('keeps text orientation for upright text at rotation 0 and 180', () => {
    for (const rot of [0, 180] as const) {
      const g = geometry(rot);
      const quads = clientRectsToQuads([r(10, 10, 90, 22)], { pageRect: { left: 0, top: 0 }, geometry: g, scale: 1 });
      const q = quadCorners(quads[0]!);
      const bl = pdfToScreen(q.bl, g, 1);
      const br = pdfToScreen(q.br, g, 1);
      // Baseline edge is the screen-bottom edge only for rotation 0; for 180 the text is upside down
      // (the rotation says so) and its baseline is the screen-top edge.
      expect(bl.y).toBeCloseTo(rot === 0 ? 22 : 10);
      expect(br.y).toBeCloseTo(rot === 0 ? 22 : 10);
    }
  });

  it('returns no quads for no rects', () => {
    expect(clientRectsToQuads([], { pageRect: { left: 0, top: 0 }, geometry: geometry(0), scale: 1 })).toEqual([]);
  });
});

describe('textRotationFor', () => {
  it('follows the page rotation when line direction agrees, else turns a quarter', () => {
    expect(textRotationFor(0, false)).toBe(0);
    expect(textRotationFor(90, true)).toBe(90);
    expect(textRotationFor(0, true)).toBe(90);
    expect(textRotationFor(90, false)).toBe(180);
  });
});

describe('buildMarkup', () => {
  it('computes the bounding box and optional fields', () => {
    const q = rectQuad(10, 20, 30, 12);
    const m = buildMarkup({ id: 'm', pageId: 'p', kind: 'highlight', quads: [q], color: '#ff0', text: 'hi', author: 'Ann', now: 5 });
    expect(m).toMatchObject({ type: 'markup', markup: 'highlight', x: 10, y: 20, w: 30, h: 12, text: 'hi', author: 'Ann', createdAt: 5, rotation: 0, opacity: 0.45 });
    expect(buildMarkup({ id: 'u', pageId: 'p', kind: 'underline', quads: [q], color: '#f00' }).opacity).toBe(1);
  });
});
