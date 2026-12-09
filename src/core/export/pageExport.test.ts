// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFRawStream, PDFStream, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib';
import type { PDFPage, PDFRef } from '@cantoo/pdf-lib';
import type { DocState, PageRef, PageStamp } from '../../model/types';
import { emptyDoc } from '../../model/types';
import { exportPdf } from './index';
import { batesNumber, expandTokens, stampAnchor, stampPageIndexes, tokenCtx } from './pageStamps';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function makePdf(n: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) pdf.addPage([600, 800]).drawText(`Body ${i + 1}`, { x: 20, y: 700, size: 18, font });
  return pdf.save();
}

function docFrom(bytes: Uint8Array, n: number, extra: Partial<DocState> = {}, pageExtra: Partial<PageRef>[] = []): DocState {
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'report.pdf', bytes };
  doc.pages = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    source: 's1',
    sourceIndex: i,
    width: 600,
    height: 800,
    rotation: 0,
    ...pageExtra[i],
  }));
  return Object.assign(doc, extra);
}

/** Concatenated, decoded content streams of a page, with hex strings decoded to text. */
function contentText(pdf: PDFDocument, page: PDFPage): string {
  const ctx = pdf.context;
  const contents = page.node.Contents();
  const streams: PDFStream[] = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const s = ctx.lookup(contents.get(i) as PDFRef);
      if (s instanceof PDFStream) streams.push(s);
    }
  } else if (contents instanceof PDFStream) streams.push(contents);
  const text = streams
    .map((s) =>
      s instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')
        : Buffer.from(s.getContents()).toString('latin1'),
    )
    .join('\n');
  return text.replace(/<([0-9A-Fa-f]+)>/g, (_m, hex: string) => `(${Buffer.from(hex, 'hex').toString('latin1')})`);
}

const stamp = (extra: Partial<PageStamp> = {}): PageStamp => ({
  id: 'st',
  kind: 'text',
  text: 'Page {page} of {pages}',
  position: 'bottom-center',
  margin: 24,
  font: 'Helvetica',
  bold: false,
  italic: false,
  size: 10,
  color: '#000000',
  opacity: 1,
  range: '',
  behind: false,
  angle: 45,
  ...extra,
});

describe('stamp helpers', () => {
  it('expands tokens', () => {
    const s = stamp({ bates: { prefix: 'ABC-', start: 7, digits: 5 } });
    expect(expandTokens('{page}/{pages} {FILENAME} {date} {bates}', tokenCtx(s, 1, 1, 4, 'rep', '2026-01-02'))).toBe(
      '2/4 rep 2026-01-02 ABC-00008',
    );
  });
  it('numbers Bates stamps', () => {
    expect(batesNumber({ prefix: '', start: 1, digits: 3 }, 0)).toBe('001');
    expect(batesNumber({ prefix: 'X', start: 999, digits: 3 }, 1)).toBe('X1000');
  });
  it('parses stamp page ranges', () => {
    expect(stampPageIndexes({ range: '' }, 3)).toEqual([0, 1, 2]);
    expect(stampPageIndexes({ range: '2-' }, 3)).toEqual([1, 2]);
    expect(stampPageIndexes({ range: '9' }, 3)).toEqual([]);
  });
  it('positions the six anchors', () => {
    const a = stampAnchor('top-left', 20, 10, 600, 800);
    expect(a).toMatchObject({ x: 20, align: 'start' });
    expect(a.y).toBeCloseTo(28);
    expect(stampAnchor('bottom-right', 20, 10, 600, 800)).toMatchObject({ x: 580, align: 'end' });
    const c = stampAnchor('bottom-center', 20, 10, 600, 800);
    expect(c).toMatchObject({ x: 300, align: 'middle' });
    expect(c.y).toBeCloseTo(778);
  });
});

