import { createCanvasImageProcessor } from '../../core/content';
import { exportPdf } from '../../core/export';
import { fontResolver } from '../../core/fonts/service';
import { useEditorStore } from '../../model/store';

/** Export the open document to PDF bytes (flattened = every edit painted into the pages). */
export async function exportCurrentPdf(flatten: boolean): Promise<Uint8Array> {
  const doc = useEditorStore.getState().doc;
  const hasRedact = Object.values(doc.objects).some((o) => o.type === 'redact');
  const res = await exportPdf(doc, {
    flatten,
    embedState: !flatten,
    fontResolver,
    imageProcessor: hasRedact ? createCanvasImageProcessor() : undefined,
  });
  return res.bytes;
}
