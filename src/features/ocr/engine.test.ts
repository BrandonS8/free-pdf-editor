import { beforeEach, describe, expect, it, vi } from 'vitest';

const worker = { recognize: vi.fn(), terminate: vi.fn(async () => undefined) };
const createWorker = vi.fn(async (..._args: unknown[]) => worker);
vi.mock('tesseract.js', () => ({ createWorker, OEM: { LSTM_ONLY: 1 } }));

const { createOcrEngine, flattenBlocks, ocrAssetUrls } = await import('./engine');

beforeEach(() => {
  createWorker.mockClear();
  worker.recognize.mockReset();
});

describe('ocrAssetUrls', () => {
  it('resolves against the document base, including a sub-folder', () => {
    expect(ocrAssetUrls('https://example.com/pdf/')).toEqual({
      workerPath: 'https://example.com/pdf/ocr/worker.min.js',
      corePath: 'https://example.com/pdf/ocr/',
      langPath: 'https://example.com/pdf/ocr/',
    });
  });
});

describe('createOcrEngine', () => {
  it('sets every path (no CDN), loads the worker by URL and uses the LSTM engine', async () => {
    await createOcrEngine({ base: 'https://example.com/app/' });
    const [langs, oem, options] = createWorker.mock.calls[0] as [string[], number, Record<string, unknown>];
    expect(langs).toEqual(['eng']);
    expect(oem).toBe(1);
    expect(options).toMatchObject({
      workerPath: 'https://example.com/app/ocr/worker.min.js',
      corePath: 'https://example.com/app/ocr/',
      langPath: 'https://example.com/app/ocr/',
      gzip: true,
      workerBlobURL: false,
      cacheMethod: 'none',
    });
    for (const key of ['workerPath', 'corePath', 'langPath']) expect(String(options[key])).not.toMatch(/jsdelivr|unpkg|cdn/i);
  });

  it('flattens blocks into words with line ends and reports progress', async () => {
    worker.recognize.mockImplementation(async () => ({
      data: {
        blocks: [
          {
            paragraphs: [
              {
                lines: [
                  { words: [{ text: 'a', confidence: 90, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 } }, { text: 'b', confidence: 80, bbox: { x0: 2, y0: 0, x1: 3, y1: 1 } }] },
                  { words: [{ text: 'c', confidence: 70, bbox: { x0: 0, y0: 2, x1: 1, y1: 3 } }] },
                ],
              },
            ],
          },
        ],
      },
    }));
    const engine = await createOcrEngine();
    const logger = (createWorker.mock.calls[0]![2] as { logger: (m: unknown) => void }).logger;
    const seen: number[] = [];
    const promise = engine.recognize({} as HTMLCanvasElement, (f) => seen.push(f));
    logger({ status: 'recognizing text', progress: 0.5 });
    const words = await promise;
    expect(seen).toEqual([0.5]);
    expect(words.map((w) => [w.text, w.eol])).toEqual([['a', false], ['b', true], ['c', true]]);
    expect(worker.recognize.mock.calls[0]![2]).toEqual({ blocks: true });
    await engine.terminate();
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('flattenBlocks tolerates missing blocks', () => {
    expect(flattenBlocks({ blocks: null })).toEqual([]);
  });
});
