import { useEffect, useState } from 'react';
import { useEditorStore } from '../model/store';
import { clearSession, peekSession, restoreSession, useSessionStatus } from './session';
import type { SessionMeta } from './session';
import { storageStrings } from './strings';

export function formatSavedAt(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const sameDay = new Date(now).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString()} ${time}`;
}

/** Shown on the landing page when an autosaved session exists. */
export function RestoreBanner() {
  const [meta, setMeta] = useState<SessionMeta | null>(null);
  const hasDoc = useEditorStore((s) => s.doc.pages.length > 0);
  const quota = useSessionStatus((s) => s.quotaExceeded);

  useEffect(() => {
    let live = true;
    void peekSession().then((m) => {
      if (live) setMeta(m);
    });
    return () => {
      live = false;
    };
  }, []);

  if (quota && hasDoc) {
    return (
      <div role="alert" className="bg-amber-100 px-4 py-2 text-sm text-amber-900">
        {storageStrings.quota}
      </div>
    );
  }
  if (!meta || hasDoc) return null;
  return (
    <div
      role="region"
      aria-label="Restore session"
      className="flex flex-wrap items-center justify-center gap-3 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100"
    >
      <span>{storageStrings.restoreBanner(formatSavedAt(meta.savedAt), meta.name)}</span>
      <button
        type="button"
        className="min-h-9 rounded-md bg-blue-600 px-3 font-medium text-white hover:bg-blue-700"
        onClick={() => {
          void restoreSession().then((ok) => {
            if (ok) setMeta(null);
          });
        }}
      >
        {storageStrings.restore}
      </button>
      <button
        type="button"
        className="min-h-9 rounded-md px-3 font-medium hover:bg-blue-100 dark:hover:bg-blue-900"
        onClick={() => {
          void clearSession();
          setMeta(null);
        }}
      >
        {storageStrings.discard}
      </button>
    </div>
  );
}
