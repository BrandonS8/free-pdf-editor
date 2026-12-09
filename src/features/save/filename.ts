const ILLEGAL = /[\\/:*?"<>|]/g;

/** Remove characters that are illegal in file names and make sure `ext` (e.g. ".pdf") is present. */
export function sanitizeFileName(name: string, ext: string, fallback = 'document'): string {
  const printable = [...name].filter((c) => c.charCodeAt(0) >= 32).join('');
  let base = printable
    .replace(ILLEGAL, '').replace(/\s+/g, ' ').trim();
  if (base.toLowerCase().endsWith(ext.toLowerCase())) base = base.slice(0, -ext.length).trim();
  base = base.replace(/^\.+/, '').replace(/[. ]+$/, '');
  return `${base || fallback}${ext}`;
}

/** "report.pdf" -> "report-edited.pdf" (already-edited names are kept). */
export function editedName(original: string | undefined): string {
  const base = (original ?? '').replace(/\.pdf$/i, '').trim();
  if (!base) return 'document-edited.pdf';
  return sanitizeFileName(/-edited$/i.test(base) ? base : `${base}-edited`, '.pdf');
}

/** Name without the extension, for building image file names. */
export function baseName(name: string): string {
  return sanitizeFileName(name, '.pdf').replace(/\.pdf$/i, '');
}

export function imageFileName(base: string, pageNumber: number, total: number, ext: 'png' | 'jpg'): string {
  const width = Math.max(2, String(total).length);
  return `${base}-page-${String(pageNumber).padStart(width, '0')}.${ext}`;
}

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: string };

/**
 * Parse "1-3,5" into sorted, unique 0-based page indexes. "4-" runs to the last page.
 */
export function parsePageRange(text: string, total: number): RangeResult {
  const src = text.replace(/\s+/g, '');
  if (!src) return { ok: false, error: 'Enter a page range such as 1-3,5.' };
  const set = new Set<number>();
  for (const part of src.split(',')) {
    if (!part) continue;
    const m = /^(\d+)(?:-(\d*))?$/.exec(part);
    if (!m) return { ok: false, error: `"${part}" is not a valid page or range.` };
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : m[2] === '' ? total : Number(m[2]);
    if (from < 1 || to < 1 || from > total || to > total) {
      return { ok: false, error: `Pages must be between 1 and ${total}.` };
    }
    if (to < from) return { ok: false, error: `"${part}" runs backwards.` };
    for (let i = from; i <= to; i++) set.add(i - 1);
  }
  if (set.size === 0) return { ok: false, error: 'Enter a page range such as 1-3,5.' };
  return { ok: true, pages: [...set].sort((a, b) => a - b) };
}
