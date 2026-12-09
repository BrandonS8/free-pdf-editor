/**
 * PDF font model for the content engine: char-code splitting, widths, code <-> Unicode mapping,
 * glyph availability and family/style guessing. Supports simple fonts (Type1, TrueType, Type3,
 * standard 14), Type0 composite fonts with Identity / embedded CMap encodings, ToUnicode CMaps.
 * Vertical writing and predefined non-Identity CJK CMaps are only approximated.
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import type { PDFContext, PDFObject } from '@cantoo/pdf-lib';
import { Font } from '@cantoo/pdf-lib/standard-fonts';
import { parseCMap, splitCodes } from './cmap';
import type { CMap } from './cmap';
import { baseEncoding, glyphNameToUnicode, unicodeToGlyphName } from './encodings';
import type { EncodingTable } from './encodings';
import { asDict, dictGet, lookup, N, nameOf, numArray, numOf, streamBytes } from './pdfutil';

export type FontFamilyKind = 'sans' | 'serif' | 'mono';

export interface GlyphCode {
  code: number;
  len: number;
}

export interface FontInfo {
  dict: PDFDict;
  ref?: PDFRef;
  subtype: string;
  baseFont: string;
  isType0: boolean;
  embedded: boolean;
  /** BaseFont carries an ABCDEF+ subset tag. */
  subset: boolean;
  bold: boolean;
  italic: boolean;
  family: FontFamilyKind;
  /** Ascent / descent in 1/1000 em. */
  ascent: number;
  descent: number;
  vertical: boolean;
  /** Approximation level: true when we could not map codes to Unicode reliably. */
  lossyUnicode: boolean;
  codes(bytes: Uint8Array): GlyphCode[];
  /** Advance width in 1/1000 text-space units. */
  width(code: number): number;
  unicode(code: number): string;
  /** Can this code be drawn by the font program (approximation, see module docs). */
  hasGlyph(code: number): boolean;
  /** Reverse mapping: Unicode char -> code bytes, or undefined. */
  encodeChar(ch: string): GlyphCode | undefined;
  /** True when the 1-byte code 32 gets word spacing. */
  isSpace(g: GlyphCode): boolean;
}

const STD_NAMES = new Set([
  'Courier',
  'Courier-Bold',
  'Courier-Oblique',
  'Courier-BoldOblique',
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Times-Roman',
  'Times-Bold',
  'Times-Italic',
  'Times-BoldItalic',
  'Symbol',
  'ZapfDingbats',
]);

export function stripSubsetTag(n: string): string {
  return /^[A-Z]{6}\+/.test(n) ? n.slice(7) : n;
}

/** Map a BaseFont name to a standard-14 name, or undefined. */
export function standardFontName(baseFont: string): string | undefined {
  const n = stripSubsetTag(baseFont).replace(/\s+/g, '');
  if (STD_NAMES.has(n)) return n;
  const bold = /bold|black|heavy/i.test(n);
  const italic = /italic|oblique/i.test(n);
  if (/^(arial|helvetica)(mt|psmt)?([,-].*)?$/i.test(n) || /^arial/i.test(n)) {
    return 'Helvetica' + (bold ? '-Bold' : '') + (italic ? '-Oblique' : '');
  }
  if (/^(timesnewroman|times)(ps|psmt|mt)?([,-].*)?$/i.test(n)) {
    return bold && italic
      ? 'Times-BoldItalic'
      : bold
        ? 'Times-Bold'
        : italic
          ? 'Times-Italic'
          : 'Times-Roman';
  }
  if (/^courier(new)?(ps|psmt|mt)?([,-].*)?$/i.test(n)) {
    return 'Courier' + (bold ? '-Bold' : '') + (italic ? (bold ? 'Oblique' : '-Oblique') : '');
  }
  if (/^symbol/i.test(n)) return 'Symbol';
  if (/^zapfdingbats/i.test(n)) return 'ZapfDingbats';
  return undefined;
}

const afmCache = new Map<string, Font | null>();
function afm(name: string): Font | null {
  let f = afmCache.get(name);
  if (f === undefined) {
    try {
      f = Font.load(name as never);
    } catch {
      f = null;
    }
    afmCache.set(name, f);
  }
  return f;
}

