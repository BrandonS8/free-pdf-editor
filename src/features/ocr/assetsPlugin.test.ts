// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { collectOcrFiles, ocrAssets } from '../../../scripts/vite-ocr-assets';

describe('ocrAssets plugin', () => {
  const root = process.cwd();
  it('collects the worker, the LSTM core variants and the language data', () => {
    const names = collectOcrFiles(root).map((f) => f.name);
    expect(names).toContain('worker.min.js');
    expect(names).toContain('eng.traineddata.gz');
    expect(names).toEqual(
      expect.arrayContaining(['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']),
    );
    expect(names.some((n) => /^tesseract-core\.wasm\.js$/.test(n))).toBe(false);
  });
  it('can include every core variant', () => {
    const names = collectOcrFiles(root, { allCores: true }).map((f) => f.name);
    expect(names).toContain('tesseract-core.wasm');
    expect(names).toContain('tesseract-core-simd.wasm.js');
  });
  it('emits everything under ocr/ at build time', () => {
    const plugin = ocrAssets();
    const emitted: string[] = [];
    (plugin.configResolved as (c: { root: string }) => void)({ root });
    (plugin.generateBundle as unknown as (this: { emitFile: (f: { fileName: string; source: Uint8Array }) => void }) => void).call({
      emitFile: (f) => emitted.push(f.fileName),
    });
    expect(emitted).toContain('ocr/worker.min.js');
    expect(emitted).toContain('ocr/eng.traineddata.gz');
    expect(emitted.every((n) => n.startsWith('ocr/'))).toBe(true);
  });
});
