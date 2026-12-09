import { useEditorStore } from '../../model/store';
import { pageObjects } from '../../model/order';
import type { EditorObject, PageRef, Point } from '../../model/types';
import { useOverlayStore } from '../../features/overlay/overlayStore';
import { clipboardIsEmpty } from '../clipboard';
import { getMoveSnapHook } from './snapHook';
import {
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  pasteClipboard,
  selectAllOnPage,
} from '../commands';
import type { Tool, ToolPointerEvent } from '../types';
import {
  applyBox,
  boxAabb,
  boxOf,
  hitTestTop,
  isHandleId,
  normalizeRect,
  objectAabb,
  rectToBox,
  rectsIntersect,
  resizeBox,
  rotateFromPointer,
  scaleToGroup,
  snapRect,
  translateObject,
  unionRects,
} from './math';
import type { Box, HandleId, Rect } from './math';
import { beginHandleDrag } from './handles';
import type { HandleDrag } from './handles';

export const SELECT_TOOL_ID = 'select';

/** Slop (screen px) around objects for hit-testing; larger for touch/pen. */
const hitSlopPx = (e: ToolPointerEvent): number => (e.pointerType === 'touch' ? 12 : e.pointerType === 'pen' ? 8 : 4);
const DRAG_THRESHOLD_PX = 3;
const SNAP_PX = 6;

type Gesture =
  | { kind: 'noop' }
  | {
      kind: 'move';
      pageId: string;
      page: PageRef;
      start: Point;
      origin: EditorObject[];
      groupRect: Rect;
      others: Rect[];
      moved: boolean;
    }
  | {
      kind: 'resize';
      pageId: string;
      handle: Exclude<HandleId, 'rot'>;
      origin: EditorObject[];
      startBox: Box;
      single: boolean;
      groupRect: Rect;
      moved: boolean;
    }
  | { kind: 'rotate'; pageId: string; origin: EditorObject; startBox: Box; startPt: Point; moved: boolean }
  | { kind: 'marquee'; pageId: string; start: Point; base: string[]; moved: boolean }
  | { kind: 'custom'; pageId: string; drag: HandleDrag; moved: boolean };

const store = () => useEditorStore.getState();

function replaceObjects(updated: EditorObject[]): void {
  store().preview((doc) => {
    const objects = { ...doc.objects };
    for (const o of updated) objects[o.id] = o;
    return { ...doc, objects };
  });
}

