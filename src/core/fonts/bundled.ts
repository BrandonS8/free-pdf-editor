/**
 * Bundled OFL families (@fontsource, latin subset). The woff2 files are referenced with Vite
 * `?url` imports, so they are emitted as separate assets and only fetched when a family is
 * first used (on screen or at export).
 */
import robotoR from '@fontsource/roboto/files/roboto-latin-400-normal.woff2?url';
import robotoB from '@fontsource/roboto/files/roboto-latin-700-normal.woff2?url';
import robotoI from '@fontsource/roboto/files/roboto-latin-400-italic.woff2?url';
import robotoBI from '@fontsource/roboto/files/roboto-latin-700-italic.woff2?url';
import osR from '@fontsource/open-sans/files/open-sans-latin-400-normal.woff2?url';
import osB from '@fontsource/open-sans/files/open-sans-latin-700-normal.woff2?url';
import osI from '@fontsource/open-sans/files/open-sans-latin-400-italic.woff2?url';
import osBI from '@fontsource/open-sans/files/open-sans-latin-700-italic.woff2?url';
import mwR from '@fontsource/merriweather/files/merriweather-latin-400-normal.woff2?url';
import mwB from '@fontsource/merriweather/files/merriweather-latin-700-normal.woff2?url';
import mwI from '@fontsource/merriweather/files/merriweather-latin-400-italic.woff2?url';
import mwBI from '@fontsource/merriweather/files/merriweather-latin-700-italic.woff2?url';
import rmR from '@fontsource/roboto-mono/files/roboto-mono-latin-400-normal.woff2?url';
import rmB from '@fontsource/roboto-mono/files/roboto-mono-latin-700-normal.woff2?url';
import rmI from '@fontsource/roboto-mono/files/roboto-mono-latin-400-italic.woff2?url';
import rmBI from '@fontsource/roboto-mono/files/roboto-mono-latin-700-italic.woff2?url';
import dsR from '@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url';
import dsB from '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff2?url';
import gvR from '@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url';
import cvR from '@fontsource/caveat/files/caveat-latin-400-normal.woff2?url';
import cvB from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url';
import { registerFamily } from './registry';
import type { FontCategory, FontSource, StyleKey } from './registry';

const u = (url: string): FontSource => ({ kind: 'url', url });

function fam(family: string, category: FontCategory, styles: Partial<Record<StyleKey, string>>): void {
  registerFamily({
    family,
    category,
    standard: false,
    styles: Object.fromEntries(Object.entries(styles).map(([k, v]) => [k, u(v)])),
  });
}

let done = false;
/** Register the bundled families (idempotent). */
export function registerBundledFonts(): void {
  if (done) return;
  done = true;
  fam('Roboto', 'sans', { regular: robotoR, bold: robotoB, italic: robotoI, boldItalic: robotoBI });
  fam('Open Sans', 'sans', { regular: osR, bold: osB, italic: osI, boldItalic: osBI });
  fam('Merriweather', 'serif', { regular: mwR, bold: mwB, italic: mwI, boldItalic: mwBI });
  fam('Roboto Mono', 'mono', { regular: rmR, bold: rmB, italic: rmI, boldItalic: rmBI });
  fam('Dancing Script', 'script', { regular: dsR, bold: dsB });
  fam('Great Vibes', 'script', { regular: gvR });
  fam('Caveat', 'script', { regular: cvR, bold: cvB });
}
