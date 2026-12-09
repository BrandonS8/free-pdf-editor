// @vitest-environment node
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { getPageTextRuns } from '../../core/content';
import type { ModelTextLine, PageText } from '../../core/content';
import { exportPdf } from '../../core/export';
import { useEditorStore } from '../../model/store';
import { emptyDoc } from '../../model/types';
import type { PageRef, RedactObject, SourceDoc } from '../../model/types';
import { newRedactBoxes } from './boxObjects';
import { alignLineChars, boxToDisplay, charRangeBox, clientRectToModel, lineAt, snapRectToGlyphs } from './geometry';
import { createRunCache } from './runCache';
import { dominantInk, medianColor, ringPoints, toHex } from './sample';
import { applyPlan, buildTextEdit, compileQuery, findMatches, isEffectiveEdit, planReplace } from './textEdits';
import type { LineEntry } from './textEdits';


const glyph = (text: string, x: number, y = 100, w = 6, h = 10) => ({ text, x, y, w, h });
function fakeLine(text: string, x: number, y: number): ModelTextLine {
  const glyphs = [...text].map((c, i) => glyph(c, x + i * 6, y));
  return {
    id: 1, streamKey: '', opIndex: 0, text, x, y, w: text.length * 6, h: 10,
    baseline: { x, y: y + 8 }, angle: 0, fontSize: 10, fontName: 'F1', baseFont: 'Helvetica',
    fontFamily: 'Helvetica', bold: false, italic: false, glyphs, invisible: false, reliableText: true,
    opStart: 0, opEnd: 1, runIds: [1],
  };
}

const page: PageRef = { id: 'p1', source: 's1', sourceIndex: 0, width: 300, height: 300, rotation: 0 };

async function samplePdf(lines: string[]): Promise<{ bytes: Uint8Array; text: PageText }> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pg = pdf.addPage([300, 300]);
  lines.forEach((l, i) => pg.drawText(l, { x: 40, y: 250 - i * 30, size: 12, font }));
  const bytes = await pdf.save();
  return { bytes, text: await getPageTextRuns(bytes, 0) };
}

const entriesOf = (text: PageText): LineEntry[] => text.lines.map((line) => ({ page, line }));

beforeEach(() => {
  useEditorStore.getState().loadDoc(emptyDoc());
});

describe('geometry', () => {
  it('snaps a dragged rect to the glyph boxes whose centres it covers', () => {
    const line = fakeLine('Hello World', 10, 100);
    // covers "llo W" (glyph centres of indices 2..6)
    const rect = { x: 10 + 2 * 6 + 1, y: 95, w: 5 * 6 - 2, h: 20 };
    const boxes = snapRectToGlyphs([line], rect, 0)!;
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toEqual({ x: 22, y: 100, w: 30, h: 10 });
    expect(snapRectToGlyphs([line], { x: 200, y: 200, w: 5, h: 5 })).toBeNull();
  });

  it('hit-tests lines and maps characters to glyph boxes', () => {
    const a = fakeLine('Alpha', 10, 100);
    const b = fakeLine('Beta', 10, 130);
    expect(lineAt([a, b], { x: 15, y: 105 })).toBe(a);
    expect(lineAt([a, b], { x: 15, y: 135 })).toBe(b);
    expect(lineAt([a, b], { x: 150, y: 105 })).toBeNull();
    expect(alignLineChars(a)).toEqual([0, 1, 2, 3, 4]);
    expect(charRangeBox(a, 1, 3)).toEqual({ x: 16, y: 100, w: 12, h: 10 });
  });

  it('converts engine boxes to the displayed (rotated) page', () => {
    const box = { x: 10, y: 20, w: 30, h: 5 };
    const geo = (rotation: 0 | 90 | 180 | 270) => ({ width: 300, height: 200, rotation });
    expect(boxToDisplay(box, geo(0))).toEqual(box);
    // 90 degrees clockwise: (x, y) -> (height - y, x)
    expect(boxToDisplay(box, geo(90))).toEqual({ x: 175, y: 10, w: 5, h: 30 });
    expect(boxToDisplay(box, geo(180))).toEqual({ x: 260, y: 175, w: 30, h: 5 });
    expect(boxToDisplay(box, geo(270))).toEqual({ x: 20, y: 260, w: 5, h: 30 });
    // and a client rect on a rotated page maps back to model space
    const back = clientRectToModel({ left: 175, top: 10, right: 180, bottom: 40 }, { left: 0, top: 0, width: 200 }, geo(90));
    expect(back.x).toBeCloseTo(10);
    expect(back.y).toBeCloseTo(20);
    expect(back.w).toBeCloseTo(30);
    expect(back.h).toBeCloseTo(5);
  });

  it('puts real engine lines where the text is (model y-down)', async () => {
    const { text } = await samplePdf(['Hello needle world']);
    const l = text.lines[0]!;
    expect(l.text).toBe('Hello needle world');
    expect(l.y).toBeGreaterThan(30);
    expect(l.y).toBeLessThan(70); // baseline at 300 - 250 = 50 from the top
    expect(lineAt(text.lines, { x: l.x + 5, y: l.y + l.h / 2 })).toBeTruthy();
  });
});

