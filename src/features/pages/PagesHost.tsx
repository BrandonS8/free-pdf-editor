import { ChevronDown, LayoutGrid } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '../../ui/IconButton';
import { CropDialog } from './CropDialog';
import { InsertBlankDialog } from './InsertBlankDialog';
import { MergeDialog } from './MergeDialog';
import { PageMenu } from './PageMenu';
import { PagesOrganizer } from './PagesOrganizer';
import { usePagesUi } from './pagesUi';
import { SplitDialog } from './SplitDialog';
import { StampPagesDialog } from './StampPagesDialog';

/**
 * Mounts every page dialog, the page context menu and the notice toast. Rendered once by the
 * Sidebar (all pieces portal to `document.body`), so nothing else needs to mount it.
 */
export function PagesHost({ onGoToPage }: { onGoToPage?: (index: number) => void }) {
  const dialog = usePagesUi((s) => s.dialog);
  const notice = usePagesUi((s) => s.notice);
  const setNotice = usePagesUi((s) => s.setNotice);
  const close = usePagesUi((s) => s.close);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.kind === 'error' ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  return (
    <>
      {dialog === 'organizer' && <PagesOrganizer onGoToPage={onGoToPage} />}
      {dialog === 'split' && <SplitDialog />}
      {dialog === 'crop' && <CropDialog />}
      {dialog === 'stamps' && <StampPagesDialog />}
      {dialog === 'insertBlank' && <InsertBlankDialog />}
      {dialog === 'merge' && <MergeDialog onClose={close} />}
      <PageMenu />
      {notice &&
        createPortal(
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`fixed bottom-[calc(var(--dock-h,0px)+1rem)] left-1/2 z-[95] max-w-[92vw] -translate-x-1/2 rounded-lg px-4 py-2 text-sm text-white shadow-lg ${
              notice.kind === 'error' ? 'bg-red-700' : 'bg-slate-800'
            }`}
            onClick={() => setNotice(null)}
          >
            {notice.text}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Toolbar button that opens the page organizer. */
export function PagesButton() {
  const open = usePagesUi((s) => s.dialog === 'organizer');
  return (
    <IconButton label="Organize pages" pressed={open} onClick={() => usePagesUi.getState().open('organizer')}>
      <LayoutGrid size={20} aria-hidden="true" />
    </IconButton>
  );
}

const ENTRIES: { label: string; run: () => void }[] = [
  { label: 'Organize pages', run: () => usePagesUi.getState().open('organizer') },
  { label: 'Combine files...', run: () => usePagesUi.getState().open('merge') },
  { label: 'Split document...', run: () => usePagesUi.getState().open('split') },
  { label: 'Crop and resize pages...', run: () => usePagesUi.getState().open('crop') },
  { label: 'Page numbers and headers...', run: () => usePagesUi.getState().open('stamps', { stampTab: 'text' }) },
  { label: 'Watermark...', run: () => usePagesUi.getState().open('stamps', { stampTab: 'watermark' }) },
];

/** Toolbar dropdown with the page tools (organize, combine, split, crop, stamps). */
export function PagesMenu() {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - 240)), top: r.bottom + 4 });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label="Page tools"
        title="Page tools"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Page tools"
            data-no-tool
            className="fixed z-[90] min-w-56 rounded-lg border border-slate-200 bg-white py-1 text-sm text-slate-900 shadow-xl dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            style={pos}
          >
            {ENTRIES.map((e) => (
              <button
                key={e.label}
                type="button"
                role="menuitem"
                className="block min-h-9 w-full px-3 py-1.5 text-left hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none dark:hover:bg-slate-700 dark:focus-visible:bg-slate-700"
                onClick={() => {
                  setOpen(false);
                  e.run();
                }}
              >
                {e.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
