import { fontResolver } from '../../core/fonts/service';
import { useEditorStore } from '../../model/store';
import { downloadPdfAsText } from '../../features/convert/pdfToText';
import { printPdf } from '../../features/save';
import { sessionName } from '../../storage/session';
import { exportGuarded } from '../../features/save/guardedExport';

/** Export the current document with everything flattened (what print / text extraction use). */
async function exportFlat(): Promise<Uint8Array> {
  const doc = useEditorStore.getState().doc;
  const res = await exportGuarded(doc, { flatten: true, embedState: false, fontResolver });
  return res.bytes;
}

export async function printDocument(): Promise<void> {
  printPdf(await exportFlat());
}

export async function exportDocumentText(): Promise<void> {
  const bytes = await exportFlat();
  await downloadPdfAsText(bytes, sessionName(useEditorStore.getState().doc));
}
