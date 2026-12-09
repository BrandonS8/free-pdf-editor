import { pageObjects } from '../../model/order';
import { useEditorStore } from '../../model/store';
import type { Point, TextObject } from '../../model/types';
import { isText } from '../../model/types';
import { editOnTarget, toggleCheckbox } from '../../features/forms/ui/fill';
import { targetsFor } from '../../features/forms/ui/formsStore';
import { findSnapTarget } from '../../features/forms/snap';
import { addAndEdit, finishEditing, makeTextObject, startEditing } from '../../features/text/ops';
import { useTextStore } from '../../features/text/textStore';
import { hitTestTop } from '../select/math';
import type { Tool, ToolPointerEvent } from '../types';

export const TEXT_TOOL_ID = 'text';
const DRAG_PX = 5;
const store = () => useEditorStore.getState();

/** Text tool: click = auto-width box (or snapped to a detected field), drag = fixed-width box. */
export function createTextTool(): Tool {
  let g: { pageId: string; start: Point; moved: boolean } | null = null;

  const targetAt = (e: ToolPointerEvent) => {
    if (e.altKey) return null;
    return findSnapTarget(e.point, targetsFor(e.page), { zoom: e.scale })?.target ?? null;
  };

  const click = (e: ToolPointerEvent): void => {
    const texts = pageObjects(store().doc, e.pageId).filter((o): o is TextObject => isText(o) && !o.locked);
    const hit = hitTestTop(texts, e.point, (e.pointerType === 'touch' ? 10 : 3) / e.scale);
    if (hit) {
      startEditing(hit.id);
      return;
    }
    finishEditing();
    const t = targetAt(e);
    if (t) {
      if (t.shape === 'checkbox') toggleCheckbox(e.pageId, t);
      else editOnTarget(e.pageId, t);
      return;
    }
    const d = useTextStore.getState().defaults;
    const lh = d.style.fontSize * d.lineHeight;
    const x = Math.min(Math.max(0, e.point.x - 2), Math.max(0, e.page.width - 24));
    const y = Math.min(Math.max(0, e.point.y - lh / 2 - 2), Math.max(0, e.page.height - lh - 4));
    addAndEdit(makeTextObject({ pageId: e.pageId, x, y, autoWidth: true }));
  };

  const clear = (): void => {
    g = null;
    useTextStore.getState().setDraft(null);
  };

  return {
    id: TEXT_TOOL_ID,
    cursor: 'text',
    onDeactivate: () => {
      clear();
      finishEditing();
      useTextStore.getState().setHover(null);
    },
    onPointerDown: (e) => {
      if (e.pointerType === 'touch') return false; // taps create (onTap); drags keep scrolling
      g = { pageId: e.pageId, start: e.point, moved: false };
      return true;
    },
    onPointerMove: (e) => {
      if (!g || e.pageId !== g.pageId) return;
      if (!g.moved && Math.hypot(e.point.x - g.start.x, e.point.y - g.start.y) * e.scale < DRAG_PX) return;
      g.moved = true;
      useTextStore.getState().setDraft({
        pageId: g.pageId,
        rect: {
          x: Math.min(g.start.x, e.point.x),
          y: Math.min(g.start.y, e.point.y),
          w: Math.abs(e.point.x - g.start.x),
          h: Math.abs(e.point.y - g.start.y),
        },
      });
    },
    onPointerUp: (e) => {
      const was = g;
      clear();
      if (!was) return;
      if (!was.moved) {
        click(e);
        return;
      }
      finishEditing();
      const d = useTextStore.getState().defaults;
      const w = Math.max(24, Math.abs(e.point.x - was.start.x));
      const h = Math.max(d.style.fontSize * d.lineHeight + 4, Math.abs(e.point.y - was.start.y));
      addAndEdit(makeTextObject({ pageId: was.pageId, x: Math.min(was.start.x, e.point.x), y: Math.min(was.start.y, e.point.y), w, h }));
    },
    onPointerCancel: clear,
    onTap: click,
    onHover: (e) => {
      const t = targetAt(e);
      useTextStore.getState().setHover(t ? { pageId: e.pageId, targetId: t.id } : null);
    },
    onKeyDown: (e) => {
      if (e.key === 'Escape') finishEditing();
    },
  };
}
