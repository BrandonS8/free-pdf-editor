/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { FontManager } from '../fonts';
import type { FontResolver } from '../fonts';
import { exportPdf } from '../export';
import { emptyDoc } from '../../model/types';
import type { TextObject, TextRun } from '../../model/types';
import { fitAutoBox, layoutText, runsText } from './layout';
import { fontManagerMeasurer, ScreenMetrics } from './measure';

const resolver: FontResolver = async (family, bold) => {
  if (family !== 'Roboto') return null;
  const f = `node_modules/@fontsource/roboto/files/roboto-latin-${bold ? 700 : 400}-normal.woff2`;
  return new Uint8Array(readFileSync(f));
};

const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text, fontFamily: 'Helvetica', fontSize: 12, color: '#000000', bold: false, italic: false,
  underline: false, strike: false, script: 'normal', letterSpacing: 0, ...extra,
});
const box = (runs: TextRun[], extra: Partial<TextObject> = {}): TextObject => ({
  id: 't', pageId: 'p', type: 'text', x: 10, y: 10, w: 120, h: 80, rotation: 0, opacity: 1, createdAt: 0,
  runs, align: 'left', lineHeight: 1.2, background: null, border: null, padding: 2, autoFit: false, ...extra,
});

async function both(o: TextObject) {
  const keys = o.runs.map((r) => ({ family: r.fontFamily, bold: r.bold, italic: r.italic }));
  const screen = new ScreenMetrics(resolver);
  await screen.ensure(keys);
  const exportMgr = new FontManager(await PDFDocument.create(), resolver, []);
  await exportMgr.prepare(keys);
  return {
    screen: layoutText(o, screen.measurer()),
    exp: layoutText(o, fontManagerMeasurer(exportMgr)),
    measure: fontManagerMeasurer(exportMgr),
  };
}

describe('shared text layout', () => {
  const long = 'The quick brown fox jumps over the lazy dog and keeps running far away';
  for (const family of ['Helvetica', 'Roboto']) {
    it(`screen and export layouts are identical (${family})`, async () => {
      for (const align of ['left', 'center', 'right', 'justify'] as const) {
        const o = box([run(long, { fontFamily: family, letterSpacing: 0.5 }), run(' sup', { fontFamily: family, script: 'super' })], { align });
        const { screen, exp } = await both(o);
        expect(screen).toEqual(exp);
        expect(screen.lines.length).toBeGreaterThan(2);
      }
    });
  }

  it('wraps greedily and keeps all words', async () => {
    const { exp } = await both(box([run(long)]));
    expect(exp.lines.map((l) => l.segs.map((s) => s.text).join('')).join(' ')).toBe(long);
    for (const l of exp.lines) expect(l.width).toBeLessThanOrEqual(116.01);
  });

  it('aligns lines', async () => {
    const o = box([run('Hi there')], { w: 100, padding: 0 });
    const l = (await both({ ...o, align: 'left' })).exp.lines[0]!;
    const c = (await both({ ...o, align: 'center' })).exp.lines[0]!;
    const r = (await both({ ...o, align: 'right' })).exp.lines[0]!;
    expect(l.x).toBe(0);
    expect(c.x).toBeCloseTo((100 - l.width) / 2);
    expect(r.x).toBeCloseTo(100 - l.width);
  });

  it('justifies soft-wrapped lines to the full width but not the last/hard-ended one', async () => {
    const { exp } = await both(box([run(long)], { align: 'justify', padding: 0, w: 120 }));
    expect(exp.lines[0]!.width).toBeCloseTo(120);
    const last = exp.lines[exp.lines.length - 1]!;
    expect(last.width).toBeLessThan(120);
  });

  it('applies letter spacing to widths', async () => {
    const a = (await both(box([run('abcdef')]))).exp.lines[0]!.width;
    const b = (await both(box([run('abcdef', { letterSpacing: 2 })]))).exp.lines[0]!.width;
    expect(b - a).toBeCloseTo(12);
  });

  it('offsets super/subscripts and scales them', async () => {
    const { exp } = await both(box([run('a'), run('b', { script: 'super' }), run('c', { script: 'sub' })], { w: 400 }));
    const [a, b, c] = exp.lines[0]!.segs;
    expect(a!.rise).toBe(0);
    expect(b!.rise).toBeCloseTo(12 * 0.35);
    expect(c!.rise).toBeCloseTo(-12 * 0.15);
    expect(b!.size).toBeCloseTo(12 * 0.65);
  });

  it('places comb characters centred in cells', async () => {
    const o = box([run('1234')], { w: 100, padding: 0, comb: { cells: 5, cellWidth: 20 } });
    const { exp } = await both(o);
    const segs = exp.lines[0]!.segs;
    expect(segs).toHaveLength(4);
    segs.forEach((s, i) => expect(s.x + s.width / 2).toBeCloseTo(i * 20 + 10));
  });

  it('auto-fit shrinks text to the box height', async () => {
    const o = box([run(long.repeat(3))], { h: 40, autoFit: true });
    const { exp } = await both(o);
    expect(exp.scale).toBeLessThan(1);
    expect(exp.contentHeight).toBeLessThanOrEqual(40 - 4 + 0.5);
  });

  it('auto-width boxes wrap only at the max width', async () => {
    const { measure } = await both(box([run('hello world')]));
    const wide = fitAutoBox(box([run('hello world')]), measure, 500);
    expect(wide.layout.lines).toHaveLength(1);
    const narrow = fitAutoBox(box([run('hello world')]), measure, 40);
    expect(narrow.layout.lines.length).toBeGreaterThan(1);
  });

  it('export embeds the layout without warnings and with a subset font', async () => {
    const doc = emptyDoc();
    doc.pages = [{ id: 'p', source: null, sourceIndex: 0, width: 200, height: 200, rotation: 0 }];
    doc.objects['t'] = box([run(long, { fontFamily: 'Roboto' })]);
    const res = await exportPdf(doc, { flatten: true, embedState: false, fontResolver: resolver });
    expect(res.warnings).toEqual([]);
    expect(res.bytes.length).toBeLessThan(60_000); // subset, not the full font
  });

  it('runsText joins runs', () => expect(runsText([run('a'), run('b')])).toBe('ab'));
});
