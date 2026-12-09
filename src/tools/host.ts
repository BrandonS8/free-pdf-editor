import { useEffect } from 'react';
import { screenToPdf } from '../core/geometry';
import { useEditorStore } from '../model/store';
import { displayGeometry, displaySize } from '../features/viewer/layout';
import { useViewerStore } from '../features/viewer/viewerStore';
import { getTool, listTools } from './registry';
import type { PointerKind, Tool, ToolHostApi, ToolPointerEvent, ToolSample } from './types';

const TAP_MAX_MS = 600;
const TAP_MAX_PX = 6;

export function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const kindOf = (t: string): PointerKind => (t === 'pen' ? 'pen' : t === 'touch' ? 'touch' : 'mouse');

/** Build a ToolPointerEvent for `pageEl`, or null when the page is unknown. */
function buildEvent(ev: PointerEvent, pageEl: HTMLElement, samples: ToolSample[] | null): ToolPointerEvent | null {
  const pageId = pageEl.dataset['pageId'];
  if (!pageId) return null;
  const page = useEditorStore.getState().doc.pages.find((p) => p.id === pageId);
  if (!page) return null;
  const rect = pageEl.getBoundingClientRect();
  const geometry = displayGeometry(page, useViewerStore.getState().viewRotation);
  const size = displaySize(page, useViewerStore.getState().viewRotation);
  if (rect.width <= 0 || size.width <= 0) return null;
  const scale = rect.width / size.width;
  const toPoint = (cx: number, cy: number) => screenToPdf({ x: cx - rect.left, y: cy - rect.top }, geometry, scale);
  const target = ev.target;
  const el = target instanceof Element ? target : null;
  const handleEl = el?.closest('[data-handle]') ?? null;
  const pressure = ev.pressure > 0 ? ev.pressure : ev.pointerType === 'mouse' ? 0.5 : 0.5;
  return {
    pageId,
    page,
    point: toPoint(ev.clientX, ev.clientY),
    scale,
    pointerId: ev.pointerId,
    pointerType: kindOf(ev.pointerType),
    pressure,
    button: ev.button,
    buttons: ev.buttons,
    shiftKey: ev.shiftKey,
    altKey: ev.altKey,
    ctrlKey: ev.ctrlKey,
    metaKey: ev.metaKey,
    clientX: ev.clientX,
    clientY: ev.clientY,
    handle: handleEl?.getAttribute('data-handle') ?? null,
    onText: !!el?.closest('.textLayer span'),
    samples: samples ?? [{ point: toPoint(ev.clientX, ev.clientY), pressure, time: ev.timeStamp }],
    target,
    native: ev,
  };
}

function coalesced(ev: PointerEvent, pageEl: HTMLElement): ToolSample[] | null {
  const list = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [];
  if (list.length === 0) return null;
  const out: ToolSample[] = [];
  for (const c of list) {
    const e = buildEvent(c, pageEl, null);
    if (e) out.push({ point: e.point, pressure: e.pressure, time: c.timeStamp });
  }
  return out.length ? out : null;
}

/**
 * Routes pointer events from the viewer's scroller to the active tool.
 *
 * Page overlays stay `pointer-events: none` so PDF text remains selectable; the host listens on
 * the scroller instead and hit-tests objects itself. A tool claims a gesture (returns true from
 * onPointerDown) to take over a pointer: it is captured, default actions are suppressed, and
 * move/up/cancel go to the tool. Unclaimed gestures fall through to the browser (text
 * selection, touch pan/pinch).
 */
