import { useEffect, useMemo } from 'react';
import { useEditorStore } from '../../model/store';
import { useContentStore } from './contentStore';
import { loadPageText, peekPageText } from './lines';
import type { LineEntry } from './textEdits';

/** Every editable line of every page (loads page runs one after another while `enabled`). */
export function useLineEntries(enabled: boolean): { entries: LineEntry[]; loading: boolean } {
  const pages = useEditorStore((s) => s.doc.pages);
  const version = useContentStore((s) => s.runsVersion);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      for (const p of pages) {
        if (cancelled) return;
        if (p.source && !peekPageText(p)) await loadPageText(p);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, pages]);
  return useMemo(() => {
    void version;
    const entries: LineEntry[] = [];
    let loading = false;
    for (const page of pages) {
      if (!page.source) continue;
      const t = peekPageText(page);
      if (!t) {
        loading = true;
        continue;
      }
      for (const line of t.lines) if (!line.invisible) entries.push({ page, line });
    }
    return { entries, loading };
  }, [pages, version]);
}
