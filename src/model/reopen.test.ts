// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';

vi.mock('../core/pdfjs', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../core/pdfjs');
  return { ...actual, loadPdf: vi.fn(), releasePdf: vi.fn() };
});

import { exportPdf } from '../core/export';
import { loadPdf } from '../core/pdfjs';
import { isDirty } from '../storage/dirty';
import { openPdfBytes, useOpenStatus } from './openDocument';
import { recoverEditorState } from './reopen';
import { useEditorStore } from './store';
import { emptyDoc } from './types';
import type { DocState, EditorObject } from './types';

async function sourcePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 300]);
  pdf.addPage([200, 300]);
  return pdf.save();
}

const ink = (id: string, pageId: string): EditorObject => ({
  id,
  pageId,
  type: 'ink',
  x: 10,
  y: 20,
  w: 50,
  h: 40,
  rotation: 0,
  opacity: 1,
  createdAt: 1,
  points: [
    [
      { x: 10, y: 20, p: 0.5 },
      { x: 60, y: 60, p: 0.5 },
    ],
  ],
  color: '#ff0000',
  width: 3,
  mode: 'pen',
});

async function savedEditable(): Promise<Uint8Array> {
  const doc: DocState = {
    ...emptyDoc(),
    sources: { s1: { id: 's1', name: 'a.pdf', bytes: await sourcePdf() } },
    pages: [0, 1].map((i) => ({
      id: `p${i}`,
      source: 's1',
      sourceIndex: i,
      width: 200,
      height: 300,
      rotation: 0 as const,
    })),
    objects: { i1: ink('i1', 'p1') },
    formValues: { name: 'Ada' },
  };
  return (await exportPdf(doc, { flatten: false, embedState: true })).bytes;
}

describe('reopening our own saved PDFs', () => {
  beforeEach(() => {
    useEditorStore.setState({ doc: emptyDoc(), past: [], future: [], previewBase: null });
    useOpenStatus.setState({ busy: false, error: null, notice: null, passwordRequest: null });
    vi.mocked(loadPdf).mockReset();
  });

  it('returns null for ordinary PDFs and junk', async () => {
    expect(await recoverEditorState(await sourcePdf())).toBeNull();
    expect(await recoverEditorState(new TextEncoder().encode('%PDF-1.7\n'))).toBeNull();
  });

  it('strips and returns the editable objects and form values', async () => {
    const r = await recoverEditorState(await savedEditable());
    expect(r?.objects.map((o) => [o.pageIndex, o.object.id])).toEqual([[1, 'i1']]);
    expect(r?.formValues).toEqual({ name: 'Ada' });
    // The cleaned file no longer carries our state.
    expect(await recoverEditorState(r!.bytes)).toBeNull();
  });

  it('restores objects onto the new page ids when opened', async () => {
    vi.mocked(loadPdf).mockResolvedValue({
      numPages: 2,
      getPage: async () => ({ view: [0, 0, 200, 300], rotate: 0, cleanup: () => undefined }),
    } as never);
    await openPdfBytes(await savedEditable(), 'a-edited.pdf');
    const { doc } = useEditorStore.getState();
    expect(doc.pages).toHaveLength(2);
    const obj = doc.objects['i1'];
    expect(obj?.type).toBe('ink');
    expect(obj?.pageId).toBe(doc.pages[1]!.id);
    expect(doc.formValues).toEqual({ name: 'Ada' });
    expect(isDirty()).toBe(false);
  });
});
