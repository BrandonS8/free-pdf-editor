import { describe, expect, it } from 'vitest';
import { describeLink, linkObject, parseLinkTarget } from './links';

describe('parseLinkTarget', () => {
  it('accepts a safe URL (and clears the page)', () => {
    expect(parseLinkTarget('example.com', '', 5)).toEqual({ ok: true, patch: { url: 'https://example.com/', page: undefined } });
    expect(parseLinkTarget('mailto:a@b.co', '3', 5)).toEqual({ ok: true, patch: { url: 'mailto:a@b.co', page: undefined } });
  });

  it('rejects unsafe URLs even when a page is given', () => {
    expect(parseLinkTarget('javascript:alert(1)', '2', 5)).toEqual({ ok: false, error: 'url' });
  });

  it('stores page numbers 0-based and validates the range', () => {
    expect(parseLinkTarget('', '3', 5)).toEqual({ ok: true, patch: { url: undefined, page: 2 } });
    expect(parseLinkTarget('', '0', 5)).toEqual({ ok: false, error: 'page' });
    expect(parseLinkTarget('', '6', 5)).toEqual({ ok: false, error: 'page' });
    expect(parseLinkTarget('', '1.5', 5)).toEqual({ ok: false, error: 'page' });
    expect(parseLinkTarget('', 'x', 5)).toEqual({ ok: false, error: 'page' });
  });

  it('requires something', () => {
    expect(parseLinkTarget(' ', ' ', 5)).toEqual({ ok: false, error: 'empty' });
  });
});

describe('link objects', () => {
  it('enforces a minimum size and describes targets', () => {
    const o = linkObject('p', { x: 1, y: 2, w: 1, h: 100 }, { id: 'l', now: 1 });
    expect(o).toMatchObject({ id: 'l', type: 'link', w: 6, h: 100 });
    expect(describeLink({ url: 'https://a.b/' })).toBe('https://a.b/');
    expect(describeLink({ page: 2 })).toBe('Page 3');
    expect(describeLink({})).toBe('');
  });
});
