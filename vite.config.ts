/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build as viteBuild, defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { buildPrecacheManifest } from './src/pwa/precache.ts';
import { ocrAssets } from './scripts/vite-ocr-assets.ts';

/** pdf.js runtime data folders that must be reachable by URL (CJK CMaps, standard fonts, wasm, ICC). */
const PDFJS_ASSET_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'] as const;

function walk(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, `${rel}${name}/`));
    else out.push(`${rel}${name}`);
  }
  return out;
}

/**
 * Serves (dev) and emits (build) `pdfjs/<dir>/...` from node_modules/pdfjs-dist so CJK and
 * standard-font PDFs render fully offline. Referenced relative to the document base.
 */
function pdfjsAssets(): Plugin {
  const pkgDir = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        const m = /^\/pdfjs\/(cmaps|standard_fonts|wasm|iccs)\/([^/]+)$/.exec(url);
        const dir = m?.[1];
        const file = m?.[2];
        if (!dir || !file || file.includes('..')) return next();
        const full = join(pkgDir, dir, decodeURIComponent(file));
        if (!existsSync(full)) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(readFileSync(full));
      });
    },
    generateBundle() {
      for (const dir of PDFJS_ASSET_DIRS) {
        const root = join(pkgDir, dir);
        if (!existsSync(root)) continue;
        for (const rel of walk(root)) {
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${dir}/${rel}`,
            source: readFileSync(join(root, rel)),
          });
        }
      }
    },
  };
}

/**
 * Builds src/sw.ts to an unhashed `sw.js` at the site root once the main bundle is on disk, injecting
 * the precache manifest (every emitted file, hashed into a version) as `__PRECACHE__`. No plugin
 * dependency: a nested Vite build with a single IIFE entry.
 */
function serviceWorker(): Plugin {
  let root = process.cwd();
  let outDir = 'dist';
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const files = walk(outDir).filter((f) => f !== 'sw.js');
      const hash = createHash('sha256');
      for (const f of [...files].sort()) hash.update(f).update(readFileSync(join(outDir, f)));
      const manifest = buildPrecacheManifest(files, hash.digest('hex').slice(0, 12));
      await viteBuild({
        root,
        configFile: false,
        publicDir: false,
        logLevel: 'warn',
        define: { __PRECACHE__: JSON.stringify(manifest) },
        build: {
          outDir,
          emptyOutDir: false,
          target: 'es2020',
          minify: true,
          sourcemap: false,
          modulePreload: false,
          rollupOptions: {
            input: resolve(root, 'src/sw.ts'),
            output: { format: 'iife', entryFileNames: 'sw.js', inlineDynamicImports: true },
          },
        },
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), pdfjsAssets(), ocrAssets(), serviceWorker()],
  // The project lives on a network share, where native file watching misses edits.
  server: { watch: { usePolling: true, interval: 300 } },
  build: {
    target: 'es2020',
  },
  test: {
    environment: 'jsdom',
    testTimeout: 30000,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    globals: false,
    // The repo lives on a network share: dozens of workers starting at once (one per core) exceed
    // vitest's fixed 60 s start timeout. A small thread pool starts reliably and keeps file isolation.
    pool: 'threads',
    maxWorkers: 6,
    hookTimeout: 60000,
    teardownTimeout: 20000,
  },
});
