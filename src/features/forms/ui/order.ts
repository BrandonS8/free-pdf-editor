import type { FieldTarget, FormFieldInfo } from '../types';

/**
 * Reading order of detected targets: top to bottom, left to right. Targets whose vertical
 * centres are within half a line of each other count as one row.
 */
export function readingOrder<T extends Pick<FieldTarget, 'rect'>>(targets: readonly T[]): T[] {
  const cy = (t: T): number => t.rect.y + t.rect.h / 2;
  const sorted = [...targets].sort((a, b) => cy(a) - cy(b) || a.rect.x - b.rect.x);
  const rows: T[][] = [];
  for (const t of sorted) {
    const row = rows[rows.length - 1];
    const ref = row?.[0];
    const tol = Math.max(3, Math.min(t.rect.h, ref ? ref.rect.h : t.rect.h) * 0.5);
    if (row && ref && Math.abs(cy(t) - cy(ref)) <= tol) row.push(t);
    else rows.push([t]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.rect.x - b.rect.x));
}

/**
 * Next (dir 1) or previous (dir -1) target after `fromId` in reading order, skipping
 * checkboxes. Falls back to the point `from` when the id is unknown. Null at the ends.
 */
export function adjacentTarget(
  targets: readonly FieldTarget[],
  from: { id?: string; x: number; y: number },
  dir: 1 | -1,
): FieldTarget | null {
  const ordered = readingOrder(targets).filter((t) => t.shape !== 'checkbox');
  const idx = from.id ? ordered.findIndex((t) => t.id === from.id) : -1;
  if (idx >= 0) return ordered[idx + dir] ?? null;
  const pos = (t: FieldTarget): [number, number] => [t.rect.y + t.rect.h / 2, t.rect.x];
  const after = (t: FieldTarget): boolean => {
    const [ty, tx] = pos(t);
    return ty > from.y + 2 || (Math.abs(ty - from.y) <= 2 && tx > from.x);
  };
  const before = (t: FieldTarget): boolean => {
    const [ty, tx] = pos(t);
    return ty < from.y - 2 || (Math.abs(ty - from.y) <= 2 && tx < from.x);
  };
  return dir === 1 ? (ordered.find(after) ?? null) : ([...ordered].reverse().find(before) ?? null);
}

/**
 * Tab order of AcroForm fields: by page, then the order pdf.js reports them (the PDF's own
 * annotation order, which is the author's tab order). Stable across re-renders.
 */
export function fieldTabOrder(fields: readonly FormFieldInfo[]): FormFieldInfo[] {
  return fields.map((f, i) => ({ f, i })).sort((a, b) => a.f.pageIndex - b.f.pageIndex || a.i - b.i).map((x) => x.f);
}
