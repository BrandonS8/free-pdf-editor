import { beforeEach, describe, expect, it } from 'vitest';
import { emptyDoc } from '../model/types';
import type { DocState, EditorObject, InkObject } from '../model/types';
import { useEditorStore } from '../model/store';
import {
  clearClipboard,
  clipboardIsEmpty,
  clipboardObjects,
  cloneObjects,
  copyToClipboard,
  nextPasteIndex,
} from './clipboard';
import {
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  pasteClipboard,
  reorderSelection,
  selectAllOnPage,
  toggleLockSelection,
} from './commands';

const wo = (id: string, pageId = 'p1', over: Partial<EditorObject> = {}): EditorObject =>
  ({
    id,
    pageId,
    type: 'whiteout',
    color: '#fff',
    x: 10,
    y: 20,
    w: 30,
    h: 40,
    rotation: 0,
    opacity: 1,
    createdAt: 100,
    ...over,
  }) as EditorObject;

const page = (id: string) => ({ id, source: null, sourceIndex: 0, width: 600, height: 800, rotation: 0 as const });

function load(...objs: EditorObject[]): void {
  const doc: DocState = {
    ...emptyDoc(),
    pages: [page('p1'), page('p2')],
    objects: Object.fromEntries(objs.map((o) => [o.id, o])),
  };
  useEditorStore.getState().loadDoc(doc);
  useEditorStore.getState().setCurrentPage('p1');
}
const objs = () => Object.values(useEditorStore.getState().doc.objects);

beforeEach(() => {
  clearClipboard();
});

describe('cloneObjects', () => {
  it('gives fresh ids, offsets, retargets the page, drops z/locked', () => {
    let n = 0;
    const out = cloneObjects([wo('a', 'p1', { z: 3, locked: true })], {
      pageId: 'p2',
      offset: 10,
      newId: () => `n${++n}`,
      now: 5000,
    });
    expect(out[0]).toMatchObject({ id: 'n1', pageId: 'p2', x: 20, y: 30, createdAt: 5000 });
    expect(out[0]).not.toHaveProperty('z');
    expect(out[0]).not.toHaveProperty('locked');
  });
  it('moves ink points with the copy', () => {
    const ink = { ...wo('i'), type: 'ink', color: '#000', width: 2, mode: 'pen', points: [[{ x: 1, y: 2, p: 1 }]] } as unknown as InkObject;
    const [c] = cloneObjects([ink], { offset: 10 }) as InkObject[];
    expect(c!.points[0]![0]).toEqual({ x: 11, y: 12, p: 1 });
  });
  it('keeps relative stacking of multiple copies', () => {
    const out = cloneObjects([wo('a'), wo('b')], { offset: 0, now: 10 });
    expect(out[1]!.createdAt).toBeGreaterThan(out[0]!.createdAt);
  });
});

describe('internal clipboard', () => {
  it('copy/paste counter resets on copy', () => {
    copyToClipboard([wo('a')]);
    expect(clipboardIsEmpty()).toBe(false);
    expect(clipboardObjects()).toHaveLength(1);
    expect(nextPasteIndex()).toBe(1);
    expect(nextPasteIndex()).toBe(2);
    copyToClipboard([wo('a')]);
    expect(nextPasteIndex()).toBe(1);
  });
});

describe('selection commands', () => {
  it('delete removes unlocked objects only, as one undo step', () => {
    load(wo('a'), wo('b', 'p1', { locked: true }));
    useEditorStore.getState().select(['a', 'b']);
    deleteSelection();
    expect(objs().map((o) => o.id)).toEqual(['b']);
    useEditorStore.getState().undo();
    expect(objs()).toHaveLength(2);
  });

  it('duplicate offsets and selects the copies', () => {
    load(wo('a'));
    useEditorStore.getState().select(['a']);
    duplicateSelection();
    expect(objs()).toHaveLength(2);
    const sel = useEditorStore.getState().ui.selection;
    expect(sel).toHaveLength(1);
    expect(sel[0]).not.toBe('a');
    expect(useEditorStore.getState().doc.objects[sel[0]!]).toMatchObject({ x: 20, y: 30 });
  });

  it('copy then paste onto the current page, offset grows per paste', () => {
    load(wo('a'));
    useEditorStore.getState().select(['a']);
    copySelection();
    useEditorStore.getState().setCurrentPage('p2');
    pasteClipboard();
    const first = useEditorStore.getState().ui.selection[0]!;
    expect(useEditorStore.getState().doc.objects[first]).toMatchObject({ pageId: 'p2', x: 20, y: 30 });
    pasteClipboard();
    const second = useEditorStore.getState().ui.selection[0]!;
    expect(useEditorStore.getState().doc.objects[second]).toMatchObject({ pageId: 'p2', x: 30, y: 40 });
    expect(objs()).toHaveLength(3);
  });

  it('paste with an empty clipboard does nothing', () => {
    load(wo('a'));
    pasteClipboard();
    expect(objs()).toHaveLength(1);
  });

  it('cut removes and keeps a copy for paste', () => {
    load(wo('a'));
    useEditorStore.getState().select(['a']);
    cutSelection();
    expect(objs()).toHaveLength(0);
    pasteClipboard();
    expect(objs()).toHaveLength(1);
  });

  it('nudge moves by the step, locked objects stay put', () => {
    load(wo('a'), wo('b', 'p1', { locked: true }));
    useEditorStore.getState().select(['a', 'b']);
    nudgeSelection(10, -1);
    const o = useEditorStore.getState().doc.objects;
    expect(o['a']).toMatchObject({ x: 20, y: 19 });
    expect(o['b']).toMatchObject({ x: 10, y: 20 });
  });

  it('select all targets the current page', () => {
    load(wo('a'), wo('b'), wo('c', 'p2'));
    selectAllOnPage();
    expect(useEditorStore.getState().ui.selection.sort()).toEqual(['a', 'b']);
  });

  it('lock toggles all, z-order reorders the selection', () => {
    load(wo('a', 'p1', { createdAt: 1 }), wo('b', 'p1', { createdAt: 2 }));
    useEditorStore.getState().select(['a']);
    toggleLockSelection();
    expect(useEditorStore.getState().doc.objects['a']!.locked).toBe(true);
    toggleLockSelection();
    expect(useEditorStore.getState().doc.objects['a']!.locked).toBe(false);
    reorderSelection('front');
    const o = useEditorStore.getState().doc.objects;
    expect(o['a']!.z!).toBeGreaterThan(o['b']!.z!);
  });
});
