/**
 * Page stamps: header/footer text, page numbers, Bates numbers and watermarks applied at export.
 *
 * The pure helpers (tokens, Bates, anchors) are shared with the on-screen preview
 * (`features/pages/PageStampsView`). Stamps are positioned in the DISPLAYED page (so "top" is the
 * visual top even on rotated pages) over the page's visible box (CropBox after cropping).
 */
import { StandardFonts, degrees, popGraphicsState, pushGraphicsState } from '@cantoo/pdf-lib';
import type { PDFDocument, PDFFont, PDFImage, PDFPage } from '@cantoo/pdf-lib';
import { rotatedSize, screenToPdf } from '../geometry';
import { toPdfColor } from '../color';
import { parsePageRange } from '../../features/save/filename';
import type { DocState, PageStamp, StampFont, StampPosition } from '../../model/types';

export interface StampTokenCtx {
  /** 1-based page number in the current order. */
  page: number;
  pages: number;
  date: string;
  filename: string;
  bates: string;
}

/** Replace `{page}`, `{pages}`, `{date}`, `{filename}`, `{bates}` (case-insensitive). */
export function expandTokens(text: string, ctx: StampTokenCtx): string {
  return text.replace(/\{(page|pages|date|filename|bates)\}/gi, (_m, key: string) => {
    switch (key.toLowerCase()) {
      case 'page':
        return String(ctx.page);
      case 'pages':
        return String(ctx.pages);
      case 'date':
        return ctx.date;
      case 'filename':
        return ctx.filename;
      default:
        return ctx.bates;
    }
  });
}

/** `prefix` + zero-padded number, e.g. ("ABC-", start 7, n 2, 6 digits) -> "ABC-000009". */
export function batesNumber(b: { prefix: string; start: number; digits: number }, n: number): string {
  const num = String(Math.max(0, Math.trunc(b.start) + n));
  return `${b.prefix}${num.padStart(Math.max(1, Math.trunc(b.digits)), '0')}`;
}

/** 0-based indexes of the pages a stamp applies to (empty/invalid range = every page). */
export function stampPageIndexes(stamp: Pick<PageStamp, 'range'>, total: number): number[] {
  if (!stamp.range.trim()) return Array.from({ length: total }, (_, i) => i);
  const r = parsePageRange(stamp.range, total);
  return r.ok ? r.pages : [];
}

