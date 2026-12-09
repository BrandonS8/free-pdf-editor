/** Module worker: parses a PDF once and answers text-run requests per page (keeps the UI thread free). */
import { PDFDocument } from '@cantoo/pdf-lib';
import { getPageTextRuns } from '../../core/content/pageRuns';
import type { PageText } from '../../core/content/pageRuns';

export interface RunsRequest {
  id: number;
  sourceId: string;
  /** Sent only the first time a source is used. */
  bytes?: Uint8Array;
  password?: string;
  pageIndex: number;
}

export type RunsResponse =
  | { id: number; ok: true; page: PageText }
  | { id: number; ok: false; error: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<RunsRequest>) => void) | null;
  postMessage: (msg: RunsResponse) => void;
}

const scope = self as unknown as WorkerScope;
const docs = new Map<string, Promise<PDFDocument>>();

scope.onmessage = (e) => {
  const req = e.data;
  void (async () => {
    try {
      let doc = docs.get(req.sourceId);
      if (!doc) {
        if (!req.bytes) throw new Error('source not loaded');
        doc = PDFDocument.load(req.bytes, {
          ignoreEncryption: !!req.password,
          password: req.password,
          updateMetadata: false,
        });
        docs.set(req.sourceId, doc);
        doc.catch(() => docs.delete(req.sourceId));
      }
      const page = await getPageTextRuns(await doc, req.pageIndex);
      scope.postMessage({ id: req.id, ok: true, page });
    } catch (err) {
      scope.postMessage({ id: req.id, ok: false, error: (err as Error).message });
    }
  })();
};
