/**
 * Formatting entry points shared by the format bar, the properties panel and keyboard
 * shortcuts. Routes a change to the right target: the selected range of the text being
 * edited, the whole of the selected text objects, or the defaults for new text.
 */
import { applyStyleToAll, styleInRange } from '../../core/text/runs';
import type { RunStyle } from '../../core/text/runs';
import { useEditorStore } from '../../model/store';
import type { TextObject } from '../../model/types';
import { isText } from '../../model/types';
import { commitObjectPatches, previewObjectPatch } from './ops';
import { useTextStore } from './textStore';

export interface EditorHandle {
  /** Apply a run style to the editor's selection (or queue it for the next typed text). */
  apply: (patch: Partial<RunStyle>) => void;
  focus: () => void;
}

let handle: EditorHandle | null = null;
export const setEditorHandle = (h: EditorHandle | null): void => {
  handle = h;
};

const store = () => useEditorStore.getState();

export function selectedTextObjects(): TextObject[] {
  const { doc, ui } = store();
  return ui.selection.map((id) => doc.objects[id]).filter((o): o is TextObject => !!o && isText(o) && !o.locked);
}

/** Apply a run-level style (font, size, bold, color, ...). */
export function applyRunStyle(patch: Partial<RunStyle>): void {
  const ts = useTextStore.getState();
  ts.patchDefaults(patch);
  if (ts.editing) {
    handle?.apply(patch);
    return;
  }
  const targets = selectedTextObjects();
  if (targets.length === 0) return;
  commitObjectPatches(Object.fromEntries(targets.map((o) => [o.id, (cur: TextObject) => ({ runs: applyStyleToAll(cur.runs, patch) })])));
}

export type ObjectProps = Partial<Pick<TextObject, 'align' | 'lineHeight' | 'background' | 'border' | 'padding' | 'autoFit' | 'opacity' | 'rotation'>>;

/** Apply a box-level property (alignment, line height, background, border, ...). */
export function applyObjectProps(patch: ObjectProps): void {
  const ts = useTextStore.getState();
  if (patch.align !== undefined || patch.lineHeight !== undefined) {
    ts.setDefaults({
      ...(patch.align !== undefined ? { align: patch.align } : {}),
      ...(patch.lineHeight !== undefined ? { lineHeight: patch.lineHeight } : {}),
    });
  }
  if (ts.editing) {
    previewObjectPatch(ts.editing.id, patch, 1);
    return;
  }
  const targets = selectedTextObjects();
  if (targets.length === 0) return;
  commitObjectPatches(Object.fromEntries(targets.map((o) => [o.id, () => patch as Partial<TextObject>])));
}

export interface FormatState {
  /** Shared run style; a key is undefined when the selection mixes values. */
  style: Partial<RunStyle>;
  /** Objects the box-level controls act on (empty = defaults only). */
  objects: TextObject[];
  editing: boolean;
}

/** Pure: what the format controls should display. */
export function computeFormatState(input: {
  editingObject: TextObject | null;
  sel: { start: number; end: number };
  pending: Partial<RunStyle> | null;
  selected: TextObject[];
  defaults: RunStyle;
}): FormatState {
  const { editingObject, sel, pending, selected, defaults } = input;
  if (editingObject) {
    return { style: { ...styleInRange(editingObject.runs, sel.start, sel.end), ...(pending ?? {}) }, objects: [editingObject], editing: true };
  }
  if (selected.length > 0) {
    const runs = selected.flatMap((o) => o.runs);
    const text = runs.map((r) => ({ ...r, text: 'x' }));
    return { style: styleInRange(text, 0, text.length), objects: selected, editing: false };
  }
  return { style: { ...defaults }, objects: [], editing: false };
}

/** Toggle a boolean style based on the current (possibly mixed) state. */
export function toggleRunFlag(key: 'bold' | 'italic' | 'underline' | 'strike', state: FormatState): void {
  applyRunStyle({ [key]: state.style[key] !== true } as Partial<RunStyle>);
}

export function setScript(script: RunStyle['script'], state: FormatState): void {
  applyRunStyle({ script: state.style.script === script ? 'normal' : script });
}

export function nudgeFontSize(delta: number, state: FormatState): void {
  const cur = state.style.fontSize ?? 12;
  applyRunStyle({ fontSize: Math.min(400, Math.max(1, Math.round((cur + delta) * 2) / 2)) });
}
