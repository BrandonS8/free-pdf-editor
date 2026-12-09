import type { PageMatch } from './search';

const MARK = 'search-hit';
const MARK_CURRENT = 'search-hit-current';

/**
 * Wrap matched ranges inside text-layer spans in <mark> elements. Spans are reset to their
 * original text first, so this can be re-run for every query change. Returns the mark
 * elements of `current` (if any) so the caller can scroll to them.
 */
export function applyHighlights(
  divs: readonly HTMLElement[],
  strs: readonly string[],
  matches: readonly PageMatch[],
  current: number | null,
  touched: Set<HTMLElement>,
): HTMLElement[] {
  for (const d of touched) {
    const i = divs.indexOf(d);
    if (i >= 0) d.textContent = strs[i] ?? '';
  }
  touched.clear();

  const byItem = new Map<number, { start: number; end: number; match: number }[]>();
  matches.forEach((m, mi) => {
    for (const seg of m.segments) {
      const list = byItem.get(seg.item) ?? [];
      list.push({ start: seg.start, end: seg.end, match: mi });
      byItem.set(seg.item, list);
    }
  });

  const currentMarks: HTMLElement[] = [];
  for (const [item, ranges] of byItem) {
    const div = divs[item];
    const str = strs[item];
    // The layer must still hold the original text, otherwise offsets are meaningless.
    if (!div || str === undefined || div.textContent !== str) continue;
    ranges.sort((a, b) => a.start - b.start);
    const doc = div.ownerDocument;
    const nodes: Node[] = [];
    let pos = 0;
    for (const r of ranges) {
      if (r.start < pos) continue;
      if (r.start > pos) nodes.push(doc.createTextNode(str.slice(pos, r.start)));
      const mark = doc.createElement('mark');
      mark.className = r.match === current ? `${MARK} ${MARK_CURRENT}` : MARK;
      mark.textContent = str.slice(r.start, r.end);
      nodes.push(mark);
      if (r.match === current) currentMarks.push(mark);
      pos = r.end;
    }
    if (pos < str.length) nodes.push(doc.createTextNode(str.slice(pos)));
    div.replaceChildren(...nodes);
    touched.add(div);
  }
  return currentMarks;
}
