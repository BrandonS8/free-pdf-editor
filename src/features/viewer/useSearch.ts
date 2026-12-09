import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCachedPdf } from '../../core/pdfjs';
import type { PageRef } from '../../model/types';
import { findMatches } from './search';
import type { PageMatch } from './search';
import { getPageText, textItems } from './textCache';

export interface SearchHit {
  pageIndex: number;
  pageId: string;
  /** Index of the match within its page. */
  match: number;
}

export interface SearchController {
  query: string;
  setQuery: (q: string) => void;
  total: number;
  /** 0-based index into all hits, or -1 when none. */
  current: number;
  searching: boolean;
  next: () => void;
  prev: () => void;
  matchesByPage: Map<string, PageMatch[]>;
  currentHit: { pageId: string; match: number } | null;
  /** Bumped on next/prev/new query so the page scrolls its current mark into view. */
  focusToken: number;
  /** Page index to scroll to for the current hit (changes with focusToken). */
  currentPageIndex: number;
}

const EMPTY = new Map<string, PageMatch[]>();

/** Case-insensitive search across all pages; results stream in page by page. */
export function useSearch(pages: PageRef[], enabled: boolean): SearchController {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [byPage, setByPage] = useState<Map<string, PageMatch[]>>(EMPTY);
  const [current, setCurrent] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [focusToken, setFocusToken] = useState(0);

  useEffect(() => {
    const q = query.trim();
    if (!enabled || !q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setHits([]);
      setByPage(EMPTY);
      setCurrent(-1);
      const map = new Map<string, PageMatch[]>();
      const all: SearchHit[] = [];
      let sinceFlush = 0;
      const flush = (final: boolean) => {
        setHits(all.slice());
        setByPage(new Map(map));
        setCurrent((c) => (all.length === 0 ? -1 : c < 0 ? 0 : c));
        if (final) setSearching(false);
      };
      for (let i = 0; i < pages.length; i++) {
        if (cancelled) return;
        const page = pages[i]!;
        const pdf = page.source ? getCachedPdf(page.source) : undefined;
        if (!pdf) continue;
        try {
          const { strs, eol } = textItems(await getPageText(pdf, page.sourceIndex));
          const matches = findMatches(strs, eol, q);
          if (matches.length) {
            map.set(page.id, matches);
            matches.forEach((_, m) => all.push({ pageIndex: i, pageId: page.id, match: m }));
          }
        } catch {
          // Unreadable page: skip it.
        }
        if (++sinceFlush >= 8) {
          sinceFlush = 0;
          flush(false);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      if (!cancelled) {
        flush(true);
        setFocusToken((t) => t + 1);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, pages, enabled]);

  const move = useCallback(
    (dir: 1 | -1) => {
      if (hits.length === 0) return;
      setCurrent((c) => (c + dir + hits.length) % hits.length);
      setFocusToken((t) => t + 1);
    },
    [hits.length],
  );

  const active = enabled && query.trim().length > 0;
  const hit = active ? hits[current] : undefined;
  const currentHit = useMemo(
    () => (hit ? { pageId: hit.pageId, match: hit.match } : null),
    [hit],
  );

  return {
    query,
    setQuery,
    total: active ? hits.length : 0,
    current: active ? current : -1,
    searching: active && searching,
    next: useCallback(() => move(1), [move]),
    prev: useCallback(() => move(-1), [move]),
    matchesByPage: active ? byPage : EMPTY,
    currentHit,
    focusToken,
    currentPageIndex: hit?.pageIndex ?? -1,
  };
}
