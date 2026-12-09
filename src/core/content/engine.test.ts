// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PDFNumber, PDFRawStream, PDFRef } from '@cantoo/pdf-lib';
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFStream,
  StandardFonts,
  decodePDFRawStream,
} from '@cantoo/pdf-lib';
import * as fontkit from '@cantoo/fontkit';
import { analyzePage } from './interpreter';
import { applyTextEdits, fallbackDraw, removeRuns, replaceText } from './edit';
import { redactRegions } from './redact';
import { findText, matchRects } from './search';
import { PATTERNS } from './patterns';
import { getPageTextRunsSync } from './pageRuns';
import { addPage, setRes, allStreamText, enc, liberationBytes, newDoc, reload } from './testutil';

/** Sum of glyph advances (pdf-lib's widthOfTextAtSize applies kerning, which Tj does not). */
const adv = (
  f: { widthOfTextAtSize(t: string, s: number): number },
  text: string,
  size: number,
): number => [...text].reduce((s, c) => s + f.widthOfTextAtSize(c, size), 0);
const texts = (pdf: PDFDocument, page = 0): string[] =>
  analyzePage(pdf, page).runs.map((r) => r.text);

describe('interpreter', () => {
  it('computes Helvetica run boxes at known positions', async () => {
    const { pdf, helv } = await newDoc();
    const p = pdf.addPage([300, 300]);
    p.drawText('Hello World', { x: 50, y: 200, size: 12, font: helv });
    const doc = await reload(pdf);
    const [run] = analyzePage(doc, 0).runs;
    expect(run!.text).toBe('Hello World');
    expect(run!.fontSize).toBe(12);
    expect(run!.bbox.x).toBeCloseTo(50, 3);
    expect(run!.bbox.w).toBeCloseTo(adv(helv, 'Hello World', 12), 2);
    expect(run!.origin[1]).toBeCloseTo(200, 3);
    // box covers ascender above and descender below the baseline
    expect(run!.bbox.y).toBeLessThan(200);
    expect(run!.bbox.y + run!.bbox.h).toBeGreaterThan(200 + 12 * 0.6);
    expect(run!.glyphs).toHaveLength(11);
    expect(run!.glyphs[6]!.bbox.x).toBeCloseTo(50 + adv(helv, 'Hello ', 12), 2);
  });

  it('applies TJ kerning, Tc, Tw and Tz', async () => {
    const { pdf, helv, helvRef } = await newDoc();
    addPage(
      pdf,
      'BT /F1 10 Tf 100 500 Td [(A) -1000 (B)] TJ ET BT /F1 10 Tf 2 Tc 5 Tw 50% Tz 100 400 Td (A B) Tj ET'.replace(
        '50% Tz',
        '50 Tz',
      ),
      helvRef,
    );
    const doc = await reload(pdf);
    const runs = analyzePage(doc, 0).runs;
    const wA = helv.widthOfTextAtSize('A', 10);
    expect(runs[0]!.glyphs[1]!.bbox.x).toBeCloseTo(100 + wA + 10, 3); // -1000/1000*10 = +10
    expect(runs[0]!.text).toBe('AB');
    const g = runs[1]!.glyphs;
    // Th = 0.5; glyph 'B' after "A ": (wA + 2) + (wSpace + 2 + 5) scaled by 0.5
    const wSp = helv.widthOfTextAtSize(' ', 10);
    expect(g[2]!.bbox.x).toBeCloseTo(100 + (wA + 2 + wSp + 2 + 5) * 0.5, 3);
  });

  it('recurses into Form XObjects with their own matrix and resources', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const form = ctx.register(
      ctx.stream(enc('BT /F9 10 Tf 0 0 Td (inside) Tj ET'), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 200, 50],
        Matrix: [1, 0, 0, 1, 10, 20],
        Resources: { Font: { F9: helvRef } },
      }),
    );
    addPage(
      pdf,
      'q 2 0 0 2 100 100 cm /Fm0 Do Q BT /F1 10 Tf 5 5 Td (outside) Tj ET',
      helvRef,
      (p) => setRes(p, 'XObject', 'Fm0', form),
    );
    const doc = await reload(pdf);
    const an = analyzePage(doc, 0);
    const inside = an.runs.find((r) => r.text === 'inside')!;
    expect(inside.streamKey).toBe('Fm0');
    expect(inside.origin[0]).toBeCloseTo(100 + 2 * 10, 3);
    expect(inside.origin[1]).toBeCloseTo(100 + 2 * 20, 3);
    expect(inside.fontSize).toBe(10);
    expect(Math.hypot(inside.matrix[2], inside.matrix[3])).toBeCloseTo(20, 3);
    expect(an.runs.find((r) => r.text === 'outside')!.streamKey).toBe('');
  });

  it('reports images and filled paths with boxes', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const img = ctx.register(
      ctx.stream(new Uint8Array(12).fill(200), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 2,
        Height: 2,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      }),
    );
    addPage(
      pdf,
      'q 100 0 0 50 20 30 cm /Im0 Do Q 10 10 40 20 re f 0 0 m 100 100 l S',
      helvRef,
      (p) => setRes(p, 'XObject', 'Im0', img),
    );
    const an = analyzePage(await reload(pdf), 0);
    expect(an.images).toHaveLength(1);
    expect(an.images[0]!.bbox).toEqual({ x: 20, y: 30, w: 100, h: 50 });
    expect(an.paths).toHaveLength(2);
    expect(an.paths[0]!.bbox).toEqual({ x: 10, y: 10, w: 40, h: 20 });
    expect(an.paths[0]!.fill).toBe(true);
  });

  it('decodes ToUnicode / Differences encodings', async () => {
    const { pdf } = await newDoc();
    const ctx = pdf.context;
    const font = ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Foo',
        FirstChar: 65,
        LastChar: 66,
        Widths: [600, 700],
        Encoding: {
          Type: 'Encoding',
          BaseEncoding: 'WinAnsiEncoding',
          Differences: [65, 'Euro', 'eacute'],
        },
      }),
    );
    addPage(pdf, 'BT /F1 10 Tf 10 10 Td (AB) Tj ET', font);
    const run = analyzePage(await reload(pdf), 0).runs[0]!;
    expect(run.text).toBe('€é');
    expect(run.glyphs[1]!.bbox.x).toBeCloseTo(10 + 6, 3);
    expect(run.glyphs[1]!.width).toBe(700);
  });

  it('reads Type0 Identity-H fonts with W and ToUnicode', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const tu = ctx.register(
      ctx.stream(
        enc(
          '1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0001> <0058> endbfchar 1 beginbfrange <0002> <0003> <0059> endbfrange',
        ),
      ),
    );
    const cid = ctx.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: 'Bar',
      DW: 500,
      W: [1, [800], 2, 3, 300],
      CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 },
    });
    const font = ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: 'Bar',
        Encoding: 'Identity-H',
        DescendantFonts: [cid],
        ToUnicode: tu,
      }),
    );
    addPage(pdf, 'BT /F1 10 Tf 10 10 Td <000100020003> Tj ET', font);
    void helvRef;
    const run = analyzePage(await reload(pdf), 0).runs[0]!;
    expect(run.text).toBe('XYZ');
    expect(run.glyphs.map((g) => g.width)).toEqual([800, 300, 300]);
    expect(run.glyphs[2]!.bbox.x).toBeCloseTo(10 + 8 + 3, 3);
  });

  it('maps runs to model coordinates (y-down, CropBox relative)', async () => {
    const { pdf, helv } = await newDoc();
    const p = pdf.addPage([400, 400]);
    p.setCropBox(50, 100, 300, 250);
    p.drawText('Edit me', { x: 80, y: 300, size: 14, font: helv });
    const pt = getPageTextRunsSync(await reload(pdf), 0);
    expect(pt.width).toBe(300);
    expect(pt.height).toBe(250);
    const line = pt.lines[0]!;
    expect(line.text).toBe('Edit me');
    expect(line.x).toBeCloseTo(30, 3);
    expect(line.baseline.y).toBeCloseTo(100 + 250 - 300, 3);
    expect(line.fontFamily).toBe('Helvetica');
    expect(line.opStart).toBe(line.opEnd - 1);
  });
});