export function todayIso(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** File name without extension, from the first source that backs a page. */
export function docBaseName(doc: DocState): string {
  const p = doc.pages.find((x) => x.source && doc.sources[x.source]);
  const name = (p?.source && doc.sources[p.source]?.name) || 'document';
  return name.replace(/\.pdf$/i, '');
}

/** Token context for the page at `pageIndex`, where `k` is its rank among the stamp's pages. */
export function tokenCtx(stamp: PageStamp, pageIndex: number, k: number, total: number, fileName: string, date: string): StampTokenCtx {
  return {
    page: pageIndex + 1,
    pages: total,
    date,
    filename: fileName,
    bates: stamp.bates ? batesNumber(stamp.bates, k) : '',
  };
}

const ASCENT = 0.8;

export interface StampAnchor {
  /** Baseline point in the displayed page (points, y-down). */
  x: number;
  y: number;
  align: 'start' | 'middle' | 'end';
}

/** Anchor of a header/footer text stamp on a displayed page of `w` x `h` points. */
export function stampAnchor(position: StampPosition, margin: number, size: number, w: number, h: number): StampAnchor {
  const [v, hz] = position.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
  const y = v === 'top' ? margin + size * ASCENT : h - margin - size * (1 - ASCENT);
  if (hz === 'left') return { x: margin, y, align: 'start' };
  if (hz === 'right') return { x: w - margin, y, align: 'end' };
  return { x: w / 2, y, align: 'middle' };
}

export const STAMP_POSITIONS: StampPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export function standardFontName(font: StampFont, bold: boolean, italic: boolean): StandardFonts {
  if (font === 'Times') {
    return bold
      ? italic
        ? StandardFonts.TimesRomanBoldItalic
        : StandardFonts.TimesRomanBold
      : italic
        ? StandardFonts.TimesRomanItalic
        : StandardFonts.TimesRoman;
  }
  if (font === 'Courier') {
    return bold
      ? italic
        ? StandardFonts.CourierBoldOblique
        : StandardFonts.CourierBold
      : italic
        ? StandardFonts.CourierOblique
        : StandardFonts.Courier;
  }
  return bold
    ? italic
      ? StandardFonts.HelveticaBoldOblique
      : StandardFonts.HelveticaBold
    : italic
      ? StandardFonts.HelveticaOblique
      : StandardFonts.Helvetica;
}

/** Drop characters the standard (WinAnsi) font cannot encode. */
function safeText(font: PDFFont, text: string): string {
  const set = new Set(font.getCharacterSet());
  return [...text.replace(/[\r\n\t]+/g, ' ')].filter((c) => set.has(c.codePointAt(0)!)).join('');
}

export interface StampExportOptions {
  fileName: string;
  date?: string;
}

interface DataUrlImage {
  bytes: Uint8Array;
  kind: 'png' | 'jpg';
}

function decodeImage(url: string): DataUrlImage | null {
  const m = /^data:[^;,]*;base64,(.*)$/s.exec(url);
  if (!m) return null;
  try {
    const bin = atob(m[1] ?? '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (bytes[0] === 0x89 && bytes[1] === 0x50) return { bytes, kind: 'png' };
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return { bytes, kind: 'jpg' };
  } catch {
    // fall through
  }
  return null;
}

type PagePriv = { getContentStream: (useExisting: boolean) => unknown; contentStreamRef?: unknown };

/** Run `draw` so its operators land in a fresh content stream, optionally moved behind the page content. */
function inFreshStream(page: PDFPage, behind: boolean, isolated: WeakSet<PDFPage>, draw: () => void): void {
  page.node.normalize();
  if (!behind && !isolated.has(page)) {
    const ctx = page.doc.context;
    // Wrap existing content in q/Q so unbalanced graphics state cannot affect the stamp.
    const start = ctx.register(ctx.contentStream([pushGraphicsState()]));
    const end = ctx.register(ctx.contentStream([popGraphicsState()]));
    page.node.wrapContentStreams(start, end);
    isolated.add(page);
  }
  const priv = page as unknown as PagePriv;
  priv.getContentStream(false);
  const ref = priv.contentStreamRef;
  draw();
  if (behind && ref) {
    const contents = page.node.Contents();
    if (contents && 'size' in contents) {
      const arr = contents as unknown as { size(): number; get(i: number): unknown; remove(i: number): void; insert(i: number, o: unknown): void };
      for (let i = 0; i < arr.size(); i++) {
        if (arr.get(i) === ref) {
          arr.remove(i);
          arr.insert(0, ref);
          break;
        }
      }
    }
  }
  // Subsequent drawing by others must not append to this stream.
  const cache = page as unknown as { contentStream?: unknown; contentStreamRef?: unknown };
  cache.contentStream = undefined;
  cache.contentStreamRef = undefined;
}

/** Apply every stamp in `doc.pageStamps` to the (index-aligned) output pages. */
export async function applyPageStamps(
  out: PDFDocument,
  doc: DocState,
  pages: PDFPage[],
  opts: StampExportOptions,
  warnings: string[],
): Promise<void> {
  const stamps = doc.pageStamps ?? [];
  if (stamps.length === 0) return;
  const date = opts.date ?? todayIso();
  const total = doc.pages.length;
  const fonts = new Map<string, PDFFont>();
  const images = new Map<string, PDFImage>();
  const isolated = new WeakSet<PDFPage>();

  for (const stamp of stamps) {
    const idx = stampPageIndexes(stamp, total);
    if (stamp.range.trim() && idx.length === 0) warnings.push(`A page stamp has an invalid page range ("${stamp.range}") and was skipped.`);
    let font: PDFFont | undefined;
    let image: PDFImage | undefined;
    if (stamp.kind === 'watermark-image') {
      const key = stamp.dataUrl ?? '';
      image = images.get(key);
      if (!image) {
        const d = decodeImage(key);
        if (!d) {
          warnings.push('A watermark image could not be embedded (PNG or JPEG required).');
          continue;
        }
        image = d.kind === 'png' ? await out.embedPng(d.bytes) : await out.embedJpg(d.bytes);
        images.set(key, image);
      }
    } else {
      const name = standardFontName(stamp.font, stamp.bold, stamp.italic);
      font = fonts.get(name);
      if (!font) {
        font = await out.embedFont(name);
        fonts.set(name, font);
      }
    }
    const { color, alpha } = toPdfColor(stamp.color);
    const opacity = Math.min(1, Math.max(0, stamp.opacity)) * alpha;

    idx.forEach((pageIndex, k) => {
      const page = pages[pageIndex];
      const ref = doc.pages[pageIndex];
      if (!page || !ref) return;
      const box = page.getCropBox();
      const geom = { width: box.width, height: box.height, rotation: ref.rotation };
      const disp = rotatedSize(geom);
      /** Displayed point (y-down) -> PDF user space. */
      const toPdf = (x: number, y: number) => {
        const m = screenToPdf({ x, y }, geom, 1);
        return { x: box.x + m.x, y: box.y + box.height - m.y };
      };

      if (stamp.kind === 'text' && font) {
        const text = safeText(font, expandTokens(stamp.text, tokenCtx(stamp, pageIndex, k, total, opts.fileName, date)));
        if (!text) return;
        const a = stampAnchor(stamp.position, stamp.margin, stamp.size, disp.width, disp.height);
        const w = font.widthOfTextAtSize(text, stamp.size);
        const sx = a.align === 'start' ? a.x : a.align === 'middle' ? a.x - w / 2 : a.x - w;
        const p = toPdf(sx, a.y);
        inFreshStream(page, stamp.behind, isolated, () =>
          page.drawText(text, { x: p.x, y: p.y, size: stamp.size, font: font!, color, opacity, rotate: degrees(ref.rotation) }),
        );
      } else if (stamp.kind === 'watermark-text' && font) {
        const text = safeText(font, expandTokens(stamp.text, tokenCtx(stamp, pageIndex, k, total, opts.fileName, date)));
        if (!text) return;
        const theta = stamp.angle + ref.rotation;
        const rad = (theta * Math.PI) / 180;
        const w = font.widthOfTextAtSize(text, stamp.size);
        const h = stamp.size * 0.35; // half the cap height: centre the text on its middle
        const c = toPdf(disp.width / 2, disp.height / 2);
        const x = c.x - (w / 2) * Math.cos(rad) + h * Math.sin(rad);
        const y = c.y - (w / 2) * Math.sin(rad) - h * Math.cos(rad);
        inFreshStream(page, stamp.behind, isolated, () =>
          page.drawText(text, { x, y, size: stamp.size, font: font!, color, opacity, rotate: degrees(theta) }),
        );
      } else if (stamp.kind === 'watermark-image' && image) {
        const w = disp.width * (stamp.imageScale ?? 0.5);
        const h = (w * image.height) / image.width;
        const theta = stamp.angle + ref.rotation;
        const rad = (theta * Math.PI) / 180;
        const c = toPdf(disp.width / 2, disp.height / 2);
        const x = c.x - (w / 2) * Math.cos(rad) + (h / 2) * Math.sin(rad);
        const y = c.y - (w / 2) * Math.sin(rad) - (h / 2) * Math.cos(rad);
        inFreshStream(page, stamp.behind, isolated, () =>
          page.drawImage(image!, { x, y, width: w, height: h, rotate: degrees(theta), opacity }),
        );
      }
    });
  }
}
