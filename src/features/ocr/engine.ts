/**
 * The OCR engine: tesseract.js in a Web Worker, fully self-hosted. Nothing is fetched from a CDN:
 * the worker script, the wasm core and the language data all come from `<site>/ocr/` (served by
 * `scripts/vite-ocr-assets.ts`). The worker is loaded by URL (`workerBlobURL: false`) so it runs
 * under a CSP of `script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:`.
 */

export interface OcrLanguage {
  /** tesseract language code (file name `<code>.traineddata.gz` under `ocr/`). */
  code: string;
  label: string;
  /** Approximate download size in MB (first use only, then cached by the browser). */
  sizeMB: number;
}

/**
 * Languages whose data the build bundles. To add one, install `@tesseract.js-data/<code>`
 * (the asset plugin picks up every package) and append it here; the dialog lists this array.
 */
export const OCR_LANGUAGES: OcrLanguage[] = [{ code: 'eng', label: 'English', sizeMB: 3 }];

/** Rough one-off download: worker + wasm core + English data. */
export const OCR_DOWNLOAD_MB = 15;

export interface OcrAssetUrls {
  workerPath: string;
  /** Directory holding the `tesseract-core*.wasm.js` builds (a variant is picked by feature detection). */
  corePath: string;
  langPath: string;
}

/** Absolute URLs, relative to the document base so a site in a sub-folder works. */
export function ocrAssetUrls(base: string = document.baseURI): OcrAssetUrls {
  return {
    workerPath: new URL('ocr/worker.min.js', base).href,
    corePath: new URL('ocr/', base).href,
    langPath: new URL('ocr/', base).href,
  };
}

/** One recognized word in image pixels, in reading order. */
export interface RawWord {
  text: string;
  /** 0..100 */
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** Last word of its line. */
  eol: boolean;
}

export interface OcrEngine {
  /** `onProgress` receives 0..1 for the current image. */
  recognize(image: HTMLCanvasElement, onProgress?: (fraction: number) => void): Promise<RawWord[]>;
  terminate(): Promise<void>;
}

interface TessWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
interface TessData {
  blocks?: { paragraphs: { lines: { words: TessWord[] }[] }[] }[] | null;
}

/** blocks -> paragraphs -> lines -> words, flattened in reading order. */
export function flattenBlocks(data: TessData): RawWord[] {
  const out: RawWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        line.words.forEach((w, i) => {
          out.push({ text: w.text, confidence: w.confidence, bbox: w.bbox, eol: i === line.words.length - 1 });
        });
      }
    }
  }
  return out;
}

export interface CreateEngineOptions {
  languages?: string[];
  base?: string;
}

export async function createOcrEngine(opts: CreateEngineOptions = {}): Promise<OcrEngine> {
  const { createWorker, OEM } = await import('tesseract.js');
  const urls = ocrAssetUrls(opts.base);
  let report: ((f: number) => void) | undefined;
  const langs = opts.languages?.length ? opts.languages : [OCR_LANGUAGES[0]!.code];
  const worker = await createWorker(langs, OEM.LSTM_ONLY, {
    workerPath: urls.workerPath,
    corePath: urls.corePath,
    langPath: urls.langPath,
    gzip: true,
    workerBlobURL: false,
    cacheMethod: 'none',
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') report?.(m.progress);
    },
  });
  return {
    async recognize(image, onProgress) {
      report = onProgress;
      try {
        const res = await worker.recognize(image, {}, { blocks: true });
        return flattenBlocks(res.data as unknown as TessData);
      } finally {
        report = undefined;
      }
    },
    async terminate() {
      await worker.terminate();
    },
  };
}
