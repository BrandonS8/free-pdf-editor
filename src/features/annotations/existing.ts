import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PageRef } from '../../model/types';

/** Annotations already present in the opened PDF (read-only listing for the comments panel). */

export interface RawAnnotation {
  id?: string;
  subtype?: string;
  contentsObj?: { str?: string } | null;
  titleObj?: { str?: string } | null;
  modificationDate?: string | null;
  creationDate?: string | null;
  color?: ArrayLike<number> | null;
  inReplyTo?: string | null;
  hasPopup?: boolean;
  rect?: ArrayLike<number>;
}

export interface ExistingAnnotation {
  key: string;
  pageId: string;
  pageIndex: number;
  subtype: string;
  author: string;
  text: string;
  date: string | null;
  color: string | null;
  replies: { author: string; text: string; date: string | null }[];
}

/** Annotation kinds that make sense in a comments list. */
const COMMENT_SUBTYPES = new Set([
  'Text',
  'FreeText',
  'Highlight',
  'Underline',
  'StrikeOut',
  'Squiggly',
  'Stamp',
  'Caret',
  'Ink',
  'Line',
  'Square',
  'Circle',
  'Polygon',
  'PolyLine',
  'FileAttachment',
]);

/** Subtypes listed even without text (they are comments by nature). */
const ALWAYS = new Set(['Text', 'FreeText']);

const hex = (n: number): string => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
export function colorToHex(c: ArrayLike<number> | null | undefined): string | null {
  if (!c || c.length < 3) return null;
  return `#${hex(c[0]!)}${hex(c[1]!)}${hex(c[2]!)}`;
}

/** PDF date string (`D:YYYYMMDDHHmmSS...`) to ISO-ish text; null when unparseable. */
export function parsePdfDate(s: string | null | undefined): string | null {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s ?? '');
  if (!m) return null;
  const [, y, mo = '01', d = '01', h = '00', mi = '00'] = m;
  return `${y}-${mo}-${d} ${h}:${mi}`;
}

/** Turn pdf.js annotation data of one page into list entries (replies folded into their parent). */
export function mapPdfjsAnnotations(raw: readonly RawAnnotation[], page: Pick<PageRef, 'id'>, pageIndex: number): ExistingAnnotation[] {
  const byId = new Map<string, ExistingAnnotation>();
  const out: ExistingAnnotation[] = [];
  const replies: RawAnnotation[] = [];
  for (const a of raw) {
    const subtype = a.subtype ?? '';
    if (!COMMENT_SUBTYPES.has(subtype)) continue;
    if (a.inReplyTo) {
      replies.push(a);
      continue;
    }
    const text = (a.contentsObj?.str ?? '').trim();
    if (!text && !ALWAYS.has(subtype)) continue;
    const item: ExistingAnnotation = {
      key: `${page.id}:${a.id ?? out.length}`,
      pageId: page.id,
      pageIndex,
      subtype,
      author: (a.titleObj?.str ?? '').trim(),
      text,
      date: parsePdfDate(a.modificationDate ?? a.creationDate),
      color: colorToHex(a.color),
      replies: [],
    };
    out.push(item);
    if (a.id) byId.set(a.id, item);
  }
  for (const r of replies) {
    const parent = r.inReplyTo ? byId.get(r.inReplyTo) : undefined;
    const text = (r.contentsObj?.str ?? '').trim();
    if (parent && text) {
      parent.replies.push({ author: (r.titleObj?.str ?? '').trim(), text, date: parsePdfDate(r.modificationDate ?? r.creationDate) });
    }
  }
  return out;
}

/** Read the annotations of every page that comes from a loaded source PDF. */
export async function readExistingAnnotations(
  pages: readonly PageRef[],
  getPdf: (sourceId: string) => PDFDocumentProxy | undefined,
): Promise<ExistingAnnotation[]> {
  const out: ExistingAnnotation[] = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]!;
    const pdf = page.source ? getPdf(page.source) : undefined;
    if (!pdf) continue;
    try {
      const p = await pdf.getPage(page.sourceIndex + 1);
      const raw = (await p.getAnnotations()) as unknown as RawAnnotation[];
      out.push(...mapPdfjsAnnotations(raw, page, i));
    } catch {
      /* unreadable page: skip */
    }
  }
  return out;
}
