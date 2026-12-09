import type { PageText } from '../../core/content';
import { useEditorStore } from '../../model/store';
import type { PageRef } from '../../model/types';
import { useContentStore } from './contentStore';
import { runCache } from './runsLoader';

/** Runs of a page (cached, off the UI thread). Resolves null for blank pages / failures. */
export async function loadPageText(page: PageRef): Promise<PageText | null> {
  if (!page.source) return null;
  const src = useEditorStore.getState().doc.sources[page.source];
  if (!src) return null;
  const had = runCache.peek(src.id, page.sourceIndex);
  try {
    const t = await runCache.load(src, page.sourceIndex);
    if (!had) useContentStore.getState().bumpRuns();
    return t;
  } catch {
    return null;
  }
}

/** Already loaded runs of a page, or undefined. */
export function peekPageText(page: PageRef): PageText | undefined {
  return page.source ? runCache.peek(page.source, page.sourceIndex) : undefined;
}
