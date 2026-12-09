import { describe, expect, it } from 'vitest';
import {
  CUSTOM_TEXT_ID,
  STAMP_PRESETS,
  boxAround,
  expandTokens,
  formatStampDate,
  formatStampTime,
  resolveStamp,
  stampObject,
  stampSize,
  stampSubtitle,
} from './stamps';
import type { StampChoice } from './stamps';

const now = new Date(2026, 11, 9, 14, 5, 0);
const ctx = { now, user: 'Ann Lee' };
const measure = (t: string, bold: boolean): number => t.length * (bold ? 0.6 : 0.5);

describe('stamp tokens', () => {
  it('formats date and time without locale dependence', () => {
    expect(formatStampDate(now)).toBe('9 Dec 2026');
    expect(formatStampTime(now)).toBe('14:05');
    expect(formatStampTime(new Date(2026, 0, 2, 3, 4))).toBe('03:04');
  });

  it('expands {date} {time} {datetime} {user} (case-insensitive) and leaves unknown tokens', () => {
    expect(expandTokens('Received {date}', ctx)).toBe('Received 9 Dec 2026');
    expect(expandTokens('{TIME} by {user} at {datetime} {other}', ctx)).toBe('14:05 by Ann Lee at 9 Dec 2026 14:05 {other}');
  });

  it('builds the subtitle line from the toggles', () => {
    expect(stampSubtitle({ date: false, time: false, user: false }, ctx)).toBe('');
    expect(stampSubtitle({ date: true, time: false, user: false }, ctx)).toBe('9 Dec 2026');
    expect(stampSubtitle({ date: true, time: true, user: true }, ctx)).toBe('9 Dec 2026 14:05 - Ann Lee');
    expect(stampSubtitle({ date: false, time: false, user: true }, ctx)).toBe('Ann Lee');
  });
});

const choice = (over: Partial<StampChoice>): StampChoice => ({
  id: 'approved',
  images: [],
  customText: 'Reviewed {date}',
  color: null,
  subtitle: { date: false, time: false, user: false },
  ...over,
});

describe('resolveStamp', () => {
  it('has the standard stamps', () => {
    const labels = STAMP_PRESETS.map((p) => p.label);
    for (const l of ['Approved', 'Rejected', 'Draft', 'Confidential', 'Final', 'Reviewed', 'Received', 'Void', 'For Comment', 'Not Approved', 'Sign Here']) {
      expect(labels).toContain(l);
    }
  });

  it('resolves presets with their colour and optional subtitle', () => {
    expect(resolveStamp(choice({}), ctx)).toEqual({ label: 'Approved', color: '#2e7d32', preset: 'approved' });
    expect(resolveStamp(choice({ subtitle: { date: true, time: true, user: true } }), ctx)).toMatchObject({ subtitle: '9 Dec 2026 14:05 - Ann Lee' });
    expect(resolveStamp(choice({ color: '#000000' }), ctx)?.color).toBe('#000000');
  });

  it('Received stamps carry the date line once', () => {
    expect(resolveStamp(choice({ id: 'received' }), ctx)).toMatchObject({ label: 'Received', subtitle: '9 Dec 2026' });
    expect(resolveStamp(choice({ id: 'received', subtitle: { date: true, time: false, user: false } }), ctx)?.subtitle).toBe('9 Dec 2026');
    expect(resolveStamp(choice({ id: 'received', subtitle: { date: false, time: false, user: true } }), ctx)?.subtitle).toBe('9 Dec 2026 - Ann Lee');
  });

  it('expands tokens in custom text and rejects empty text', () => {
    expect(resolveStamp(choice({ id: CUSTOM_TEXT_ID }), ctx)).toMatchObject({ label: 'Reviewed 9 Dec 2026' });
    expect(resolveStamp(choice({ id: CUSTOM_TEXT_ID, customText: '   ' }), ctx)).toBeNull();
    expect(resolveStamp(choice({ id: 'nope' }), ctx)).toBeNull();
  });

  it('resolves saved image stamps', () => {
    const images = [{ id: 'img1', name: 'Logo', dataUrl: 'data:image/png;base64,AAAA', width: 200, height: 100, createdAt: 1 }];
    expect(resolveStamp(choice({ id: 'img1', images }), ctx)).toEqual({ label: 'Logo', color: '#000000', dataUrl: 'data:image/png;base64,AAAA', aspect: 0.5 });
  });
});

describe('stamp sizing and placement', () => {
  it('is taller with a subtitle and widens for long labels, within limits', () => {
    const a = stampSize({ label: 'Ok' }, measure);
    const b = stampSize({ label: 'Ok', subtitle: '9 Dec 2026' }, measure);
    const c = stampSize({ label: 'A very long stamp label here' }, measure);
    expect(b.h).toBeGreaterThan(a.h);
    expect(a.w).toBe(96);
    expect(c.w).toBeGreaterThan(a.w);
    expect(c.w).toBeLessThanOrEqual(320);
  });

  it('centres the box on the point and clamps it inside the page', () => {
    expect(boxAround({ x: 100, y: 100 }, { w: 40, h: 20 }, { width: 200, height: 300 })).toEqual({ x: 80, y: 90, w: 40, h: 20 });
    expect(boxAround({ x: 0, y: 0 }, { w: 40, h: 20 }, { width: 200, height: 300 })).toMatchObject({ x: 0, y: 0 });
    expect(boxAround({ x: 199, y: 299 }, { w: 40, h: 20 }, { width: 200, height: 300 })).toMatchObject({ x: 160, y: 280 });
  });

  it('builds a stamp object', () => {
    const o = stampObject({ label: 'Draft', color: '#1565c0', preset: 'draft', subtitle: 'x' }, 'p1', { x: 100, y: 100 }, { width: 200, height: 300 }, { id: 's', now: 9 });
    expect(o).toMatchObject({ id: 's', type: 'stamp', pageId: 'p1', label: 'Draft', preset: 'draft', subtitle: 'x', createdAt: 9 });
    const img = stampObject({ label: 'Logo', color: '#000', dataUrl: 'data:image/png;base64,AA', aspect: 0.5 }, 'p1', { x: 100, y: 100 }, { width: 200, height: 300 });
    expect(img.w).toBe(140);
    expect(img.h).toBe(70);
  });
});