function guessStyle(
  baseFont: string,
  flags: number,
): { bold: boolean; italic: boolean; family: FontFamilyKind } {
  const n = stripSubsetTag(baseFont);
  const bold = /bold|black|heavy|semibold|demi/i.test(n) || (flags & 0x40000) !== 0;
  const italic = /italic|oblique/i.test(n) || (flags & 0x40) !== 0;
  let family: FontFamilyKind = 'sans';
  if ((flags & 1) !== 0 || /courier|mono|consolas|menlo|typewriter|code/i.test(n)) family = 'mono';
  else if (
    /sans|arial|helvet|verdana|calibri|segoe|roboto|tahoma|gothic|lato|inter\b|open/i.test(n)
  )
    family = 'sans';
  else if (
    (flags & 2) !== 0 ||
    /times|serif|georgia|garamond|palatino|cambria|book|minion|roman|century|baskerville|didot/i.test(
      n,
    )
  ) {
    family = 'serif';
  }
  return { bold, italic, family };
}

const cache = new WeakMap<PDFDict, FontInfo>();

export function loadFont(ctx: PDFContext, fontObj: PDFObject | undefined): FontInfo | undefined {
  const ref = fontObj instanceof PDFRef ? fontObj : undefined;
  const dict = asDict(lookup(ctx, fontObj));
  if (!dict) return undefined;
  const hit = cache.get(dict);
  if (hit) return hit;
  let info: FontInfo;
  try {
    info = buildFont(ctx, dict, ref);
  } catch {
    info = buildFallbackFont(dict, ref);
  }
  cache.set(dict, info);
  return info;
}

function buildFallbackFont(dict: PDFDict, ref: PDFRef | undefined): FontInfo {
  return {
    dict,
    ref,
    subtype: 'Unknown',
    baseFont: '',
    isType0: false,
    embedded: false,
    subset: false,
    bold: false,
    italic: false,
    family: 'sans',
    ascent: 800,
    descent: -200,
    vertical: false,
    lossyUnicode: true,
    codes: (b) => Array.from(b, (c) => ({ code: c, len: 1 })),
    width: () => 500,
    unicode: (c) => String.fromCharCode(c),
    hasGlyph: () => false,
    encodeChar: () => undefined,
    isSpace: (g) => g.len === 1 && g.code === 32,
  };
}

function readToUnicode(ctx: PDFContext, dict: PDFDict): CMap | undefined {
  const tu = dictGet(ctx, dict, 'ToUnicode');
  if (tu instanceof PDFStream) {
    const b = streamBytes(tu);
    if (b.length) return parseCMap(b);
  }
  return undefined;
}

function hasFontFile(ctx: PDFContext, desc: PDFDict | undefined): boolean {
  if (!desc) return false;
  return ['FontFile', 'FontFile2', 'FontFile3'].some(
    (k) => dictGet(ctx, desc, k) instanceof PDFStream,
  );
}

function buildFont(ctx: PDFContext, dict: PDFDict, ref: PDFRef | undefined): FontInfo {
  const subtype = nameOf(dictGet(ctx, dict, 'Subtype')) ?? 'Type1';
  const baseFont = nameOf(dictGet(ctx, dict, 'BaseFont')) ?? '';
  if (subtype === 'Type0') return buildType0(ctx, dict, ref, baseFont);
  return buildSimple(ctx, dict, ref, subtype, baseFont);
}

