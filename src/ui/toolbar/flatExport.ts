import { createCanvasImageProcessor } from '../../core/content';
import { exportPdf } from '../../core/export';
import { fontResolver } from '../../core/fonts/service';
import { useEditorStore } from '../../model/store';
import { downloadPdfAsText } from '../../features/convert/pdfToText';
import { printPdf } from '../../features/save';
import { sessionName } from '../../storage/session';

/** Export the current document with everything flattened (what print / text extraction use). */
async function exportFlat(): Promise<Uint8Array> {
  const doc = useEditorStore.getState().doc;
  const hasRedact = Object.values(doc.objects).some((o) => o.type === 'redact');
  const res = await exportPdf(doc, {
    flatten: true,
    embedState: false,
    fontResolver,
    imageProcessor: hasRedact ? createCanvasImageProcessor() : undefined,
  });
  return res.bytes;
}

export async function printDocument(): Promise<void> {
  printPdf(await exportFlat());
}

export async function exportDocumentText(): Promise<void> {
  const bytes = await exportFlat();
  await downloadPdfAsText(bytes, sessionName(useEditorStore.getState().doc));
}
