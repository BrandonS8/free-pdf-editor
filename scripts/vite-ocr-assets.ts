import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Serves (dev) and emits (build) the files OCR needs under `ocr/`, so nothing is fetched from a
 * CDN: the tesseract worker script, the LSTM-only core builds and the language data.
 *
 * Core variants: tesseract.js picks one by wasm feature detection (relaxed SIMD, SIMD, plain).
 * `createWorker(..., OEM.LSTM_ONLY)` only ever loads the `*-lstm.wasm.js` files (the wasm is
 * embedded in them), so the plain `.wasm` files and the legacy-engine builds are left out.
 * Pass `{ allCores: true }` to emit every variant anyway.
 *
 * Language data: every `<lang>.traineddata.gz` under
 * `node_modules/@tesseract.js-data/<lang>/4.0.0_best_int/` (currently English only).
 */
export interface OcrAssetsOptions {
  allCores?: boolean;
}

interface OcrFile {
  /** Path below `ocr/`. */
  name: string;
  full: string;
}

const LANG_DIR = '4.0.0_best_int';

function packageDir(req: NodeRequire, name: string): string | null {
  try {
    return dirname(req.resolve(`${name}/package.json`));
  } catch {
    return null;
  }
}

/** All files to publish under `ocr/`. Exported for tests. */
export function collectOcrFiles(root: string, opts: OcrAssetsOptions = {}): OcrFile[] {
  const req = createRequire(join(root, 'package.json'));
  const files: OcrFile[] = [];

  const tess = packageDir(req, 'tesseract.js');
  if (tess) files.push({ name: 'worker.min.js', full: join(tess, 'dist', 'worker.min.js') });

  const core = packageDir(req, 'tesseract.js-core');
  if (core) {
    for (const f of readdirSync(core)) {
      const lstm = /^tesseract-core(-[a-z]+)*-lstm\.wasm\.js$/.test(f);
      const any = /^tesseract-core.*\.(wasm|js)$/.test(f) && f !== 'index.js';
      if (opts.allCores ? any : lstm) files.push({ name: f, full: join(core, f) });
    }
  }

  const dataRoot = join(root, 'node_modules', '@tesseract.js-data');
  if (existsSync(dataRoot)) {
    for (const lang of readdirSync(dataRoot)) {
      const dir = join(dataRoot, lang, LANG_DIR);
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) {
        if (f.endsWith('.traineddata.gz')) files.push({ name: f, full: join(dir, f) });
      }
    }
  }
  return files.filter((f) => existsSync(f.full) && statSync(f.full).isFile());
}

function contentType(name: string): string {
  return name.endsWith('.js') ? 'text/javascript' : name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
}

export function ocrAssets(opts: OcrAssetsOptions = {}): Plugin {
  let root = process.cwd();
  return {
    name: 'ocr-assets',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        const m = /^\/ocr\/([^/]+)$/.exec(url);
        const name = m?.[1] ? decodeURIComponent(m[1]) : '';
        if (!name || name.includes('..')) return next();
        const hit = collectOcrFiles(root, opts).find((f) => f.name === name);
        if (!hit) return next();
        res.setHeader('Content-Type', contentType(name));
        // Raw bytes: the .gz is decompressed by tesseract itself, so no Content-Encoding.
        res.end(readFileSync(hit.full));
      });
    },
    generateBundle() {
      for (const f of collectOcrFiles(root, opts)) {
        this.emitFile({ type: 'asset', fileName: `ocr/${f.name}`, source: readFileSync(f.full) });
      }
    },
  };
}
