import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => mem.get(k),
  set: async (k: string, v: unknown) => {
    mem.set(k, v);
  },
  del: async (k: string) => {
    mem.delete(k);
  },
}));

import { addSignature, defaultFor, deleteSignature, listSignatures, normalizeDefaults, setDefaultSignature, signaturesKey } from './storage';
import { kvStorageKey } from '../../storage/kv';
import type { SavedSignature } from './types';

const base = { color: '#111111', width: 10, height: 5, svgPath: 'M0 0L1 1' };

beforeEach(() => mem.clear());

describe('signature storage', () => {
  it('uses the fpe:signatures:v1 key', () => {
    expect(kvStorageKey(signaturesKey)).toBe('fpe:signatures:v1');
  });

  it('starts empty and adds records with id/createdAt; first of a kind becomes default', async () => {
    expect(await listSignatures()).toEqual([]);
    const list = await addSignature({ ...base, kind: 'signature' }, 100, 'a');
    expect(list).toEqual([expect.objectContaining({ id: 'a', createdAt: 100, kind: 'signature', isDefault: true })]);
    expect(mem.get('fpe:signatures:v1')).toEqual(list);
  });

  it('keeps one default per kind and lets a new one take over when asked', async () => {
    await addSignature({ ...base, kind: 'signature' }, 1, 'a');
    await addSignature({ ...base, kind: 'signature' }, 2, 'b');
    await addSignature({ ...base, kind: 'initials' }, 3, 'i');
    let list = await listSignatures();
    expect(defaultFor(list, 'signature')!.id).toBe('a');
    expect(defaultFor(list, 'initials')!.id).toBe('i');
    list = await addSignature({ ...base, kind: 'signature', makeDefault: true }, 4, 'c');
    expect(list.filter((s) => s.kind === 'signature' && s.isDefault).map((s) => s.id)).toEqual(['c']);
    expect(defaultFor(list, 'initials')!.id).toBe('i');
  });

  it('setDefault switches within a kind only', async () => {
    await addSignature({ ...base, kind: 'signature' }, 1, 'a');
    await addSignature({ ...base, kind: 'signature' }, 2, 'b');
    await addSignature({ ...base, kind: 'initials' }, 3, 'i');
    const list = await setDefaultSignature('b');
    expect(defaultFor(list, 'signature')!.id).toBe('b');
    expect(defaultFor(list, 'initials')!.id).toBe('i');
  });

  it('delete removes and promotes a new default', async () => {
    await addSignature({ ...base, kind: 'signature' }, 1, 'a');
    await addSignature({ ...base, kind: 'signature' }, 2, 'b');
    const list = await deleteSignature('a');
    expect(list.map((s) => s.id)).toEqual(['b']);
    expect(list[0]!.isDefault).toBe(true);
    expect(await deleteSignature('nope')).toHaveLength(1);
  });

  it('normalizeDefaults repairs corrupt data', () => {
    const mk = (id: string, isDefault?: boolean): SavedSignature => ({ ...base, id, kind: 'signature', createdAt: 1, ...(isDefault ? { isDefault } : {}) });
    const fixed = normalizeDefaults([mk('a', true), mk('b', true), mk('c')]);
    expect(fixed.filter((s) => s.isDefault).map((s) => s.id)).toEqual(['b']);
    const none = normalizeDefaults([mk('a'), mk('b')]);
    expect(none.filter((s) => s.isDefault).map((s) => s.id)).toEqual(['a']);
  });
});
