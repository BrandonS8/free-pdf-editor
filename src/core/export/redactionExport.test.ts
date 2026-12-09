// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { emptyDoc } from '../../model/types';
import type { DocState, EditorObject } from '../../model/types';
import { applyRedactions, exportPdf, readEmbeddedState } from './index';

const base = { pageId: 'p0', rotation: 0, opacity: 1, createdAt: 1 };

/** Every non-stream object as PDF syntax, so leftovers anywhere in the file are found. */
function dump(pdf: PDFDocument): string {
  let out = '';
  for (const [, o] of pdf.context.enumerateIndirectObjects()) out += `${String(o)}\n`;
  return out;
}

async function leakyPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([300, 300]);
  page.drawText('Public SECRETWORD info', { x: 40, y: 200, size: 12, font });
  const ctx = pdf.context;
  const outlines = ctx.nextRef();
  const item = ctx.register(
    ctx.obj({ Title: PDFString.of('BookmarkSecret'), Parent: outlines, Dest: [page.ref, PDFName.of('Fit')] }),
  );
  ctx.assign(outlines, ctx.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
  pdf.catalog.set(PDFName.of('Outlines'), outlines);
  const struct = ctx.register(
    ctx.obj({
      Type: 'StructTreeRoot',
      K: ctx.obj({ Type: 'StructElem', S: 'P', Pg: page.ref, ActualText: PDFString.of('TaggedSecret') }),
    }),
  );
  pdf.catalog.set(PDFName.of('StructTreeRoot'), struct);
  pdf.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }));
  const xmp = ctx.register(ctx.stream('<x:xmpmeta>XmpSecret</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }));
  pdf.catalog.set(PDFName.of('Metadata'), xmp);
  pdf.setAuthor('AuthorSecret');
  // A comment inside the redaction (with a popup elsewhere) and one far away.
  const popup = ctx.nextRef();
  const note = ctx.register(
    ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [40, 198, 60, 214], Contents: PDFString.of('NoteSecret'), Popup: popup }),
  );
  ctx.assign(
    popup,
    ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [200, 20, 280, 80], Parent: note, Contents: PDFString.of('PopupSecret') }),
  );
  const far = ctx.register(
    ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [250, 250, 270, 270], Contents: PDFString.of('FarNote') }),
  );
  page.node.set(PDFName.of('Annots'), ctx.obj([note, popup, far]));
  return pdf.save();
}

function docOf(bytes: Uint8Array, objects: EditorObject[]): DocState {
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'a.pdf', bytes };
  doc.pages = [{ id: 'p0', source: 's1', sourceIndex: 0, width: 300, height: 300, rotation: 0 }];
  for (const o of objects) doc.objects[o.id] = o;
  return doc;
}

// Region on the page: x 40..250, y(model) 300-214..300-198
const redact: EditorObject = { ...base, id: 'rd', type: 'redact', fill: '#000000', x: 40, y: 86, w: 210, h: 20 };

describe('redaction export: data outside the page content', () => {
  it('removes bookmarks, tags, metadata and comments under the box', async () => {
    const res = await exportPdf(docOf(await leakyPdf(), [redact]), { flatten: false, embedState: false });
    const out = await PDFDocument.load(res.bytes);
    const text = dump(out);
    expect(out.getAuthor()).toBeUndefined();
    for (const s of ['BookmarkSecret', 'TaggedSecret', 'XmpSecret', 'NoteSecret', 'PopupSecret']) {
      expect(text, s).not.toContain(s);
    }
    expect(out.catalog.has(PDFName.of('Outlines'))).toBe(false);
    expect(out.catalog.has(PDFName.of('StructTreeRoot'))).toBe(false);
    expect(out.catalog.has(PDFName.of('MarkInfo'))).toBe(false);
    expect(out.catalog.has(PDFName.of('Metadata'))).toBe(false);
    // unrelated annotation stays as it was
    expect(text).toContain('FarNote');
    expect(res.infos.join(' ')).toMatch(/bookmarks, document metadata and tags/);
    expect(res.redactionFailedPages).toEqual([]);
  });

  it('keeps bookmarks and metadata when there is no redaction', async () => {
    const res = await exportPdf(docOf(await leakyPdf(), []), { flatten: false, embedState: false });
    const out = await PDFDocument.load(res.bytes);
    expect(out.catalog.has(PDFName.of('Outlines'))).toBe(true);
    expect(out.getAuthor()).toBe('AuthorSecret');
    expect(res.infos).toEqual([]);
  });

  it('does not embed editor state or /FPE_Obj when the document has redactions', async () => {
    const note: EditorObject = {
      ...base,
      id: 'n1',
      type: 'note',
      x: 200,
      y: 20,
      w: 20,
      h: 20,
      text: 'private',
      color: '#ffd633',
      author: 'me',
      replies: [],
    };
    const res = await exportPdf(docOf(await leakyPdf(), [redact, note]), { flatten: false, embedState: true });
    expect(await readEmbeddedState(res.bytes)).toBeNull();
    const out = await PDFDocument.load(res.bytes);
    expect(dump(out)).not.toContain('FPE_Obj');
    expect(res.infos.join(' ')).toMatch(/not embedded/);
    // same document without the redaction does embed
    const plain = await exportPdf(docOf(await leakyPdf(), [note]), { flatten: false, embedState: true });
    expect(await readEmbeddedState(plain.bytes)).not.toBeNull();
  });

  it('skips objects that overlap a redaction and paints the box last', async () => {
    const text: EditorObject = {
      ...base,
      id: 't1',
      type: 'text',
      x: 60,
      y: 90,
      w: 80,
      h: 14,
      runs: [
        {
          text: 'ReplacementLeak',
          fontFamily: 'Helvetica',
          fontSize: 12,
          color: '#000000',
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          script: 'normal',
          letterSpacing: 0,
        },
      ],
      align: 'left',
      lineHeight: 1.2,
      background: null,
      border: null,
      padding: 0,
      autoFit: false,
    };
    const res = await exportPdf(docOf(await leakyPdf(), [text, redact]), { flatten: true, embedState: false });
    expect(res.warnings.join(' ')).toMatch(/text object overlaps a redaction/);
    const out = await PDFDocument.load(res.bytes);
    expect(dump(out)).not.toContain('ReplacementLeak');
    // and a non-overlapping one is kept
    const away = { ...text, id: 't2', y: 250 };
    const res2 = await exportPdf(docOf(await leakyPdf(), [away, redact]), { flatten: true, embedState: false });
    expect(res2.warnings.join(' ')).not.toMatch(/overlaps a redaction/);
  });

  it('reports pages where redaction threw', async () => {
    const pdf = await PDFDocument.load(await leakyPdf());
    const failed: number[] = [];
    const warnings = await applyRedactions(pdf, [{ pageIndex: 7, x: 0, y: 0, width: 10, height: 10 }], {
      failedPages: failed,
    });
    expect(failed).toEqual([8]);
    expect(warnings[0]).toMatch(/could not remove/);
  });
});
