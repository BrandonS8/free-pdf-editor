import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = new Map<string, unknown>();
let failWith: unknown = null;
vi.mock('idb-keyval', () => ({
  get: async (k: string) => db.get(k),
  set: async (k: string, v: unknown) => {
    if (failWith) throw failWith;
    db.set(k, v);
  },
  del: async (k: string) => {
    db.delete(k);
  },
}));

import { useEditorStore } from '../model/store';
import { emptyDoc } from '../model/types';
import type { DocState } from '../model/types';
import { debounce } from './debounce';
import { isDirty, markClean, markDirty } from './dirty';
import { kvGet, kvKey, kvSet, kvStorageKey } from './kv';
import {
  SESSION_KEY,
  peekSession,
  restoreSession,
  saveSession,
  startAutosave,
  useSessionStatus,
  resetSaveWarning,
} from './session';

const docWithPage = (): DocState => ({
  ...emptyDoc(),
  sources: { s: { id: 's', name: 'a.pdf', bytes: new Uint8Array([1, 2, 3]) } },
  pages: [{ id: 'p1', source: 's', sourceIndex: 0, width: 100, height: 100, rotation: 0 }],
});

beforeEach(() => {
  db.clear();
  failWith = null;
  resetSaveWarning();
  useEditorStore.getState().loadDoc(emptyDoc());
  markClean();
});
afterEach(() => vi.useRealTimers());

describe('debounce', () => {
  it('coalesces calls, flushes and cancels', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 1500);
    d();
    d();
    vi.advanceTimersByTime(1499);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    d();
    d.flush();
    expect(fn).toHaveBeenCalledTimes(2);
    d();
    d.cancel();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('dirty tracking', () => {
  it('is dirty after a change, clean after markClean or undo', () => {
    const s = useEditorStore.getState();
    s.loadDoc(docWithPage());
    markClean();
    expect(isDirty()).toBe(false);
    s.commit('edit', (d) => ({ ...d, metadata: { title: 'x' } }));
    expect(isDirty()).toBe(true);
    s.undo();
    expect(isDirty()).toBe(false);
    s.commit('edit', (d) => ({ ...d, metadata: { title: 'y' } }));
    markClean();
    expect(isDirty()).toBe(false);
    markDirty();
    expect(isDirty()).toBe(true);
  });
  it('an empty document is never dirty', () => {
    expect(isDirty()).toBe(false);
  });
});

describe('session autosave', () => {
  it('saves 1.5s after the last change and clears when clean', async () => {
    vi.useFakeTimers();
    const s = useEditorStore.getState();
    s.loadDoc(docWithPage());
    markClean();
    const stop = startAutosave();
    s.commit('edit', (d) => ({ ...d, metadata: { title: 'x' } }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(db.has(SESSION_KEY)).toBe(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(db.has(SESSION_KEY)).toBe(true);
    markClean();
    await vi.advanceTimersByTimeAsync(10);
    expect(db.has(SESSION_KEY)).toBe(false);
    stop();
  });

  it('round-trips through restoreSession', async () => {
    const doc = { ...docWithPage(), metadata: { title: 'T' } };
    expect(await saveSession(doc)).toBe(true);
    expect((await peekSession())?.name).toBe('a.pdf');
    expect(await restoreSession()).toBe(true);
    const got = useEditorStore.getState().doc;
    expect(got.pages).toHaveLength(1);
    expect(got.metadata.title).toBe('T');
    expect(got.sources['s']?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(isDirty()).toBe(true);
  });

  it('warns once on quota errors and does not throw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failWith = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    expect(await saveSession(docWithPage())).toBe(false);
    expect(await saveSession(docWithPage())).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(useSessionStatus.getState().quotaExceeded).toBe(true);
    warn.mockRestore();
  });
});

describe('kv', () => {
  it('versions keys and falls back', async () => {
    const k = kvKey('profile', { a: '' }, 2);
    expect(kvStorageKey(k)).toBe('fpe:profile:v2');
    expect(await kvGet(k)).toEqual({ a: '' });
    expect(await kvSet(k, { a: 'x' })).toBe(true);
    expect(await kvGet(k)).toEqual({ a: 'x' });
    expect(await kvGet(kvKey('profile', { a: '' }, 3))).toEqual({ a: '' });
  });
});
