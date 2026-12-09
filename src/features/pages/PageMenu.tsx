import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '../../model/store';
import {
  deleteSelected,
  duplicateSelected,
  extractPages,
  insertFiles,
  rotateSelected,
  targetIds,
} from './actions';
import { IMAGE_ACCEPT, isImageFile, pickFiles } from './images';
import { usePagesUi } from './pagesUi';

interface Item {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Insert pages from picked files at `index`, reporting the outcome through the notice. */
export async function insertFromPicker(index: number, kind: 'pdf' | 'image'): Promise<void> {
  const ui = usePagesUi.getState();
  const files = await pickFiles(kind === 'pdf' ? 'application/pdf,.pdf' : IMAGE_ACCEPT, true);
  if (files.length === 0) return;
  if (kind === 'image' && !files.every(isImageFile)) {
    ui.setNotice({ kind: 'error', text: 'Choose image files (PNG, JPEG, WebP, GIF or BMP).' });
    return;
  }
  try {
    const n = await insertFiles(files, index, 'a4');
    ui.setNotice({ kind: 'ok', text: `Inserted ${n} page${n === 1 ? '' : 's'}.` });
  } catch (e) {
    ui.setNotice({ kind: 'error', text: msg(e) });
  }
}

export async function extractWithNotice(ids: string[]): Promise<void> {
  const ui = usePagesUi.getState();
  try {
    const name = await extractPages(ids);
    if (name) ui.setNotice({ kind: 'ok', text: `Saved ${ids.length} page${ids.length === 1 ? '' : 's'} as ${name}.` });
  } catch (e) {
    ui.setNotice({ kind: 'error', text: msg(e) });
  }
}

/**
 * Context menu for pages (right-click / long-press). Mounted once; driven by `usePagesUi.menu`.
 * Actions apply to the selection when the page is part of it, otherwise to that one page.
 */
export function PageMenu() {
  const menu = usePagesUi((s) => s.menu);
  const close = usePagesUi((s) => s.closeMenu);
  const ref = useRef<HTMLDivElement>(null);

  // Keep the menu inside the viewport (measured after it renders, so no flash at the wrong spot).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!menu || !el) return;
    el.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - el.offsetHeight - 4))}px`;
    el.style.visibility = 'visible';
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [menu, close]);

  if (!menu) return null;
  const doc = useEditorStore.getState().doc;
  const ids = targetIds(menu.pageId);
  const index = doc.pages.findIndex((p) => p.id === menu.pageId);
  const first = doc.pages.findIndex((p) => p.id === ids[0]);
  const last = doc.pages.length - 1 - [...doc.pages].reverse().findIndex((p) => p.id === ids[ids.length - 1]);
  const many = ids.length > 1;
  const noun = many ? `${ids.length} pages` : 'page';
  const ui = usePagesUi.getState();
  const run = (fn: () => void) => () => {
    close();
    fn();
  };

  const items: Item[] = [
    { label: `Rotate ${noun} left`, onSelect: run(() => rotateSelected(ids, -90)) },
    { label: `Rotate ${noun} right`, onSelect: run(() => rotateSelected(ids, 90)) },
    {
      label: `Duplicate ${noun}`,
      onSelect: run(() => {
        const created = duplicateSelected(ids);
        if (created.length) ui.setSelection(created);
      }),
    },
    { label: `Extract ${noun}...`, onSelect: run(() => void extractWithNotice(ids)) },
    {
      label: `Delete ${noun}`,
      danger: true,
      disabled: ids.length >= doc.pages.length,
      onSelect: run(() => {
        deleteSelected(ids);
      }),
    },
    {
      label: 'Insert blank page before...',
      separatorBefore: true,
      onSelect: run(() => ui.open('insertBlank', { insertAt: Math.max(0, first) })),
    },
    {
      label: 'Insert blank page after...',
      onSelect: run(() => ui.open('insertBlank', { insertAt: Math.max(0, last) + 1 })),
    },
    { label: 'Insert pages from PDF...', onSelect: run(() => void insertFromPicker(Math.max(0, last) + 1, 'pdf')) },
    { label: 'Insert pages from images...', onSelect: run(() => void insertFromPicker(Math.max(0, last) + 1, 'image')) },
    {
      label: 'Crop or resize...',
      separatorBefore: true,
      onSelect: run(() => {
        useEditorStore.getState().setCurrentPage(menu.pageId);
        ui.open('crop');
      }),
    },
  ];
  if (menu.from === 'sidebar') {
    items.push({ label: 'Organize pages...', onSelect: run(() => ui.open('organizer')) });
  }
  void index;

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Page actions"
      data-no-tool
      className="fixed z-[90] min-w-52 rounded-lg border border-slate-200 bg-white py-1 text-sm text-slate-900 shadow-xl dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
      style={{ left: menu.x, top: menu.y, visibility: 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it) => (
        <div key={it.label}>
          {it.separatorBefore && <div className="my-1 h-px bg-slate-200 dark:bg-slate-700" role="separator" />}
          <button
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={it.onSelect}
            className={`block min-h-9 w-full px-3 py-1.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none disabled:opacity-40 dark:hover:bg-slate-700 dark:focus-visible:bg-slate-700 ${
              it.danger ? 'text-red-600 dark:text-red-400' : ''
            }`}
          >
            {it.label}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
