// @vitest-environment node
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { exportPdf } from '../../core/export';
import { emptyDoc } from '../../model/types';
import type { DocState, OcrWord, PageRef } from '../../model/types';
import { toWinAnsi } from './exportOcr';

async function makePdf(pageSize: [number, number] = [600, 800], extra?: (pdf: PDFDocument) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage(pageSize);
  extra?.(pdf);
  return pdf.save();
}

function docFrom(bytes: Uint8Array, page: Partial<PageRef> = {}, extra: Partial<DocState> = {}): DocState {
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'scan.pdf', bytes };
  doc.pages = [{ id: 'p0', source: 's1', sourceIndex: 0, width: 600, height: 800, rotation: 0, ...page }];
  return Object.assign(doc, extra);
}

const w = (text: string, x: number, y: number, ww: number, h: number, extra: Partial<OcrWord> = {}): OcrWord => ({
  text,
  x,
  y,
  w: ww,
  h,
  conf: 95,
  ...extra,
});

const WORDS: OcrWord[] = [
  w('Invoice', 50, 60, 70, 18),
  w('number', 130, 60, 66, 18, { eol: true }),
  w('Total', 50, 100, 40, 18),
  w('42.50', 100, 100, 44, 18, { eol: true }),
];

function content(pdf: PDFDocument): string {
  const ctx = pdf.context;
  const contents = pdf.getPage(0).node.Contents();
  const streams: PDFStream[] = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const s = ctx.lookup(contents.get(i));
      if (s instanceof PDFStream) streams.push(s);
    }
  } else if (contents instanceof PDFStream) streams.push(contents);
  return streams
    .map((s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents()).toString('latin1'))
    .join('\n');
}

async function extract(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pkg = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const pdf = await pdfjs.getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    standardFontDataUrl: join(pkg, 'standard_fonts') + '/',
    verbosity: 0,
  }).promise;
  const page = await pdf.getPage(1);
  const tc = await page.getTextContent();
  const items = tc.items.filter((i): i is TextItem => 'str' in i);
  return { items, text: items.map((i) => i.str).join('') };
}

describe('applyOcrLayers (via exportPdf)', () => {
  it('writes invisible text that pdf.js extracts, at the word positions', async () => {
    const doc = docFrom(await makePdf(), {}, { ocrLayers: { p0: WORDS } });
    const { bytes, warnings } = await exportPdf(doc, { flatten: false, embedState: false });
    expect(warnings).toEqual([]);

    const pdf = await PDFDocument.load(bytes);
    const stream = content(pdf);
    expect(stream).toMatch(/\b3 Tr\b/);
    expect(stream).toMatch(/\bTz\b/);

    const { items, text } = await extract(bytes);
    expect(text.replace(/\s+/g, ' ')).toContain('Invoice number');
    expect(text.replace(/\s+/g, ' ')).toContain('Total 42.50');
    const inv = items.find((i) => i.str.startsWith('Invoice'))!;
    expect(inv.transform[4]).toBeCloseTo(50, 1); // x of the word box
    // baseline: PDF y of box bottom (800 - 78) plus the descender allowance
    expect(inv.transform[5]).toBeGreaterThan(800 - 78);
    expect(inv.transform[5]).toBeLessThan(800 - 78 + 6);
    expect(inv.height).toBeCloseTo(20, 1); // 18 pt box / 0.9
    expect(inv.transform[0]).toBeGreaterThan(21); // Tz stretched Helvetica "Invoice" (~63 pt) to the 70 pt box
    expect(inv.transform[0]).toBeLessThan(24);
  });

  it('uses the CropBox as the model origin', async () => {
    const bytes = await makePdf([600, 800], (pdf) => pdf.getPage(0).setCropBox(100, 200, 400, 500));
    const doc = docFrom(bytes, { width: 400, height: 500 }, { ocrLayers: { p0: [w('Hello', 10, 20, 50, 12)] } });
    const out = await exportPdf(doc, { flatten: false, embedState: false });
    const { items } = await extract(out.bytes);
    const it = items.find((i) => i.str.startsWith('Hello'))!;
    expect(it.transform[4]).toBeCloseTo(110, 1);
    expect(it.transform[5]).toBeGreaterThan(200 + 500 - 32);
    expect(it.transform[5]).toBeLessThan(200 + 500 - 32 + 5);
  });

  it('draws text of rotated scans along the rotated direction', async () => {
    const doc = docFrom(await makePdf(), { rotation: 90 }, { ocrLayers: { p0: [w('Side', 100, 100, 14, 60, { rot: 90 })] } });
    const out = await exportPdf(doc, { flatten: false, embedState: false });
    const { items } = await extract(out.bytes);
    const it = items.find((i) => i.str.startsWith('Side'))!;
    expect(it.transform[0]).toBeCloseTo(0, 3);
    expect(it.transform[1]).toBeGreaterThan(5); // text runs upwards
  });

  it('does not write words under a redaction box', async () => {
    const doc = docFrom(
      await makePdf(),
      {},
      {
        ocrLayers: { p0: WORDS },
        objects: {
          r1: { id: 'r1', pageId: 'p0', type: 'redact', x: 45, y: 55, w: 160, h: 30, rotation: 0, opacity: 1, createdAt: 1, fill: '#000000' },
        },
      },
    );
    const out = await exportPdf(doc, { flatten: true, embedState: false });
    const { text } = await extract(out.bytes);
    expect(text).not.toContain('Invoice');
    expect(text).not.toContain('number');
    expect(text).toContain('42.50');
  });

  it('adds nothing when there is no OCR layer', async () => {
    const doc = docFrom(await makePdf());
    const out = await exportPdf(doc, { flatten: false, embedState: false });
    expect(content(await PDFDocument.load(out.bytes))).not.toMatch(/3 Tr/);
  });

  it('replaces characters Helvetica cannot encode and warns', async () => {
    const doc = docFrom(await makePdf(), {}, { ocrLayers: { p0: [w('日本', 10, 10, 40, 12), w('café', 60, 10, 40, 12)] } });
    const out = await exportPdf(doc, { flatten: false, embedState: false });
    expect(out.warnings.join(' ')).toContain('replaced');
    const { text } = await extract(out.bytes);
    expect(text).toContain('café');
  });
});

describe('toWinAnsi', () => {
  const ascii = (cp: number): boolean => cp >= 32 && cp < 127;
  it('keeps supported text, strips accents it cannot draw, and replaces the rest', () => {
    expect(toWinAnsi('Hello', ascii)).toBe('Hello');
    expect(toWinAnsi('café', ascii)).toBe('cafe');
    expect(toWinAnsi('ﬁne', ascii)).toBe('fine');
    expect(toWinAnsi('a日b', ascii)).toBe('a?b');
    expect(toWinAnsi('a​b\u0000', ascii)).toBe('ab');
  });
});
