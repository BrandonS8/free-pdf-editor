/**
 * Pure helpers shared by the build plugin (vite.config.ts) and the service worker (src/sw.ts).
 * No DOM or Node imports so both sides and the unit tests can use them.
 */

export interface PrecacheManifest {
  /** Changes whenever any precached file changes; names the cache. */
  version: string;
  /** App shell: must all be cached for the install to succeed. */
  core: string[];
  /** Nice-to-have data (pdf.js CMaps, standard fonts, wasm): failures are tolerated. */
  optional: string[];
}

/** Files that are never precached. */
// `ocr/` (~15 MB) is fetched only when the user runs OCR, never precached.
const EXCLUDED = [/^sw\.js$/, /^ocr\//, /(^|\/)\.htaccess$/, /\.map$/, /(^|\/)\.DS_Store$/];

/** Folders (relative to the site root) holding optional runtime data. */
const OPTIONAL_PREFIX = 'pdfjs/';

/**
 * Turn the list of emitted files (paths relative to the site root, any separator) into a precache
 * manifest. Output is sorted and de-duplicated so identical builds produce identical manifests.
 */
export function buildPrecacheManifest(files: readonly string[], version: string): PrecacheManifest {
  const seen = new Set<string>();
  for (const raw of files) {
    const f = raw.replace(/\\/g, '/').replace(/^\.?\//, '');
    if (!f || EXCLUDED.some((re) => re.test(f))) continue;
    seen.add(f);
  }
  const all = [...seen].sort();
  return {
    version,
    core: all.filter((f) => !f.startsWith(OPTIONAL_PREFIX)),
    optional: all.filter((f) => f.startsWith(OPTIONAL_PREFIX)),
  };
}

export const CACHE_PREFIX = 'fpe-precache-';

export function cacheNameFor(version: string): string {
  return `${CACHE_PREFIX}${version}`;
}
