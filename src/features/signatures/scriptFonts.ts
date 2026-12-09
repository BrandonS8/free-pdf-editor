import dancingUrl from '@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url';
import vibesUrl from '@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url';
import caveatUrl from '@fontsource/caveat/files/caveat-latin-500-normal.woff2?url';
import type { ScriptFont } from './typed';

export const SCRIPT_FONTS: readonly ScriptFont[] = [
  { id: 'dancing-script', family: 'Dancing Script', url: dancingUrl },
  { id: 'great-vibes', family: 'Great Vibes', url: vibesUrl },
  { id: 'caveat', family: 'Caveat', url: caveatUrl },
];

const bytesCache = new Map<string, Promise<Uint8Array>>();

/** Raw font bytes (for fontkit). Cached per font. */
export function loadFontBytes(font: ScriptFont): Promise<Uint8Array> {
  let p = bytesCache.get(font.id);
  if (!p) {
    p = fetch(font.url)
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load ${font.family}`);
        return r.arrayBuffer();
      })
      .then((b) => new Uint8Array(b));
    p.catch(() => bytesCache.delete(font.id));
    bytesCache.set(font.id, p);
  }
  return p;
}

const loaded = new Set<string>();

/** Register the font with the document so the live preview can use CSS `font-family`. */
export async function ensureFontFace(font: ScriptFont): Promise<void> {
  if (loaded.has(font.id) || typeof FontFace === 'undefined') return;
  const face = new FontFace(font.family, `url(${font.url}) format('woff2')`);
  await face.load();
  document.fonts.add(face);
  loaded.add(font.id);
}