describe('replaceText', () => {
  async function build(content: string) {
    const { pdf, helvRef } = await newDoc();
    addPage(pdf, content, helvRef);
    return reload(pdf);
  }

  it('rewrites same-length and longer text in place', async () => {
    const doc = await build('BT /F1 12 Tf 50 700 Td (Hello World) Tj 0 -20 Td (Second line) Tj ET');
    const run = analyzePage(doc, 0).runs[0]!;
    const res = replaceText(doc, 0, { opStart: run.opIndex }, 'Howdy World!!');
    expect(res.ok).toBe(true);
    const doc2 = await reload(doc);
    expect(texts(doc2)).toEqual(['Howdy World!!', 'Second line']);
    // position of the following line is unchanged
    const a = analyzePage(doc2, 0).runs[1]!;
    expect(a.origin[1]).toBeCloseTo(680, 3);
    expect(allStreamText(doc2)).not.toContain('Hello World');
  });

  it('can compress with Tz to fit the original width', async () => {
    const doc = await build('BT /F1 12 Tf 50 700 Td (Hello World) Tj ET');
    const before = analyzePage(doc, 0).runs[0]!;
    const res = replaceText(doc, 0, { opStart: before.opIndex }, 'Hello Worlds', {
      fitMinRatio: 0.85,
    });
    expect(res).toMatchObject({ ok: true, mode: 'fit' });
    const after = analyzePage(await reload(doc), 0).runs[0]!;
    expect(after.text).toBe('Hello Worlds');
    expect(after.bbox.w).toBeCloseTo(before.bbox.w, 1);
  });

  it('replaces TJ arrays and keeps position', async () => {
    const doc = await build('BT /F1 12 Tf 50 700 Td [(Hel) -50 (lo)] TJ ET');
    const run = analyzePage(doc, 0).runs[0]!;
    expect(replaceText(doc, 0, { opStart: run.opIndex }, 'Bye').ok).toBe(true);
    const r2 = analyzePage(await reload(doc), 0).runs[0]!;
    expect(r2.text).toBe('Bye');
    expect(r2.origin[0]).toBeCloseTo(50, 3);
  });

  it('reports glyphs-missing for subset fonts and falls back by removing + describing', async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit as never);
    const font = await pdf.embedFont(liberationBytes(), { subset: true });
    const page = pdf.addPage([300, 300]);
    page.drawText('Hello', { x: 40, y: 100, size: 20, font });
    page.drawText('tail', { x: 40, y: 60, size: 20, font });
    const doc = await reload(pdf);
    const runs = analyzePage(doc, 0).runs;
    expect(runs[0]!.font).toMatchObject({ isType0: true, embedded: true });
    expect(runs[0]!.text).toBe('Hello');
    // all characters exist in the subset -> OK
    const ok = replaceText(doc, 0, { opStart: runs[0]!.opIndex }, 'Hello');
    expect(ok.ok).toBe(true);
    // 'p' and '!' are not in the subset
    const bad = replaceText(doc, 0, { opStart: runs[0]!.opIndex }, 'Help!');
    expect(bad).toMatchObject({ ok: false, reason: 'glyphs-missing' });
    expect((bad as { missing: string[] }).missing).toEqual(['p', '!']);
    expect(texts(doc)).toContain('Hello'); // untouched
    const fb = fallbackDraw(doc, 0, { opStart: runs[0]!.opIndex }, 'Help!')!;
    expect(fb).toMatchObject({ fontFamily: 'Helvetica', text: 'Help!', bold: false });
    expect(fb.x).toBeCloseTo(40, 2);
    expect(fb.y).toBeCloseTo(100, 2);
    expect(fb.fontSize).toBeCloseTo(20, 2);
    removeRuns(doc, 0, { opStart: runs[0]!.opIndex });
    expect(texts(await reload(doc))).toEqual(['tail']);
    const tail = analyzePage(doc, 0).runs[0]!;
    expect(tail.origin[1]).toBeCloseTo(60, 2);
  });

  it('applyTextEdits handles several edits and fallback in one session', async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit as never);
    const font = await pdf.embedFont(liberationBytes(), { subset: true });
    const page = pdf.addPage([300, 300]);
    page.drawText('Hello', { x: 40, y: 100, size: 20, font });
    page.drawText('Hole', { x: 40, y: 60, size: 20, font });
    const doc = await reload(pdf);
    const [a, b] = analyzePage(doc, 0).runs;
    const out = applyTextEdits(doc, 0, [
      { selector: { opStart: a!.opIndex }, newText: 'Help' },
      { selector: { opStart: b!.opIndex }, newText: 'Hello' },
    ]);
    expect(out[0]!.status).toBe('fallback');
    expect(out[1]!.status).toBe('replaced');
    const after = texts(await reload(doc));
    expect(after).toContain('Hello');
    expect(after).not.toContain('Help');
  });

  it('copy-on-write: editing a form shared by two pages leaves the other page alone', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const form = ctx.register(
      ctx.stream(enc('BT /F9 10 Tf 0 0 Td (shared text) Tj ET'), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 200, 50],
        Resources: { Font: { F9: helvRef } },
      }),
    );
    for (let i = 0; i < 2; i++)
      addPage(pdf, 'q 1 0 0 1 100 100 cm /Fm0 Do Q', helvRef, (p) =>
        setRes(p, 'XObject', 'Fm0', form),
      );
    const doc = await reload(pdf);
    const run = analyzePage(doc, 0).runs[0]!;
    expect(run.streamKey).toBe('Fm0');
    expect(replaceText(doc, 0, { streamKey: 'Fm0', opStart: run.opIndex }, 'changed').ok).toBe(
      true,
    );
    const doc2 = await reload(doc);
    expect(texts(doc2, 0)).toEqual(['changed']);
    expect(texts(doc2, 1)).toEqual(['shared text']);
  });
});

