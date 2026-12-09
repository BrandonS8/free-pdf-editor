// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { makeSnapshot, snapshotToDoc } from '../../storage/session';
import { emptyDoc } from '../../model/types';
import type { EditorObject } from '../../model/types';
import { STATE_FILENAME, extractEditorAnnotations, readEmbeddedState } from './state';
import { FPE_KEY } from './annots';

const good = { id: 'g', pageId: 'x', type: 'whiteout', x: 1, y: 2, w: 3, h: 4, rotation: 0, opacity: 1, createdAt: 1, color: '#fff' };
const evilImage = { ...good, id: 'i', type: 'image', dataUrl: 'https://evil.example/t.png', mime: 'image/png', naturalW: 1, naturalH: 1 };
const evilLink = { ...good, id: 'l', type: 'link', url: 'javascript:alert(1)' };

describe('restored state is validated', () => {
  it('readEmbeddedState sanitizes objects and form values', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([100, 100]);
    const state = {
      version: 1,
      pages: [
        { index: 0, objects: [good, evilImage, evilLink, { ...good, id: 'g' }, { ...good, x: 'NaN' }] },
        { index: 'zero', objects: [good] },
      ],
      formValues: JSON.parse('{"a":"1","n":5,"__proto__":"x"}'),
    };
    await pdf.attach(new TextEncoder().encode(JSON.stringify(state)), STATE_FILENAME, { mimeType: 'application/json' });
    const r = (await readEmbeddedState(await pdf.save()))!;
    expect(r.pages).toHaveLength(1);
    const objs = r.pages[0]!.objects;
    expect(objs.map((o) => o.type)).toEqual(['whiteout', 'whiteout']);
    expect(new Set(objs.map((o) => o.id)).size).toBe(2);
    expect(r.formValues).toEqual({ a: '1' });
  });

  it('extractEditorAnnotations drops invalid /FPE_Obj payloads', () => {
    return PDFDocument.create().then((pdf) => {
      const page = pdf.addPage([100, 100]);
      const ctx = pdf.context;
      const mk = (o: unknown) =>
        ctx.register(
          ctx.obj({
            Type: 'Annot',
            Subtype: 'Square',
            Rect: [0, 0, 5, 5],
            NM: PDFString.of('x'),
            [FPE_KEY]: ctx.register(ctx.flateStream(JSON.stringify(o))),
          }),
        );
      page.node.set(PDFName.of('Annots'), ctx.obj([mk(good), mk(evilImage), mk({ ...good, id: 'g' })]));
      const found = extractEditorAnnotations(pdf);
      expect(found.map((f) => f.object.type)).toEqual(['whiteout', 'whiteout']);
      expect(new Set(found.map((f) => f.object.id)).size).toBe(2);
    });
  });

  it('autosave restore sanitizes the stored objects', () => {
    const doc = emptyDoc();
    doc.objects['k'] = evilImage as unknown as EditorObject;
    doc.objects['m'] = good as unknown as EditorObject;
    const restored = snapshotToDoc(makeSnapshot(doc));
    expect(Object.keys(restored.objects)).toEqual(['g']);
  });
});
