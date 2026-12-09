import type * as PdfjsModule from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { SourceDoc, SourceId } from '../model/types';

type Pdfjs = typeof PdfjsModule;

/** The document is encrypted and no password was supplied. */
export class PasswordRequiredError extends Error {
  constructor() {
    super('This PDF is password protected.');
    this.name = 'PasswordRequiredError';
  }
}

/** A password was supplied but it was wrong. */
export class WrongPasswordError extends Error {
  constructor() {
    super('That password is incorrect.');
    this.name = 'WrongPasswordError';
  }
}

/** The file is not a readable PDF (pdf.js already attempted recovery). */
export class CorruptPdfError extends Error {
  constructor(message = 'This file could not be read as a PDF.') {
    super(message);
    this.name = 'CorruptPdfError';
  }
}

let pdfjsPromise: Promise<Pdfjs> | null = null;

/** Lazily import pdf.js (keeps it out of the initial bundle) and point it at our worker. */
export function getPdfjs(): Promise<Pdfjs> {
  pdfjsPromise ??= import('pdfjs-dist').then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerUrl;
    return m;
  });
  return pdfjsPromise;
}

/** Static pdf.js data (CMaps, fonts, wasm, ICC), served from `<base>/pdfjs/`. */
function assetUrl(dir: string): string {
  return new URL(`pdfjs/${dir}/`, document.baseURI).href;
}

const cache = new Map<SourceId, PDFDocumentProxy>();
const inflight = new Map<SourceId, Promise<PDFDocumentProxy>>();

export function getCachedPdf(id: SourceId): PDFDocumentProxy | undefined {
  return cache.get(id);
}

export interface LoadProgress {
  loaded: number;
  total: number;
}

/**
 * Open a PDF with pdf.js and cache the proxy under `id`. pdf.js transfers (detaches) the
 * buffer it is given, so it always receives a copy and the caller's bytes stay usable.
 */
export function loadPdf(
  id: SourceId,
  bytes: Uint8Array,
  password?: string,
  onProgress?: (p: LoadProgress) => void,
): Promise<PDFDocumentProxy> {
  const hit = cache.get(id);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(id);
  if (pending) return pending;

  const p = (async () => {
    const pdfjs = await getPdfjs();
    const task = pdfjs.getDocument({
      data: bytes.slice(),
      password,
      isEvalSupported: false,
      enableScripting: false,
      cMapUrl: assetUrl('cmaps'),
      cMapPacked: true,
      standardFontDataUrl: assetUrl('standard_fonts'),
      wasmUrl: assetUrl('wasm'),
      iccUrl: assetUrl('iccs'),
    } as Parameters<Pdfjs['getDocument']>[0]);
    if (onProgress) {
      task.onProgress = (e: LoadProgress) => onProgress({ loaded: e.loaded, total: e.total });
    }
    try {
      const pdf = await task.promise;
      cache.set(id, pdf);
      return pdf;
    } catch (err) {
      void task.destroy().catch(() => undefined);
      throw classifyError(err);
    }
  })();
  inflight.set(id, p);
  const clear = () => inflight.delete(id);
  p.then(clear, clear);
  return p;
}

/** Load (or reuse) the proxy for a source already in the document model. */
export function getPdfForSource(source: SourceDoc): Promise<PDFDocumentProxy> {
  return loadPdf(source.id, source.bytes, source.password);
}

/** Free a cached document (worker memory) when its source leaves the model. */
export function releasePdf(id: SourceId): void {
  const pdf = cache.get(id);
  cache.delete(id);
  if (pdf) void pdf.loadingTask.destroy().catch(() => undefined);
}

export function classifyError(err: unknown): Error {
  const e = err as { name?: string; code?: number; message?: string } | null;
  if (e?.name === 'PasswordException') {
    // pdf.js PasswordResponses: 1 = NEED_PASSWORD, 2 = INCORRECT_PASSWORD
    return e.code === 2 ? new WrongPasswordError() : new PasswordRequiredError();
  }
  if (e?.name === 'InvalidPDFException' || e?.name === 'FormatError') {
    return new CorruptPdfError(e.message);
  }
  return err instanceof Error ? err : new Error(String(err));
}
