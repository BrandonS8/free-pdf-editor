import { sanitizeEditorObject, sanitizeFormValues } from './sanitize';
import type { EditorObject, FormValue } from './types';

export interface RecoveredState {
  /** The PDF with our annotations and state attachment removed; use it as the source. */
  bytes: Uint8Array;
  objects: { pageIndex: number; object: EditorObject }[];
  formValues: Record<string, FormValue>;
}

/**
 * If `bytes` is a PDF we saved with "Keep annotations editable", strip our annotations and
 * return them (plus form values) so they can be edited again. Returns null for any other file
 * (including encrypted files that need a password; those are retried once unlocked).
 * The export module is imported lazily to keep pdf-lib out of the initial bundle.
 */
export async function recoverEditorState(
  bytes: Uint8Array,
  password?: string,
): Promise<RecoveredState | null> {
  try {
    const [{ PDFDocument }, exp] = await Promise.all([
      import('@cantoo/pdf-lib'),
      import('../core/export'),
    ]);
    const pdf = await PDFDocument.load(bytes, { password, ignoreEncryption: false, updateMetadata: false });
    if (!pdf.getAttachments().some((a) => a.name === exp.STATE_FILENAME)) return null;
    const used = new Set<string>();
    const objects = exp.extractEditorAnnotations(pdf).flatMap(({ pageIndex, object }) => {
      const clean = sanitizeEditorObject(object, used);
      return clean ? [{ pageIndex, object: clean }] : [];
    });
    pdf.detach(exp.STATE_FILENAME);
    const cleaned = await pdf.save();
    const state = await exp.readEmbeddedState(bytes, password);
    return { bytes: cleaned, objects, formValues: sanitizeFormValues(state?.formValues) };
  } catch {
    return null;
  }
}
