import { Loader2, X } from 'lucide-react';
import { dismissMessages, useOpenStatus } from '../model/openDocument';
import { strings } from './strings';

/** Loading progress plus error/notice messages from opening files. */
export function StatusBanner() {
  const { busy, name, progress, error, notice } = useOpenStatus();
  if (busy) {
    return (
      <div role="status" className="flex items-center gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
        <span>{strings.status.opening(name ?? '')}</span>
        {progress !== null && (
          <progress className="h-2 w-32" value={progress} max={1} aria-label={strings.status.opening(name ?? '')} />
        )}
      </div>
    );
  }
  const text = error ?? notice;
  if (!text) return null;
  return (
    <div
      role={error ? 'alert' : 'status'}
      className={`flex items-center gap-2 border-b px-4 py-2 text-sm ${
        error
          ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100'
          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100'
      }`}
    >
      <span className="flex-1">{text}</span>
      <button
        type="button"
        aria-label={strings.status.dismiss}
        onClick={dismissMessages}
        className="rounded p-1 hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-blue-500"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