describe('export: crop and resize', () => {
  it('sets the CropBox with a y-flip', async () => {
    const bytes = await makePdf(2);
    const doc = docFrom(bytes, 2, {}, [{ crop: { x: 50, y: 100, w: 200, h: 300 } }]);
    const res = await exportPdf(doc, { flatten: false, embedState: false });
    const out = await PDFDocument.load(res.bytes);
    expect(out.getPage(0).getCropBox()).toMatchObject({ x: 50, y: 800 - 100 - 300, width: 200, height: 300 });
    expect(out.getPage(1).getCropBox()).toMatchObject({ x: 0, y: 0, width: 600, height: 800 });
    expect(out.getPage(0).getMediaBox()).toMatchObject({ width: 600, height: 800 });
  });
  it('can also crop the MediaBox', async () => {
    const doc = docFrom(await makePdf(1), 1, {}, [{ crop: { x: 10, y: 10, w: 100, h: 100 } }]);
    const out = await PDFDocument.load(
      (await exportPdf(doc, { flatten: false, embedState: false, cropMediaBox: true })).bytes,
    );
    expect(out.getPage(0).getMediaBox()).toMatchObject({ x: 10, y: 690, width: 100, height: 100 });
  });
  it('resizes the page and keeps its content as an embedded page', async () => {
    const doc = docFrom(await makePdf(1), 1, {}, [{ resize: { width: 300, height: 400 } }]);
    const res = await exportPdf(doc, { flatten: false, embedState: false });
    const out = await PDFDocument.load(res.bytes);
    expect(out.getPage(0).getSize()).toEqual({ width: 300, height: 400 });
    expect(contentText(out, out.getPage(0))).toContain(' Do');
    expect(res.warnings.join(' ')).toContain('resized');
  });
});

describe('export: page stamps', () => {
  const run = async (doc: DocState) => PDFDocument.load((await exportPdf(doc, { flatten: false, embedState: false })).bytes);

  it('draws page numbers on every page', async () => {
    const out = await run(docFrom(await makePdf(3), 3, { pageStamps: [stamp()] }));
    out.getPages().forEach((p, i) => expect(contentText(out, p)).toContain(`(Page ${i + 1} of 3)`));
  });
  it('honours the page range, Bates and filename tokens', async () => {
    const s = stamp({
      text: '{bates} {filename}',
      range: '2-3',
      bates: { prefix: 'B', start: 10, digits: 4 },
      position: 'top-right',
    });
    const out = await run(docFrom(await makePdf(3), 3, { pageStamps: [s] }));
    const pages = out.getPages();
    expect(contentText(out, pages[0]!)).not.toContain('B0010');
    expect(contentText(out, pages[1]!)).toContain('(B0010 report)');
    expect(contentText(out, pages[2]!)).toContain('(B0011 report)');
  });
  it('puts "behind" stamps before the page content', async () => {
    const behind = stamp({ kind: 'watermark-text', text: 'DRAFT', size: 80, behind: true, opacity: 0.3 });
    const out = await run(docFrom(await makePdf(1), 1, { pageStamps: [behind] }));
    const text = contentText(out, out.getPage(0));
    expect(text.indexOf('(DRAFT)')).toBeGreaterThan(-1);
    expect(text.indexOf('(DRAFT)')).toBeLessThan(text.indexOf('(Body 1)'));
    const above = stamp({ kind: 'watermark-text', text: 'DRAFT', size: 80, behind: false });
    const out2 = await run(docFrom(await makePdf(1), 1, { pageStamps: [above] }));
    const t2 = contentText(out2, out2.getPage(0));
    expect(t2.indexOf('(DRAFT)')).toBeGreaterThan(t2.indexOf('(Body 1)'));
  });
  it('draws image watermarks and positions text on the crop box', async () => {
    const wm = stamp({ id: 'w', kind: 'watermark-image', dataUrl: PNG, imageScale: 0.5, angle: 0 });
    const doc = docFrom(
      await makePdf(1),
      1,
      { pageStamps: [wm, stamp({ position: 'top-left', margin: 10, text: 'X' })] },
      [{ crop: { x: 100, y: 100, w: 300, h: 300 } }],
    );
    const out = await run(doc);
    const text = contentText(out, out.getPage(0));
    expect(text).toContain(' Do');
    // Top-left text: crop left (100) + margin, crop top (700) - margin - ascent (10 + 8).
    expect(text).toMatch(/110 682 Td|1 0 0 1 110 682 Tm|110 682 /);
  });
});
