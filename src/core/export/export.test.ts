// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import type { PDFNumber } from '@cantoo/pdf-lib';
import liberationUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?inline';
import type { DocState, EditorObject, PageRef } from '../../model/types';
import { emptyDoc } from '../../model/types';
import { parseColor } from '../color';
import { exportPdf, extractEditorAnnotations, readEmbeddedState } from './index';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function makePdf(sizes: [number, number][], opts: { cropBox?: number[] } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  sizes.forEach(([w, h], i) => {
    const p = pdf.addPage([w, h]);
    p.drawText(`Page ${i + 1}`, { x: 20, y: h - 40, size: 18, font });
    if (opts.cropBox) p.setCropBox(opts.cropBox[0]!, opts.cropBox[1]!, opts.cropBox[2]!, opts.cropBox[3]!);
  });
  return pdf.save();
}

async function makeFormPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const p1 = pdf.addPage([200, 300]);
  const p2 = pdf.addPage([200, 300]);
  const form = pdf.getForm();
  const name = form.createTextField('name');
  name.addToPage(p1, { x: 20, y: 200, width: 120, height: 20 });
  const agree = form.createCheckBox('agree');
  agree.addToPage(p2, { x: 20, y: 200, width: 15, height: 15 });
  return pdf.save();
}

function docFrom(
  bytes: Uint8Array,
  sizes: [number, number][],
  extra: Partial<DocState> = {},
  password?: string,
): DocState {
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'a.pdf', bytes, password };
  doc.pages = sizes.map(
    ([w, h], i): PageRef => ({ id: `p${i}`, source: 's1', sourceIndex: i, width: w, height: h, rotation: 0 }),
  );
  return Object.assign(doc, extra);
}

const base = (id: string, pageId = 'p0') => ({
  id,
  pageId,
  x: 10,
  y: 20,
  w: 30,
  h: 40,
  rotation: 0,
  opacity: 1,
  createdAt: 1,
});

function annotsOf(pdf: PDFDocument, pageIndex = 0): PDFDict[] {
  const arr = pdf.getPage(pageIndex).node.Annots();
  if (!arr) return [];
  const out: PDFDict[] = [];
  for (let i = 0; i < arr.size(); i++) out.push(arr.lookup(i, PDFDict));
  return out;
}
const subtype = (d: PDFDict): string => (d.get(PDFName.of('Subtype')) as PDFName).decodeText();
const rectOf = (d: PDFDict): number[] =>
  d
    .lookup(PDFName.of('Rect'), PDFArray)
    .asArray()
    .map((n) => (n as PDFNumber).asNumber());

const ink = (id: string): EditorObject => ({
  ...base(id),
  type: 'ink',
  color: '#ff0000',
  width: 3,
  mode: 'pen',
  points: [
    [
      { x: 12, y: 22, p: 0.5 },
      { x: 25, y: 40, p: 0.5 },
      { x: 38, y: 55, p: 0.5 },
    ],
  ],
});

