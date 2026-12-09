/** Test helpers: build PDFs with hand-written content streams. Not imported by app code. */
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  StandardFonts,
  decodePDFRawStream,
} from '@cantoo/pdf-lib';
import type { PDFFont, PDFRef } from '@cantoo/pdf-lib';
import liberationUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?inline';
import { bytesToLatin1, latin1ToBytes } from './tokenizer';

export const enc = (s: string): Uint8Array => latin1ToBytes(s);

export async function newDoc(): Promise<{ pdf: PDFDocument; helv: PDFFont; helvRef: PDFRef }> {
  const pdf = await PDFDocument.create();
  const helv = await pdf.embedFont(StandardFonts.Helvetica);
  return { pdf, helv, helvRef: helv.ref };
}

/** Put `ref` into the page's resources under exactly `name` (pdf-lib's newXObject adds a suffix). */
export function setRes(
  page: ReturnType<PDFDocument['addPage']>,
  kind: 'Font' | 'XObject',
  name: string,
  ref: PDFRef,
): void {
  const res = page.node.Resources()!;
  let sub = res.lookupMaybe(PDFName.of(kind), PDFDict);
  if (!sub) {
    sub = page.doc.context.obj({});
    res.set(PDFName.of(kind), sub);
  }
  sub.set(PDFName.of(name), ref);
}

/** Add a page whose content is `content`, with /F1 = font `fontRef`. */
export function addPage(
  pdf: PDFDocument,
  content: string,
  fontRef: PDFRef,
  extra?: (page: ReturnType<PDFDocument['addPage']>) => void,
) {
  const page = pdf.addPage([612, 792]);
  setRes(page, 'Font', 'F1', fontRef);
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(enc(content))));
  extra?.(page);
  return page;
}

export async function reload(pdf: PDFDocument): Promise<PDFDocument> {
  return PDFDocument.load(await pdf.save(), { updateMetadata: false });
}

/** Every decoded stream in the file as a latin-1 string (to check removed data is really gone). */
export function allStreamText(pdf: PDFDocument): string {
  let out = '';
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      try {
        out += bytesToLatin1(decodePDFRawStream(obj).decode()) + '\n';
      } catch {
        // undecodable (e.g. DCT): ignore
      }
    } else if (obj instanceof PDFStream) out += bytesToLatin1(obj.getContents()) + '\n';
  }
  return out;
}

export function liberationBytes(): Uint8Array {
  const b64 = liberationUrl.slice(liberationUrl.indexOf(',') + 1);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
