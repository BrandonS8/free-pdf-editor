// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import * as fontkit from '@cantoo/fontkit';
import { emptyDoc } from '../../model/types';
import type { DocState, EditorObject } from '../../model/types';
import { exportPdf } from '../export';
import { analyzePage } from './interpreter';
import { allStreamText, liberationBytes } from './testutil';

function docFrom(bytes: Uint8Array, objects: EditorObject[]): DocState {
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'a.pdf', bytes };
  doc.pages = [{ id: 'p0', source: 's1', sourceIndex: 0, width: 300, height: 300, rotation: 0 }];
  for (const o of objects) doc.objects[o.id] = o;
  return doc;
}

const base = { pageId: 'p0', rotation: 0, opacity: 1, createdAt: 1 };

describe('export wiring', () => {
  it('applies a textEdit in place', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    pdf.addPage([300, 300]).drawText('Hello World', { x: 40, y: 200, size: 12, font });
    const bytes = await pdf.save();
    const src = await PDFDocument.load(bytes);
    const run = analyzePage(src, 0).runs[0]!;
    const res = await exportPdf(
      docFrom(bytes, [
        {
          ...base,
          id: 'te',
          type: 'textEdit',
          x: 40,
          y: 88,
          w: 60,
          h: 14,
          runRef: {
            source: 's1',
            sourceIndex: 0,
            contentIndex: 0,
            opStart: run.opIndex,
            opEnd: run.opIndex + 1,
          },
          original: 'Hello World',
          replacement: 'Howdy World',
          fontFamily: 'Helvetica',
          fontSize: 12,
          color: '#000000',
          bold: false,
          italic: false,
        },
      ]),
      { flatten: false, embedState: false },
    );
    expect(res.warnings).toEqual([]);
    const out = await PDFDocument.load(res.bytes);
    expect(analyzePage(out, 0).runs.map((r) => r.text)).toEqual(['Howdy World']);
    expect(allStreamText(out)).not.toContain('Hello World');
  });

  it('falls back to drawn text when the embedded subset lacks glyphs', async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit as never);
    const font = await pdf.embedFont(liberationBytes(), { subset: true });
    pdf.addPage([300, 300]).drawText('Hello', { x: 40, y: 200, size: 20, font });
    const bytes = await pdf.save();
    const src = await PDFDocument.load(bytes);
    const run = analyzePage(src, 0).runs[0]!;
    const res = await exportPdf(
      docFrom(bytes, [
        {
          ...base,
          id: 'te',
          type: 'textEdit',
          x: 40,
          y: 300 - (run.bbox.y + run.bbox.h),
          w: 60,
          h: 24,
          runRef: {
            source: 's1',
            sourceIndex: 0,
            contentIndex: 0,
            opStart: run.opIndex,
            opEnd: run.opIndex + 1,
          },
          original: 'Hello',
          replacement: 'Help!',
          fontFamily: 'Helvetica',
          fontSize: 20,
          color: '#ff0000',
          bold: false,
          italic: false,
        },
      ]),
      { flatten: false, embedState: false },
    );
    const out = await PDFDocument.load(res.bytes);
    const texts = analyzePage(out, 0).runs.map((r) => r.text);
    expect(texts).toEqual(['Help!']);
    const r = analyzePage(out, 0).runs[0]!;
    expect(r.origin[0]).toBeCloseTo(40, 1);
    expect(r.origin[1]).toBeCloseTo(200, 1);
  });

  it('redaction objects truly remove the covered text', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p = pdf.addPage([300, 300]);
    p.drawText('Public SECRETWORD info', { x: 40, y: 200, size: 12, font });
    const bytes = await pdf.save();
    const src = await PDFDocument.load(bytes);
    const g = analyzePage(src, 0).runs[0]!.glyphs;
    const box = g
      .slice(7, 17)
      .reduce(
        (a, x) => ({
          x0: Math.min(a.x0, x.bbox.x),
          x1: Math.max(a.x1, x.bbox.x + x.bbox.w),
          y0: Math.min(a.y0, x.bbox.y),
          y1: Math.max(a.y1, x.bbox.y + x.bbox.h),
        }),
        { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 },
      );
    const res = await exportPdf(
      docFrom(bytes, [
        {
          ...base,
          id: 'rd',
          type: 'redact',
          fill: '#000000',
          x: box.x0,
          y: 300 - box.y1,
          w: box.x1 - box.x0,
          h: box.y1 - box.y0,
        },
      ]),
      { flatten: false, embedState: false },
    );
    const out = await PDFDocument.load(res.bytes);
    const joined = analyzePage(out, 0)
      .runs.map((r) => r.text)
      .join('|');
    expect(joined).toContain('Public');
    expect(joined).toContain('info');
    expect(joined).not.toContain('SECRET');
    expect(allStreamText(out)).not.toContain('SECRETWORD');
    // the black box itself survived
    const filled = analyzePage(out, 0).paths.filter(
      (p) => p.fill && p.bbox.w > box.x1 - box.x0 - 1,
    );
    expect(filled.length).toBeGreaterThan(0);
  });
});
