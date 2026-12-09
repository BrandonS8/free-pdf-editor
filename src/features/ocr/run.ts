import type { DocState, OcrWord } from '../../model/types';
import type { OcrEngine } from './engine';
import { pixelBoxToModel } from './geometry';
import type { RenderedPage } from './render';

/** Words below this confidence are noise (specks, texture) and are dropped. */
export const MIN_WORD_CONFIDENCE = 20;

export interface OcrRunOptions {
  doc: DocState;
  /** 0-based indexes into doc.pages. */
  pages: number[];
  engine: OcrEngine;
  render: (pageIndex: number) => Promise<RenderedPage>;
  dispose?: (r: RenderedPage) => void;
  signal?: AbortSignal;
  /** `fraction` is overall progress 0..1; `done` pages are finished. */
  onProgress?: (p: { done: number; total: number; pageIndex: number; fraction: number }) => void;
}

export interface OcrStats {
  pages: number;
  words: number;
  /** Mean word confidence, 0..100. */
  avgConfidence: number;
}

export interface OcrRunResult {
  layers: Record<string, OcrWord[]>;
  stats: OcrStats;
  failed: { pageIndex: number; error: string }[];
  warnings: string[];
}

export function summarize(layers: Record<string, OcrWord[]>): OcrStats {
  let words = 0;
  let sum = 0;
  for (const list of Object.values(layers)) {
    words += list.length;
    for (const w of list) sum += w.conf;
  }
  return { pages: Object.keys(layers).length, words, avgConfidence: words ? sum / words : 0 };
}

/** Text of recognized words, one line per OCR line; pages are separated by a blank line. */
export function ocrText(doc: DocState, pageIds: string[] = doc.pages.map((p) => p.id)): string {
  const parts: string[] = [];
  for (const id of pageIds) {
    const words = doc.ocrLayers?.[id];
    if (!words?.length) continue;
    let text = '';
    for (const w of words) text += w.text + (w.eol ? '\n' : ' ');
    parts.push(text.trim());
  }
  return parts.join('\n\n');
}

/** Recognize the given pages one after another. Throws an AbortError DOMException when cancelled. */
export async function runOcr(opts: OcrRunOptions): Promise<OcrRunResult> {
  const { doc, pages, engine, signal } = opts;
  const layers: Record<string, OcrWord[]> = {};
  const failed: OcrRunResult['failed'] = [];
  const warnings: string[] = [];
  let capped = false;
  for (let n = 0; n < pages.length; n++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const pageIndex = pages[n]!;
    const ref = doc.pages[pageIndex];
    if (!ref) continue;
    const report = (f: number) => opts.onProgress?.({ done: n, total: pages.length, pageIndex, fraction: (n + f) / pages.length });
    report(0);
    let rendered: RenderedPage | null = null;
    try {
      rendered = await opts.render(pageIndex);
      capped ||= rendered.capped;
      const raw = await engine.recognize(rendered.canvas, (f) => report(0.1 + 0.9 * f));
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const words: OcrWord[] = [];
      for (const r of raw) {
        const text = r.text.trim();
        const box = pixelBoxToModel(r.bbox, rendered.pxPerPtX, rendered.pxPerPtY, rendered.rotation, rendered.pageW, rendered.pageH);
        if (!text || r.confidence < MIN_WORD_CONFIDENCE || box.w <= 0 || box.h <= 0) {
          // A dropped last word must not swallow the line break.
          const last = words[words.length - 1];
          if (r.eol && last) last.eol = true;
          continue;
        }
        const w: OcrWord = { text, ...box, conf: Math.round(r.confidence) };
        if (rendered.rotation) w.rot = rendered.rotation;
        if (r.eol) w.eol = true;
        words.push(w);
      }
      layers[ref.id] = words;
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError' || signal?.aborted) throw e;
      failed.push({ pageIndex, error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (rendered) opts.dispose?.(rendered);
    }
    report(1);
  }
  if (capped) warnings.push('Some pages were scanned below 300 DPI to stay within browser limits; accuracy may be lower.');
  return { layers, stats: summarize(layers), failed, warnings };
}
