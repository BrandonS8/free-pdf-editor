import { useState } from 'react';
import { useEditorStore } from '../../model/store';
import type { ViewerController } from '../../features/viewer/useViewerController';
import { strings } from '../strings';

const inputCls =
  'h-10 w-12 rounded-md border border-slate-300 bg-white px-1 text-center text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

/** Current-page field with "of N". */
export function PageNumberInput({ controller }: { controller: ViewerController }) {
  const pages = useEditorStore((s) => s.doc.pages);
  const currentId = useEditorStore((s) => s.ui.currentPageId);
  const currentIndex = Math.max(0, pages.findIndex((p) => p.id === currentId));
  // null = not editing: show the live value.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(currentIndex + 1);
  const commit = () => {
    const n = Number.parseInt(text, 10);
    setDraft(null);
    if (Number.isFinite(n)) controller.scrollToPage(Math.min(pages.length, Math.max(1, n)) - 1);
  };
  return (
    <div className="flex shrink-0 items-center gap-1 self-center text-sm text-slate-600 dark:text-slate-300">
      <input
        aria-label={strings.toolbar.page}
        className={inputCls}
        inputMode="numeric"
        value={text}
        onFocus={(e) => {
          setDraft(text);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <span aria-hidden="true" className="whitespace-nowrap">
        {strings.toolbar.pageOf(pages.length)}
      </span>
    </div>
  );
}
