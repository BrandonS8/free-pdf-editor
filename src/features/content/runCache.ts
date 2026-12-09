import type { PageText } from '../../core/content';
import type { PageRef, SourceDoc } from '../../model/types';

/** Loads the text runs/lines of one source page. Injected so tests don't need a worker. */
export type PageLoader = (src: SourceDoc, pageIndex: number) => Promise<PageText>;

export interface RunCache {
  /** Load (once) the runs of a source page. Concurrent callers share one request. */
  load: (src: SourceDoc, pageIndex: number) => Promise<PageText>;
  /** Already loaded runs, or undefined. */
  peek: (sourceId: string, pageIndex: number) => PageText | undefined;
  /** Drop one source's entries (or everything). */
  clear: (sourceId?: string) => void;
  /** Number of loader calls so far (for tests). */
  readonly loads: number;
}

const keyOf = (sourceId: string, pageIndex: number): string => `${sourceId}:${pageIndex}`;

/**
 * Cache of engine text runs by (source, page). Runs belong to the source page, so reordering,
 * rotating or duplicating pages in the document never invalidates them.
 */
export function createRunCache(loader: PageLoader): RunCache {
  const pending = new Map<string, Promise<PageText>>();
  const done = new Map<string, PageText>();
  let loads = 0;
  return {
    load(src, pageIndex) {
      const k = keyOf(src.id, pageIndex);
      const hit = done.get(k);
      if (hit) return Promise.resolve(hit);
      let p = pending.get(k);
      if (!p) {
        loads++;
        p = loader(src, pageIndex).then(
          (t) => {
            done.set(k, t);
            pending.delete(k);
            return t;
          },
          (e: unknown) => {
            pending.delete(k);
            throw e;
          },
        );
        pending.set(k, p);
      }
      return p;
    },
    peek: (sourceId, pageIndex) => done.get(keyOf(sourceId, pageIndex)),
    clear(sourceId) {
      if (!sourceId) {
        pending.clear();
        done.clear();
        return;
      }
      for (const k of [...pending.keys(), ...done.keys()]) {
        if (k.startsWith(`${sourceId}:`)) {
          pending.delete(k);
          done.delete(k);
        }
      }
    },
    get loads() {
      return loads;
    },
  };
}

/** The source document a page belongs to (null for blank pages or missing sources). */
export const sourceOf = (page: PageRef, sources: Record<string, SourceDoc>): SourceDoc | null =>
  page.source ? (sources[page.source] ?? null) : null;
