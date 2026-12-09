import { createCanvasImageProcessor } from '../../core/content';
import { exportPdf, type ExportOptions, type ExportResult } from '../../core/export';
import type { DocState } from '../../model/types';
import { saveStrings as t } from './strings';

export const docHasRedactions = (doc: DocState): boolean =>
  Object.values(doc.objects).some((o) => o.type === 'redact');

/** Thrown when the user declines to continue after a redaction failure. */
export class ExportCancelledError extends Error {
  constructor() {
    super('Export cancelled');
    this.name = 'ExportCancelledError';
  }
}

/**
 * `exportPdf` for callers outside the save dialog (print, compress, split, text, images).
 * Adds the canvas image processor when the doc has redactions, and asks the user to confirm
 * when redaction could not remove the underlying content on some page.
 */
export async function exportGuarded(
  doc: DocState,
  opts: Omit<ExportOptions, 'imageProcessor'>,
): Promise<ExportResult> {
  const res = await exportPdf(doc, {
    ...opts,
    imageProcessor: docHasRedactions(doc) ? createCanvasImageProcessor() : undefined,
  });
  if (res.redactionFailedPages.length > 0 && !window.confirm(t.redactionFailedConfirm(res.redactionFailedPages))) {
    throw new ExportCancelledError();
  }
  return res;
}
