/// <reference types="node" />
/** Test helpers: open fixture PDFs with the legacy pdf.js build (works in node, no DOM/worker). */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type * as Pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export const FIXTURE_DIR = resolve(process.cwd(), 'tests/fixtures');

export const fixtureBytes = (name: string): Uint8Array => new Uint8Array(readFileSync(join(FIXTURE_DIR, name)));

export async function loadPdfjsLegacy() {
  return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as typeof Pdfjs;
}

export async function openFixture(name: string): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjsLegacy();
  const pkg = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return pdfjs.getDocument({
    data: fixtureBytes(name),
    useSystemFonts: false,
    standardFontDataUrl: join(pkg, 'standard_fonts') + '/',
    verbosity: 0,
  }).promise;
}
