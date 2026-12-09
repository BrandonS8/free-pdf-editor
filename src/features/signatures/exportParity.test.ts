// @vitest-environment node
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { exportPdf } from '../../core/export';
import { signatureVectorAppearance } from '../../core/export/appearances';
import { vectorPathCmds } from '../../core/shapes/svgPath';
import type { SignatureObject } from '../../model/types';
import { emptyDoc } from '../../model/types';
import type { SavedSignature } from './types';
import { signatureObject } from './place';

const saved = (over: Partial<SavedSignature>): SavedSignature => ({
  id: 's',
  kind: 'signature',
  createdAt: 1,
  color: '#1d4ed8',
  width: 100,
  height: 40,
  ...over,
});

async function exportWith(o: SignatureObject): Promise<{ bytes: Uint8Array; warnings: string[] }> {
  const src = await PDFDocument.create();
  src.addPage([300, 300]);
  const doc = emptyDoc();
  doc.sources['s1'] = { id: 's1', name: 'a.pdf', bytes: await src.save() };
  doc.pages = [{ id: 'p0', source: 's1', sourceIndex: 0, width: 300, height: 300, rotation: 0 }];
  doc.objects[o.id] = o;
  const r = await exportPdf(doc, { flatten: false, embedState: false });
  return { bytes: r.bytes, warnings: r.warnings };
}

describe('signature rendering parity (screen vs export)', () => {
  const box = { x: 20, y: 30, w: 150, h: 60 };

  it('vector, ink and image signatures all export without warnings', async () => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const vec = signatureObject(saved({ svgPath: 'M0 0L100 0L100 40Z' }), 'p0', box, { id: 'v' });
    const ink = signatureObject(
      saved({ ink: [[{ x: 0, y: 0, p: 0.5 }, { x: 50, y: 20, p: 0.5 }, { x: 100, y: 40, p: 0.5 }]] }),
      'p0',
      box,
      { id: 'i' },
    );
    const img = signatureObject(saved({ dataUrl: png }), 'p0', box, { id: 'm' });
    for (const o of [vec, ink, img]) {
      const { bytes, warnings } = await exportWith(o);
      expect(warnings, o.id).toEqual([]);
      const out = await PDFDocument.load(bytes);
      expect(out.getPageCount()).toBe(1);
    }
  });

  it('the export appearance is built from the same commands as the overlay', () => {
    const o = signatureObject(saved({ svgPath: 'M0 0L100 0L100 40Z' }), 'p0', box, { id: 'v' });
    const cmds = vectorPathCmds(o.svgPath!, o.viewBox!, o.w, o.h);
    expect(cmds[0]).toEqual(['M', -75, -30]);
    const ap = signatureVectorAppearance(o);
    expect(ap).not.toBeNull();
    expect(ap!.isEmpty).toBe(false);
  });

  it('returns null for a signature with no vector data', () => {
    const o = signatureObject(saved({ dataUrl: 'x' }), 'p0', box, { id: 'v' });
    expect(signatureVectorAppearance(o)).toBeNull();
  });
});
