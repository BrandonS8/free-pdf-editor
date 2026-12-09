import { StandardFonts } from '@cantoo/pdf-lib';
import type { PDFDocument, PDFFont } from '@cantoo/pdf-lib';

/** Returns TTF/OTF bytes for a family/style, or null when unavailable. */
export type FontResolver = (family: string, bold: boolean, italic: boolean) => Promise<Uint8Array | null>;

type Kind = 'sans' | 'serif' | 'mono';

const EXACT: Record<string, Kind> = {
  helvetica: 'sans',
  arial: 'sans',
  'helvetica neue': 'sans',
  sans: 'sans',
  'sans-serif': 'sans',
  times: 'serif',
  'times new roman': 'serif',
  'times-roman': 'serif',
  serif: 'serif',
  courier: 'mono',
  'courier new': 'mono',
  monospace: 'mono',
  mono: 'mono',
};

const DINGBATS = /^(zapfdingbats|zapf dingbats|dingbats)$/i;

/** True when `family` is one of the PDF standard-14 families (or a common alias). */
export function isStandardFamily(family: string): boolean {
  return EXACT[family.trim().toLowerCase()] !== undefined || DINGBATS.test(family.trim());
}

function guessKind(family: string): Kind {
  const f = family.trim().toLowerCase();
  const exact = EXACT[f];
  if (exact) return exact;
  if (/courier|mono|consolas|menlo|code/.test(f)) return 'mono';
  if (/sans|arial|helvet|verdana|calibri|segoe|roboto|inter|open/.test(f)) return 'sans';
  if (/times|serif|georgia|garamond|palatino|cambria|book/.test(f)) return 'serif';
  return 'sans';
}

/** Map family + style to a standard-14 font. */
export function standardFontFor(family: string, bold: boolean, italic: boolean): StandardFonts {
  if (DINGBATS.test(family.trim())) return StandardFonts.ZapfDingbats;
  const k = guessKind(family);
  if (k === 'mono') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (k === 'serif') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

const keyOf = (family: string, bold: boolean, italic: boolean): string =>
  `${family.trim().toLowerCase()}|${bold ? 1 : 0}|${italic ? 1 : 0}`;

export interface FontKey {
  family: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Per-export font cache. Call `prepare` (async) for every style you will use, then use the
 * synchronous `get`/`sanitize` while drawing.
 */
export class FontManager {
  private cache = new Map<string, PDFFont>();
  private charsets = new WeakMap<PDFFont, Set<number>>();
  private fontkitRegistered = false;

  constructor(
    private pdfDoc: PDFDocument,
    private resolver: FontResolver | undefined,
    private warnings: string[],
  ) {}

  async prepare(keys: FontKey[]): Promise<void> {
    for (const k of keys) await this.load(k.family, k.bold, k.italic);
  }

  private async load(family: string, bold: boolean, italic: boolean): Promise<PDFFont> {
    const key = keyOf(family, bold, italic);
    const hit = this.cache.get(key);
    if (hit) return hit;
    let font: PDFFont | null = null;
    if (this.resolver && !isStandardFamily(family)) {
      try {
        const bytes = await this.resolver(family, bold, italic);
        if (bytes) {
          if (!this.fontkitRegistered) {
            const mod = await import('@cantoo/fontkit');
            this.pdfDoc.registerFontkit((mod as unknown as { default?: never }).default ?? (mod as never));
            this.fontkitRegistered = true;
          }
          font = await this.pdfDoc.embedFont(bytes, { subset: true });
        }
      } catch (e) {
        this.warnings.push(`Could not embed font "${family}": ${(e as Error).message}`);
      }
      if (!font) this.warnings.push(`Font "${family}" is unavailable; using a standard font instead.`);
    }
    if (!font) font = await this.pdfDoc.embedFont(standardFontFor(family, bold, italic));
    this.cache.set(key, font);
    return font;
  }

  /** True when the style has been `prepare`d. */
  has(family: string, bold: boolean, italic: boolean): boolean {
    return this.cache.has(keyOf(family, bold, italic));
  }

  /** Characters (code points) the prepared font can encode. */
  charset(font: PDFFont): Set<number> {
    let set = this.charsets.get(font);
    if (!set) {
      set = new Set(font.getCharacterSet());
      this.charsets.set(font, set);
    }
    return set;
  }

  /** Synchronous lookup; the style must have been `prepare`d. */
  get(family: string, bold: boolean, italic: boolean): PDFFont {
    const f = this.cache.get(keyOf(family, bold, italic));
    if (!f) throw new Error(`Font ${family} was not prepared`);
    return f;
  }

  /** Replace characters the font cannot encode with '?'; records a warning once per export. */
  sanitize(font: PDFFont, text: string): string {
    const set = this.charset(font);
    let out = '';
    for (const ch of text) {
      const ok = set.has(ch.codePointAt(0) ?? 0);
      if (ok) out += ch;
      else {
        out += '?';
        const msg = 'Some characters are not supported by the selected font and were replaced with "?".';
        if (!this.warnings.includes(msg)) this.warnings.push(msg);
      }
    }
    return out;
  }
}
