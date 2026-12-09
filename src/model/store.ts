import { create } from 'zustand';
import { reorderObjects } from './order';
import type { ReorderMode } from './order';
import { emptyDoc } from './types';
import type { DocState, EditorObject } from './types';

/**
 * Immutable updates with plain spreads (no immer): the doc is a shallow tree
 * (objects keyed by id), so structural sharing is trivial by hand and we avoid a dependency
 * and proxy overhead on large `bytes`/data-URL payloads.
 */

export const HISTORY_LIMIT = 200;

export type ToolId = string;

export interface UiState {
  tool: ToolId;
  zoom: number;
  selection: string[];
  currentPageId: string | null;
}

interface HistoryEntry {
  label: string;
  doc: DocState;
}

export interface EditorState {
  doc: DocState;
  ui: UiState;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** Doc as it was before the first `preview()` of the current gesture, or null. */
  previewBase: DocState | null;

  /** Apply a change as one undoable step. Returns false if it changed nothing. */
  commit: (label: string, fn: (doc: DocState) => DocState) => boolean;
  /** Transient change (e.g. mid-drag). Not in history; the next `commit` records one step. */
  preview: (fn: (doc: DocState) => DocState) => void;
  /** Throw away an in-progress preview. */
  cancelPreview: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /** Replace the whole document and clear history (e.g. opening a file). */
  loadDoc: (doc: DocState) => void;

  addObject: (obj: EditorObject, label?: string) => void;
  updateObject: (id: string, patch: Partial<EditorObject>, label?: string) => void;
  removeObjects: (ids: string[], label?: string) => void;
  /** Add several objects as one undoable step. */
  addObjects: (objs: EditorObject[], label?: string) => void;
  /** Patch several objects as one undoable step. */
  updateObjects: (patches: Record<string, Partial<EditorObject>>, label?: string) => void;
  /** Change stacking order (z) of objects within their page. */
  reorder: (ids: string[], mode: ReorderMode, label?: string) => void;

  select: (ids: string[]) => void;
  setTool: (tool: ToolId) => void;
  setZoom: (zoom: number) => void;
  setCurrentPage: (pageId: string | null) => void;
}

const initialUi = (): UiState => ({
  tool: 'select',
  zoom: 1,
  selection: [],
  currentPageId: null,
});

/** Drop ids that no longer exist so selection never points at removed objects. */
function prune(selection: string[], doc: DocState): string[] {
  const kept = selection.filter((id) => id in doc.objects);
  return kept.length === selection.length ? selection : kept;
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  doc: emptyDoc(),
  ui: initialUi(),
  past: [],
  future: [],
  previewBase: null,

  commit: (label, fn) => {
    const { doc, previewBase, past, ui } = get();
    const base = previewBase ?? doc;
    const next = fn(doc);
    if (next === base) {
      // Nothing changed relative to the pre-gesture state.
      if (previewBase) set({ previewBase: null });
      return false;
    }
    set({
      doc: next,
      previewBase: null,
      past: [...past, { label, doc: base }].slice(-HISTORY_LIMIT),
      future: [],
      ui: { ...ui, selection: prune(ui.selection, next) },
    });
    return true;
  },

  preview: (fn) => {
    const { doc, previewBase } = get();
    set({ doc: fn(doc), previewBase: previewBase ?? doc });
  },

  cancelPreview: () => {
    const { previewBase } = get();
    if (previewBase) set({ doc: previewBase, previewBase: null });
  },

  undo: () => {
    const { past, future, doc, previewBase, ui } = get();
    // Pending preview is discarded first so the redo entry is the committed state.
    const current = previewBase ?? doc;
    const entry = past[past.length - 1];
    if (!entry) {
      if (previewBase) set({ doc: previewBase, previewBase: null });
      return;
    }
    set({
      doc: entry.doc,
      previewBase: null,
      past: past.slice(0, -1),
      future: [...future, { label: entry.label, doc: current }],
      ui: { ...ui, selection: prune(ui.selection, entry.doc) },
    });
  },

  redo: () => {
    const { past, future, doc, previewBase, ui } = get();
    const current = previewBase ?? doc;
    const entry = future[future.length - 1];
    if (!entry) return;
    set({
      doc: entry.doc,
      previewBase: null,
      past: [...past, { label: entry.label, doc: current }].slice(-HISTORY_LIMIT),
      future: future.slice(0, -1),
      ui: { ...ui, selection: prune(ui.selection, entry.doc) },
    });
  },

  canUndo: () => get().past.length > 0,
  canRedo: () => get().future.length > 0,

  loadDoc: (doc) =>
    set({ doc, past: [], future: [], previewBase: null, ui: { ...get().ui, selection: [] } }),

  addObject: (obj, label = 'Add object') =>
    get().commit(label, (doc) => ({ ...doc, objects: { ...doc.objects, [obj.id]: obj } })),

  updateObject: (id, patch, label = 'Edit object') =>
    get().commit(label, (doc) => {
      const existing = doc.objects[id];
      if (!existing) return doc;
      const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(
        (k) => !Object.is(existing[k as keyof EditorObject], patch[k]),
      );
      if (!changed) return doc;
      // The patch must not change `type`/`id`; callers pass fields valid for the existing member.
      const updated = {
        ...existing,
        ...patch,
        id: existing.id,
        type: existing.type,
      } as EditorObject;
      return { ...doc, objects: { ...doc.objects, [id]: updated } };
    }),

  removeObjects: (ids, label = 'Delete') =>
    get().commit(label, (doc) => {
      const present = ids.filter((id) => id in doc.objects);
      if (present.length === 0) return doc;
      const objects = { ...doc.objects };
      for (const id of present) delete objects[id];
      return { ...doc, objects };
    }),

  addObjects: (objs, label = 'Add objects') =>
    get().commit(label, (doc) => {
      if (objs.length === 0) return doc;
      const objects = { ...doc.objects };
      for (const o of objs) objects[o.id] = o;
      return { ...doc, objects };
    }),

  updateObjects: (patches, label = 'Edit objects') =>
    get().commit(label, (doc) => {
      let objects = doc.objects;
      for (const [id, patch] of Object.entries(patches)) {
        const existing = objects[id];
        if (!existing) continue;
        const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(
          (k) => !Object.is(existing[k as keyof EditorObject], patch[k]),
        );
        if (!changed) continue;
        if (objects === doc.objects) objects = { ...doc.objects };
        objects[id] = { ...existing, ...patch, id: existing.id, type: existing.type } as EditorObject;
      }
      return objects === doc.objects ? doc : { ...doc, objects };
    }),

  reorder: (ids, mode, label = 'Change order') =>
    get().commit(label, (doc) => {
      const objects = reorderObjects(doc.objects, ids, mode);
      return objects === doc.objects ? doc : { ...doc, objects };
    }),

  select: (ids) => set({ ui: { ...get().ui, selection: ids } }),
  setTool: (tool) => set({ ui: { ...get().ui, tool } }),
  setZoom: (zoom) => set({ ui: { ...get().ui, zoom } }),
  setCurrentPage: (pageId) => {
    if (get().ui.currentPageId !== pageId) set({ ui: { ...get().ui, currentPageId: pageId } });
  },
}));
