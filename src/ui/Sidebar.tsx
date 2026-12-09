import { X } from 'lucide-react';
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
];

/**
 * Left sidebar. Static column from md up; a slide-over drawer (with backdrop) on phones.
 */
export function Sidebar({ onSelectPage }: { onSelectPage: (index: number) => void }) {
  const open = useViewerStore((s) => s.sidebarOpen);
  const tab = useViewerStore((s) => s.sidebarTab);
  const setOpen = useViewerStore((s) => s.setSidebarOpen);
  const setTab = useViewerStore((s) => s.setSidebarTab);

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
                className={`flex-1 px-3 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 ${
                  tab === t.id
                    ? 'border-b-2 border-blue-600 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <IconButton label={strings.sidebar.close} onClick={() => setOpen(false)} className="md:hidden">
            <X size={18} aria-hidden="true" />
          </IconButton>
        </div>
        {tab === 'thumbnails' ? <Thumbnails onSelect={select} /> : <Outline onSelect={select} />}
      </aside>
      <PagesHost onGoToPage={onSelectPage} />
    </>
  );
}
