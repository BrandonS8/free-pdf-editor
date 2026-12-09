/**
 * Writes OCR words into the exported PDF as invisible text (render mode 3, Helvetica, one word at
 * a time, scaled with `Tz` to the recognized width) so the pages become selectable and searchable.
 * Pure TS (no DOM); runs in the browser and in node. Called by `core/export` after the page's
 * objects are drawn and before page boxes are applied.
 */
import {
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
} from '@cantoo/pdf-lib';
import type { PDFDocument, PDFFont, PDFPage } from '@cantoo/pdf-lib';
import type { DocState, OcrWord } from '../../model/types';
import { placeWord, wordsOutside } from './geometry';
import type { Box } from './geometry';

/**
 * Make text encodable in Helvetica (WinAnsi): keep what the font has, decompose accents/ligatures
 * where that helps (NFKD without combining marks), drop control characters, else use '?'.
 */
export function toWinAnsi(text: string, supported: (codePoint: number) => boolean): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 32 || (cp >= 0x7f && cp < 0xa0 && !supported(cp)) || (cp >= 0x200b && cp <= 0x200f) || cp === 0xfeff) continue;
    if (supported(cp)) {
      out += ch;
      continue;
    }
    const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    let ok = base.length > 0;
    for (const b of base) ok &&= supported(b.codePointAt(0) ?? 0);
    out += ok ? base : '?';
  }
  return out;
}

const num = (n: number): PDFNumber => PDFNumber.of(Math.round(n * 1000) / 1000);

/** Wrap existing page content in q/Q so our operators start from a clean graphics state. */
function isolate(pdfDoc: PDFDocument, page: PDFPage): void {
  page.node.normalize();
  const ctx = pdfDoc.context;
  page.node.wrapContentStreams(
    ctx.register(ctx.contentStream([pushGraphicsState()])),
    ctx.register(ctx.contentStream([popGraphicsState()])),
  );
}

export interface OcrExportStats {
  pages: number;
  words: number;
}

/**
 * `pagesOut` is index-aligned with `doc.pages`. Words overlapping a redaction box are not written,
 * so redacted text cannot be recovered from the invisible layer.
 */
export async function applyOcrLayers(
  pdfDoc: PDFDocument,
  doc: DocState,
  pagesOut: PDFPage[],
  warnings: string[] = [],
): Promise<OcrExportStats> {
  const layers = doc.ocrLayers;
  const stats: OcrExportStats = { pages: 0, words: 0 };
  if (!layers) return stats;
  const wanted = doc.pages.some((p) => (layers[p.id]?.length ?? 0) > 0);
  if (!wanted) return stats;

  const font: PDFFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const charset = new Set(font.getCharacterSet());
  const supported = (cp: number): boolean => charset.has(cp);
  const measure = (t: string, size: number): number => font.widthOfTextAtSize(t, size);

  const redactions = new Map<string, Box[]>();
  for (const o of Object.values(doc.objects)) {
    if (o.type !== 'redact') continue;
    const list = redactions.get(o.pageId) ?? [];
    list.push({ x: o.x, y: o.y, w: o.w, h: o.h });
    redactions.set(o.pageId, list);
  }

  let lossy = false;
  doc.pages.forEach((ref, i) => {
    const page = pagesOut[i];
    const all: OcrWord[] | undefined = layers[ref.id];
    if (!page || !all?.length) return;
    const words = wordsOutside(all, redactions.get(ref.id) ?? []);
    const cb = page.getCropBox();
    const fontName = page.node.newFontDictionary(font.name, font.ref);
    const ops: PDFOperator[] = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
    let written = 0;
    for (const w of words) {
      const text = toWinAnsi(w.text, supported);
      if (!text.trim()) continue;
      if (text.includes('?') && !w.text.includes('?')) lossy = true;
      const p = placeWord(w, text, cb, measure);
      if (!p) continue;
      const rad = (p.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      ops.push(
        setFontAndSize(fontName, p.fontSize),
        PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [num(p.hScale)]),
        setTextMatrix(num(cos), num(sin), num(-sin), num(cos), num(p.x), num(p.y)),
        // A trailing space (outside the fitted width) lets text extraction separate the words.
        showText(font.encodeText(w.eol ? text : `${text} `)),
      );
      written++;
    }
    if (written === 0) return;
    ops.push(endText(), popGraphicsState());
    isolate(pdfDoc, page);
    page.pushOperators(...ops);
    stats.pages++;
    stats.words += written;
  });
  if (lossy) warnings.push('Some recognized characters are not supported by the PDF text layer and were replaced with "?".');
  return stats;
}
