import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from '@cantoo/pdf-lib';
import type { EditorObject, FormValue } from '../../model/types';
import { FPE_KEY } from './annots';

export const STATE_FILENAME = 'free-pdf-editor-state.json';

/** Contents of the attachment written when `embedState` is true. No source bytes. */
export interface EmbeddedState {
  version: 1;
  pages: { index: number; objects: EditorObject[] }[];
  formValues: Record<string, FormValue>;
}

export async function readEmbeddedState(bytes: Uint8Array, password?: string): Promise<EmbeddedState | null> {
  try {
    const pdf = await PDFDocument.load(bytes, { password, ignoreEncryption: false, updateMetadata: false });
    const att = pdf.getAttachments().find((a) => a.name === STATE_FILENAME);
    if (!att) return null;
    const parsed = JSON.parse(new TextDecoder().decode(att.data)) as Partial<EmbeddedState>;
    if (parsed.version !== 1 || !Array.isArray(parsed.pages)) return null;
    return { version: 1, pages: parsed.pages, formValues: parsed.formValues ?? {} };
  } catch {
    return null;
  }
}

export interface ExtractedObject {
  /** Index of the page in the exported file. `object.pageId` is stale and must be remapped. */
  pageIndex: number;
  object: EditorObject;
}

/**
 * Find annotations written by `exportPdf({ embedState: true, flatten: false })` (they carry a
 * /FPE_Obj stream with the original object), remove them from the pages, and return the objects.
 * Objects that can only be flattened (text boxes, images, signatures, whiteout, redactions) are
 * painted into the page content and are NOT recoverable this way.
 */
export function extractEditorAnnotations(pdfDoc: PDFDocument): ExtractedObject[] {
  const found: ExtractedObject[] = [];
  const ctx = pdfDoc.context;
  pdfDoc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const dict = annots.lookupMaybe(i, PDFDict);
      if (!dict) continue;
      const ref = dict.get(PDFName.of(FPE_KEY));
      if (!(ref instanceof PDFRef)) continue;
      const stream = ctx.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      try {
        const json = new TextDecoder().decode(decodePDFRawStream(stream).decode());
        found.push({ pageIndex, object: JSON.parse(json) as EditorObject });
      } catch {
        continue;
      }
      annots.remove(i);
    }
  });
  return found.reverse();
}

/** Convenience: load, extract + strip our annotations, and return the cleaned file. */
export async function stripEditorAnnotations(
  bytes: Uint8Array,
  password?: string,
): Promise<{ bytes: Uint8Array; objects: ExtractedObject[] }> {
  const pdf = await PDFDocument.load(bytes, { password, ignoreEncryption: false, updateMetadata: false });
  const objects = extractEditorAnnotations(pdf);
  if (pdf.getAttachments().some((a) => a.name === STATE_FILENAME)) pdf.detach(STATE_FILENAME);
  return { bytes: await pdf.save(), objects };
}
