import { describe, expect, it, vi } from 'vitest';
import { emptyDoc } from '../../model/types';
import type { DocState } from '../../model/types';
import type { OcrEngine, RawWord } from './engine';
import type { RenderedPage } from './render';
import { ocrText, runOcr } from './run';

const word = (text: string, x0: number, confidence = 90, eol = false): RawWord => ({
  text,
  confidence,
  bbox: { x0, y0: 20, x1: x0 + 40, y1: 40 },
  eol,
});

function docOf(n: number): DocState {
  const d = emptyDoc();
  d.pages = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, source: 's', sourceIndex: i, width: 200, height: 100, rotation: 0 }));
  return d;
}

const rendered = (rotation: 0 | 90 = 0): RenderedPage =>
  ({ canvas: {} as HTMLCanvasElement, pxPerPtX: 2, pxPerPtY: 2, rotation, pageW: 200, pageH: 100, capped: false });

describe('runOcr', () => {
  it('converts words to model space, drops noise and keeps line ends', async () => {
    const engine: OcrEngine = {
      recognize: vi.fn(async () => [word('Hello', 20), word('wor1d', 80, 95), word('##', 140, 5, true)]),
      terminate: vi.fn(async () => undefined),
    };
    const progress: number[] = [];
    const res = await runOcr({
      doc: docOf(2),
      pages: [1],
      engine,
      render: async () => rendered(),
      onProgress: (p) => progress.push(p.fraction),
    });
    expect(Object.keys(res.layers)).toEqual(['p1']);
    expect(res.layers['p1']).toEqual([
      { text: 'Hello', x: 10, y: 10, w: 20, h: 10, conf: 90 },
      { text: 'wor1d', x: 40, y: 10, w: 20, h: 10, conf: 95, eol: true },
    ]);
    expect(res.stats).toEqual({ pages: 1, words: 2, avgConfidence: 92.5 });
    expect(progress.at(-1)).toBe(1);
  });
  it('records the page rotation', async () => {
    const engine: OcrEngine = { recognize: async () => [word('Hi', 0)], terminate: async () => undefined };
    const res = await runOcr({ doc: docOf(1), pages: [0], engine, render: async () => rendered(90) });
    expect(res.layers['p0']![0]!.rot).toBe(90);
  });
  it('reports failing pages and continues', async () => {
    const engine: OcrEngine = { recognize: async () => [word('ok', 0)], terminate: async () => undefined };
    const res = await runOcr({
      doc: docOf(2),
      pages: [0, 1],
      engine,
      render: async (i) => {
        if (i === 0) throw new Error('boom');
        return rendered();
      },
    });
    expect(res.failed).toEqual([{ pageIndex: 0, error: 'boom' }]);
    expect(Object.keys(res.layers)).toEqual(['p1']);
  });
  it('stops with an AbortError when cancelled', async () => {
    const ctl = new AbortController();
    const engine: OcrEngine = {
      recognize: async () => {
        ctl.abort();
        return [word('x', 0)];
      },
      terminate: async () => undefined,
    };
    await expect(runOcr({ doc: docOf(2), pages: [0, 1], engine, render: async () => rendered(), signal: ctl.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('ocrText', () => {
  it('joins words and lines, pages separated by a blank line', () => {
    const d = docOf(3);
    d.ocrLayers = {
      p0: [
        { text: 'a', x: 0, y: 0, w: 1, h: 1, conf: 90 },
        { text: 'b', x: 0, y: 0, w: 1, h: 1, conf: 90, eol: true },
        { text: 'c', x: 0, y: 0, w: 1, h: 1, conf: 90, eol: true },
      ],
      p2: [{ text: 'd', x: 0, y: 0, w: 1, h: 1, conf: 90, eol: true }],
    };
    expect(ocrText(d)).toBe('a b\nc\n\nd');
  });
});