export function useToolHost(scroller: HTMLElement | null): void {
  useEffect(() => {
    if (!scroller) return;
    const el: HTMLElement = scroller;

    const api: ToolHostApi = { scrollBy: (dx, dy) => el.scrollBy(dx, dy) };
    let active: { tool: Tool; pointerId: number; pageEl: HTMLElement } | null = null;
    let pending: { ev: ToolPointerEvent; x: number; y: number; t: number; tool: Tool } | null = null;
    let current: Tool | undefined;

    const currentTool = (): Tool | undefined => getTool(useEditorStore.getState().ui.tool);

    const applyTool = (): void => {
      const next = currentTool();
      if (next === current) return;
      if (active) {
        active.tool.onPointerCancel?.();
        releaseCapture();
      }
      current?.onDeactivate?.();
      current = next;
      current?.onActivate?.();
      el.style.setProperty('cursor', current?.cursor ?? '');
    };

    const releaseCapture = (): void => {
      if (active) {
        try {
          el.releasePointerCapture(active.pointerId);
        } catch {
          /* already released */
        }
      }
      active = null;
    };

    const cancelActive = (): void => {
      if (!active) return;
      active.tool.onPointerCancel?.();
      releaseCapture();
    };

    const onDown = (ev: PointerEvent): void => {
      if (active) {
        // A second finger (pinch) abandons the tool gesture.
        if (ev.pointerType === 'touch' && ev.pointerId !== active.pointerId) cancelActive();
        return;
      }
      pending = null;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      const tool = currentTool();
      if (!tool) return;
      const target = ev.target instanceof Element ? ev.target : null;
      // Form inputs, the text editor and floating chips handle their own pointer input.
      if (target?.closest('[data-no-tool]') || isEditableTarget(target)) return;
      const pageEl = target?.closest<HTMLElement>('[data-page-index]') ?? null;
      if (!pageEl) return;
      const e = buildEvent(ev, pageEl, null);
      if (!e) return;
      const claimed = tool.onPointerDown?.(e, api);
      if (claimed) {
        active = { tool, pointerId: ev.pointerId, pageEl };
        try {
          el.setPointerCapture(ev.pointerId);
        } catch {
          /* pointer may already be gone */
        }
        ev.preventDefault();
        if (document.activeElement !== el) el.focus({ preventScroll: true });
      } else if (tool.onTap) {
        pending = { ev: e, x: ev.clientX, y: ev.clientY, t: ev.timeStamp, tool };
      }
    };

    const onMove = (ev: PointerEvent): void => {
      if (active) {
        if (ev.pointerId !== active.pointerId) return;
        const e = buildEvent(ev, active.pageEl, coalesced(ev, active.pageEl));
        if (e) active.tool.onPointerMove?.(e, api);
        return;
      }
      if (pending && Math.hypot(ev.clientX - pending.x, ev.clientY - pending.y) > TAP_MAX_PX) pending = null;
      if (ev.pointerType !== 'touch' && ev.buttons === 0) {
        const tool = currentTool();
        if (!tool?.onHover) return;
        const target = ev.target instanceof Element ? ev.target : null;
        const pageEl = target?.closest<HTMLElement>('[data-page-index]') ?? null;
        const e = pageEl ? buildEvent(ev, pageEl, null) : null;
        if (e) tool.onHover(e);
      }
    };

    const onUp = (ev: PointerEvent): void => {
      if (active) {
        if (ev.pointerId !== active.pointerId) return;
        const a = active;
        const e = buildEvent(ev, a.pageEl, null);
        releaseCapture();
        if (e) a.tool.onPointerUp?.(e, api);
        else a.tool.onPointerCancel?.();
        return;
      }
      if (pending && ev.timeStamp - pending.t < TAP_MAX_MS) {
        const p = pending;
        pending = null;
        if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) <= TAP_MAX_PX) p.tool.onTap?.(p.ev);
      }
      pending = null;
    };

    const onCancel = (ev: PointerEvent): void => {
      pending = null;
      if (active && ev.pointerId === active.pointerId) cancelActive();
    };

    // While a tool owns a gesture, don't let the browser start a text selection or drag.
    const onSelectStart = (ev: Event): void => {
      if (active) ev.preventDefault();
    };

    const onKey = (ev: KeyboardEvent): void => {
      if (ev.defaultPrevented || ev.isComposing) return;
      if (isEditableTarget(ev.target)) return;
      const mod = ev.ctrlKey || ev.metaKey;
      const store = useEditorStore.getState();
      const k = ev.key.toLowerCase();
      if (mod && !ev.altKey && k === 'z') {
        ev.preventDefault();
        if (ev.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (mod && !ev.altKey && !ev.shiftKey && k === 'y') {
        ev.preventDefault();
        store.redo();
        return;
      }
      if (!mod && !ev.altKey && !ev.shiftKey && !active) {
        const def = listTools().find((d) => d.shortcut?.toLowerCase() === k);
        if (def && def.id !== store.ui.tool) {
          ev.preventDefault();
          store.setTool(def.id);
          return;
        }
      }
      currentTool()?.onKeyDown?.(ev);
    };

    applyTool();
    const unsub = useEditorStore.subscribe((s, prev) => {
      if (s.ui.tool !== prev.ui.tool) applyTool();
    });
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('lostpointercapture', onCancel);
    document.addEventListener('selectstart', onSelectStart);
    window.addEventListener('keydown', onKey);
    return () => {
      cancelActive();
      current?.onDeactivate?.();
      current = undefined;
      el.style.removeProperty('cursor');
      unsub();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('lostpointercapture', onCancel);
      document.removeEventListener('selectstart', onSelectStart);
      window.removeEventListener('keydown', onKey);
    };
  }, [scroller]);
}
