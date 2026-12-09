export interface TextSegment {
  /** Index into the page's text items. */
  item: number;
  start: number;
  end: number;
}

export interface PageMatch {
  segments: TextSegment[];
}

/** Lower-case per character so string length (and therefore offsets) never changes. */
export function foldCase(s: string): string {
  let out = '';
  for (const ch of s) {
    const lower = ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

/**
 * Case-insensitive, non-overlapping search over a page's text items. Items are joined in
 * reading order; a line break after an item acts as a single space, so a match can span
 * items and line ends. Returns, per match, the item ranges it covers.
 */
export function findMatches(
  items: readonly string[],
  hasEol: readonly boolean[],
  query: string,
): PageMatch[] {
  const needle = foldCase(query.trim().replace(/\s+/g, ' '));
  if (!needle) return [];
  const starts: number[] = [];
  let joined = '';
  for (let i = 0; i < items.length; i++) {
    starts.push(joined.length);
    joined += items[i]!;
    if (hasEol[i]) joined += ' ';
  }
  const hay = foldCase(joined).replace(/\s/g, (c) => (c === ' ' ? c : ' '));
  const matches: PageMatch[] = [];
  let from = 0;
  while (from <= hay.length - needle.length) {
    const at = hay.indexOf(needle, from);
    if (at < 0) break;
    matches.push({ segments: segmentsFor(items, starts, at, at + needle.length) });
    from = at + needle.length;
  }
  return matches.filter((m) => m.segments.length > 0);
}

function segmentsFor(
  items: readonly string[],
  starts: readonly number[],
  from: number,
  to: number,
): TextSegment[] {
  const out: TextSegment[] = [];
  // Binary search for the first item whose end is after `from`.
  let lo = 0;
  let hi = items.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid]! + items[mid]!.length <= from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < items.length && starts[i]! < to; i++) {
    const s = Math.max(from, starts[i]!) - starts[i]!;
    const e = Math.min(to, starts[i]! + items[i]!.length) - starts[i]!;
    if (e > s) out.push({ item: i, start: s, end: e });
  }
  return out;
}
