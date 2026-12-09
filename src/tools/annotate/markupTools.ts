import { nanoid } from 'nanoid';
import { useEditorStore } from '../../model/store';
import type { MarkupKind } from '../../model/types';
import { cleanAuthor } from '../../features/annotations/comments';
import { buildMarkup, rectQuad } from '../../features/annotations/quads';
import { annotateSettings } from '../../features/annotations/settings';
import type { Tool } from '../types';
import { createRectDragTool } from './rectDrag';

/** Tool ids double as the markup kind. */
export const MARKUP_TOOL_IDS: Record<MarkupKind, string> = {
  highlight: 'highlight',
  underline: 'underline',
  strike: 'strike',
  squiggly: 'squiggly',
};

export const markupKindOfTool = (id: string): MarkupKind | null =>
  (Object.keys(MARKUP_TOOL_IDS) as MarkupKind[]).find((k) => MARKUP_TOOL_IDS[k] === id) ?? null;

const LABEL: Record<MarkupKind, string> = {
  highlight: 'Add highlight',
  underline: 'Add underline',
  strike: 'Add strikeout',
  squiggly: 'Add squiggly underline',
};

/**
 * Text markup tool. Over selectable text the browser owns the gesture (mouse drag / touch
 * long-press handles) and `AnnotateHost` turns the finished selection into markup. Where there is
 * no text to select (scanned pages), a mouse/pen drag marks a rectangle instead.
 */
export function createMarkupTool(kind: MarkupKind): Tool {
  return createRectDragTool({
    id: MARKUP_TOOL_IDS[kind],
    cursor: 'text',
    accept: (e) => !e.onText,
    onRect: (e, rect) => {
      const s = annotateSettings();
      const quad = rectQuad(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
      const o = buildMarkup({
        id: nanoid(),
        pageId: e.pageId,
        kind,
        quads: [quad],
        color: s.markupColors[kind],
        author: cleanAuthor(s.author),
      });
      useEditorStore.getState().addObject(o, LABEL[kind]);
    },
  });
}
