/**
 * Document-level text operations: creating, refitting, live-editing and finishing text
 * objects. Sizes come from the shared layout so the box always matches the exported text.
 */
import { nanoid } from 'nanoid';
import { fitAutoBox, layoutText } from '../../core/text/layout';
import { screenMetrics } from '../../core/text/measure';
import { normalizeRuns, plainText, styleOf } from '../../core/text/runs';
import type { RunStyle } from '../../core/text/runs';
import { useEditorStore } from '../../model/store';
import type { DocState, TextObject, TextRun } from '../../model/types';
import { useTextStore } from './textStore';

const store = () => useEditorStore.getState();
const PAGE_MARGIN = 2;

export interface NewTextInit {
  pageId: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  runs?: TextRun[];
  style?: RunStyle;
  align?: TextObject['align'];
  lineHeight?: number;
  padding?: number;
  autoWidth?: boolean;
  autoFit?: boolean;
  snapTargetId?: string;
  comb?: TextObject['comb'];
}

/** A new text object with defaults from the text tool's current formatting. */
export function makeTextObject(init: NewTextInit): TextObject {
  const d = useTextStore.getState().defaults;
  const style = init.style ?? d.style;
  const runs = init.runs ?? [{ ...style, text: '' }];
  const o: TextObject = {
    id: nanoid(),
    pageId: init.pageId,
    type: 'text',
    x: init.x,
    y: init.y,
    w: init.w ?? 20,
    h: init.h ?? style.fontSize * (init.lineHeight ?? d.lineHeight),
    rotation: 0,
    opacity: 1,
    createdAt: Date.now(),
    runs,
    align: init.align ?? d.align,
    lineHeight: init.lineHeight ?? d.lineHeight,
    background: null,
    border: null,
    padding: init.padding ?? 2,
    autoFit: init.autoFit ?? false,
  };
  if (init.autoWidth) o.autoWidth = true;
  if (init.snapTargetId) o.snapTargetId = init.snapTargetId;
  if (init.comb) o.comb = init.comb;
  return o;
}

/** Make sure fonts for `runs` are being loaded (screen metrics + CSS faces). */
export async function ensureRunFonts(runs: readonly TextRun[]): Promise<void> {
  const { ensureFontFace } = await import('../../core/fonts/service');
  const keys = runs.map((r) => ({ family: r.fontFamily, bold: r.bold, italic: r.italic }));
  await Promise.all([screenMetrics().ensure(keys), ...keys.map((k) => ensureFontFace(k.family, k.bold, k.italic))]);
}

/**
 * Resize a text object to its content: auto-width boxes follow the text (wrapping at the page
 * edge), other boxes grow taller when the text overflows (unless auto-fit shrinks the text).
 * `slack` widens auto-width boxes a little while editing so the browser never wraps early.
 */
export function refitObject(o: TextObject, pageWidth: number, slack = 0): TextObject {
  if (o.comb) return o;
  const measure = screenMetrics().measurer();
  if (o.autoWidth) {
    const maxW = Math.max(20, pageWidth - o.x - PAGE_MARGIN);
    const fit = fitAutoBox(o, measure, maxW);
    const w = Math.min(maxW, fit.w + slack);
    return w === o.w && fit.h === o.h ? o : { ...o, w, h: fit.h };
  }
  if (o.autoFit) return o;
  const pad = o.padding ?? 0;
  const need = layoutText(o, measure).contentHeight + pad * 2;
  return need > o.h + 0.01 ? { ...o, h: need } : o;
}

const pageWidthOf = (doc: DocState, pageId: string): number => doc.pages.find((p) => p.id === pageId)?.width ?? 612;

/** Replace the runs of a text object as a transient (preview) change, refitting its box. */
export function previewRuns(id: string, runs: TextRun[], slack = 0): void {
  store().preview((doc) => {
    const o = doc.objects[id];
    if (!o || o.type !== 'text') return doc;
    const next = refitObject({ ...o, runs }, pageWidthOf(doc, o.pageId), slack);
    return { ...doc, objects: { ...doc.objects, [id]: next } };
  });
}

/** Preview an object-level patch (align, padding, ...), refitting afterwards. */
export function previewObjectPatch(id: string, patch: Partial<TextObject>, slack = 0): void {
  store().preview((doc) => {
    const o = doc.objects[id];
    if (!o || o.type !== 'text') return doc;
    const next = refitObject({ ...o, ...patch } as TextObject, pageWidthOf(doc, o.pageId), slack);
    return { ...doc, objects: { ...doc.objects, [id]: next } };
  });
}

/** Commit patches to several text objects as one undo step (refits each). */
export function commitObjectPatches(
  patches: Record<string, (o: TextObject) => Partial<TextObject>>,
  label = 'Format text',
): void {
  store().commit(label, (doc) => {
    let objects = doc.objects;
    for (const [id, fn] of Object.entries(patches)) {
      const o = objects[id];
      if (!o || o.type !== 'text') continue;
      const patch = fn(o);
      const next = refitObject({ ...o, ...patch, runs: patch.runs ? normalizeRuns(patch.runs) : o.runs }, pageWidthOf(doc, o.pageId));
      if (next === o) continue;
      if (objects === doc.objects) objects = { ...doc.objects };
      objects[id] = next;
    }
    return objects === doc.objects ? doc : { ...doc, objects };
  });
}

/** Start in-place editing. `created` objects are removed again when left empty. */
export function startEditing(id: string, created = false): void {
  const o = store().doc.objects[id];
  if (!o || o.type !== 'text' || o.locked) return;
  const cur = useTextStore.getState().editing;
  if (cur && cur.id === id) return;
  finishEditing();
  if (store().ui.tool !== 'text') store().select([id]);
  useTextStore.getState().setEditing({ id, pageId: o.pageId, created });
}

/** Add a freshly made object as a transient change and start editing it. */
export function addAndEdit(o: TextObject): void {
  store().preview((doc) => ({ ...doc, objects: { ...doc.objects, [o.id]: o } }));
  void ensureRunFonts(o.runs);
  startEditing(o.id, true);
}

/** Leave edit mode: commit one undo step, or drop the box when it ended up empty. */
export function finishEditing(): void {
  const ts = useTextStore.getState();
  const ed = ts.editing;
  if (!ed) return;
  ts.setEditing(null);
  const st = store();
  const o = st.doc.objects[ed.id];
  if (!o || o.type !== 'text') {
    st.cancelPreview();
    return;
  }
  if (plainText(o.runs).trim() === '') {
    if (ed.created) st.cancelPreview();
    else st.commit('Delete text', (doc) => {
      const objects = { ...doc.objects };
      delete objects[ed.id];
      return { ...doc, objects };
    });
    st.select([]);
    return;
  }
  // Final, tight refit (editing used a little slack).
  const done = refitObject({ ...o, runs: normalizeRuns(o.runs) }, pageWidthOf(st.doc, o.pageId));
  st.preview((doc) => ({ ...doc, objects: { ...doc.objects, [o.id]: done } }));
  st.commit(ed.created ? 'Add text' : 'Edit text', (doc) => doc);
  if (st.ui.tool === 'text') st.select([]);
}

/** First run's style, for chrome that shows one font/size. */
export const firstStyle = (o: TextObject): RunStyle => styleOf(o.runs[0] ?? { ...useTextStore.getState().defaults.style, text: '' });
