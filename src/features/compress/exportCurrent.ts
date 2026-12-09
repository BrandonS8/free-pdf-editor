import { fontResolver } from '../../core/fonts/service';
import { useEditorStore } from '../../model/store';
import { exportGuarded } from '../save/guardedExport';

/** Export the open document to PDF bytes (flattened = every edit painted into the pages). */
export async function exportCurrentPdf(flatten: boolean): Promise<Uint8Array> {
  const doc = useEditorStore.getState().doc;
  const res = await exportGuarded(doc, { flatten, embedState: !flatten, fontResolver });
  return res.bytes;
}
