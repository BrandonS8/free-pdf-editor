/** Split planning: turn user choices into page groups. Pure; the dialog does the exporting. */
import { parsePageRange } from '../save/filename';

export interface SplitGroup {
  title: string;
  /** 0-based page indexes in the current document order. */
  pages: number[];
}

const span = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/**
 * "1-3,4-6" -> one group per comma-separated part. Each part is validated by the shared range
 * parser; overlapping groups are allowed.
 */
export function splitByRanges(text: string, total: number): { ok: true; groups: SplitGroup[] } | { ok: false; error: string } {
  const parts = text
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, error: 'Enter page ranges such as 1-3,4-6.' };
  const groups: SplitGroup[] = [];
  for (const part of parts) {
    const r = parsePageRange(part, total);
    if (!r.ok) return r;
    groups.push({ title: `pages ${part.replace(/\s+/g, '')}`, pages: r.pages });
  }
  return { ok: true, groups };
}

/** Every `n` pages (the last group may be shorter). */
export function splitEveryN(n: number, total: number): SplitGroup[] {
  const size = Math.max(1, Math.trunc(n));
  const groups: SplitGroup[] = [];
  for (let from = 0; from < total; from += size) {
    const to = Math.min(total - 1, from + size - 1);
    groups.push({ title: from === to ? `page ${from + 1}` : `pages ${from + 1}-${to + 1}`, pages: span(from, to) });
  }
  return groups;
}

export interface BookmarkEntry {
  title: string;
  /** 0-based page index the bookmark points at. */
  pageIndex: number;
}

/**
 * Top-level bookmarks -> groups: each bookmark starts a group that runs to the page before the
 * next bookmark. Bookmarks on the same page collapse into the first; pages before the first
 * bookmark form a "Front matter" group.
 */
export function splitByBookmarks(entries: BookmarkEntry[], total: number): SplitGroup[] {
  if (total <= 0) return [];
  const valid = entries
    .filter((e) => Number.isInteger(e.pageIndex) && e.pageIndex >= 0 && e.pageIndex < total)
    .sort((a, b) => a.pageIndex - b.pageIndex);
  const starts: BookmarkEntry[] = [];
  for (const e of valid) if (starts.length === 0 || starts[starts.length - 1]!.pageIndex !== e.pageIndex) starts.push(e);
  if (starts.length === 0) return [];
  if (starts[0]!.pageIndex > 0) starts.unshift({ title: 'Front matter', pageIndex: 0 });
  return starts.map((e, i) => ({
    title: e.title.trim() || `Section ${i + 1}`,
    pages: span(e.pageIndex, (starts[i + 1]?.pageIndex ?? total) - 1),
  }));
}

/** Unique, file-system safe names (without extension): "base-01-title", ... */
export function splitFileNames(base: string, groups: SplitGroup[]): string[] {
  const width = Math.max(2, String(groups.length).length);
  const used = new Set<string>();
  return groups.map((g, i) => {
    const title = [...g.title]
      .filter((c) => c.charCodeAt(0) >= 32)
      .join('')
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50);
    let name = `${base}-${String(i + 1).padStart(width, '0')}${title ? `-${title}` : ''}`;
    while (used.has(name.toLowerCase())) name += '_';
    used.add(name.toLowerCase());
    return name;
  });
}
