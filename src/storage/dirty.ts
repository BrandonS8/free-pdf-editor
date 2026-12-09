import { create } from 'zustand';
import { useEditorStore } from '../model/store';
import type { DocState } from '../model/types';

/**
 * Dirty = the document differs from the last saved/loaded one. Tracked by reference, so undoing
 * back to the saved state is clean again (the store keeps structural sharing across history).
 */
const useSavedMark = create<{ doc: DocState | null }>()(() => ({ doc: null }));

export function isDirtyDoc(doc: DocState, saved: DocState | null): boolean {
  return doc.pages.length > 0 && doc !== saved;
}

/** Record the current document as saved/loaded. Pass a doc to mark a specific snapshot. */
export function markClean(doc: DocState = useEditorStore.getState().doc): void {
  useSavedMark.setState({ doc });
}

/** Forget the saved mark: any open document counts as unsaved (e.g. after a restore). */
export function markDirty(): void {
  useSavedMark.setState({ doc: null });
}

export function isDirty(): boolean {
  return isDirtyDoc(useEditorStore.getState().doc, useSavedMark.getState().doc);
}

export function useIsDirty(): boolean {
  const saved = useSavedMark((s) => s.doc);
  return useEditorStore((s) => isDirtyDoc(s.doc, saved));
}

export function onDirtyChange(fn: (dirty: boolean) => void): () => void {
  let last = isDirty();
  const check = () => {
    const now = isDirty();
    if (now !== last) {
      last = now;
      fn(now);
    }
  };
  const a = useEditorStore.subscribe(check);
  const b = useSavedMark.subscribe(check);
  return () => {
    a();
    b();
  };
}
