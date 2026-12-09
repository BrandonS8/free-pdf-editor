import { useEditorStore } from '../model/store';
import { pageObjects } from '../model/order';
import type { ReorderMode } from '../model/order';
import type { EditorObject } from '../model/types';
import {
  PASTE_OFFSET,
  clipboardIsEmpty,
  clipboardObjects,
  cloneObjects,
  copyToClipboard,
  nextPasteIndex,
} from './clipboard';
import { translateObject } from './select/math';

/** Editing commands shared by keyboard shortcuts and the properties panel. */

const st = () => useEditorStore.getState();

export function selectedObjects(): EditorObject[] {
  const { doc, ui } = st();
  return ui.selection.map((id) => doc.objects[id]).filter((o): o is EditorObject => !!o);
}

/** Ids of the current selection that are not locked. */
const editable = (): EditorObject[] => selectedObjects().filter((o) => !o.locked);

export function deleteSelection(): void {
  const objs = editable();
  if (objs.length === 0) return;
  st().removeObjects(
    objs.map((o) => o.id),
    objs.length === 1 ? 'Delete object' : 'Delete objects',
  );
}

export function nudgeSelection(dx: number, dy: number): void {
  const objs = editable();
  if (objs.length === 0) return;
  st().commit('Move', (doc) => {
    const objects = { ...doc.objects };
    for (const o of objs) objects[o.id] = translateObject(doc.objects[o.id]!, dx, dy);
    return { ...doc, objects };
  });
}

export function copySelection(): void {
  const objs = selectedObjects();
  if (objs.length) copyToClipboard(objs);
}

export function cutSelection(): void {
  if (selectedObjects().length === 0) return;
  copySelection();
  deleteSelection();
}

export function duplicateSelection(): void {
  const objs = selectedObjects();
  if (objs.length === 0) return;
  const copies = cloneObjects(objs, { offset: PASTE_OFFSET });
  st().addObjects(copies, 'Duplicate');
  st().select(copies.map((c) => c.id));
}

/** Paste onto the current page (or the first page when none is current). */
export function pasteClipboard(): void {
  if (clipboardIsEmpty()) return;
  const { doc, ui } = st();
  const pageId = ui.currentPageId && doc.pages.some((p) => p.id === ui.currentPageId) ? ui.currentPageId : doc.pages[0]?.id;
  if (!pageId) return;
  const copies = cloneObjects(clipboardObjects(), { pageId, offset: PASTE_OFFSET * nextPasteIndex() });
  st().addObjects(copies, 'Paste');
  st().select(copies.map((c) => c.id));
}

export function selectAllOnPage(): void {
  const { doc, ui } = st();
  const pageId = ui.currentPageId ?? doc.pages[0]?.id;
  if (!pageId) return;
  st().select(pageObjects(doc, pageId).map((o) => o.id));
}

export function reorderSelection(mode: ReorderMode): void {
  const ids = st().ui.selection;
  if (ids.length) st().reorder(ids, mode);
}

/** Toggle lock on the selection: if every selected object is locked, unlock; else lock all. */
export function toggleLockSelection(): void {
  const objs = selectedObjects();
  if (objs.length === 0) return;
  const lock = !objs.every((o) => o.locked);
  const patches: Record<string, Partial<EditorObject>> = {};
  for (const o of objs) patches[o.id] = { locked: lock };
  st().updateObjects(patches, lock ? 'Lock' : 'Unlock');
}

export function setSelectionOpacity(opacity: number, commit: boolean): void {
  const objs = selectedObjects();
  if (objs.length === 0) return;
  const o = Math.min(1, Math.max(0, opacity));
  if (!commit) {
    st().preview((doc) => {
      const objects = { ...doc.objects };
      for (const s of objs) objects[s.id] = { ...doc.objects[s.id]!, opacity: o } as EditorObject;
      return { ...doc, objects };
    });
    return;
  }
  st().commit('Change opacity', (doc) => {
    const objects = { ...doc.objects };
    let changed = false;
    for (const s of objs) {
      const cur = doc.objects[s.id];
      if (cur && cur.opacity !== o) {
        objects[s.id] = { ...cur, opacity: o } as EditorObject;
        changed = true;
      }
    }
    return changed ? { ...doc, objects } : doc;
  });
}
