import { useEditorStore } from '../../model/store';

declare global {
  interface Window {
    __store?: typeof useEditorStore;
    /** Read-only state snapshot for end-to-end tests; only installed with `?e2e` in the URL. */
    __e2e?: { getState: () => E2eSnapshot };
  }
}

export interface E2eSnapshot {
  tool: string;
  selection: string[];
  pages: { id: string; width: number; height: number; rotation: number; source: string | null; sourceIndex: number }[];
  objects: Record<string, Record<string, unknown>>;
  formValues: Record<string, unknown>;
  canUndo: boolean;
  canRedo: boolean;
}

/** Plain-data snapshot (no PDF bytes or data URLs) that is safe to serialise out of the page. */
function snapshot(): E2eSnapshot {
  const s = useEditorStore.getState();
  const objects: Record<string, Record<string, unknown>> = {};
  for (const [id, o] of Object.entries(s.doc.objects)) {
    const copy: Record<string, unknown> = { ...o };
    if (typeof copy.dataUrl === 'string') copy.dataUrl = '[data-url]';
    objects[id] = copy;
  }
  return {
    tool: s.ui.tool,
    selection: [...s.ui.selection],
    pages: s.doc.pages.map((p) => ({
      id: p.id,
      width: p.width,
      height: p.height,
      rotation: p.rotation,
      source: p.source,
      sourceIndex: p.sourceIndex,
    })),
    objects,
    formValues: { ...(s.doc.formValues as Record<string, unknown>) },
    canUndo: s.past.length > 0,
    canRedo: s.future.length > 0,
  };
}

if (typeof window !== 'undefined') {
  /** Dev-only: expose the store on `window.__store` for console smoke tests. */
  if (import.meta.env.DEV) window.__store = useEditorStore;
  /** Production too, but only when the URL asks for it (`?e2e`); read-only snapshot. */
  if (new URLSearchParams(window.location.search).has('e2e')) window.__e2e = { getState: snapshot };
}
