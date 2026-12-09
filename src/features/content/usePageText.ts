import { useEffect } from 'react';
import type { PageText } from '../../core/content';
import type { PageRef } from '../../model/types';
import { useContentStore } from './contentStore';
import { loadPageText, peekPageText } from './lines';

/** Runs/lines of a page; loads them (in the worker) while `enabled`. Re-renders when they arrive. */
export function usePageText(page: PageRef, enabled: boolean): PageText | undefined {
  useContentStore((s) => s.runsVersion);
  useEffect(() => {
    if (enabled && !peekPageText(page)) void loadPageText(page);
  }, [enabled, page]);
  return peekPageText(page);
}
