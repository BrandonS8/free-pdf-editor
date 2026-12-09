import { lineAt } from '../../features/content/geometry';
import { useContentStore } from '../../features/content/contentStore';
import { cancelLineEditor, openLineEditor } from '../../features/content/editSession';
import { loadPageText, peekPageText } from '../../features/content/lines';
import { EDIT_TEXT_TOOL_ID } from '../../features/content/ids';
import { lineKey } from '../../features/content/geometry';
import { useEditorStore } from '../../model/store';
import type { Tool, ToolPointerEvent } from '../types';

export { EDIT_TEXT_TOOL_ID };

/** Click a line of existing text to edit it in place. */
export function createEditTextTool(): Tool {
  return {
    id: EDIT_TEXT_TOOL_ID,
    cursor: 'text',
    onDeactivate: () => {
      useContentStore.getState().setHover(null);
      // Blur of the inline input commits; make sure no session is left behind.
      if (useContentStore.getState().editing) cancelLineEditor();
    },
    onHover: (e: ToolPointerEvent) => {
      const text = peekPageText(e.page);
      if (!text) {
        void loadPageText(e.page);
        return;
      }
      const l = lineAt(text.lines, e.point, 1);
      useContentStore.getState().setHover(l ? { pageId: e.pageId, key: lineKey(l) } : null);
    },
    onTap: (e: ToolPointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-content-editor]')) return;
      void (async () => {
        const text = peekPageText(e.page) ?? (await loadPageText(e.page));
        if (useEditorStore.getState().ui.tool !== EDIT_TEXT_TOOL_ID) return;
        const l = text ? lineAt(text.lines, e.point, 1.5) : null;
        if (l) openLineEditor(e.page, l);
      })();
    },
  };
}
