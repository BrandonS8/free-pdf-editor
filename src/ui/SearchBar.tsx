import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { SearchController } from '../features/viewer/useSearch';
import { IconButton } from './IconButton';
import { strings } from './strings';

export function SearchBar({ search, onClose }: { search: SearchController; onClose: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const status = !search.query.trim()
    ? ''
    : search.total > 0
      ? strings.search.count(search.current + 1, search.total)
      : search.searching
        ? strings.search.searching
        : strings.search.none;

  return (
    <div
      role="search"
      aria-label={strings.search.label}
      className="safe-x flex shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800"
    >
      <input
        ref={ref}
        type="search"
        aria-label={strings.search.label}
        placeholder={strings.search.placeholder}
        value={search.query}
        onChange={(e) => search.setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) search.prev();
            else search.next();
          } else if (e.key === 'Escape') {
            onClose();
          }
        }}
        className="h-9 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
      />
      <span role="status" aria-live="polite" className="min-w-16 text-center text-xs text-slate-600 dark:text-slate-300" data-testid="search-count">
        {status}
      </span>
      <IconButton label={strings.search.prev} disabled={search.total === 0} onClick={search.prev}>
        <ChevronUp size={18} aria-hidden="true" />
      </IconButton>
      <IconButton label={strings.search.next} disabled={search.total === 0} onClick={search.next}>
        <ChevronDown size={18} aria-hidden="true" />
      </IconButton>
      <IconButton label={strings.search.close} onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