export function createSelectTool(): Tool {
  let g: Gesture | null = null;

  const reset = (): void => {
    g = null;
    useOverlayStore.getState().setGuides(null);
    useOverlayStore.getState().setMarquee(null);
    getMoveSnapHook()?.end();
  };

  const cancel = (): void => {
    if (g && g.kind !== 'noop' && g.kind !== 'marquee') store().cancelPreview();
    reset();
  };

  const down = (e: ToolPointerEvent): boolean => {
    const { doc, ui } = store();
    const selected = ui.selection.map((id) => doc.objects[id]).filter((o): o is EditorObject => !!o);

    // 0. An object-specific handle from a registered provider (polygon vertex, callout tip, ...).
    if (e.handle && !isHandleId(e.handle) && selected.length === 1 && selected[0]!.pageId === e.pageId) {
      const o = selected[0]!;
      const drag = o.locked ? null : beginHandleDrag(o, e.handle);
      if (drag) {
        g = { kind: 'custom', pageId: e.pageId, drag, moved: false };
        return true;
      }
      if (o.locked) {
        g = { kind: 'noop' };
        return true;
      }
    }

    // 1. A selection handle.
    if (isHandleId(e.handle) && selected.length > 0 && selected.every((o) => o.pageId === e.pageId)) {
      if (selected.some((o) => o.locked)) {
        g = { kind: 'noop' };
        return true;
      }
      const groupRect = unionRects(selected.map(objectAabb))!;
      if (e.handle === 'rot') {
        if (selected.length !== 1) {
          g = { kind: 'noop' };
          return true;
        }
        const o = selected[0]!;
        g = { kind: 'rotate', pageId: e.pageId, origin: o, startBox: boxOf(o), startPt: e.point, moved: false };
        return true;
      }
      const single = selected.length === 1;
      g = {
        kind: 'resize',
        pageId: e.pageId,
        handle: e.handle,
        origin: selected,
        startBox: single ? boxOf(selected[0]!) : rectToBox(groupRect),
        single,
        groupRect,
        moved: false,
      };
      return true;
    }

    // 2. An object.
    const ordered = pageObjects(doc, e.pageId);
    const hit = hitTestTop(ordered, e.point, hitSlopPx(e) / e.scale);
    if (hit) {
      if (e.shiftKey) {
        const sel = new Set(ui.selection);
        if (sel.has(hit.id)) sel.delete(hit.id);
        else sel.add(hit.id);
        store().select([...sel]);
        g = { kind: 'noop' };
        return true;
      }
      const keep = ui.selection.includes(hit.id);
      const nextSel = keep ? ui.selection : [hit.id];
      if (!keep) store().select(nextSel);
      const objs = nextSel.map((id) => doc.objects[id]).filter((o): o is EditorObject => !!o && o.pageId === e.pageId);
      if (objs.length === 0 || objs.some((o) => o.locked)) {
        g = { kind: 'noop' };
        return true;
      }
      const ids = new Set(objs.map((o) => o.id));
      g = {
        kind: 'move',
        pageId: e.pageId,
        page: e.page,
        start: e.point,
        origin: objs,
        groupRect: unionRects(objs.map(objectAabb))!,
        others: ordered.filter((o) => !ids.has(o.id)).map(objectAabb),
        moved: false,
      };
      return true;
    }

    // 3. Empty space. Over text (or on touch) we let the browser select text / pan.
    if (e.onText || e.pointerType === 'touch') return false;
    const base = e.shiftKey ? ui.selection : [];
    if (!e.shiftKey && ui.selection.length) store().select([]);
    g = { kind: 'marquee', pageId: e.pageId, start: e.point, base, moved: false };
    return true;
  };

  const move = (e: ToolPointerEvent): void => {
    if (!g || g.kind === 'noop' || e.pageId !== g.pageId) return;
    const thr = DRAG_THRESHOLD_PX / e.scale;

    switch (g.kind) {
      case 'move': {
        let dx = e.point.x - g.start.x;
        let dy = e.point.y - g.start.y;
        if (!g.moved) {
          if (Math.hypot(dx, dy) < thr) return;
          g.moved = true;
        }
        if (e.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        let guides: ReturnType<typeof snapRect>['guides'] = [];
        if (!e.altKey) {
          const r = g.groupRect;
          const snap = snapRect(
            { x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy },
            g.others,
            g.page,
            SNAP_PX / e.scale,
          );
          if (!e.shiftKey || Math.abs(snap.dx) > 0) dx += snap.dx;
          if (!e.shiftKey || Math.abs(snap.dy) > 0) dy += snap.dy;
          guides = snap.guides;
        }
        // Feature hook (form targets): may override the drag so text lands on a detected field.
        const hook = getMoveSnapHook();
        const extra = hook && !e.altKey ? hook.snap({ origin: g.origin, dx, dy, page: g.page, scale: e.scale }) : null;
        if (hook && !extra) hook.end();
        if (extra) {
          dx = extra.dx;
          dy = extra.dy;
          guides = [];
        }
        useOverlayStore.getState().setGuides(guides.length ? { pageId: g.pageId, guides } : null);
        replaceObjects(
          g.origin.map((o) => {
            const moved = translateObject(o, dx, dy);
            const patch = extra?.patches?.[o.id];
            return patch ? ({ ...moved, ...patch } as EditorObject) : moved;
          }),
        );
        break;
      }
      case 'resize': {
        g.moved = true;
        // Images keep their aspect ratio by default (Shift frees it); everything else is the reverse.
        const first = g.origin[0];
        const lockedByDefault = g.single && first?.type === 'image' && first.lockAspect !== false;
        const nb = resizeBox(g.startBox, g.handle, e.point, { keepAspect: lockedByDefault ? !e.shiftKey : e.shiftKey, minSize: 2 });
        if (g.single) replaceObjects([applyBox(g.origin[0]!, nb)]);
        else {
          const to = boxAabb(nb);
          const from = g.groupRect;
          replaceObjects(g.origin.map((o) => scaleToGroup(o, from, to)));
        }
        break;
      }
      case 'rotate': {
        g.moved = true;
        const r = rotateFromPointer(g.startBox, g.startPt, e.point, e.shiftKey ? 15 : null);
        replaceObjects([{ ...g.origin, rotation: r } as EditorObject]);
        break;
      }
      case 'custom': {
        g.moved = true;
        replaceObjects([g.drag.update(e.point, { shift: e.shiftKey, alt: e.altKey })]);
        break;
      }
      case 'marquee': {
        if (!g.moved) {
          if (Math.hypot(e.point.x - g.start.x, e.point.y - g.start.y) < thr) return;
          g.moved = true;
        }
        const rect = normalizeRect(g.start, e.point);
        useOverlayStore.getState().setMarquee({ pageId: g.pageId, rect });
        const ids = pageObjects(store().doc, g.pageId)
          .filter((o) => rectsIntersect(rect, objectAabb(o)))
          .map((o) => o.id);
        store().select([...new Set([...g.base, ...ids])]);
        break;
      }
    }
  };

  const up = (): void => {
    if (!g) return;
    const was = g;
    reset();
    if (was.kind === 'move' || was.kind === 'resize' || was.kind === 'rotate' || was.kind === 'custom') {
      if (was.moved) {
        store().commit(
          was.kind === 'move'
            ? 'Move'
            : was.kind === 'resize'
              ? 'Resize'
              : was.kind === 'rotate'
                ? 'Rotate'
                : (was.drag.label ?? 'Edit object'),
          (doc) => doc,
        );
      } else store().cancelPreview();
    }
  };

  return {
    id: SELECT_TOOL_ID,
    cursor: 'default',
    onDeactivate: cancel,
    onPointerDown: (e) => down(e),
    onPointerMove: move,
    onPointerUp: () => up(),
    onPointerCancel: cancel,
    onTap: (e) => {
      if (!e.shiftKey && store().ui.selection.length) store().select([]);
    },
    onKeyDown: (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const sel = store().ui.selection;
      const key = e.key;
      if (key === 'Escape') {
        if (g) cancel();
        else if (sel.length) store().select([]);
        return;
      }
      if (g) return; // ignore commands mid-gesture
      const hasTextSelection = (window.getSelection()?.toString() ?? '') !== '';
      if (!mod && (key === 'Delete' || key === 'Backspace') && sel.length) {
        e.preventDefault();
        deleteSelection();
      } else if (!mod && key.startsWith('Arrow') && sel.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        nudgeSelection(
          key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0,
          key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0,
        );
      } else if (mod && !e.shiftKey && !e.altKey) {
        const k = key.toLowerCase();
        if (k === 'd' && sel.length) {
          e.preventDefault();
          duplicateSelection();
        } else if (k === 'c' && sel.length && !hasTextSelection) {
          e.preventDefault();
          copySelection();
        } else if (k === 'x' && sel.length && !hasTextSelection) {
          e.preventDefault();
          cutSelection();
        } else if (k === 'v' && !clipboardIsEmpty()) {
          e.preventDefault();
          pasteClipboard();
        } else if (k === 'a') {
          const { doc, ui } = store();
          const pid = ui.currentPageId ?? doc.pages[0]?.id;
          if (pid && pageObjects(doc, pid).length > 0) {
            e.preventDefault();
            selectAllOnPage();
          }
        }
      }
    },
  };
}
