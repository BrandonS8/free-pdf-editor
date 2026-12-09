import type { ModelTextLine } from '../../core/content';
import { useEditorStore } from '../../model/store';
import type { PageRef, TextEditObject } from '../../model/types';
import { useViewerStore } from '../viewer/viewerStore';
import { useContentStore } from './contentStore';
import { sampleBackground, sampleInk } from './sample';
import { buildTextEdit, findEditFor, isRestyled, lineStyle } from './textEdits';
import type { EditStyle } from './textEdits';

const editorState = () => useEditorStore.getState();

/** Start editing a line: seeds style/background from the existing edit or the rendered page. */
export function openLineEditor(page: PageRef, line: ModelTextLine): void {
  const existing = findEditFor(editorState().doc.objects, page, line);
  const vr = useViewerStore.getState().viewRotation;
  const background = existing?.background ?? sampleBackground(page, line, vr) ?? '#ffffff';
  let style: EditStyle;
  if (existing) {
    style = {
      fontFamily: existing.fontFamily,
      fontSize: existing.fontSize,
      bold: existing.bold,
      italic: existing.italic,
      color: existing.color,
    };
  } else {
    style = lineStyle(line, sampleInk(page, line, background, vr) ?? '#000000');
  }
  useContentStore.getState().setEditing({
    pageId: page.id,
    line,
    objectId: existing?.id ?? null,
    initial: existing ? existing.replacement : line.text,
    style,
    background,
  });
  editorState().select(existing ? [existing.id] : []);
}

export function cancelLineEditor(): void {
  useContentStore.getState().setEditing(null);
}

/** Finish the session and store the result as one undoable step (no-op when nothing changed). */
export function commitLineEditor(value: string): void {
  const content = useContentStore.getState();
  const ed = content.editing;
  if (!ed) return;
  content.setEditing(null);
  const store = editorState();
  const page = store.doc.pages.find((p) => p.id === ed.pageId);
  if (!page) return;
  const existing = ed.objectId ? store.doc.objects[ed.objectId] : undefined;
  if (existing && existing.type === 'textEdit') {
    if (value === existing.replacement) return;
    if (value === existing.original && !isRestyled(existing)) store.removeObjects([existing.id], 'Revert text');
    else store.updateObject(existing.id, { replacement: value } as Partial<TextEditObject>, 'Edit text');
    return;
  }
  if (value === ed.line.text) return;
  const obj = buildTextEdit(page, ed.line, { replacement: value, style: ed.style, background: ed.background });
  if (obj) {
    store.addObject(obj, 'Edit text');
    store.select([obj.id]);
  }
}
