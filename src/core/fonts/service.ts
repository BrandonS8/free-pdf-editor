/**
 * Font service: bytes loading (bundled + uploaded), the `FontResolver` the exporter uses, CSS
 * `FontFace` registration for on-screen rendering, and persisted user fonts.
 */
import { create } from 'zustand';
import { kvGet, kvKey, kvSet, kvStorageKey } from '../../storage/kv';
import type { FontResolver } from './index';
import { getFamily, registerFamily, resolveStyle, unregisterFamily, styleKeyOf } from './registry';
import type { FontSource, StyleKey } from './registry';

const FONTS_KV = kvKey<StoredFont[]>('fonts', []);
/** IndexedDB key the user fonts live under (`fpe:fonts:v1`). */
export const USER_FONTS_KEY = kvStorageKey(FONTS_KV);

// ---- bytes ---------------------------------------------------------------------------------

const bytesCache = new Map<string, Promise<Uint8Array | null>>();

async function fetchBytes(src: FontSource): Promise<Uint8Array | null> {
  if (src.kind === 'bytes') return src.bytes;
  try {
    const res = await fetch(src.url);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** Bytes for a source (cached; URL sources are fetched once). */
export function loadSource(src: FontSource): Promise<Uint8Array | null> {
  if (src.kind === 'bytes') return Promise.resolve(src.bytes);
  let p = bytesCache.get(src.url);
  if (!p) {
    p = fetchBytes(src);
    bytesCache.set(src.url, p);
  }
  return p;
}

/** Font bytes for the exporter. Standard families return null (they are not embedded). */
export const fontResolver: FontResolver = async (family, bold, italic) => {
  const d = getFamily(family);
  if (!d || d.standard) return null;
  const { key } = resolveStyle(family, bold, italic);
  const src = d.styles[key];
  return src ? loadSource(src) : null;
};

// ---- CSS FontFace (on-screen) --------------------------------------------------------------

interface FacesState {
  /** Bumped whenever a face finished loading so views re-render. */
  version: number;
}
export const useFacesStore = create<FacesState>()(() => ({ version: 0 }));

const faces = new Set<string>();

/** Make the browser able to draw `family` in the given style. Resolves when it is usable. */
export async function ensureFontFace(family: string, bold: boolean, italic: boolean): Promise<void> {
  const d = getFamily(family);
  if (!d || d.standard || typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  const { key, bold: b, italic: i } = resolveStyle(family, bold, italic);
  const id = `${d.family}|${key}`;
  if (faces.has(id)) return;
  const src = d.styles[key];
  if (!src) return;
  faces.add(id);
  try {
    const bytes = await loadSource(src);
    if (!bytes) {
      faces.delete(id);
      return;
    }
    const face = new FontFace(d.family, bytes.slice().buffer, {
      weight: b ? '700' : '400',
      style: i ? 'italic' : 'normal',
      display: 'swap',
    });
    await face.load();
    document.fonts.add(face);
    useFacesStore.setState((s) => ({ version: s.version + 1 }));
  } catch {
    faces.delete(id);
  }
}

// ---- user fonts ----------------------------------------------------------------------------

export interface StoredFont {
  id: string;
  family: string;
  key: StyleKey;
  fileName: string;
  bytes: Uint8Array;
}

export interface ParsedFont {
  family: string;
  bold: boolean;
  italic: boolean;
}

interface FontkitFont {
  familyName?: string;
  subfamilyName?: string;
  italicAngle?: number;
  'OS/2'?: { usWeightClass?: number };
}

/** Read family and style from TTF/OTF/WOFF/WOFF2 bytes. Throws when the bytes are not a font. */
export async function parseFontBytes(bytes: Uint8Array): Promise<ParsedFont> {
  const mod = (await import('@cantoo/fontkit')) as unknown as {
    default?: { create: (b: Uint8Array) => FontkitFont };
    create?: (b: Uint8Array) => FontkitFont;
  };
  const create = mod.default?.create ?? mod.create;
  if (!create) throw new Error('Font parser unavailable');
  let font: FontkitFont;
  try {
    font = create(bytes);
  } catch {
    throw new Error('That file is not a valid font.');
  }
  const sub = font.subfamilyName ?? '';
  const weight = font['OS/2']?.usWeightClass ?? 400;
  return {
    family: (font.familyName ?? '').trim() || 'Custom font',
    bold: weight >= 600 || /bold|black|heavy/i.test(sub),
    italic: (font.italicAngle ?? 0) !== 0 || /italic|oblique/i.test(sub),
  };
}

const STD_NAMES = /^(helvetica|arial|times|times new roman|courier|courier new|sans-serif|serif|monospace)$/i;

function applyStored(f: StoredFont): void {
  const existing = getFamily(f.family);
  const styles = { ...(existing?.user ? existing.styles : {}), [f.key]: { kind: 'bytes' as const, bytes: f.bytes } };
  registerFamily({ family: f.family, category: 'user', standard: false, user: true, styles });
}

let userFonts: StoredFont[] = [];
let loaded: Promise<void> | null = null;

function persist(): Promise<boolean> {
  return kvSet(FONTS_KV, userFonts);
}

/** Read persisted user fonts and register them (idempotent). */
export function loadUserFonts(): Promise<void> {
  loaded ??= (async () => {
    const stored = await kvGet(FONTS_KV);
    if (Array.isArray(stored)) {
      userFonts = stored.filter((f) => f && f.bytes && f.family);
      for (const f of userFonts) applyStored(f);
    }
  })();
  return loaded;
}

export const listStoredFonts = (): readonly StoredFont[] => userFonts;

/** Register an uploaded font and persist it. Returns the family name to use. */
export async function addUserFont(
  fileName: string,
  bytes: Uint8Array,
): Promise<{ family: string; key: StyleKey; persisted: boolean }> {
  await loadUserFonts();
  const parsed = await parseFontBytes(bytes);
  let family = parsed.family;
  const clash = getFamily(family);
  if (STD_NAMES.test(family) || (clash && !clash.user)) family = `${family} (uploaded)`;
  const key = styleKeyOf(parsed.bold, parsed.italic);
  const stored: StoredFont = { id: `${family}|${key}`, family, key, fileName, bytes };
  userFonts = [...userFonts.filter((f) => f.id !== stored.id), stored];
  applyStored(stored);
  const persisted = await persist();
  await ensureFontFace(family, parsed.bold, parsed.italic);
  return { family, key, persisted };
}

export async function removeUserFont(family: string): Promise<void> {
  await loadUserFonts();
  userFonts = userFonts.filter((f) => f.family !== family);
  unregisterFamily(family);
  await persist();
}

/** Test hook: forget loaded state. */
export function resetUserFontsForTests(): void {
  userFonts = [];
  loaded = null;
}
