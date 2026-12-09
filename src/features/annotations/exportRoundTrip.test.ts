// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream } from '@cantoo/pdf-lib';
import { exportPdf, extractEditorAnnotations } from '../../core/export';
import type { DocState, EditorObject, MarkupObject, NoteObject, StampObject } from '../../model/types';
import { emptyDoc } from '../../model/types';
import { buildMarkup, rectQuad } from './quads';
import { noteObject } from './actions';
import { stampObject } from './stamps';
import { linkObject } from './links';

async function makePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]);
  pdf.addPage([300, 400]);
  return pdf.save();
}

function docWith(bytes: Uint8Array, objs: EditorObject[]): DocState {
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'a.pdf', bytes };
  doc.pages = [0, 1].map((i) => ({ id: `p${i}`, source: 's1', sourceIndex: i, width: 300, height: 400, rotation: 0 as const }));
  for (const o of objs) doc.objects[o.id] = o;
  return doc;
}

function annotsOf(pdf: PDFDocument, pageIndex = 0): PDFDict[] {
  const arr = pdf.getPage(pageIndex).node.Annots();
  if (!arr) return [];
  const out: PDFDict[] = [];
  for (let i = 0; i < arr.size(); i++) out.push(arr.lookup(i, PDFDict));
  return out;
}
const sub = (d: PDFDict): string => (d.get(PDFName.of('Subtype')) as PDFName).decodeText();
const text = (d: PDFDict, key: string): string | null => {
  const v = d.lookup(PDFName.of(key));
  return v instanceof PDFHexString || v instanceof PDFString ? v.decodeText() : null;
};
const byType = (list: PDFDict[], type: string): PDFDict[] => list.filter((d) => sub(d) === type);

function streamText(d: PDFDict): string {
  const ap = d.lookup(PDFName.of('AP'), PDFDict);
  const n = ap.lookup(PDFName.of('N'), PDFStream);
  const bytes = n instanceof PDFRawStream ? decodePDFRawStream(n).decode() : n.getContents();
  return new TextDecoder('latin1').decode(bytes);
}