describe('run cache', () => {
  it('loads a source page once, shares in-flight requests and serves peeks', async () => {
    let calls = 0;
    const cache = createRunCache(async (_s, i) => {
      calls++;
      return { pageIndex: i, width: 1, height: 1, runs: [], lines: [], images: [] };
    });
    const src: SourceDoc = { id: 's1', name: 'a.pdf', bytes: new Uint8Array() };
    const [a, b] = await Promise.all([cache.load(src, 0), cache.load(src, 0)]);
    expect(a).toBe(b);
    await cache.load(src, 0);
    await cache.load(src, 1);
    expect(calls).toBe(2);
    expect(cache.peek('s1', 0)).toBe(a);
    cache.clear('s1');
    expect(cache.peek('s1', 0)).toBeUndefined();
  });
});

describe('find / replace plans', () => {
  it('creates TextEditObjects for matches; replace all is a single undo step', async () => {
    const { text } = await samplePdf(['Hello needle one', 'No match here', 'needle needle two']);
    const entries = entriesOf(text);
    const { query } = compileQuery({ text: 'needle' });
    const matches = findMatches(entries, {}, query!);
    expect(matches).toHaveLength(3);
    expect(matches[0]!.box.w).toBeGreaterThan(10);
    const store = useEditorStore.getState();
    const plan = planReplace(entries, store.doc.objects, matches, query!, { replacement: 'pin' });
    expect(plan.count).toBe(3);
    expect(plan.add.map((o) => o.replacement).sort()).toEqual(['Hello pin one', 'pin pin two']);
    expect(plan.add[0]!.original).toBeDefined();
    expect(plan.add[0]!.runRef).toMatchObject({ source: 's1', sourceIndex: 0, contentIndex: 0 });
    const pastBefore = useEditorStore.getState().past.length;
    expect(applyPlan(plan, 'Replace all')).toBe(true);
    expect(useEditorStore.getState().past.length).toBe(pastBefore + 1);
    expect(Object.keys(useEditorStore.getState().doc.objects)).toHaveLength(2);
    useEditorStore.getState().undo();
    expect(Object.keys(useEditorStore.getState().doc.objects)).toHaveLength(0);
  });

  it('updates an existing edit, and removes it when it returns to the original', async () => {
    const { text } = await samplePdf(['alpha beta']);
    const entries = entriesOf(text);
    const q1 = compileQuery({ text: 'alpha' }).query!;
    applyPlan(planReplace(entries, {}, findMatches(entries, {}, q1), q1, { replacement: 'omega' }), 'r1');
    const objs = useEditorStore.getState().doc.objects;
    const edit = Object.values(objs)[0]!;
    expect(edit.type === 'textEdit' && edit.replacement).toBe('omega beta');
    const q2 = compileQuery({ text: 'omega' }).query!;
    const m2 = findMatches(entries, objs, q2);
    expect(m2).toHaveLength(1);
    applyPlan(planReplace(entries, objs, m2, q2, { replacement: 'alpha' }), 'r2');
    expect(Object.keys(useEditorStore.getState().doc.objects)).toHaveLength(0);
  });

  it('supports whole word, case and regex queries', () => {
    const e = [{ page, line: fakeLine('cat concat Cat', 0, 0) }];
    expect(findMatches(e, {}, compileQuery({ text: 'cat', wholeWord: true }).query!)).toHaveLength(2);
    expect(findMatches(e, {}, compileQuery({ text: 'cat', wholeWord: true, caseSensitive: true }).query!)).toHaveLength(1);
    expect(findMatches(e, {}, compileQuery({ text: 'c(a)t', regex: true }).query!)).toHaveLength(3);
    expect(compileQuery({ text: '(', regex: true }).error).toBe('invalid');
  });

  it('exports a restyle-only edit via the fallback draw path', async () => {
    const { bytes, text } = await samplePdf(['Style me']);
    const line = text.lines[0]!;
    const edit = buildTextEdit(page, line, { replacement: line.text, style: { fontSize: 20 } })!;
    expect(isEffectiveEdit(edit)).toBe(true);
    const doc = emptyDoc();
    doc.sources['s1'] = { id: 's1', name: 'a.pdf', bytes };
    doc.pages = [page];
    doc.objects[edit.id] = edit;
    const res = await exportPdf(doc, { flatten: false, embedState: false });
    expect(res.warnings.join(' ')).toMatch(/substitute font/);
    expect(res.bytes.length).toBeGreaterThan(100);
  });
});

