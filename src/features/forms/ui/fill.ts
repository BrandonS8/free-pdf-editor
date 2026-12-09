/**
 * Placing text on detected form targets: snapped creation, checkbox marks, autofill and
 * Tab-to-next-field.
 */
import { topForBaseline } from '../../../core/text/layout';
import { screenMetrics } from '../../../core/text/measure';
import { normalizeRuns } from '../../../core/text/runs';
import type { RunStyle } from '../../../core/text/runs';
import { useEditorStore } from '../../../model/store';
import type { PageRef, TextObject } from '../../../model/types';
import { isText } from '../../../model/types';
import { addAndEdit, finishEditing, makeTextObject, refitObject, startEditing } from '../../text/ops';
import { useTextStore } from '../../text/textStore';
import { suggestForTarget } from '../autofill';
import { snapToTarget } from '../snap';
import type { FieldTarget } from '../types';
import { targetsFor } from './formsStore';
import { adjacentTarget } from './order';
import { useProfileStore } from './profileStore';

const store = () => useEditorStore.getState();

export const CHECK_GLYPH = '✓';
export const CROSS_GLYPH = '✗';
const DINGBATS = 'ZapfDingbats';

/** Text objects on `pageId` that were snapped to `targetId`. */
export function objectsOnTarget(pageId: string, targetId: string): TextObject[] {
  return Object.values(store().doc.objects).filter(
    (o): o is TextObject => isText(o) && o.pageId === pageId && o.snapTargetId === targetId,
  );
}

/** Width measurer in the shape `snap.ts` expects, backed by the real font metrics. */
function snapMeasure(style: RunStyle): (text: string, size: number) => number {
  const m = screenMetrics().measurer();
  return (text, size) => m({ ...style, text }, text, size).width;
}

/** Build a text object aligned to `target` (baseline on underlines, centred in boxes, comb cells). */
export function placeOnTarget(pageId: string, target: FieldTarget, text = ''): TextObject {
  const d = useTextStore.getState().defaults;
  const style = d.style;
  const lh = d.lineHeight;
  const snap = snapToTarget(target, {
    zoom: 1,
    text,
    measure: snapMeasure(style),
    preferredFontSize: style.fontSize,
  });
  const fs = snap.fontSize;
  const runStyle: RunStyle = { ...style, fontSize: fs };

  if (target.shape === 'checkbox' && snap.center) {
    const r = target.rect;
    const mark: RunStyle = { ...runStyle, fontFamily: DINGBATS, bold: false, italic: false };
    return makeTextObject({
      pageId,
      x: r.x,
      y: topForBaseline(snap.center.y + fs * 0.35, fs, 1),
      w: r.w,
      h: fs,
      runs: [{ ...mark, text }],
      style: mark,
      align: 'center',
      lineHeight: 1,
      padding: 0,
      snapTargetId: target.id,
    });
  }

  const y = topForBaseline(snap.baselineY, fs, lh);
  const tall = target.rect.h > fs * 2.6;
  const h = tall ? Math.max(fs * lh, target.rect.y + target.rect.h - y) : fs * lh;
  if (target.shape === 'comb' && snap.comb) {
    return makeTextObject({
      pageId,
      x: target.rect.x,
      y,
      w: target.rect.w,
      h,
      runs: [{ ...runStyle, text }],
      style: runStyle,
      align: 'left',
      lineHeight: lh,
      padding: 0,
      comb: { cells: snap.comb.cells, cellWidth: snap.comb.cellWidth },
      snapTargetId: target.id,
    });
  }
  return makeTextObject({
    pageId,
    x: snap.x,
    y,
    w: Math.max(4, snap.maxWidth),
    h,
    runs: [{ ...runStyle, text }],
    style: runStyle,
    align: 'left',
    lineHeight: lh,
    padding: 0,
    autoFit: true,
    snapTargetId: target.id,
  });
}

/** Create a snapped box (or edit the one already there) and start typing in it. */
export function editOnTarget(pageId: string, target: FieldTarget): void {
  const existing = objectsOnTarget(pageId, target.id)[0];
  if (existing) {
    startEditing(existing.id);
    return;
  }
  addAndEdit(placeOnTarget(pageId, target));
}

/** Checkbox target: none -> check -> cross -> none. */
export function toggleCheckbox(pageId: string, target: FieldTarget): void {
  finishEditing();
  const existing = objectsOnTarget(pageId, target.id)[0];
  const st = store();
  if (!existing) {
    st.addObject(placeOnTarget(pageId, target, CHECK_GLYPH), 'Check box');
    return;
  }
  const mark = existing.runs[0]?.text;
  if (mark === CHECK_GLYPH) {
    st.updateObject(existing.id, { runs: normalizeRuns(existing.runs.map((r) => ({ ...r, text: CROSS_GLYPH }))) }, 'Cross box');
  } else st.removeObjects([existing.id], 'Clear box');
}

/** Put `text` on a target: replaces the text of an existing snapped box or creates one. */
export function fillTarget(pageId: string, target: FieldTarget, text: string): void {
  finishEditing();
  const st = store();
  const existing = objectsOnTarget(pageId, target.id)[0];
  if (existing) {
    const runs = normalizeRuns(existing.runs.map((r, i) => ({ ...r, text: i === 0 ? text : '' })));
    const page = st.doc.pages.find((p) => p.id === pageId);
    st.commit('Autofill', (doc) => ({
      ...doc,
      objects: { ...doc.objects, [existing.id]: refitObject({ ...existing, runs }, page?.width ?? 612) },
    }));
    return;
  }
  st.addObject(placeOnTarget(pageId, target, text), 'Autofill');
}

/** The profile suggestion for a target, or undefined. */
export function suggestionFor(target: FieldTarget, secondLine = false): string | undefined {
  const profile = useProfileStore.getState().profile;
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  return suggestForTarget(target, profile, new Date(), locale, { secondLine });
}

/**
 * Fill every detected, still-empty target on every page whose targets are known. One undo
 * step. Returns the number of fields filled.
 */
export function fillAllFromProfile(): number {
  finishEditing();
  const st = store();
  const made: TextObject[] = [];
  for (const page of st.doc.pages) {
    const targets = targetsFor(page);
    const addressSeen = new Set<string>();
    for (const t of targets) {
      if (t.shape === 'checkbox') continue;
      if (objectsOnTarget(page.id, t.id).length) continue;
      // A second address line under the same label gets address2.
      const second = t.kind === 'address' && addressSeen.size > 0;
      if (t.kind === 'address') addressSeen.add(t.id);
      const text = suggestionFor(t, second);
      if (text) made.push(placeOnTarget(page.id, t, text));
    }
  }
  if (made.length) st.addObjects(made, 'Autofill from profile');
  return made.length;
}

/** Page of a model object. */
const pageOf = (pageId: string): PageRef | undefined => store().doc.pages.find((p) => p.id === pageId);

/**
 * Tab / Shift+Tab from a text box: move to the next detected target on the page (reading
 * order), creating or editing the box there. Returns false when there is none.
 */
export function jumpToAdjacentTarget(from: TextObject, dir: 1 | -1): boolean {
  const page = pageOf(from.pageId);
  if (!page) return false;
  const targets = targetsFor(page);
  if (targets.length === 0) return false;
  const next = adjacentTarget(
    targets,
    { id: from.snapTargetId, x: from.x, y: from.y + from.h / 2 },
    dir,
  );
  if (!next) return false;
  editOnTarget(from.pageId, next);
  return true;
}