describe('search', () => {
  it('finds text across runs with glyph boxes and presets', async () => {
    const { pdf, helv, helvRef } = await newDoc();
    addPage(
      pdf,
      'BT /F1 12 Tf 50 700 Td (Mail bob@example.com now) Tj 0 -20 Td (Call 555-123-4567) Tj 0 -20 Td (SSN) Tj ( ) Tj (123-45-6789) Tj ET',
      helvRef,
    );
    const doc = await reload(pdf);
    const m = findText(doc, 0, 'bob@example.com');
    expect(m).toHaveLength(1);
    expect(m[0]!.bbox.x).toBeCloseTo(50 + adv(helv, 'Mail ', 12), 2);
    expect(m[0]!.bbox.w).toBeCloseTo(adv(helv, 'bob@example.com', 12), 2);
    expect(findText(doc, 0, PATTERNS.email!.regex)).toHaveLength(1);
    expect(findText(doc, 0, PATTERNS.phone!.regex).map((x) => x.text)).toEqual(['555-123-4567']);
    const ssn = findText(doc, 0, PATTERNS.ssn!.regex);
    expect(ssn.map((x) => x.text)).toEqual(['123-45-6789']);
    expect(ssn[0]!.parts.length).toBeGreaterThanOrEqual(1);
    expect(findText(doc, 0, 'EXAMPLE', { caseSensitive: true })).toHaveLength(0);
    expect(findText(doc, 0, 'example')).toHaveLength(1);
  });
});

