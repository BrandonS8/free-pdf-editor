import { useEffect } from 'react';
import { X } from 'lucide-react';
import { screenToPdf } from '../../core/geometry';
import { useEditorStore } from '../../model/store';
import type { Point } from '../../model/types';
import { markupKindOfTool } from '../../tools/annotate/markupTools';
import { SELECT_TOOL_ID } from '../../tools/select/selectTool';
import { displayGeometry, displaySize } from '../viewer/layout';
import { useViewerStore } from '../viewer/viewerStore';
import { addMarkupFromSelection, clearBrowserSelection, currentPage, insertImageFiles } from './actions';
import { registerFileClaim } from './dropHooks';
import { isImageFile, isPdfFile } from './images';
import { ExternalLinkConfirm, LinkEditor } from './LinkEditor';
import { NotePopup } from './NotePopup';
import { PlacementGhost } from './PlacementGhost';
import { readSelection } from './selection';
import { SelectionMenu } from './SelectionMenu';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';

const store = () => useEditorStore.getState();
const TOUCH_SETTLE_MS = 450;
const TOUCH_APPLY_MS = 800;

/** Model-space point under client coordinates on `pageEl`'s page. */
function clientToModel(pageEl: HTMLElement, x: number, y: number): { pageId: string; point: Point } | null {
  const pageId = pageEl.dataset['pageId'];
  const page = store().doc.pages.find((p) => p.id === pageId);
  if (!pageId || !page) return null;
  const rot = useViewerStore.getState().viewRotation;
  const rect = pageEl.getBoundingClientRect();
  const size = displaySize(page, rot);
  if (rect.width <= 0 || size.width <= 0) return null;
  return { pageId, point: screenToPdf({ x: x - rect.left, y: y - rect.top }, displayGeometry(page, rot), rect.width / size.width) };
}

/** Text selection -> markup (tool active) or mini-menu (select tool). */
function useTextSelection(): void {
  useEffect(() => {
    let timer: number | undefined;
    let lastType: string = 'mouse';
    let raf = 0;

    const evaluate = (apply: boolean): void => {
      const ui = useAnnotateUi.getState();
      const tool = store().ui.tool;
      const kind = markupKindOfTool(tool);
      if (!kind && tool !== SELECT_TOOL_ID) {
        if (ui.selection) ui.setSelection(null);
        return;
      }
      const info = readSelection(window.getSelection(), store().doc.pages, useViewerStore.getState().viewRotation);
      if (!info || !info.bounds) {
        if (ui.selection) ui.setSelection(null);
        return;
      }
      if (kind) {
        if (apply) {
          addMarkupFromSelection(kind, info.pages);
          clearBrowserSelection();
        }
        return;
      }
      ui.setSelection({
        pages: info.pages,
        anchor: { x: (info.bounds.left + info.bounds.right) / 2, y: info.bounds.top },
        bottom: info.bounds.bottom,
        text: info.text,
      });
    };

    const onDown = (e: PointerEvent): void => {
      lastType = e.pointerType;
      if (e.target instanceof Element && e.target.closest('[data-no-tool]')) return;
      // A new gesture starts: hide the menu until the selection is complete again.
      if (useAnnotateUi.getState().selection) useAnnotateUi.getState().setSelection(null);
    };
    const onUp = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return; // touch settles through selectionchange
      if (e.target instanceof Element && e.target.closest('[data-no-tool]')) return;
      window.setTimeout(() => evaluate(true), 0);
    };
    const onSelectionChange = (): void => {
      window.clearTimeout(timer);
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        if (useAnnotateUi.getState().selection) useAnnotateUi.getState().setSelection(null);
        return;
      }
      if (lastType !== 'touch') return; // mouse / pen settle on pointerup
      const apply = !!markupKindOfTool(store().ui.tool);
      timer = window.setTimeout(() => evaluate(apply), apply ? TOUCH_APPLY_MS : TOUCH_SETTLE_MS);
    };
    const onScroll = (): void => {
      if (!useAnnotateUi.getState().selection || raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        evaluate(false);
      });
    };

    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('scroll', onScroll, true);
      useAnnotateUi.getState().setSelection(null);
    };
  }, []);
}

/** Tap a note to open it; double-click / double-tap a note, markup or link to edit it. */
function useOpenOnInteract(): void {
  useEffect(() => {
    let down: { x: number; y: number; id: string | null } | null = null;
    const hitId = (t: EventTarget | null): string | null =>
      t instanceof Element ? (t.closest('[data-object-id]')?.getAttribute('data-object-id') ?? null) : null;

    const onDown = (e: PointerEvent): void => {
      down = { x: e.clientX, y: e.clientY, id: hitId(e.target) };
    };
    const onUp = (e: PointerEvent): void => {
      const d = down;
      down = null;
      if (!d || !d.id || store().ui.tool !== SELECT_TOOL_ID) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
      if (hitId(e.target) !== d.id) return;
      if (store().doc.objects[d.id]?.type === 'note') useAnnotateUi.getState().openPopup(d.id);
    };
    const onDbl = (e: MouseEvent): void => {
      const id = hitId(e.target);
      const o = id ? store().doc.objects[id] : undefined;
      if (!o || store().ui.tool !== SELECT_TOOL_ID) return;
      if (o.type === 'note' || o.type === 'markup') useAnnotateUi.getState().openPopup(o.id);
      else if (o.type === 'link') useAnnotateUi.getState().openLinkEditor(o.id);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('dblclick', onDbl);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('dblclick', onDbl);
    };
  }, []);
}

/** Images dropped on a page / pasted from the clipboard are inserted instead of opened as files. */
function useImageClaim(): void {
  useEffect(
    () =>
      registerFileClaim((files, ev) => {
        const images = files.filter((f) => isImageFile(f));
        if (images.length === 0 || files.some((f) => isPdfFile(f))) return false;
        if (ev.type === 'drop') {
          const de = ev as DragEvent;
          const el = de.target instanceof Element ? de.target.closest<HTMLElement>('[data-page-index]') : null;
          const hit = el ? clientToModel(el, de.clientX, de.clientY) : null;
          const page = hit ? store().doc.pages.find((p) => p.id === hit.pageId) : currentPage();
          void insertImageFiles(images, page, hit?.point);
        } else {
          void insertImageFiles(images);
        }
        return true;
      }),
    [],
  );
}

function Notice() {
  const notice = useAnnotateUi((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => useAnnotateUi.getState().setNotice(null), 7000);
    return () => window.clearTimeout(id);
  }, [notice]);
  if (!notice) return null;
  return (
    <div role="status" data-no-tool className="fixed bottom-[calc(var(--dock-h,0px)+1rem)] left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm text-white shadow-lg">
      <span>{notice}</span>
      <button type="button" aria-label={t.notice.dismiss} onClick={() => useAnnotateUi.getState().setNotice(null)} className="rounded p-1 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-blue-400">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Mount once inside the editor shell. Hosts everything the annotation tools need that is not a
 * tool: the selection mini-menu, comment popup, link editor, external-link confirmation, the
 * placement ghost and the global image drop/paste handling.
 */
export function AnnotateHost() {
  useTextSelection();
  useOpenOnInteract();
  useImageClaim();
  return (
    <>
      <SelectionMenu />
      <NotePopup />
      <LinkEditor />
      <ExternalLinkConfirm />
      <PlacementGhost />
      <Notice />
    </>
  );
}