describe('annotation export round trip', () => {
  const markup: MarkupObject = {
    ...buildMarkup({ id: 'm1', pageId: 'p0', kind: 'highlight', quads: [rectQuad(20, 30, 120, 14)], color: '#ffeb3b', text: 'quoted words', author: 'Ann', now: 1 }),
    comment: 'Please rephrase',
    replies: [{ id: 'mr1', author: 'Bob', text: 'Done', createdAt: 5 }],
  };
  const note: NoteObject = {
    ...noteObject({ id: 'p0', width: 300, height: 400 }, { x: 150, y: 60 }, { id: 'n1', now: 2 }),
    text: 'Check the total',
    author: 'Ann',
    replies: [
      { id: 'r1', author: 'Bob', text: 'Checked', createdAt: 3 },
      { id: 'r2', author: 'Ann', text: 'Thanks', createdAt: 4 },
    ],
  };
  const stamp: StampObject = stampObject(
    { label: 'Approved', color: '#2e7d32', preset: 'approved', subtitle: '9 Dec 2026 - Ann' },
    'p0',
    { x: 150, y: 250 },
    { width: 300, height: 400 },
    { id: 'st1', now: 3 },
  );
  const arrowStamp = stampObject({ label: 'Sign Here', color: '#e65100', preset: 'sign-here' }, 'p1', { x: 100, y: 100 }, { width: 300, height: 400 }, { id: 'st2', now: 3 });
  const urlLink = linkObject('p0', { x: 10, y: 300, w: 100, h: 20 }, { id: 'l1', now: 4 });
  urlLink.url = 'https://example.com/';
  const pageLink = linkObject('p0', { x: 10, y: 340, w: 100, h: 20 }, { id: 'l2', now: 4 });
  pageLink.page = 1;
  const badLink = linkObject('p0', { x: 10, y: 370, w: 100, h: 20 }, { id: 'l3', now: 4 });
  badLink.url = 'javascript:alert(1)';

  it('writes markup comments, note threads, stamps and links as annotations', async () => {
    const doc = docWith(await makePdf(), [markup, note, stamp, arrowStamp, urlLink, pageLink, badLink]);
    const { bytes, warnings } = await exportPdf(doc, { flatten: false, embedState: false });
    const pdf = await PDFDocument.load(bytes);
    const p0 = annotsOf(pdf, 0);

    // Markup: /Contents is the comment, /T the author, replies via /IRT.
    const hl = byType(p0, 'Highlight')[0]!;
    expect(text(hl, 'Contents')).toBe('Please rephrase');
    expect(text(hl, 'T')).toBe('Ann');
    expect(hl.lookup(PDFName.of('QuadPoints'), PDFArray).size()).toBe(8);

    // Notes + replies: Text annotations, replies point at the parent with /IRT.
    const texts = byType(p0, 'Text');
    const parentNote = texts.find((d) => text(d, 'Contents') === 'Check the total')!;
    expect(text(parentNote, 'T')).toBe('Ann');
    const replies = texts.filter((d) => d.has(PDFName.of('IRT')));
    expect(replies.map((d) => text(d, 'Contents')).sort()).toEqual(['Checked', 'Done', 'Thanks']);
    const noteRef = p0.indexOf(parentNote);
    const parentRefs = new Set(replies.map((d) => d.get(PDFName.of('IRT'))));
    expect(parentRefs.size).toBe(2); // one parent for the markup thread, one for the note
    expect(noteRef).toBeGreaterThanOrEqual(0);

    // Stamp: two text lines in the appearance (label + date/user line).
    const st = byType(p0, 'Stamp')[0]!;
    expect(text(st, 'Contents')).toBe('Approved');
    const ap = streamText(st);
    expect(ap.match(/\bBT\b/g)).toHaveLength(2);

    // Sign-here stamp on page 2 has an arrow outline (no curve operators: straight segments).
    const sh = byType(annotsOf(pdf, 1), 'Stamp')[0]!;
    expect(streamText(sh)).not.toMatch(/\bc\n/);

    // Links: URI and GoTo; the unsafe URL was skipped with a warning.
    const links = byType(p0, 'Link');
    expect(links).toHaveLength(2);
    const uri = links.find((d) => d.has(PDFName.of('A')) && d.lookup(PDFName.of('A'), PDFDict).has(PDFName.of('URI')))!;
    expect(text(uri.lookup(PDFName.of('A'), PDFDict), 'URI')).toBe('https://example.com/');
    const goto = links.find((d) => d !== uri)!;
    expect((goto.lookup(PDFName.of('A'), PDFDict).get(PDFName.of('S')) as PDFName).decodeText()).toBe('GoTo');
    expect(warnings.some((w) => /unsupported address/i.test(w))).toBe(true);
  });

  it('round-trips markup, notes and stamps through embedded state', async () => {
    const doc = docWith(await makePdf(), [markup, note, stamp]);
    const { bytes } = await exportPdf(doc, { flatten: false, embedState: true });
    const pdf = await PDFDocument.load(bytes);
    const found = extractEditorAnnotations(pdf);
    const byId = Object.fromEntries(found.map((f) => [f.object.id, f.object]));
    expect(byId['m1']).toMatchObject({ type: 'markup', comment: 'Please rephrase', text: 'quoted words', author: 'Ann' });
    expect((byId['m1'] as MarkupObject).replies).toHaveLength(1);
    expect(byId['n1']).toMatchObject({ type: 'note', text: 'Check the total' });
    expect((byId['n1'] as NoteObject).replies.map((r) => r.text)).toEqual(['Checked', 'Thanks']);
    expect(byId['st1']).toMatchObject({ type: 'stamp', label: 'Approved', subtitle: '9 Dec 2026 - Ann', preset: 'approved' });
  });

  it('flattening paints stamps and markup into the page and keeps links as annotations', async () => {
    const doc = docWith(await makePdf(), [markup, stamp, urlLink]);
    const { bytes } = await exportPdf(doc, { flatten: true, embedState: false });
    const pdf = await PDFDocument.load(bytes);
    expect(annotsOf(pdf, 0).map(sub)).toEqual(['Link']);
  });
});
