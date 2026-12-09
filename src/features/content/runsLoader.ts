import { PDFDocument } from '@cantoo/pdf-lib';
import { getPageTextRuns } from '../../core/content/pageRuns';
import type { PageText } from '../../core/content/pageRuns';
import type { SourceDoc } from '../../model/types';
import { createRunCache } from './runCache';
import type { PageLoader } from './runCache';
import type { RunsRequest, RunsResponse } from './runsWorker';

/** Main-thread fallback (no Worker support, or the worker failed): one parsed document per source. */
const localDocs = new Map<string, Promise<PDFDocument>>();

function loadLocal(src: SourceDoc, pageIndex: number): Promise<PageText> {
  let doc = localDocs.get(src.id);
  if (!doc) {
    doc = PDFDocument.load(src.bytes, {
      ignoreEncryption: !!src.password,
      password: src.password,
      updateMetadata: false,
    });
    localDocs.set(src.id, doc);
    doc.catch(() => localDocs.delete(src.id));
  }
  return doc.then(
    (d) =>
      new Promise<PageText>((resolve, reject) => {
        // Yield to the event loop first so a burst of pages doesn't block input.
        setTimeout(() => {
          try {
            resolve(getPageTextRuns(d, pageIndex));
          } catch (e) {
            reject(e);
          }
        }, 0);
      }),
  );
}

let worker: Worker | null = null;
let workerBroken = typeof Worker === 'undefined';
let nextId = 1;
const waiting = new Map<number, { resolve: (p: PageText) => void; reject: (e: Error) => void; src: SourceDoc; pageIndex: number }>();
const sentSources = new Set<string>();

function failWorker(): void {
  workerBroken = true;
  worker?.terminate();
  worker = null;
  sentSources.clear();
  const pendingReqs = [...waiting.values()];
  waiting.clear();
  for (const w of pendingReqs) loadLocal(w.src, w.pageIndex).then(w.resolve, w.reject);
}

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./runsWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<RunsResponse>) => {
      const r = e.data;
      const w = waiting.get(r.id);
      if (!w) return;
      waiting.delete(r.id);
      if (r.ok) w.resolve(r.page);
      else w.reject(new Error(r.error));
    };
    worker.onerror = () => failWorker();
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

/** Load a page's runs in a Web Worker, falling back to the main thread. */
export const loadPageRuns: PageLoader = (src, pageIndex) => {
  const w = getWorker();
  if (!w) return loadLocal(src, pageIndex);
  return new Promise<PageText>((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject, src, pageIndex });
    const req: RunsRequest = { id, sourceId: src.id, pageIndex, password: src.password };
    if (!sentSources.has(src.id)) {
      req.bytes = src.bytes;
      sentSources.add(src.id);
    }
    try {
      w.postMessage(req);
    } catch {
      waiting.delete(id);
      failWorker();
      loadLocal(src, pageIndex).then(resolve, reject);
    }
  });
};

/** App-wide cache of page text runs. */
export const runCache = createRunCache(loadPageRuns);