describe('pattern selection to rects', () => {
  it('finds emails and Luhn-valid cards, giving glyph-based boxes', () => {
    const lines = [
      fakeLine('mail me at bob@example.com now', 10, 20),
      fakeLine('card 4111 1111 1111 1111 ok', 10, 50),
      fakeLine('bad 4111 1111 1111 1112 no', 10, 80),
    ];
    const e = lines.map((line) => ({ page, line }));
    const email = findMatches(e, {}, compileQuery({ text: '', patterns: ['email'] }).query!);
    expect(email.map((m) => m.text)).toEqual(['bob@example.com']);
    expect(email[0]!.box.x).toBeCloseTo(10 + 11 * 6);
    expect(email[0]!.box.w).toBeCloseTo(15 * 6);
    const cards = findMatches(e, {}, compileQuery({ text: '', patterns: ['creditCard'] }).query!);
    expect(cards.map((m) => m.text)).toEqual(['4111 1111 1111 1111']);
  });

  it('does not duplicate redactions that already exist', () => {
    const existing = [{ id: 'r', pageId: 'p1', type: 'redact', x: 10, y: 10, w: 20, h: 8, rotation: 0, opacity: 1, createdAt: 1, fill: '#000' }] as RedactObject[];
    const boxes = [{ x: 10.1, y: 10, w: 20, h: 8 }, { x: 50, y: 10, w: 20, h: 8 }];
    expect(newRedactBoxes(existing, { id: 'p1' }, boxes)).toEqual([boxes[1]]);
  });
});

describe('sampling helpers', () => {
  it('computes median colours, ring points and ink', () => {
    expect(toHex(medianColor([[255, 255, 255], [255, 255, 255], [0, 0, 0]])!)).toBe('#ffffff');
    const ring = ringPoints({ x: 10, y: 10, w: 20, h: 10 }, 2, 4);
    expect(ring).toHaveLength(16);
    expect(ring.every((p) => p.x < 10 || p.x > 30 || p.y < 10 || p.y > 20)).toBe(true);
    const px = Uint8ClampedArray.from([255, 255, 255, 255, 200, 0, 0, 255, 250, 250, 250, 255]);
    expect(dominantInk(px, [255, 255, 255])).toEqual([200, 0, 0]);
    expect(dominantInk(Uint8ClampedArray.from([255, 255, 255, 255]), [255, 255, 255])).toBeNull();
  });
});
