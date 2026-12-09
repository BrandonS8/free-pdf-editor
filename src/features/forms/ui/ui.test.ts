import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => mem.get(k),
  set: async (k: string, v: unknown) => void mem.set(k, v),
  del: async (k: string) => void mem.delete(k),
}));

import { adjacentTarget, fieldTabOrder, readingOrder } from './order';
import { profileHasData, useProfileStore } from './profileStore';
import { suggestForTarget } from '../autofill';
import type { FieldTarget, FormFieldInfo } from '../types';
import { snapToTarget, combGlyphPositions } from '../snap';

const T = (id: string, x: number, y: number, extra: Partial<FieldTarget> = {}): FieldTarget => ({
  id, pageIndex: 0, rect: { x, y, w: 100, h: 14 }, shape: 'underline', kind: 'generic', label: '', baselineY: y + 12, suggestedFontSize: 10, ...extra,
});

describe('tab order', () => {
  it('orders targets in reading order, rows then columns', () => {
    const ts = [T('c', 200, 100), T('b', 10, 101), T('a', 10, 20), T('d', 10, 140)];
    expect(readingOrder(ts).map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('finds next/previous, skipping checkboxes', () => {
    const ts = [T('a', 10, 20), T('k', 10, 60, { shape: 'checkbox' }), T('b', 10, 100)];
    expect(adjacentTarget(ts, { id: 'a', x: 0, y: 0 }, 1)?.id).toBe('b');
    expect(adjacentTarget(ts, { id: 'b', x: 0, y: 0 }, -1)?.id).toBe('a');
    expect(adjacentTarget(ts, { id: 'b', x: 0, y: 0 }, 1)).toBeNull();
    expect(adjacentTarget(ts, { x: 10, y: 30 }, 1)?.id).toBe('b');
  });
  it('keeps AcroForm fields in page then annotation order', () => {
    const f = (name: string, pageIndex: number) => ({ name, pageIndex }) as FormFieldInfo;
    expect(fieldTabOrder([f('x', 1), f('a', 0), f('b', 0)]).map((x) => x.name)).toEqual(['a', 'b', 'x']);
  });
});

describe('comb and autofill', () => {
  it('snaps comb targets to per-cell positions', () => {
    const t = T('z', 100, 50, { shape: 'comb', comb: 5, rect: { x: 100, y: 50, w: 100, h: 16 } });
    const s = snapToTarget(t, { zoom: 1, text: '123' });
    expect(s.comb).toMatchObject({ cells: 5, cellWidth: 20 });
    const g = combGlyphPositions('123', t, 10, () => 6);
    expect(g.map((x) => x.x)).toEqual([107, 127, 147]);
  });
  it('suggests per kind and trims comb values', () => {
    const p = { fullName: 'Ada Lovelace', zip: '12-345-678', email: 'a@b.c' };
    expect(suggestForTarget(T('n', 0, 0, { kind: 'name' }), p)).toBe('Ada Lovelace');
    expect(suggestForTarget(T('z', 0, 0, { kind: 'zip', comb: 5 }), p)).toBe('12345');
    expect(suggestForTarget(T('d', 0, 0, { kind: 'date' }), p, new Date(2026, 11, 9), 'en-US')).toBe('12/09/2026');
    expect(suggestForTarget(T('c', 0, 0, { shape: 'checkbox', kind: 'name' }), p)).toBeUndefined();
  });
});

describe('profile persistence', () => {
  beforeEach(() => mem.clear());
  it('saves to fpe:profile:v1 and loads back', async () => {
    expect(profileHasData(useProfileStore.getState().profile)).toBe(false);
    await useProfileStore.getState().save({ ...useProfileStore.getState().profile, fullName: 'Ada', email: 'a@b.c' });
    expect((mem.get('fpe:profile:v1') as { fullName: string }).fullName).toBe('Ada');
    useProfileStore.setState({ loaded: false, profile: { ...useProfileStore.getState().profile, fullName: '' } });
    await useProfileStore.getState().load();
    expect(useProfileStore.getState().profile.fullName).toBe('Ada');
  });
});