describe('exportPdf', () => {
  it('reorders pages, adds blanks and sets rotation', async () => {
    const sizes: [number, number][] = [
      [200, 300],
      [210, 310],
      [220, 320],
    ];
    const bytes = await makePdf(sizes);
    const doc = docFrom(bytes, sizes);
    doc.pages = [
      { ...doc.pages[2]!, rotation: 90 },
      doc.pages[0]!,
      { id: 'blank', source: null, sourceIndex: 0, width: 100, height: 150, rotation: 0 },
    ];
    const { bytes: out } = await exportPdf(doc, { flatten: true, embedState: false });
    const pdf = await PDFDocument.load(out);
    expect(pdf.getPageCount()).toBe(3);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 220, height: 320 });
    expect(pdf.getPage(0).getRotation().angle).toBe(90);
    expect(pdf.getPage(1).getSize()).toEqual({ width: 200, height: 300 });
    expect(pdf.getPage(2).getSize()).toEqual({ width: 100, height: 150 });
  });

  it('places a rect at pdf y = pageH - y - h (flipped)', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes);
    doc.objects['r'] = {
      ...base('r'),
      type: 'shape',
      shape: 'rect',
      stroke: '#000000',
      fill: '#00ff00',
      strokeWidth: 0,
      dash: null,
    };
    const { bytes } = await exportPdf(doc, { flatten: false, embedState: false });
    const pdf = await PDFDocument.load(bytes);
    const [a] = annotsOf(pdf);
    expect(subtype(a!)).toBe('Square');
    const [x0, y0, x1, y1] = rectOf(a!);
    expect(x0).toBeCloseTo(10);
    expect(y0).toBeCloseTo(300 - 20 - 40);
    expect(x1).toBeCloseTo(40);
    expect(y1).toBeCloseTo(300 - 20);
  });

  it('accounts for CropBox origin and object rotation about its centre', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const bytes = await makePdf([[400, 400]], { cropBox: [50, 60, 200, 300] });
    const doc = docFrom(bytes, sizes);
    doc.objects['r'] = {
      ...base('r'),
      rotation: 90,
      type: 'shape',
      shape: 'rect',
      stroke: '#000000',
      fill: '#00ff00',
      strokeWidth: 0,
      dash: null,
    };
    const { bytes: out } = await exportPdf(doc, { flatten: false, embedState: false });
    const pdf = await PDFDocument.load(out);
    const [x0, y0, x1, y1] = rectOf(annotsOf(pdf)[0]!);
    // centre: model (25,40) -> pdf (50+25, 60+300-40) = (75, 320); 90deg swaps w/h
    expect((x0! + x1!) / 2).toBeCloseTo(75);
    expect((y0! + y1!) / 2).toBeCloseTo(320);
    expect(x1! - x0!).toBeCloseTo(40);
    expect(y1! - y0!).toBeCloseTo(30);
  });

  it('writes real annotations with correct subtypes when flatten is false', async () => {
    const sizes: [number, number][] = [
      [200, 300],
      [200, 300],
    ];
    const doc = docFrom(await makePdf(sizes), sizes);
    const shape = (id: string, kind: string, extra: object = {}): EditorObject =>
      ({
        ...base(id),
        type: 'shape',
        shape: kind,
        stroke: '#112233',
        fill: kind === 'line' ? null : '#ffee00',
        strokeWidth: 2,
        dash: [3, 2],
        ...extra,
      }) as EditorObject;
    const pts = [
      { x: 10, y: 20 },
      { x: 40, y: 60 },
      { x: 20, y: 80 },
    ];
    const objs: EditorObject[] = [
      ink('ink'),
      shape('rect', 'rect'),
      shape('rr', 'roundRect'),
      shape('el', 'ellipse'),
      shape('ln', 'line', { points: pts.slice(0, 2) }),
      shape('ar', 'arrow', { points: pts.slice(0, 2) }),
      shape('da', 'doubleArrow', { points: pts.slice(0, 2) }),
      shape('pg', 'polygon', { points: pts }),
      shape('pl', 'polyline', { points: pts }),
      shape('cl', 'cloud'),
      shape('co', 'callout', { points: [{ x: 60, y: 90 }] }),
      {
        ...base('mh'),
        type: 'markup',
        markup: 'highlight',
        color: '#ffff00',
        quads: [
          [
            { x: 10, y: 20 },
            { x: 50, y: 20 },
            { x: 10, y: 32 },
            { x: 50, y: 32 },
          ],
        ],
      },
      { ...base('mu'), type: 'markup', markup: 'underline', color: '#ff0000', quads: [] },
      { ...base('ms'), type: 'markup', markup: 'strike', color: '#ff0000', quads: [] },
      { ...base('mq'), type: 'markup', markup: 'squiggly', color: '#ff0000', quads: [] },
      { ...base('n'), type: 'note', text: 'hi', color: '#ffcc00', author: 'Me', replies: [] },
      { ...base('st'), type: 'stamp', label: 'Approved', color: '#cc0000' },
      { ...base('lk'), type: 'link', url: 'https://example.com' },
      { ...base('lg', 'p0'), type: 'link', page: 1 },
    ];
    for (const o of objs) doc.objects[o.id] = o;
    const { bytes } = await exportPdf(doc, { flatten: false, embedState: false });
    const pdf = await PDFDocument.load(bytes);
    const types = annotsOf(pdf).map(subtype);
    for (const t of [
      'Ink',
      'Square',
      'Circle',
      'Line',
      'Polygon',
      'PolyLine',
      'FreeText',
      'Highlight',
      'Text',
      'Stamp',
      'Link',
    ]) {
      expect(types).toContain(t);
    }
    expect(types.filter((t) => t === 'Line')).toHaveLength(3);
    // markup with no quads yields no annotation
    expect(types).not.toContain('Underline');
    for (const a of annotsOf(pdf)) {
      if (subtype(a) !== 'Link') expect(a.has(PDFName.of('AP'))).toBe(true);
    }
  });

  it('writes underline/strikeout/squiggly from quads', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes);
    const quads = [
      [
        { x: 10, y: 20 },
        { x: 80, y: 20 },
        { x: 80, y: 32 },
        { x: 10, y: 32 },
      ],
    ] as never;
    for (const [id, markup] of [
      ['u', 'underline'],
      ['s', 'strike'],
      ['q', 'squiggly'],
    ] as const) {
      doc.objects[id] = { ...base(id), type: 'markup', markup, color: '#ff0000', quads };
    }
    const { bytes } = await exportPdf(doc, { flatten: false, embedState: false });
    const types = annotsOf(await PDFDocument.load(bytes)).map(subtype);
    expect(types.sort()).toEqual(['Squiggly', 'StrikeOut', 'Underline']);
  });

  it('flattens everything into page content when flatten is true (links stay annotations)', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes);
    doc.objects['a'] = ink('a');
    doc.objects['t'] = {
      ...base('t'),
      type: 'text',
      align: 'justify',
      lineHeight: 1.2,
      background: '#ffffcc',
      border: { color: '#000000', width: 1 },
      padding: 2,
      autoFit: false,
      runs: [
        {
          text: 'Hello brave new world, this wraps over several lines\nSecond',
          fontFamily: 'Times New Roman',
          fontSize: 10,
          color: '#000000',
          bold: true,
          italic: true,
          underline: true,
          strike: true,
          script: 'normal',
          letterSpacing: 0.5,
        },
        {
          text: ' sup',
          fontFamily: 'Courier',
          fontSize: 10,
          color: '#ff0000',
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          script: 'super',
          letterSpacing: 0,
        },
      ],
    };
    doc.objects['i'] = { ...base('i'), type: 'image', dataUrl: PNG, mime: 'image/png', naturalW: 1, naturalH: 1 };
    doc.objects['sg'] = { ...base('sg'), type: 'signature', kind: 'signature', color: '#000066', dataUrl: PNG };
    doc.objects['w'] = { ...base('w'), type: 'whiteout', color: '#ffffff' };
    // Away from the other objects: anything overlapping a redaction is intentionally not exported.
    doc.objects['rd'] = { ...base('rd'), x: 150, y: 250, w: 30, h: 30, type: 'redact', fill: '#000000', overlayText: 'SECRET' };
    doc.objects['n'] = { ...base('n'), type: 'note', text: 'x', color: '#ffcc00', author: 'A', replies: [] };
    doc.objects['lk'] = { ...base('lk'), type: 'link', url: 'https://example.com' };
    const { bytes, warnings } = await exportPdf(doc, { flatten: true, embedState: false });
    expect(warnings).toEqual([]);
    const pdf = await PDFDocument.load(bytes);
    expect(annotsOf(pdf).map(subtype)).toEqual(['Link']);
    const xobjects = pdf
      .getPage(0)
      .node.Resources()!
      .lookup(PDFName.of('XObject'), PDFDict)
      .keys()
      .map((k) => k.decodeText());
    expect(xobjects.filter((k) => k.startsWith('FPE')).length).toBe(7);
  });

  it('warns and falls back for characters outside WinAnsi', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes);
    doc.objects['t'] = {
      ...base('t'),
      type: 'text',
      align: 'left',
      lineHeight: 1.2,
      background: null,
      border: null,
      padding: 0,
      autoFit: false,
      runs: [
        {
          text: 'Hi 日本',
          fontFamily: 'Helvetica',
          fontSize: 10,
          color: '#000',
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          script: 'normal',
          letterSpacing: 0,
        },
      ],
    };
    const { bytes, warnings } = await exportPdf(doc, { flatten: true, embedState: false });
    expect(warnings.length).toBeGreaterThan(0);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it('sets form values (in place) and can flatten them', async () => {
    const sizes: [number, number][] = [
      [200, 300],
      [200, 300],
    ];
    const bytes = await makeFormPdf();
    const doc = docFrom(bytes, sizes, { formValues: { name: 'Ada', agree: true } });
    const res = await exportPdf(doc, { flatten: false, embedState: false });
    expect(res.warnings).toEqual([]);
    const form = (await PDFDocument.load(res.bytes)).getForm();
    expect(form.getTextField('name').getText()).toBe('Ada');
    expect(form.getCheckBox('agree').isChecked()).toBe(true);

    const flat = await exportPdf(doc, { flatten: true, embedState: false });
    expect((await PDFDocument.load(flat.bytes)).getForm().getFields()).toHaveLength(0);
  });

  it('keeps form fields of kept pages after reordering/deleting', async () => {
    const sizes: [number, number][] = [
      [200, 300],
      [200, 300],
    ];
    const bytes = await makeFormPdf();
    const doc = docFrom(bytes, sizes, { formValues: { agree: true } });
    doc.pages = [doc.pages[1]!]; // keep only the page with the checkbox
    const res = await exportPdf(doc, { flatten: false, embedState: false });
    const pdf = await PDFDocument.load(res.bytes);
    expect(pdf.getPageCount()).toBe(1);
    const form = pdf.getForm();
    expect(form.getFields().map((f) => f.getName())).toEqual(['agree']);
    expect(form.getCheckBox('agree').isChecked()).toBe(true);
  });

  it('round-trips embedded state and editor annotations', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes, { formValues: { x: 'y' } });
    doc.objects['a'] = ink('a');
    doc.objects['t'] = { ...base('t'), type: 'whiteout', color: '#ffffff' };
    const { bytes } = await exportPdf(doc, { flatten: false, embedState: true });
    const state = await readEmbeddedState(bytes);
    expect(state?.version).toBe(1);
    expect(state?.formValues).toEqual({ x: 'y' });
    expect(state?.pages[0]?.objects.map((o) => o.id).sort()).toEqual(['a', 't']);
    expect(JSON.stringify(state)).not.toContain('"bytes"');

    const pdf = await PDFDocument.load(bytes);
    const found = extractEditorAnnotations(pdf);
    expect(found).toHaveLength(1);
    expect(found[0]!.object.id).toBe('a');
    expect(found[0]!.pageIndex).toBe(0);
    expect(annotsOf(pdf)).toHaveLength(0);
    expect(await readEmbeddedState(await makePdf([[10, 10]]))).toBeNull();
  });

  it('opens encrypted sources with the password and writes an unencrypted file', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([200, 300]);
    pdf.encrypt({ userPassword: 'secret', ownerPassword: 'owner', permissions: { printing: true } });
    const enc = await pdf.save();
    const sizes: [number, number][] = [[200, 300]];
    await expect(exportPdf(docFrom(enc, sizes), { flatten: true, embedState: false })).rejects.toThrow();
    const { bytes } = await exportPdf(docFrom(enc, sizes, {}, 'secret'), { flatten: true, embedState: false });
    const out = await PDFDocument.load(bytes);
    expect(out.isEncrypted).toBe(false);
    expect(out.getPageCount()).toBe(1);
  });

  it('writes metadata and producer', async () => {
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes, {
      metadata: { title: 'T', author: 'A', subject: 'S', keywords: 'a, b' },
    });
    const { bytes } = await exportPdf(doc, { flatten: true, embedState: false });
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(pdf.getTitle()).toBe('T');
    expect(pdf.getAuthor()).toBe('A');
    expect(pdf.getSubject()).toBe('S');
    expect(pdf.getKeywords()).toBe('a b');
    expect(pdf.getProducer()).toBe('Free PDF Editor');
  });
});

