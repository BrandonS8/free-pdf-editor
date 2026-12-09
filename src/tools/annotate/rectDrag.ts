import { useOverlayStore } from '../../features/overlay/overlayStore';
import type { Point } from '../../model/types';
import { normalizeRect } from '../select/math';
import type { Rect } from '../select/math';
import type { Tool, ToolPointerEvent } from '../types';

/**
 * Shared "drag a rectangle on a page" gesture, drawn with the overlay marquee. Mouse and pen claim
 * the gesture; `claimTouch` also claims touch (which then stops that finger from scrolling).
 */
export interface RectDragOptions {
  id: string;
  cursor?: string;
  claimTouch?: boolean;
  /** Pointer down is not a drag candidate (e.g. over selectable text) when this returns false. */
  accept?: (e: ToolPointerEvent) => boolean;
  /** Minimum drag size in screen px. */
  minPx?: number;
  onRect: (e: ToolPointerEvent, rect: Rect) => void;
  onActivate?: () => void;
  onEscape?: () => void;
}

export function createRectDragTool(o: RectDragOptions): Tool {
  let g: { pageId: string; start: Point } | null = null;
  const clear = (): void => {
    g = null;
    useOverlayStore.getState().setMarquee(null);
  };
  return {
    id: o.id,
    cursor: o.cursor ?? 'crosshair',
    ...(o.onActivate ? { onActivate: o.onActivate } : {}),
    onDeactivate: clear,
    onPointerDown: (e) => {
      if (e.handle) return false;
      if (e.pointerType === 'touch' && !o.claimTouch) return false;
      if (o.accept && !o.accept(e)) return false;
      g = { pageId: e.pageId, start: e.point };
      return true;
    },
    onPointerMove: (e) => {
      if (!g || e.pageId !== g.pageId) return;
      useOverlayStore.getState().setMarquee({ pageId: g.pageId, rect: normalizeRect(g.start, e.point) });
    },
    onPointerUp: (e) => {
      const start = g;
      clear();
      if (!start || e.pageId !== start.pageId) return;
      const rect = normalizeRect(start.start, e.point);
      const min = (o.minPx ?? 6) / e.scale;
      if (rect.x1 - rect.x0 < min || rect.y1 - rect.y0 < min) return;
      o.onRect(e, rect);
    },
    onPointerCancel: clear,
    onKeyDown: (e) => {
      if (e.key === 'Escape') {
        clear();
        o.onEscape?.();
      }
    },
  };
}

/** Tool that places something at a click (mouse/pen) or tap (touch). */
export interface PlaceToolOptions {
  id: string;
  cursor?: string;
  onActivate?: () => void;
  onDeactivate?: () => void;
  onHover?: (e: ToolPointerEvent) => void;
  place: (e: ToolPointerEvent) => void;
  onEscape?: () => void;
}

export function createPlaceTool(o: PlaceToolOptions): Tool {
  let down: { x: number; y: number } | null = null;
  return {
    id: o.id,
    cursor: o.cursor ?? 'copy',
    ...(o.onActivate ? { onActivate: o.onActivate } : {}),
    onDeactivate: () => {
      down = null;
      o.onDeactivate?.();
    },
    onHover: (e) => o.onHover?.(e),
    onPointerDown: (e) => {
      o.onHover?.(e);
      if (e.pointerType === 'touch') return false; // placed on tap, so the page can still scroll
      down = { x: e.clientX, y: e.clientY };
      return true;
    },
    onPointerUp: (e) => {
      const d = down;
      down = null;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) o.place(e);
    },
    onPointerCancel: () => {
      down = null;
    },
    onTap: (e) => o.place(e),
    onKeyDown: (e) => {
      if (e.key === 'Escape') o.onEscape?.();
    },
  };
}
