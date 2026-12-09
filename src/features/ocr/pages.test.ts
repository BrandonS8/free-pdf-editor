import { describe, expect, it } from 'vitest';
import { hasImageOps, MIN_TEXT_CHARS, needsOcr, selectPages } from './pages';
import type { PageTextInfo } from './pages';

const page = (over: Partial<PageTextInfo> = {}): PageTextInfo => ({
  chars: 0,
  hasImages: true,
  renderable: true,
  recognized: false,
  ...over,
});

describe('needsOcr', () => {
  it('flags image pages with (almost) no text', () => {
    expect(needsOcr(page())).toBe(true);
    expect(needsOcr(page({ chars: MIN_TEXT_CHARS - 1 }))).toBe(true);
  });
  it('skips text pages, pages without images, blank pages and recognized pages', () => {
    expect(needsOcr(page({ chars: MIN_TEXT_CHARS }))).toBe(false);
    expect(needsOcr(page({ hasImages: false }))).toBe(false);
    expect(needsOcr(page({ renderable: false }))).toBe(false);
    expect(needsOcr(page({ recognized: true }))).toBe(false);
  });
});

describe('selectPages', () => {
  const info = [page(), page({ chars: 500 }), page({ renderable: false, hasImages: false }), page({ hasImages: false }), page()];
  it('missing: only scanned pages without text', () => {
    expect(selectPages('missing', info)).toEqual({ ok: true, pages: [0, 4] });
  });
  it('all: every renderable page', () => {
    expect(selectPages('all', info)).toEqual({ ok: true, pages: [0, 1, 3, 4] });
  });
  it('range: parsed, and blank pages dropped', () => {
    expect(selectPages('range', info, '2-4')).toEqual({ ok: true, pages: [1, 3] });
    expect(selectPages('range', info, '3')).toMatchObject({ ok: false });
  });
  it('range: reports bad input', () => {
    expect(selectPages('range', info, '9')).toMatchObject({ ok: false });
    expect(selectPages('range', info, '')).toMatchObject({ ok: false });
  });
  it('explains when nothing qualifies', () => {
    const r = selectPages('missing', [page({ chars: 99 })]);
    expect(r).toMatchObject({ ok: false });
  });
});

describe('hasImageOps', () => {
  it('finds image paint operators', () => {
    const ops = new Set([85, 86]);
    expect(hasImageOps([1, 2, 85], ops)).toBe(true);
    expect(hasImageOps(Int32Array.from([1, 2, 3]), ops)).toBe(false);
  });
});
