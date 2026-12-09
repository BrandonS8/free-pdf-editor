import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditorStore } from '../../model/store';
import { currentPageIndex, pageSlots, PAGE_GAP_PTS, displaySize } from './layout';
import {
  anchoredScroll,
  clampZoom,
  distance,
  fitPageZoom,
  fitWidthZoom,
  stepZoom,
  wheelZoomFactor,
} from './zoom';
import { useViewerStore } from './viewerStore';

export interface ViewerController {
  scroller: HTMLElement | null;
  setScroller: (el: HTMLElement | null) => void;
  /** Settled zoom: lags `zoom` by a short debounce while zooming. */
  settledZoom: number;
  /** Zoom to an absolute value, keeping `anchor` (viewport px, default centre) fixed. */
  zoomTo: (zoom: number, anchor?: { x: number; y: number }) => void;
  zoomStep: (direction: 1 | -1) => void;
  scrollToPage: (index: number) => void;
}

const SETTLE_MS = 160;

/**
 * Owns zoom/scroll behaviour of the page scroller: anchored zoom, ctrl/cmd+wheel, trackpad and
 * touch pinch, fit modes, current-page tracking.
 */
export function useViewerController(): ViewerController {
  const [scroller, setScrollerState] = useState<HTMLElement | null>(null);
  const elRef = useRef<HTMLElement | null>(null);
  const setScroller = useCallback((el: HTMLElement | null) => {
    elRef.current = el;
    setScrollerState(el);
  }, []);
  const zoom = useEditorStore((s) => s.ui.zoom);
  const pages = useEditorStore((s) => s.doc.pages);
  const fitMode = useViewerStore((s) => s.fitMode);
  const viewRotation = useViewerStore((s) => s.viewRotation);
  const [settledZoom, setSettledZoom] = useState(zoom);
  const [box, setBox] = useState({ w: 0, h: 0 });

  // Where the scroll position should land once the next zoom has been laid out.
  const virtual = useRef<{ left: number; top: number; zoom: number } | null>(null);
  const afterZoomScrollToCurrent = useRef(false);

  const zoomTo = useCallback(
    (target: number, anchor?: { x: number; y: number }) => {
      const el = scroller;
      const next = clampZoom(target);
      const cur = virtual.current?.zoom ?? useEditorStore.getState().ui.zoom;
      if (Math.abs(next - cur) < 1e-9) return;
      if (el) {
        const a = anchor ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
        const base = virtual.current ?? {
          left: el.scrollLeft,
          top: el.scrollTop,
          zoom: cur,
        };
        virtual.current = {
          left: anchoredScroll(base.left, a.x, base.zoom, next),
          top: anchoredScroll(base.top, a.y, base.zoom, next),
          zoom: next,
        };
      }
      useEditorStore.getState().setZoom(next);
    },
    [scroller],
  );

  const manualZoom = useCallback(
    (target: number, anchor?: { x: number; y: number }) => {
      useViewerStore.getState().setFitMode(null);
      zoomTo(target, anchor);
    },
    [zoomTo],
  );

  const zoomStep = useCallback(
    (direction: 1 | -1) => {
      const cur = virtual.current?.zoom ?? useEditorStore.getState().ui.zoom;
      manualZoom(stepZoom(cur, direction));
    },
    [manualZoom],
  );

  const scrollToPage = useCallback(
    (index: number) => {
      const el = scroller;
      if (!el) return;
      const { pages: ps, } = useEditorStore.getState().doc;
      const z = useEditorStore.getState().ui.zoom;
      const slot = pageSlots(ps, z, useViewerStore.getState().viewRotation)[index];
      if (!slot) return;
      el.scrollTo({ top: Math.max(0, slot.top - PAGE_GAP_PTS * z), behavior: 'auto' });
      const id = ps[index]?.id ?? null;
      useEditorStore.getState().setCurrentPage(id);
    },
    [scroller],
  );

  // Apply the anchored scroll after the zoom change has been laid out.
  useLayoutEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const v = virtual.current;
    if (v && Math.abs(v.zoom - zoom) < 1e-9) {
      el.scrollLeft = v.left;
      el.scrollTop = v.top;
      virtual.current = null;
    }
    if (afterZoomScrollToCurrent.current) {
      afterZoomScrollToCurrent.current = false;
      const { doc, ui } = useEditorStore.getState();
      const idx = Math.max(0, doc.pages.findIndex((p) => p.id === ui.currentPageId));
      const slot = pageSlots(doc.pages, zoom, viewRotation)[idx];
      if (slot) el.scrollTop = Math.max(0, slot.top - PAGE_GAP_PTS * zoom);
    }
  }, [zoom, scroller, viewRotation]);

  // Debounced "settled" zoom for re-rendering canvases.
  useEffect(() => {
    const t = setTimeout(() => setSettledZoom(zoom), SETTLE_MS);
    return () => clearTimeout(t);
  }, [zoom]);

  // Track scroller size.
  useEffect(() => {
    if (!scroller) return;
    const read = () => setBox({ w: scroller.clientWidth, h: scroller.clientHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  // Fit modes follow the viewport, the page set and the view rotation.
  useEffect(() => {
    if (!fitMode || box.w === 0 || pages.length === 0) return;
    let maxW = 0;
    let maxH = 0;
    for (const p of pages) {
      const s = displaySize(p, viewRotation);
      maxW = Math.max(maxW, s.width);
      maxH = Math.max(maxH, s.height);
    }
    const z =
      fitMode === 'width'
        ? fitWidthZoom(box.w, maxW, PAGE_GAP_PTS)
        : fitPageZoom(box.w, box.h, maxW, maxH, PAGE_GAP_PTS);
    const cur = useEditorStore.getState().ui.zoom;
    if (Math.abs(z - cur) > 1e-4) {
      afterZoomScrollToCurrent.current = true;
      virtual.current = null;
      useEditorStore.getState().setZoom(z);
    }
  }, [fitMode, box, pages, viewRotation]);

  // Current page from scroll position.
  useEffect(() => {
    if (!scroller) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const { doc, ui } = useEditorStore.getState();
      const slots = pageSlots(doc.pages, ui.zoom, useViewerStore.getState().viewRotation);
      const i = currentPageIndex(slots, scroller.scrollTop, scroller.clientHeight);
      const id = doc.pages[i]?.id ?? null;
      if (id !== ui.currentPageId) useEditorStore.getState().setCurrentPage(id);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    update();
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [scroller, pages, zoom, viewRotation]);

  // Wheel (ctrl/cmd + wheel, trackpad pinch), touch pinch, Safari gestures, keyboard.
  useEffect(() => {
    const el = scroller;
    if (!el) return;
    const rel = (clientX: number, clientY: number) => {
      const r = el.getBoundingClientRect();
      return { x: clientX - r.left, y: clientY - r.top };
    };
    const currentZoom = () => virtual.current?.zoom ?? useEditorStore.getState().ui.zoom;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      manualZoom(currentZoom() * wheelZoomFactor(e.deltaY, e.deltaMode), rel(e.clientX, e.clientY));
    };

    // Two-pointer pinch.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { dist: number; zoom: number } | null = null;
    let gestureActive = false;
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && !gestureActive) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = { dist: distance(a, b) || 1, zoom: currentZoom() };
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch && !gestureActive) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const mid = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
        manualZoom(pinch.zoom * (distance(a, b) / pinch.dist), mid);
      }
    };
    const onPointerEnd = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
    };

    // WebKit (iOS Safari / macOS trackpad) gesture events.
    type GestureEvent = Event & { scale: number; clientX: number; clientY: number };
    let gestureBase = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureActive = true;
      gestureBase = currentZoom();
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      manualZoom(gestureBase * g.scale, rel(g.clientX, g.clientY));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gestureActive = false;
    };

    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (useEditorStore.getState().doc.pages.length === 0) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomStep(1);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomStep(-1);
      } else if (e.key === '0') {
        e.preventDefault();
        manualZoom(1);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerEnd);
    el.addEventListener('pointercancel', onPointerEnd);
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    el.addEventListener('gestureend', onGestureEnd);
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerEnd);
      el.removeEventListener('pointercancel', onPointerEnd);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
      window.removeEventListener('keydown', onKey);
    };
  }, [scroller, manualZoom, zoomStep]);

  return { scroller, setScroller, settledZoom, zoomTo: manualZoom, zoomStep, scrollToPage };
}
