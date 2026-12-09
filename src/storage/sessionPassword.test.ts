import { describe, expect, it } from 'vitest';
import { emptyDoc } from '../model/types';
import { makeSnapshot } from './session';

describe('session snapshot', () => {
  it('never contains source passwords', () => {
    const doc = {
      ...emptyDoc(),
      sources: { a: { id: 'a', name: 'a.pdf', bytes: new Uint8Array([1]), password: 'hunter2' } },
    };
    const snap = makeSnapshot(doc);
    expect(JSON.stringify(snap.sources)).not.toContain('hunter2');
    expect('password' in snap.sources['a']!).toBe(false);
    // The in-memory document keeps it (needed to export).
    expect(doc.sources.a.password).toBe('hunter2');
  });
});