function buildSimple(
  ctx: PDFContext,
  dict: PDFDict,
  ref: PDFRef | undefined,
  subtype: string,
  baseFont: string,
): FontInfo {
  const desc = asDict(dictGet(ctx, dict, 'FontDescriptor'));
  const flags = numOf(dictGet(ctx, desc, 'Flags'), 0);
  const embedded = hasFontFile(ctx, desc) || subtype === 'Type3';
  const subset = /^[A-Z]{6}\+/.test(baseFont);
  const std = standardFontName(baseFont);
  const stdFont = std && !embedded ? afm(std) : null;
  const symbolic = (flags & 4) !== 0 || std === 'Symbol' || std === 'ZapfDingbats';
  const style = guessStyle(baseFont, flags);

  // ---- encoding table (code -> glyph name)
  const encObj = dictGet(ctx, dict, 'Encoding');
  let table: EncodingTable;
  let baseName = nameOf(encObj);
  let diffs: PDFArray | undefined;
  if (encObj instanceof PDFDict) {
    baseName = nameOf(dictGet(ctx, encObj, 'BaseEncoding'));
    const d = dictGet(ctx, encObj, 'Differences');
    if (d instanceof PDFArray) diffs = d;
  }
  if (baseName) table = baseEncoding(baseName).slice();
  else if (subtype === 'TrueType') table = baseEncoding('WinAnsiEncoding').slice();
  else if (symbolic && !diffs) table = baseEncoding('WinAnsiEncoding').slice();
  else table = baseEncoding('StandardEncoding').slice();
  const diffNames = new Set<number>();
  if (diffs) {
    let c = 0;
    for (let i = 0; i < diffs.size(); i++) {
      const o = lookup(ctx, diffs.get(i));
      if (o instanceof PDFNumber) c = o.asNumber();
      else if (o instanceof PDFName) {
        table[c] = o.decodeText();
        diffNames.add(c);
        c++;
      }
    }
  }

  const tu = readToUnicode(ctx, dict);
  const uniCache = new Map<number, string>();
  const unicode = (code: number): string => {
    const c = uniCache.get(code);
    if (c !== undefined) return c;
    let s = tu?.bf.get(code);
    if (s === undefined) {
      const g = table[code];
      s = g ? glyphNameToUnicode(g) : undefined;
      if (s === undefined) s = code >= 32 && code < 256 && !tu ? String.fromCharCode(code) : '�';
    }
    uniCache.set(code, s);
    return s;
  };

  // ---- widths
  const first = numOf(dictGet(ctx, dict, 'FirstChar'), 0);
  const widths = numArray(ctx, dict.get(N('Widths')));
  const missing = numOf(dictGet(ctx, desc, 'MissingWidth'), 0);
  const fmScale =
    subtype === 'Type3' ? (numArray(ctx, dict.get(N('FontMatrix')))?.[0] ?? 0.001) * 1000 : 1;
  const width = (code: number): number => {
    if (widths && code >= first && code - first < widths.length)
      return widths[code - first]! * fmScale;
    if (stdFont) {
      const g = table[code];
      const w = g ? stdFont.getWidthOfGlyph(g) : undefined;
      if (typeof w === 'number') return w;
    }
    return widths ? missing * fmScale : missing || (std ? 0 : 500);
  };

  const hasGlyph = (code: number): boolean => {
    if (!embedded) return table[code] !== undefined || (!!tu && tu.bf.has(code));
    if (subtype === 'Type3')
      return (
        !!widths && code >= first && code - first < widths.length && (widths[code - first] ?? 0) > 0
      );
    if (!subset) return table[code] !== undefined || (!!tu && tu.bf.has(code));
    return (
      !!widths && code >= first && code - first < widths.length && (widths[code - first] ?? 0) > 0
    );
  };

  let rev: Map<string, number> | undefined;
  const encodeChar = (ch: string): GlyphCode | undefined => {
    if (!rev) {
      rev = new Map();
      // Prefer codes that are used (have widths) and, among those, lower codes.
      for (let c = 0; c < 256; c++) {
        const u = unicode(c);
        if (u === '�' || u === '') continue;
        const prev = rev.get(u);
        if (prev === undefined || (!hasGlyph(prev) && hasGlyph(c))) rev.set(u, c);
      }
    }
    const c = rev.get(ch);
    return c === undefined ? undefined : { code: c, len: 1 };
  };

  const ascentRaw = numOf(dictGet(ctx, desc, 'Ascent'), NaN);
  const descentRaw = numOf(dictGet(ctx, desc, 'Descent'), NaN);
  const ascent =
    Number.isFinite(ascentRaw) && ascentRaw > 0
      ? ascentRaw
      : typeof stdFont?.Ascender === 'number'
        ? stdFont.Ascender
        : 800;
  const descent =
    Number.isFinite(descentRaw) && descentRaw < 0
      ? descentRaw
      : typeof stdFont?.Descender === 'number'
        ? stdFont.Descender
        : -200;

  return {
    dict,
    ref,
    subtype,
    baseFont,
    isType0: false,
    embedded,
    subset,
    ...style,
    italic: style.italic || (stdFont ? stdFont.ItalicAngle !== 0 : false),
    ascent,
    descent,
    vertical: false,
    lossyUnicode: !tu && symbolic && !baseName && diffNames.size === 0,
    codes: (b) => Array.from(b, (c) => ({ code: c, len: 1 })),
    width,
    unicode,
    hasGlyph,
    encodeChar,
    isSpace: (g) => g.len === 1 && g.code === 32,
  };
}