describe('redactRegions', () => {
  it('removes the covered words, keeps the neighbours in place, leaves no trace in the file', async () => {
    const { pdf, helvRef } = await newDoc();
    addPage(
      pdf,
      'BT /F1 12 Tf 50 700 Td (Alpha Secret Omega) Tj 0 -20 Td [(Keep) -500 (This)] TJ ET',
      helvRef,
    );
    const doc = await reload(pdf);
    const before = analyzePage(doc, 0).runs;
    const omegaX = before[0]!.glyphs[13]!.bbox.x;
    const hits = findText(doc, 0, 'Secret');
    const res = await redactRegions(doc, 0, matchRects(hits));
    expect(res.glyphsRemoved).toBe(6);
    const doc2 = await reload(doc);
    const after = analyzePage(doc2, 0).runs;
    expect(after.map((r) => r.text).join('|')).not.toContain('Secret');
    expect(after.map((r) => r.text).join('|')).toContain('Alpha');
    expect(after.map((r) => r.text).join('|')).toContain('Omega');
    // 'Omega' did not move
    const omega = after.flatMap((r) => r.glyphs).find((g) => g.unicode === 'O')!;
    expect(omega.bbox.x).toBeCloseTo(omegaX, 3);
    expect(allStreamText(doc2)).not.toContain('Secret');
    // second line untouched
    expect(after[after.length - 1]!.text).toBe('KeepThis');
    expect(findText(doc2, 0, 'Secret')).toHaveLength(0);
  });

  it('splits TJ strings at glyph granularity', async () => {
    const { pdf, helvRef } = await newDoc();
    addPage(pdf, 'BT /F1 12 Tf 50 700 Td [(AB) -300 (CD)] TJ ET', helvRef);
    const doc = await reload(pdf);
    const g = analyzePage(doc, 0).runs[0]!.glyphs;
    const dx = g[3]!.bbox.x;
    await redactRegions(doc, 0, [g[1]!.bbox, g[2]!.bbox]);
    const r = analyzePage(await reload(doc), 0).runs[0]!;
    expect(r.text).toBe('AD');
    expect(r.glyphs[1]!.bbox.x).toBeCloseTo(dx, 3);
  });

  it('paints raw image pixels black only inside the region', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const pix = new Uint8Array(10 * 10 * 3).fill(200);
    const imgRef = ctx.register(
      ctx.stream(pix, {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 10,
        Height: 10,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
      }),
    );
    addPage(pdf, 'q 100 0 0 100 50 50 cm /Im0 Do Q', helvRef, (p) =>
      setRes(p, 'XObject', 'Im0', imgRef),
    );
    const doc = await reload(pdf);
    // top-left quarter of the image: x 50..100, y 100..150
    const res = await redactRegions(doc, 0, [{ x: 40, y: 100, w: 60, h: 60 }]);
    expect(res.imagesRedacted).toBe(1);
    expect(res.imageRasterizationRequired).toHaveLength(0);
    const doc2 = await reload(doc);
    const im = analyzePage(doc2, 0).images[0]!;
    const stream = doc2.context.lookup(im.ref!, PDFStream) as PDFRawStream;
    const data = decodePDFRawStream(stream).decode();
    const px = (x: number, y: number) => data[(y * 10 + x) * 3]!;
    expect(px(0, 0)).toBe(0);
    expect(px(4, 4)).toBe(0);
    expect(px(5, 0)).toBe(200);
    expect(px(9, 9)).toBe(200);
    expect(px(0, 9)).toBe(200);
  });

  it('flags undecodable images and replaces them (or uses an injected processor)', async () => {
    const make = async () => {
      const { pdf, helvRef } = await newDoc();
      const ctx = pdf.context;
      const imgRef = ctx.register(
        ctx.stream(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          Type: 'XObject',
          Subtype: 'Image',
          Width: 8,
          Height: 8,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
          Filter: 'DCTDecode',
        }),
      );
      addPage(pdf, 'q 80 0 0 80 10 10 cm /Im0 Do Q', helvRef, (p) =>
        setRes(p, 'XObject', 'Im0', imgRef),
      );
      return reload(pdf);
    };
    const d1 = await make();
    const r1 = await redactRegions(d1, 0, [{ x: 0, y: 0, w: 50, h: 50 }]);
    expect(r1.imageRasterizationRequired).toHaveLength(1);
    const im = analyzePage(d1, 0).images[0]!;
    const s = d1.context.lookup(im.ref!, PDFStream);
    expect((s.dict.get(PDFName.of('Width')) as PDFNumber).asNumber()).toBe(1);

    const d2 = await make();
    let seen: unknown;
    const r2 = await redactRegions(d2, 0, [{ x: 0, y: 0, w: 50, h: 50 }], {
      imageProcessor: async (req) => {
        seen = req;
        return { data: new Uint8Array(8 * 8 * 3), width: 8, height: 8, colorSpace: 'DeviceRGB' };
      },
    });
    expect(r2.imageRasterizationRequired).toHaveLength(0);
    expect((seen as { filters: string[] }).filters).toEqual(['DCTDecode']);
    expect((seen as { blackRects: unknown[] }).blackRects.length).toBe(1);
  });

  it('removes vector paths fully inside, keeps partially covered ones, drops annotations', async () => {
    const { pdf, helvRef } = await newDoc();
    const page = addPage(pdf, '20 20 10 10 re f 40 40 100 100 re f', helvRef);
    const ctx = pdf.context;
    const annot = ctx.register(
      ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [22, 22, 30, 30], Contents: 'secret note' }),
    );
    const keepAnnot = ctx.register(
      ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [500, 500, 510, 510] }),
    );
    page.node.set(PDFName.of('Annots'), ctx.obj([annot, keepAnnot]));
    const doc = await reload(pdf);
    const res = await redactRegions(doc, 0, [{ x: 10, y: 10, w: 70, h: 70 }]);
    expect(res.pathsRemoved).toBe(1);
    expect(res.annotsRemoved).toBe(1);
    const doc2 = await reload(doc);
    const an = analyzePage(doc2, 0);
    expect(an.paths).toHaveLength(1);
    expect(an.paths[0]!.bbox.w).toBe(100);
    const annots = doc2.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
    expect(annots.size()).toBe(1);
    expect(allStreamText(doc2)).not.toContain('secret note');
  });

  it('copy-on-write: redacting a form shared with another page leaves that page intact', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const form = ctx.register(
      ctx.stream(enc('BT /F9 10 Tf 0 0 Td (confidential) Tj ET'), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 200, 50],
        Resources: { Font: { F9: helvRef } },
      }),
    );
    for (let i = 0; i < 2; i++)
      addPage(pdf, 'q 1 0 0 1 100 100 cm /Fm0 Do Q', helvRef, (p) =>
        setRes(p, 'XObject', 'Fm0', form),
      );
    const doc = await reload(pdf);
    const hit = findText(doc, 0, 'confidential');
    await redactRegions(doc, 0, matchRects(hit));
    const doc2 = await reload(doc);
    expect(texts(doc2, 0).join('')).toBe('');
    expect(texts(doc2, 1)).toEqual(['confidential']);
  });

  it('removes data from an unshared page-level stream even when content is split across streams', async () => {
    const { pdf, helvRef } = await newDoc();
    const page = addPage(pdf, 'BT /F1 12 Tf 50 700 Td (TOPSECRET) Tj ET', helvRef);
    const ctx = pdf.context;
    const s2 = ctx.register(ctx.stream(enc('BT /F1 12 Tf 50 600 Td (visible) Tj ET')));
    const first = page.node.get(PDFName.of('Contents')) as PDFRef;
    page.node.set(PDFName.of('Contents'), ctx.obj([first, s2]));
    const doc = await reload(pdf);
    await redactRegions(doc, 0, matchRects(findText(doc, 0, 'TOPSECRET')));
    const doc2 = await reload(doc);
    expect(allStreamText(doc2)).not.toContain('TOPSECRET');
    expect(texts(doc2)).toContain('visible');
  });

  it('removes any glyph the region touches by default (coverage > 0)', async () => {
    const { pdf, helvRef } = await newDoc();
    addPage(pdf, 'BT /F1 12 Tf 50 700 Td (ABCD) Tj ET', helvRef);
    const doc = await reload(pdf);
    const g = analyzePage(doc, 0).runs[0]!.glyphs;
    // a sliver covering only the left ~10% of 'B'
    const b = g[1]!.bbox;
    const res = await redactRegions(doc, 0, [{ x: b.x, y: b.y - 1, w: b.w * 0.1, h: b.h + 2 }]);
    expect(res.glyphsRemoved).toBe(1);
    expect(analyzePage(await reload(doc), 0).runs[0]!.text).toBe('ACD');
  });

  it('keeps the coverage threshold available as an option', async () => {
    const { pdf, helvRef } = await newDoc();
    addPage(pdf, 'BT /F1 12 Tf 50 700 Td (ABCD) Tj ET', helvRef);
    const doc = await reload(pdf);
    const b = analyzePage(doc, 0).runs[0]!.glyphs[1]!.bbox;
    const res = await redactRegions(
      doc,
      0,
      [{ x: b.x, y: b.y - 1, w: b.w * 0.1, h: b.h + 2 }],
      { minGlyphCoverage: 0.25 },
    );
    expect(res.glyphsRemoved).toBe(0);
  });

  it('clears a field value stored on the /Parent of the removed widget, even when kids remain', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const page = addPage(pdf, '', helvRef);
    const parentRef = ctx.nextRef();
    const mkKid = (rect: number[]) =>
      ctx.register(
        ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: rect, Parent: parentRef, AP: { N: ctx.register(ctx.stream(enc('secret'))) } }),
      );
    const k1 = mkKid([20, 20, 80, 40]);
    const k2 = mkKid([300, 300, 360, 320]);
    ctx.assign(
      parentRef,
      ctx.obj({ FT: 'Tx', T: enc('f') as never, V: ctx.obj('s3cret') as never, DV: ctx.obj('s3cret') as never, Kids: [k1, k2] }),
    );
    page.node.set(PDFName.of('Annots'), ctx.obj([k1, k2]));
    pdf.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: [parentRef] }));
    const doc = await reload(pdf);
    await redactRegions(doc, 0, [{ x: 0, y: 0, w: 100, h: 60 }]);
    const doc2 = await reload(doc);
    const fields = (doc2.catalog.lookup(PDFName.of('AcroForm')) as unknown as { lookup(n: PDFName): PDFArray }).lookup(
      PDFName.of('Fields'),
    );
    // parent survives (one kid left) but holds no value any more
    expect(fields.size()).toBe(1);
    const parent = fields.lookup(0) as unknown as { get(n: PDFName): unknown; lookup(n: PDFName): PDFArray };
    expect(parent.get(PDFName.of('V'))).toBeUndefined();
    expect(parent.get(PDFName.of('DV'))).toBeUndefined();
    expect(parent.lookup(PDFName.of('Kids')).size()).toBe(1);
    expect(allStreamText(doc2)).not.toContain('s3cret');
  });

  it('removes an emptied parent (and nested parents) from /Fields', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const page = addPage(pdf, '', helvRef);
    const top = ctx.nextRef();
    const mid = ctx.nextRef();
    const kid = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [20, 20, 80, 40], Parent: mid }));
    ctx.assign(mid, ctx.obj({ Parent: top, Kids: [kid], V: ctx.obj('hidden') as never }));
    ctx.assign(top, ctx.obj({ T: enc('t') as never, Kids: [mid] }));
    page.node.set(PDFName.of('Annots'), ctx.obj([kid]));
    pdf.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: [top] }));
    const doc = await reload(pdf);
    await redactRegions(doc, 0, [{ x: 0, y: 0, w: 100, h: 60 }]);
    const form = doc.catalog.lookup(PDFName.of('AcroForm')) as unknown as { lookup(n: PDFName): PDFArray };
    expect(form.lookup(PDFName.of('Fields')).size()).toBe(0);
  });

  it('drops the /Popup of a removed annotation', async () => {
    const { pdf, helvRef } = await newDoc();
    const ctx = pdf.context;
    const page = addPage(pdf, '', helvRef);
    const popup = ctx.nextRef();
    const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [20, 20, 30, 30], Popup: popup }));
    ctx.assign(popup, ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [400, 400, 500, 500], Parent: note, Contents: 'pop secret' as never }));
    const other = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [500, 500, 510, 510] }));
    page.node.set(PDFName.of('Annots'), ctx.obj([note, popup, other]));
    const doc = await reload(pdf);
    await redactRegions(doc, 0, [{ x: 0, y: 0, w: 100, h: 60 }]);
    const annots = (await reload(doc)).getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
    expect(annots.size()).toBe(1);
  });
});

describe('uses standard fonts', () => {
  it('sets bold/italic/family from the base font name', async () => {
    const pdf = await PDFDocument.create();
    const a = await pdf.embedFont(StandardFonts.TimesRomanBoldItalic);
    const b = await pdf.embedFont(StandardFonts.Courier);
    const page = pdf.addPage([200, 200]);
    page.drawText('x', { x: 10, y: 10, font: a });
    page.drawText('y', { x: 10, y: 40, font: b });
    const [r1, r2] = analyzePage(await reload(pdf), 0).runs;
    expect(r1!.font).toMatchObject({ family: 'serif', bold: true, italic: true });
    expect(r2!.font).toMatchObject({ family: 'mono', bold: false });
  });
});