describe('custom fonts', () => {
  it('embeds a resolver-provided TTF (subset) and supports non-WinAnsi text', async () => {
    const ttf = Uint8Array.from(atob(liberationUrl.split(',')[1]!), (c) => c.charCodeAt(0));
    const sizes: [number, number][] = [[200, 300]];
    const doc = docFrom(await makePdf(sizes), sizes);
    doc.objects['t'] = {
      ...base('t'),
      type: 'text',
      align: 'left',
      lineHeight: 1.2,
      background: null,
      border: null,
      padding: 0,
      autoFit: false,
      runs: [
        {
          text: 'Zażółć gęślą',
          fontFamily: 'Liberation Sans',
          fontSize: 10,
          color: '#000',
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          script: 'normal',
          letterSpacing: 0,
        },
      ],
    };
    const calls: string[] = [];
    const { bytes, warnings } = await exportPdf(doc, {
      flatten: true,
      embedState: false,
      fontResolver: async (family) => {
        calls.push(family);
        return ttf;
      },
    });
    expect(calls).toEqual(['Liberation Sans']);
    expect(warnings).toEqual([]);
    const out = await PDFDocument.load(bytes);
    const hasFontFile = out.context
      .enumerateIndirectObjects()
      .some(([, o]) => o instanceof PDFDict && o.has(PDFName.of('FontFile2')));
    expect(hasFontFile).toBe(true);
  });
});

describe('parseColor', () => {
  it('parses hex and rgba', () => {
    expect(parseColor('#f00')).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseColor('#00ff0080')?.a).toBeCloseTo(0.5, 1);
    expect(parseColor('rgba(0, 0, 255, 0.25)')).toEqual({ r: 0, g: 0, b: 1, a: 0.25 });
    expect(parseColor('transparent')?.a).toBe(0);
    expect(parseColor('none')).toBeNull();
  });
});