function buildType0(
  ctx: PDFContext,
  dict: PDFDict,
  ref: PDFRef | undefined,
  baseFont: string,
): FontInfo {
  const descArr = dictGet(ctx, dict, 'DescendantFonts');
  const cidFont =
    descArr instanceof PDFArray ? asDict(lookup(ctx, descArr.get(0))) : asDict(descArr);
  const desc = asDict(dictGet(ctx, cidFont, 'FontDescriptor'));
  const flags = numOf(dictGet(ctx, desc, 'Flags'), 0);
  const embedded = hasFontFile(ctx, desc);
  const subset = /^[A-Z]{6}\+/.test(baseFont);
  const style = guessStyle(baseFont, flags);

  const encObj = dictGet(ctx, dict, 'Encoding');
  const encName = nameOf(encObj);
  let cmap: CMap | undefined;
  if (encObj instanceof PDFStream) {
    const b = streamBytes(encObj);
    if (b.length) cmap = parseCMap(b);
  }
  const vertical = (encName?.endsWith('-V') ?? false) || cmap?.wmode === 1;
  const spaces = cmap?.codespaces ?? [];
  const tu = readToUnicode(ctx, dict);

  const toCid = (code: number): number => {
    if (cmap && cmap.cidRanges.length) {
      for (const [lo, hi, cid] of cmap.cidRanges)
        if (code >= lo && code <= hi) return cid + (code - lo);
    }
    return code;
  };

  const dw = numOf(dictGet(ctx, cidFont, 'DW'), 1000);
  const wmap = new Map<number, number>();
  const wArr = dictGet(ctx, cidFont, 'W');
  if (wArr instanceof PDFArray) {
    let i = 0;
    while (i < wArr.size()) {
      const a = lookup(ctx, wArr.get(i));
      const b = lookup(ctx, wArr.get(i + 1));
      if (!(a instanceof PDFNumber)) {
        i++;
        continue;
      }
      if (b instanceof PDFArray) {
        const c0 = a.asNumber();
        for (let k = 0; k < b.size(); k++) wmap.set(c0 + k, numOf(lookup(ctx, b.get(k)), dw));
        i += 2;
      } else if (b instanceof PDFNumber) {
        const w = lookup(ctx, wArr.get(i + 2));
        const wv = numOf(w, dw);
        const lo = a.asNumber();
        const hi = Math.min(b.asNumber(), lo + 70000);
        for (let c = lo; c <= hi; c++) wmap.set(c, wv);
        i += 3;
      } else i++;
    }
  }

  const unicode = (code: number): string => {
    const s = tu?.bf.get(code);
    if (s !== undefined) return s;
    return '�';
  };
  const hasGlyph = (code: number): boolean => {
    const cid = toCid(code);
    if (subset) return wmap.has(cid);
    return embedded ? true : wmap.has(cid) || !!tu?.bf.has(code);
  };
  let rev: Map<string, number> | undefined;
  const encodeChar = (ch: string): GlyphCode | undefined => {
    if (!rev) {
      rev = new Map();
      if (tu) {
        for (const [code, s] of tu.bf) {
          if (s.length === 0) continue;
          const prev = rev.get(s);
          if (prev === undefined || (!hasGlyph(prev) && hasGlyph(code))) rev.set(s, code);
        }
      }
    }
    const code = rev.get(ch);
    if (code === undefined) return undefined;
    // code length: from codespaces, else 2 bytes
    let len = 2;
    if (spaces.length) {
      const s = spaces.find((sp) => code >= sp.lo && code <= sp.hi) ?? spaces[0]!;
      len = s.len;
    }
    return { code, len };
  };

  const ascentRaw = numOf(dictGet(ctx, desc, 'Ascent'), NaN);
  const descentRaw = numOf(dictGet(ctx, desc, 'Descent'), NaN);
  return {
    dict,
    ref,
    subtype: 'Type0',
    baseFont,
    isType0: true,
    embedded,
    subset,
    ...style,
    ascent: Number.isFinite(ascentRaw) && ascentRaw > 0 ? ascentRaw : 800,
    descent: Number.isFinite(descentRaw) && descentRaw < 0 ? descentRaw : -200,
    vertical,
    lossyUnicode: !tu,
    codes: (b) => splitCodes(b, spaces, 2),
    width: (code) => wmap.get(toCid(code)) ?? dw,
    unicode,
    hasGlyph,
    encodeChar,
    isSpace: (g) => g.len === 1 && g.code === 32,
  };
}

export { unicodeToGlyphName };
