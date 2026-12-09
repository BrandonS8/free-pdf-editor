import { beforeEach, describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, useEditorStore } from './store';
import { emptyDoc } from './types';
import type { WhiteoutObject } from './types';

const whiteout = (id: string, over: Partial<WhiteoutObject> = {}): WhiteoutObject => ({
  id,
  pageId: 'p1',
  type: 'whiteout',
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  rotation: 0,
  opacity: 1,
  createdAt: 0,
  color: '#ffffff',
  ...over,
});

const s = () => useEditorStore.getState();
const ids = () => Object.keys(s().doc.objects).sort();

beforeEach(() => {
  useEditorStore.setState({
    doc: emptyDoc(),
    past: [],
    future: [],
    previewBase: null,
    ui: { tool: 'select', zoom: 1, selection: [], currentPageId: null },
  });
});

describe('commit / undo / redo', () => {
  it('starts with nothing to undo or redo', () => {
    expect(s().canUndo()).toBe(false);
    expect(s().canRedo()).toBe(false);
  });

  it('commit records one undo step and clears redo', () => {
    s().addObject(whiteout('a'));
    expect(ids()).toEqual(['a']);
    expect(s().canUndo()).toBe(true);
    s().undo();
    expect(ids()).toEqual([]);
    expect(s().canRedo()).toBe(true);
    s().addObject(whiteout('b'));
    expect(s().canRedo()).toBe(false);
  });

  it('undo and redo walk the history in order', () => {
    s().addObject(whiteout('a'));
    s().addObject(whiteout('b'));
    s().addObject(whiteout('c'));
    s().undo();
    s().undo();
    expect(ids()).toEqual(['a']);
    s().redo();
    expect(ids()).toEqual(['a', 'b']);
    s().redo();
    expect(ids()).toEqual(['a', 'b', 'c']);
    s().redo();
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  it('undo/redo on empty stacks are no-ops', () => {
    const before = s().doc;
    s().undo();
    s().redo();
    expect(s().doc).toBe(before);
  });

  it('a commit that returns the same doc is not recorded', () => {
    expect(s().commit('noop', (d) => d)).toBe(false);
    expect(s().canUndo()).toBe(false);
  });

  it('keeps the label of each history entry', () => {
    s().commit('Thing', (d) => ({ ...d, metadata: { title: 'x' } }));
    expect(s().past[0]?.label).toBe('Thing');
  });

  it('caps history at the limit, dropping the oldest', () => {
    for (let i = 0; i < HISTORY_LIMIT + 25; i++) {
      s().commit(`m${i}`, (d) => ({ ...d, metadata: { title: String(i) } }));
    }
    expect(s().past).toHaveLength(HISTORY_LIMIT);
    expect(s().past[0]?.label).toBe('m25');
    for (let i = 0; i < HISTORY_LIMIT; i++) s().undo();
    expect(s().canUndo()).toBe(false);
    expect(s().doc.metadata.title).toBe('24');
  });

  it('structurally shares unchanged parts between snapshots', () => {
    s().addObject(whiteout('a'));
    const before = s().doc;
    s().addObject(whiteout('b'));
    expect(s().doc.objects['a']).toBe(before.objects['a']);
    expect(s().doc.sources).toBe(before.sources);
  });
});

describe('preview', () => {
  it('changes the doc without touching history', () => {
    s().addObject(whiteout('a'));
    const pastLen = s().past.length;
    s().preview((d) => ({
      ...d,
      objects: { ...d.objects, a: whiteout('a', { x: 50 }) },
    }));
    expect(s().doc.objects['a']?.x).toBe(50);
    expect(s().past).toHaveLength(pastLen);
  });

  it('many previews then one commit make a single undo step back to the pre-drag state', () => {
    s().addObject(whiteout('a'));
    const pastLen = s().past.length;
    for (const x of [10, 20, 30]) {
      s().preview((d) => ({ ...d, objects: { ...d.objects, a: whiteout('a', { x }) } }));
    }
    s().commit('Move', (d) => d);
    expect(s().past).toHaveLength(pastLen + 1);
    expect(s().doc.objects['a']?.x).toBe(30);
    expect(s().previewBase).toBeNull();
    s().undo();
    expect(s().doc.objects['a']?.x).toBe(0);
  });

  it('cancelPreview restores the pre-gesture doc', () => {
    s().addObject(whiteout('a'));
    s().preview((d) => ({ ...d, objects: { ...d.objects, a: whiteout('a', { x: 99 }) } }));
    s().cancelPreview();
    expect(s().doc.objects['a']?.x).toBe(0);
    expect(s().previewBase).toBeNull();
  });

  it('a preview that ends back at the base records nothing', () => {
    s().addObject(whiteout('a'));
    const base = s().doc;
    s().preview((d) => ({ ...d, objects: { ...d.objects, a: whiteout('a', { x: 5 }) } }));
    s().cancelPreview();
    expect(s().commit('noop', (d) => d)).toBe(false);
    expect(s().doc).toBe(base);
  });

  it('undo during a preview discards it and steps back from the committed state', () => {
    s().addObject(whiteout('a'));
    s().addObject(whiteout('b'));
    s().preview((d) => ({ ...d, objects: { ...d.objects, a: whiteout('a', { x: 7 }) } }));
    s().undo();
    expect(ids()).toEqual(['a']);
    expect(s().doc.objects['a']?.x).toBe(0);
    s().redo();
    expect(ids()).toEqual(['a', 'b']);
    expect(s().doc.objects['a']?.x).toBe(0);
  });
});

describe('object actions', () => {
  it('addObject / updateObject / removeObjects are each undoable', () => {
    s().addObject(whiteout('a'));
    s().updateObject('a', { x: 42, color: '#000000' } as Partial<WhiteoutObject>);
    expect(s().doc.objects['a']?.x).toBe(42);
    s().removeObjects(['a']);
    expect(ids()).toEqual([]);
    s().undo();
    expect(s().doc.objects['a']?.x).toBe(42);
    s().undo();
    expect(s().doc.objects['a']?.x).toBe(0);
    s().undo();
    expect(ids()).toEqual([]);
  });

  it('updateObject cannot change id or type', () => {
    s().addObject(whiteout('a'));
    s().updateObject('a', { id: 'zzz', type: 'ink' } as unknown as Partial<WhiteoutObject>);
    expect(s().doc.objects['a']?.type).toBe('whiteout');
    expect(s().doc.objects['zzz']).toBeUndefined();
  });

  it('updateObject on a missing id or with identical values is not recorded', () => {
    s().addObject(whiteout('a'));
    const n = s().past.length;
    s().updateObject('missing', { x: 1 });
    s().updateObject('a', { x: 0 });
    expect(s().past).toHaveLength(n);
  });

  it('removeObjects removes many at once as one step and ignores unknown ids', () => {
    s().addObject(whiteout('a'));
    s().addObject(whiteout('b'));
    s().addObject(whiteout('c'));
    const n = s().past.length;
    s().removeObjects(['a', 'c', 'nope']);
    expect(ids()).toEqual(['b']);
    expect(s().past).toHaveLength(n + 1);
    s().removeObjects(['nope']);
    expect(s().past).toHaveLength(n + 1);
  });

  it('prunes removed objects from the selection, and on undo', () => {
    s().addObject(whiteout('a'));
    s().addObject(whiteout('b'));
    s().select(['a', 'b']);
    s().removeObjects(['a']);
    expect(s().ui.selection).toEqual(['b']);
    s().select(['b']);
    s().undo();
    s().undo();
    expect(s().ui.selection).toEqual([]);
  });

  it('select replaces the selection', () => {
    s().select(['x']);
    expect(s().ui.selection).toEqual(['x']);
    s().select([]);
    expect(s().ui.selection).toEqual([]);
  });

  it('loadDoc replaces the doc and clears history', () => {
    s().addObject(whiteout('a'));
    s().loadDoc(emptyDoc());
    expect(ids()).toEqual([]);
    expect(s().canUndo()).toBe(false);
    expect(s().canRedo()).toBe(false);
  });
});
