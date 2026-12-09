import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CommentsPanel, useCommentCount } from '../features/annotations';
import { Outline } from '../features/viewer/Outline';
import { PagesHost } from '../features/pages/PagesHost';
import { Thumbnails } from '../features/viewer/Thumbnails';
import { useViewerStore } from '../features/viewer/viewerStore';
import type { SidebarTab } from '../features/viewer/viewerStore';
import { IconButton } from './IconButton';
import { strings } from './strings';

const TABS: { id: SidebarTab; label: string }[] = [
  { id: 'thumbnails', label: strings.sidebar.thumbnails },
  { id: 'outline', label: strings.sidebar.outline },
  { id: 'comments', label: strings.sidebar.comments },
];

/**
 * Left sidebar. Static column from md up; a slide-over drawer (with backdrop) on phones.
 */
export function Sidebar({ onSelectPage }: { onSelectPage: (index: number) => void }) {
  const open = useViewerStore((s) => s.sidebarOpen);
  const tab = useViewerStore((s) => s.sidebarTab);
  const setOpen = useViewerStore((s) => s.setSidebarOpen);
  const setTab = useViewerStore((s) => s.setSidebarTab);
  const commentCount = useCommentCount();

  // The drawer is closed on phones and open on desktop; follow viewport changes across the breakpoint
  // (rotation, window resize, device emulation) and apply the right default on first mount.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767.98px)');
    setOpen(!mq.matches);
    const onChange = (e: MediaQueryListEvent) => setOpen(!e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [setOpen]);

  const select = (index: number) => {
    onSelectPage(index);
    if (typeof window !== 'undefined' && window.innerWidth < 768) setOpen(false);
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        aria-label={strings.sidebar.label}
        className={`safe-x fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-slate-100 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] transition-transform duration-200 dark:border-slate-700 dark:bg-slate-800 md:static md:z-auto md:w-56 md:max-w-none md:translate-x-0 md:pb-0 md:pt-0 md:transition-none ${
          open ? 'translate-x-0' : 'invisible -translate-x-full md:hidden'
        }`}
      >
        <div className="flex items-center border-b border-slate-200 dark:border-slate-700">
          <div role="tablist" aria-label={strings.sidebar.label} className="flex flex-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`flex-1 px-1 py-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 ${
                  tab === t.id
                    ? 'border-b-2 border-blue-600 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {t.label}
                {t.id === 'comments' && commentCount > 0 && (
                  <span
                    data-testid="comment-badge"
                    className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-xs font-semibold text-white"
                  >
                    {commentCount}
                  </span>
                )}
              </button>
            ))}
          </div>
          <IconButton label={strings.sidebar.close} onClick={() => setOpen(false)} className="md:hidden">
            <X size={18} aria-hidden="true" />
          </IconButton>
        </div>
        {tab === 'thumbnails' ? (
          <Thumbnails onSelect={select} />
        ) : tab === 'outline' ? (
          <Outline onSelect={select} />
        ) : (
          <CommentsPanel onSelectPage={select} />
        )}
      </aside>
      <PagesHost onGoToPage={onSelectPage} />
    </>
  );
}
