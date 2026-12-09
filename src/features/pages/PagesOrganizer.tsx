import {
  Copy,
  FilePlus2,
  FileUp,
  ImagePlus,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditorStore } from '../../model/store';
import type { PageRef } from '../../model/types';
import {
  deleteSelected,
  duplicateSelected,
  insertBlankPage,
  movePageIds,
  rotateSelected,
  targetIds,
} from './actions';
import { Modal, fieldCls, primaryBtn, secondaryBtn } from './Modal';
import { PageCanvas } from './PageCanvas';
import { extractWithNotice, insertFromPicker } from './PageMenu';
import { usePageLabel } from './usePageLabels';
import { usePagesUi } from './pagesUi';
import { PAGE_SIZES } from './pageOps';
import type { PageSizeKey } from './pageOps';
import { SortOverlay, usePointerSort } from './usePointerSort';

const THUMB = 140;

interface CellProps {
  page: PageRef;
  index: number;
  selected: boolean;
  root: HTMLElement | null;
  bind: ReturnType<typeof usePointerSort>['bind'];
  onClick: (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, touch: boolean) => void;
  onMenu: (id: string, x: number, y: number) => void;
  onOpen: (id: string) => void;
  dragging: boolean;
}

const Cell = memo(function Cell({ page, index, selected, root, bind, onClick, onMenu, onOpen, dragging }: CellProps) {
  const label = usePageLabel(page.source, page.sourceIndex);
  const lastType = useRef('mouse');
  const sort = bind(page.id);
  return (
    <div
      {...sort}
      role="option"
      aria-selected={selected}
      aria-label={`Page ${index + 1}`}
      tabIndex={0}
      data-testid="organizer-page"
      onPointerDown={(e) => {
        lastType.current = e.pointerType;
        sort.onPointerDown(e);
      }}
      onClick={(e) => onClick(page.id, e, lastType.current === 'touch')}
      onDoubleClick={() => onOpen(page.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        if (lastType.current !== 'touch') onMenu(page.id, e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(page.id);
        if (e.key === ' ') {
          e.preventDefault();
          onClick(page.id, { shiftKey: e.shiftKey, ctrlKey: true, metaKey: false }, false);
        }
      }}
      className={`flex select-none flex-col items-center gap-1 rounded-lg p-2 outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-blue-500 ${
        selected ? 'bg-blue-100 ring-2 ring-blue-500 dark:bg-blue-950' : 'hover:bg-slate-200 dark:hover:bg-slate-700'
      } ${dragging ? 'opacity-40' : ''}`}
    >
      <div className="flex min-h-[140px] items-end">
        <PageCanvas page={page} width={THUMB} root={root} className="pointer-events-none" />
      </div>
      <span className="text-xs text-slate-600 dark:text-slate-300">
        {index + 1}
        {label ? ` (${label})` : ''}
      </span>
    </div>
  );
});

/** Full-screen page organizer: grid, multi-select, drag reorder, rotate/delete/duplicate/extract/insert. */
export function PagesOrganizer({ onGoToPage }: { onGoToPage?: (index: number) => void }) {
  const pages = useEditorStore((s) => s.doc.pages);
  const selection = usePagesUi((s) => s.selection);
  const close = usePagesUi((s) => s.close);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<PageSizeKey | 'neighbour'>('neighbour');
  const order = useMemo(() => pages.map((p) => p.id), [pages]);
  const selected = useMemo(() => new Set(selection.selected), [selection.selected]);
  const ids = selection.selected;
  const none = ids.length === 0;

  useEffect(() => usePagesUi.getState().prune(order), [order]);

  const setScroller = useCallback((el: HTMLDivElement | null) => {
    scrollRef.current = el;
    setRoot(el);
  }, []);

  const { bind, drag } = usePointerSort({
    scrollRef,
    axis: 'x',
    getMoveIds: (id) => {
      const sel = usePagesUi.getState().selection.selected;
      return sel.includes(id) ? useEditorStore.getState().doc.pages.map((p) => p.id).filter((x) => sel.includes(x)) : [id];
    },
    onPress: (id) => {
      const sel = usePagesUi.getState().selection.selected;
      if (!sel.includes(id)) usePagesUi.getState().setSelection([id]);
    },
    onMove: (moving, to) => movePageIds(moving, to),
    onLongPress: (id) => {
      const ui = usePagesUi.getState();
      const o = useEditorStore.getState().doc.pages.map((p) => p.id);
      if (!ui.selection.selected.includes(id)) ui.click(o, id, { ctrl: true });
    },
  });

  const onClick = useCallback(
    (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, touch: boolean) => {
      const ui = usePagesUi.getState();
      const o = useEditorStore.getState().doc.pages.map((p) => p.id);
      // Touch: once something is selected, taps toggle (there is no modifier key).
      const toggle = touch && ui.selection.selected.length > 0;
      ui.click(o, id, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey || toggle });
    },
    [],
  );
  const onMenu = useCallback((id: string, x: number, y: number) => {
    const ui = usePagesUi.getState();
    if (!ui.selection.selected.includes(id)) ui.setSelection([id]);
    ui.openMenu({ pageId: id, x, y, from: 'organizer' });
  }, []);
  const onOpen = useCallback(
    (id: string) => {
      const i = useEditorStore.getState().doc.pages.findIndex((p) => p.id === id);
      useEditorStore.getState().setCurrentPage(id);
      close();
      if (i >= 0) onGoToPage?.(i);
    },
    [close, onGoToPage],
  );

  // Keyboard: Delete, Ctrl+A.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && usePagesUi.getState().selection.selected.length > 0) {
        e.preventDefault();
        deleteSelected(targetIds(null));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        usePagesUi.getState().setSelection(order);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order]);

  const firstSel = order.findIndex((id) => selected.has(id));
  const lastSel = order.length - 1 - [...order].reverse().findIndex((id) => selected.has(id));
  const insertBlank = (after: boolean) => {
    const at = none ? (after ? order.length : 0) : after ? lastSel + 1 : firstSel;
    const id = insertBlankPage(at, size);
    usePagesUi.getState().setSelection([id]);
  };
  const insertAt = none ? order.length : lastSel + 1;

  const btn = `${secondaryBtn} inline-flex items-center gap-1.5 px-2.5 text-sm`;
  return (
    <Modal
      title="Organize pages"
      size="full"
      onClose={close}
      testId="pages-organizer"
      actions={
        <button type="button" className={primaryBtn} onClick={close}>
          Done
        </button>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
          <button type="button" className={btn} disabled={none} onClick={() => rotateSelected(ids, -90)} aria-label="Rotate left">
            <RotateCcw size={16} aria-hidden="true" /> Left
          </button>
          <button type="button" className={btn} disabled={none} onClick={() => rotateSelected(ids, 90)} aria-label="Rotate right">
            <RotateCw size={16} aria-hidden="true" /> Right
          </button>
          <button
            type="button"
            className={btn}
            disabled={none}
            onClick={() => {
              const created = duplicateSelected(ids);
              if (created.length) usePagesUi.getState().setSelection(created);
            }}
          >
            <Copy size={16} aria-hidden="true" /> Duplicate
          </button>
          <button type="button" className={btn} disabled={none || ids.length >= order.length} onClick={() => deleteSelected(ids)}>
            <Trash2 size={16} aria-hidden="true" /> Delete
          </button>
          <button type="button" className={btn} disabled={none} onClick={() => void extractWithNotice(ids)}>
            <Scissors size={16} aria-hidden="true" /> Extract
          </button>
          <span className="mx-1 h-6 w-px bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
          <label className="flex items-center gap-1 text-sm">
            <span className="sr-only">Blank page size</span>
            <select
              className={`${fieldCls} h-9 text-sm`}
              value={size}
              onChange={(e) => setSize(e.target.value as PageSizeKey | 'neighbour')}
            >
              <option value="neighbour">Same size as neighbour</option>
              {(Object.keys(PAGE_SIZES) as PageSizeKey[]).map((k) => (
                <option key={k} value={k}>
                  {PAGE_SIZES[k].label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={btn} onClick={() => insertBlank(false)}>
            <FilePlus2 size={16} aria-hidden="true" /> Blank before
          </button>
          <button type="button" className={btn} onClick={() => insertBlank(true)}>
            <FilePlus2 size={16} aria-hidden="true" /> Blank after
          </button>
          <button type="button" className={btn} onClick={() => void insertFromPicker(insertAt, 'pdf')}>
            <FileUp size={16} aria-hidden="true" /> From PDF
          </button>
          <button type="button" className={btn} onClick={() => void insertFromPicker(insertAt, 'image')}>
            <ImagePlus size={16} aria-hidden="true" /> From images
          </button>
          <span className="ml-auto text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
            {none ? `${order.length} pages` : `${ids.length} of ${order.length} selected`}
          </span>
          <button
            type="button"
            className="text-sm text-blue-700 underline disabled:opacity-40 dark:text-blue-300"
            onClick={() => usePagesUi.getState().setSelection(ids.length === order.length ? [] : order)}
          >
            {ids.length === order.length ? 'Select none' : 'Select all'}
          </button>
        </div>
        <p className="shrink-0 px-4 pt-2 text-xs text-slate-500 dark:text-slate-400">
          Click to select, Shift-click for a range, Ctrl-click to toggle. Drag to reorder. On touch: long-press to
          select, tap to add more, long-press and drag to move.
        </p>
        <div
          ref={setScroller}
          role="listbox"
          aria-multiselectable="true"
          aria-label="Pages"
          className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto p-3 [grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) usePagesUi.getState().setSelection([]);
          }}
        >
          {pages.map((p, i) => (
            <Cell
              key={p.id}
              page={p}
              index={i}
              selected={selected.has(p.id)}
              root={root}
              bind={bind}
              onClick={onClick}
              onMenu={onMenu}
              onOpen={onOpen}
              dragging={!!drag && drag.ids.includes(p.id)}
            />
          ))}
        </div>
      </div>
      <SortOverlay drag={drag} />
    </Modal>
  );
}
