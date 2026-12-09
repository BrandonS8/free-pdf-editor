import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../core/pdfjs', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../core/pdfjs');
  return { ...actual, loadPdf: vi.fn(), releasePdf: vi.fn() };
});

import { PasswordRequiredError, WrongPasswordError, loadPdf, releasePdf } from '../core/pdfjs';
import {
  buildSource,
  cancelPassword,
  hasPdfHeader,
  looksLikePdf,
  openFiles,
  openPdfBytes,
  submitPassword,
  useOpenStatus,
} from './openDocument';
import { emptyDoc } from './types';
import { useEditorStore } from './store';

type FakePage = { view: number[]; rotate: number; cleanup: () => void };

function fakePdf(pages: { view: number[]; rotate?: number }[]) {
  return {
    numPages: pages.length,
    getPage: async (n: number): Promise<FakePage> => {
      const p = pages[n - 1]!;
      return { view: p.view, rotate: p.rotate ?? 0, cleanup: () => undefined };
    },
  };
}

const pdfBytes = (s = '%PDF-1.7\n') => new TextEncoder().encode(s);
const mockLoad = vi.mocked(loadPdf);

function reset() {
  useEditorStore.setState({ doc: emptyDoc(), past: [], future: [], previewBase: null });
  useOpenStatus.setState({
    busy: false,
    name: null,
    progress: null,
    error: null,
    notice: null,
    passwordRequest: null,
  });
  mockLoad.mockReset();
  vi.mocked(releasePdf).mockReset();
}

describe('looksLikePdf / hasPdfHeader', () => {
  it('uses MIME type and extension, and rejects images', () => {
    expect(looksLikePdf({ name: 'a.pdf', type: '' })).toBe(true);
    expect(looksLikePdf({ name: 'a', type: 'application/pdf' })).toBe(true);
    expect(looksLikePdf({ name: 'a.PNG', type: '' })).toBe(false);
    expect(looksLikePdf({ name: 'a', type: 'image/jpeg' })).toBe(false);
    expect(looksLikePdf({ name: 'noext', type: '' })).toBeNull();
  });

  it('sniffs the header', () => {
    expect(hasPdfHeader(pdfBytes())).toBe(true);
    expect(hasPdfHeader(pdfBytes('junk\n%PDF-1.4'))).toBe(true);
    expect(hasPdfHeader(pdfBytes('hello world'))).toBe(false);
  });
});

describe('buildSource', () => {
  beforeEach(reset);

  it('maps view box and /Rotate to PageRefs', async () => {
    mockLoad.mockResolvedValue(
      fakePdf([{ view: [0, 0, 612, 792] }, { view: [10, 20, 310, 420], rotate: 90 }]) as never,
    );
    const bytes = pdfBytes();
    const { source, pages } = await buildSource(bytes, 'x.pdf');
    expect(source.name).toBe('x.pdf');
    expect(source.bytes).toBe(bytes);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ width: 612, height: 792, rotation: 0, sourceIndex: 0 });
    expect(pages[1]).toMatchObject({ width: 300, height: 400, rotation: 90, sourceIndex: 1 });
    expect(pages[0]!.source).toBe(source.id);
    expect(new Set(pages.map((p) => p.id)).size).toBe(2);
  });
});

describe('openPdfBytes / openFiles', () => {
  beforeEach(reset);

  it('loads a document into the store and selects the first page', async () => {
    mockLoad.mockResolvedValue(fakePdf([{ view: [0, 0, 100, 200] }]) as never);
    await openPdfBytes(pdfBytes(), 'a.pdf');
    const { doc, ui } = useEditorStore.getState();
    expect(doc.pages).toHaveLength(1);
    expect(Object.keys(doc.sources)).toHaveLength(1);
    expect(ui.currentPageId).toBe(doc.pages[0]!.id);
    expect(useOpenStatus.getState().busy).toBe(false);
  });

  it('replaces the previous document and releases its pdf', async () => {
    mockLoad.mockResolvedValue(fakePdf([{ view: [0, 0, 100, 200] }]) as never);
    await openPdfBytes(pdfBytes(), 'a.pdf');
    const firstSource = Object.keys(useEditorStore.getState().doc.sources)[0]!;
    await openPdfBytes(pdfBytes(), 'b.pdf');
    expect(Object.keys(useEditorStore.getState().doc.sources)).not.toContain(firstSource);
    expect(releasePdf).toHaveBeenCalledWith(firstSource);
  });

  it('appends with append: true as one undoable step', async () => {
    mockLoad.mockResolvedValue(fakePdf([{ view: [0, 0, 100, 200] }]) as never);
    await openPdfBytes(pdfBytes(), 'a.pdf');
    await openPdfBytes(pdfBytes(), 'b.pdf', { append: true });
    expect(useEditorStore.getState().doc.pages).toHaveLength(2);
    expect(Object.keys(useEditorStore.getState().doc.sources)).toHaveLength(2);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().doc.pages).toHaveLength(1);
  });

  it('ignores non-PDF files with a notice', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
    await openFiles([file]);
    expect(useEditorStore.getState().doc.pages).toHaveLength(0);
    expect(useOpenStatus.getState().notice).toContain('photo.png');
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it('requests a password, then reports a wrong one, then succeeds', async () => {
    mockLoad.mockRejectedValueOnce(new PasswordRequiredError());
    await openPdfBytes(pdfBytes(), 'locked.pdf');
    expect(useOpenStatus.getState().passwordRequest).toMatchObject({ name: 'locked.pdf', wrong: false });

    mockLoad.mockRejectedValueOnce(new WrongPasswordError());
    await submitPassword('nope');
    expect(useOpenStatus.getState().passwordRequest?.wrong).toBe(true);

    mockLoad.mockResolvedValueOnce(fakePdf([{ view: [0, 0, 100, 200] }]) as never);
    await submitPassword('secret');
    expect(mockLoad).toHaveBeenLastCalledWith(expect.any(String), expect.anything(), 'secret');
    expect(useOpenStatus.getState().passwordRequest).toBeNull();
    const { doc } = useEditorStore.getState();
    expect(doc.pages).toHaveLength(1);
    expect(Object.values(doc.sources)[0]!.password).toBe('secret');
  });

  it('can cancel the password dialog', async () => {
    mockLoad.mockRejectedValueOnce(new PasswordRequiredError());
    await openPdfBytes(pdfBytes(), 'locked.pdf');
    cancelPassword();
    expect(useOpenStatus.getState().passwordRequest).toBeNull();
    expect(useEditorStore.getState().doc.pages).toHaveLength(0);
  });

  it('reports an error for unreadable files', async () => {
    mockLoad.mockRejectedValueOnce(new Error('boom'));
    await openPdfBytes(pdfBytes(), 'bad.pdf');
    expect(useOpenStatus.getState().error).toContain('bad.pdf');
    expect(useOpenStatus.getState().busy).toBe(false);
  });
});
