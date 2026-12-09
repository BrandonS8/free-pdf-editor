import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { dropIndexFromPoint } from './selection';

/**
 * Drag-to-reorder with pointer events (mouse, pen and touch; no DnD library).
 *
 * Items are any elements inside `scrollRef` carrying `data-sort-id` (props from `bind(id)`).
 * Mouse/pen start dragging after a few pixels. Touch needs a long press (scrolling stays native
 * until then); the press also fires `onLongPress` (select / context menu). While dragging, the
 * scroller auto-scrolls near its edges.
 */
export interface PointerSortOptions {
  scrollRef: RefObject<HTMLElement | null>;
  axis: 'x' | 'y';
  /** Ids that move when the item `id` is dragged (e.g. the whole selection). */
  getMoveIds: (id: string) => string[];
  /** `toIndex` is a gap index (0..n) in the current order. */
  onMove: (ids: string[], toIndex: number) => void;
  onLongPress?: (id: string, at: { x: number; y: number }) => void;
  /** Touch long-press arms dragging (default true). */
  touchDrag?: boolean;
  /** Called on mouse/pen press, before any drag (e.g. to select the pressed item). */
  onPress?: (id: string) => void;
}

export interface SortDrag {
  ids: string[];
  x: number;
  y: number;
  marker: { left: number; top: number; width: number; height: number } | null;
}

const MOVE_THRESHOLD = 5;
const TOUCH_SLOP = 10;
const LONG_PRESS_MS = 450;
const EDGE = 64;
const MAX_SPEED = 20;

export function usePointerSort(opts: PointerSortOptions) {
  const optsRef = useRef(opts);
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  const [drag, setDrag] = useState<SortDrag | null>(null);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const bind = useCallback((id: string) => ({
    'data-sort-id': id,
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      const o = optsRef.current;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
      cleanup.current?.();
      const touch = e.pointerType === 'touch';
      const start = { x: e.clientX, y: e.clientY };
      const pt = { x: e.clientX, y: e.clientY };
      let armed = !touch;
      let dragging = false;
      let ids: string[] = [];
      let timer: ReturnType<typeof setTimeout> | null = null;
      let raf = 0;
      let dropIndex = 0;
      if (!touch) o.onPress?.(id);

      const items = (): HTMLElement[] =>
        Array.from(optsRef.current.scrollRef.current?.querySelectorAll<HTMLElement>('[data-sort-id]') ?? []);

      const update = () => {
        const els = items();
        const rects = els.map((el) => el.getBoundingClientRect());
        dropIndex = dropIndexFromPoint(rects, pt.x, pt.y, optsRef.current.axis);
        let marker: SortDrag['marker'] = null;
        if (rects.length > 0) {
          const horizontal = optsRef.current.axis === 'x';
          const r = rects[Math.min(dropIndex, rects.length - 1)]!;
          const after = dropIndex >= rects.length;
          marker = horizontal
            ? { left: (after ? r.right : r.left) - 2, top: r.top, width: 4, height: r.height }
            : { left: r.left, top: (after ? r.bottom : r.top) - 2, width: r.width, height: 4 };
          // In a wrapping grid the gap after a row's last item is drawn before the next row's first.
          if (horizontal && !after && dropIndex > 0) {
            const prev = rects[dropIndex - 1]!;
            if (prev.top < r.top - r.height / 2) marker = { left: prev.right - 2, top: prev.top, width: 4, height: prev.height };
          }
        }
        setDrag({ ids, x: pt.x, y: pt.y, marker });
      };

      const loop = () => {
        raf = 0;
        if (!dragging) return;
        const sc = optsRef.current.scrollRef.current;
        if (sc) {
          const r = sc.getBoundingClientRect();
          let dy = 0;
          let dx = 0;
          if (pt.y < r.top + EDGE) dy = -Math.min(MAX_SPEED, ((r.top + EDGE - pt.y) / EDGE) * MAX_SPEED);
          else if (pt.y > r.bottom - EDGE) dy = Math.min(MAX_SPEED, ((pt.y - (r.bottom - EDGE)) / EDGE) * MAX_SPEED);
          if (optsRef.current.axis === 'x') {
            if (pt.x < r.left + EDGE) dx = -Math.min(MAX_SPEED, ((r.left + EDGE - pt.x) / EDGE) * MAX_SPEED);
            else if (pt.x > r.right - EDGE) dx = Math.min(MAX_SPEED, ((pt.x - (r.right - EDGE)) / EDGE) * MAX_SPEED);
          }
          if (dy !== 0 || dx !== 0) {
            sc.scrollTop += dy;
            sc.scrollLeft += dx;
            update();
          }
        }
        raf = requestAnimationFrame(loop);
      };

      const begin = () => {
        dragging = true;
        const mv = optsRef.current.getMoveIds(id);
        ids = mv.length > 0 ? mv : [id];
        update();
        raf = requestAnimationFrame(loop);
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        pt.x = ev.clientX;
        pt.y = ev.clientY;
        const dist = Math.hypot(pt.x - start.x, pt.y - start.y);
        if (!dragging) {
          if (touch && !armed) {
            if (dist > TOUCH_SLOP) end(); // the user is scrolling
            return;
          }
          if (dist > MOVE_THRESHOLD && (!touch || optsRef.current.touchDrag !== false)) begin();
          return;
        }
        update();
      };
      const onTouchMove = (ev: TouchEvent) => {
        if (armed && touch && optsRef.current.touchDrag !== false) ev.preventDefault();
      };
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') end();
      };
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        const was = dragging;
        const moveIds = ids;
        const to = dropIndex;
        end();
        if (was) {
          const stop = (c: Event) => c.stopPropagation();
          window.addEventListener('click', stop, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
          optsRef.current.onMove(moveIds, to);
        }
      };
      const onCancel = (ev: PointerEvent) => {
        if (ev.pointerId === e.pointerId) end();
      };

      function end() {
        if (timer) clearTimeout(timer);
        if (raf) cancelAnimationFrame(raf);
        dragging = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('keydown', onKey);
        cleanup.current = null;
        setDrag(null);
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey);
      if (touch) {
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        timer = setTimeout(() => {
          timer = null;
          armed = true;
          navigator.vibrate?.(15);
          optsRef.current.onLongPress?.(id, { x: pt.x, y: pt.y });
        }, LONG_PRESS_MS);
      }
      cleanup.current = end;
    },
  }), []);

  return { bind, drag };
}

/** Insertion bar and a count badge following the pointer while dragging. */
export function SortOverlay({ drag }: { drag: SortDrag | null }) {
  if (!drag) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[80]" aria-hidden="true">
      {drag.marker && (
        <div
          className="absolute rounded bg-blue-500"
          style={{ left: drag.marker.left, top: drag.marker.top, width: drag.marker.width, height: drag.marker.height }}
        />
      )}
      <div
        className="absolute rounded-full bg-blue-600 px-2.5 py-1 text-xs font-medium text-white shadow-lg"
        style={{ left: drag.x + 12, top: drag.y + 12 }}
      >
        {drag.ids.length === 1 ? '1 page' : `${drag.ids.length} pages`}
      </div>
    </div>
  );
}
