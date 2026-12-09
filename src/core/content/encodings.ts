/**
 * Compact character-encoding tables: base encodings (Standard, WinAnsi, MacRoman) and a small
 * Adobe Glyph List subset (glyph name <-> Unicode).
 */

const ASCII_NAMES =
  'space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde'.split(
    ' ',
  );

const LATIN1_NAMES =
  'space exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot hyphen registered macron degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis'.split(
    ' ',
  );

/** cp1252 0x80..0x9F: [unicode, glyph name] */
const CP1252: Array<[number, string] | null> = [
  [0x20ac, 'Euro'],
  null,
  [0x201a, 'quotesinglbase'],
  [0x192, 'florin'],
  [0x201e, 'quotedblbase'],
  [0x2026, 'ellipsis'],
  [0x2020, 'dagger'],
  [0x2021, 'daggerdbl'],
  [0x2c6, 'circumflex'],
  [0x2030, 'perthousand'],
  [0x160, 'Scaron'],
  [0x2039, 'guilsinglleft'],
  [0x152, 'OE'],
  null,
  [0x17d, 'Zcaron'],
  null,
  null,
  [0x2018, 'quoteleft'],
  [0x2019, 'quoteright'],
  [0x201c, 'quotedblleft'],
  [0x201d, 'quotedblright'],
  [0x2022, 'bullet'],
  [0x2013, 'endash'],
  [0x2014, 'emdash'],
  [0x2dc, 'tilde'],
  [0x2122, 'trademark'],
  [0x161, 'scaron'],
  [0x203a, 'guilsinglright'],
  [0x153, 'oe'],
  null,
  [0x17e, 'zcaron'],
  [0x178, 'Ydieresis'],
];

const EXTRA: Array<[string, number]> = [
  ['fi', 0xfb01],
  ['fl', 0xfb02],
  ['Lslash', 0x141],
  ['lslash', 0x142],
  ['dotlessi', 0x131],
  ['ring', 0x2da],
  ['caron', 0x2c7],
  ['breve', 0x2d8],
  ['dotaccent', 0x2d9],
  ['hungarumlaut', 0x2dd],
  ['ogonek', 0x2db],
  ['fraction', 0x2044],
  ['minus', 0x2212],
  ['nbspace', 0xa0],
  ['sfthyphen', 0xad],
  ['middot', 0xb7],
  ['mu1', 0xb5],
  ['Delta', 0x394],
  ['Omega', 0x3a9],
  ['pi', 0x3c0],
  ['alpha', 0x3b1],
  ['beta', 0x3b2],
  ['gamma', 0x3b3],
  ['lozenge', 0x25ca],
  ['notequal', 0x2260],
  ['infinity', 0x221e],
  ['lessequal', 0x2264],
  ['greaterequal', 0x2265],
  ['partialdiff', 0x2202],
  ['summation', 0x2211],
  ['product', 0x220f],
  ['integral', 0x222b],
  ['radical', 0x221a],
  ['approxequal', 0x2248],
  ['apple', 0xf8ff],
  ['Euro', 0x20ac],
  ['afii61289', 0x2113],
  ['arrowright', 0x2192],
  ['arrowleft', 0x2190],
  ['arrowup', 0x2191],
  ['arrowdown', 0x2193],
  ['checkmark', 0x2713],
  ['bullet', 0x2022],
  ['multiply', 0xd7],
  ['divide', 0xf7],
  ['uni00A0', 0xa0],
  ['Scedilla', 0x15e],
  ['scedilla', 0x15f],
  ['Gbreve', 0x11e],
  ['gbreve', 0x11f],
  ['Idotaccent', 0x130],
  ['Abreve', 0x102],
  ['abreve', 0x103],
  ['Aogonek', 0x104],
  ['aogonek', 0x105],
  ['Cacute', 0x106],
  ['cacute', 0x107],
  ['Ccaron', 0x10c],
  ['ccaron', 0x10d],
  ['Dcaron', 0x10e],
  ['dcaron', 0x10f],
  ['Eogonek', 0x118],
  ['eogonek', 0x119],
  ['Ecaron', 0x11a],
  ['ecaron', 0x11b],
  ['Nacute', 0x143],
  ['nacute', 0x144],
  ['Ncaron', 0x147],
  ['ncaron', 0x148],
  ['Rcaron', 0x158],
  ['rcaron', 0x159],
  ['Sacute', 0x15a],
  ['sacute', 0x15b],
  ['Tcaron', 0x164],
  ['tcaron', 0x165],
  ['Uring', 0x16e],
  ['uring', 0x16f],
  ['Zacute', 0x179],
  ['zacute', 0x17a],
  ['Zdotaccent', 0x17b],
  ['zdotaccent', 0x17c],
  ['quotesingle', 0x27],
  ['grave', 0x60],
];

const NAME_TO_UNI = new Map<string, number>();
const UNI_TO_NAME = new Map<number, string>();

function reg(nm: string, cp: number, preferName = true): void {
  if (!NAME_TO_UNI.has(nm)) NAME_TO_UNI.set(nm, cp);
  if (preferName && !UNI_TO_NAME.has(cp)) UNI_TO_NAME.set(cp, nm);
}
ASCII_NAMES.forEach((n, i) => reg(n, 0x20 + i));
LATIN1_NAMES.forEach((n, i) => reg(n, 0xa0 + i));
CP1252.forEach((e) => e && reg(e[1], e[0]));
for (const [n, cp] of EXTRA) reg(n, cp, false);
// Unicode -> name for the extras that have no better entry
for (const [n, cp] of EXTRA) if (!UNI_TO_NAME.has(cp)) UNI_TO_NAME.set(cp, n);

/** Glyph name -> Unicode string (handles `uniXXXX`, `uXXXX[XX]`, `name.suffix`, `a_b` ligatures). */
export function glyphNameToUnicode(glyph: string): string | undefined {
  const direct = NAME_TO_UNI.get(glyph);
  if (direct !== undefined) return String.fromCodePoint(direct);
  const dot = glyph.indexOf('.');
  if (dot > 0) return glyphNameToUnicode(glyph.slice(0, dot));
  if (glyph.includes('_')) {
    const parts = glyph.split('_').map(glyphNameToUnicode);
    return parts.every((p) => p !== undefined) ? parts.join('') : undefined;
  }
  let m = /^uni((?:[0-9A-Fa-f]{4})+)$/.exec(glyph);
  if (m) {
    const hex = m[1]!;
    let s = '';
    for (let i = 0; i < hex.length; i += 4)
      s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    return s;
  }
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(glyph);
  if (m) {
    const cp = parseInt(m[1]!, 16);
    if (cp <= 0x10ffff) return String.fromCodePoint(cp);
  }
  return undefined;
}

/** Unicode code point -> glyph name (for looking up standard-font metrics). */
export function unicodeToGlyphName(cp: number): string | undefined {
  return UNI_TO_NAME.get(cp);
}

export type EncodingTable = Array<string | undefined>; // 256 glyph names

function ascii(table: EncodingTable): void {
  ASCII_NAMES.forEach((n, i) => (table[0x20 + i] = n));
}

function winAnsi(): EncodingTable {
  const t: EncodingTable = new Array(256).fill(undefined);
  ascii(t);
  t[0x7f] = 'bullet';
  CP1252.forEach((e, i) => (t[0x80 + i] = e ? e[1] : 'bullet'));
  LATIN1_NAMES.forEach((n, i) => (t[0xa0 + i] = n));
  return t;
}

const MAC_UPPER =
  'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

function macRoman(): EncodingTable {
  const t: EncodingTable = new Array(256).fill(undefined);
  ascii(t);
  [...MAC_UPPER].forEach((ch, i) => {
    t[0x80 + i] =
      UNI_TO_NAME.get(ch.codePointAt(0)!) ??
      `uni${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
  });
  t[0xca] = 'space';
  return t;
}

const STD_UPPER: Record<number, string> = {
  0xa1: 'exclamdown',
  0xa2: 'cent',
  0xa3: 'sterling',
  0xa4: 'fraction',
  0xa5: 'yen',
  0xa6: 'florin',
  0xa7: 'section',
  0xa8: 'currency',
  0xa9: 'quotesingle',
  0xaa: 'quotedblleft',
  0xab: 'guillemotleft',
  0xac: 'guilsinglleft',
  0xad: 'guilsinglright',
  0xae: 'fi',
  0xaf: 'fl',
  0xb1: 'endash',
  0xb2: 'dagger',
  0xb3: 'daggerdbl',
  0xb4: 'periodcentered',
  0xb6: 'paragraph',
  0xb7: 'bullet',
  0xb8: 'quotesinglbase',
  0xb9: 'quotedblbase',
  0xba: 'quotedblright',
  0xbb: 'guillemotright',
  0xbc: 'ellipsis',
  0xbd: 'perthousand',
  0xbf: 'questiondown',
  0xc1: 'grave',
  0xc2: 'acute',
  0xc3: 'circumflex',
  0xc4: 'tilde',
  0xc5: 'macron',
  0xc6: 'breve',
  0xc7: 'dotaccent',
  0xc8: 'dieresis',
  0xca: 'ring',
  0xcb: 'cedilla',
  0xcd: 'hungarumlaut',
  0xce: 'ogonek',
  0xcf: 'caron',
  0xd0: 'emdash',
  0xe1: 'AE',
  0xe3: 'ordfeminine',
  0xe8: 'Lslash',
  0xe9: 'Oslash',
  0xea: 'OE',
  0xeb: 'ordmasculine',
  0xf1: 'ae',
  0xf5: 'dotlessi',
  0xf8: 'lslash',
  0xf9: 'oslash',
  0xfa: 'oe',
  0xfb: 'germandbls',
};

function standard(): EncodingTable {
  const t: EncodingTable = new Array(256).fill(undefined);
  ascii(t);
  t[0x27] = 'quoteright';
  t[0x60] = 'quoteleft';
  for (const [k, v] of Object.entries(STD_UPPER)) t[Number(k)] = v;
  return t;
}

const cache = new Map<string, EncodingTable>();

/** Base encoding table by PDF name (`WinAnsiEncoding`, `MacRomanEncoding`, `StandardEncoding`, `PDFDocEncoding`). */
export function baseEncoding(nm: string): EncodingTable {
  let t = cache.get(nm);
  if (!t) {
    t = nm === 'MacRomanEncoding' ? macRoman() : nm === 'StandardEncoding' ? standard() : winAnsi();
    cache.set(nm, t);
  }
  return t;
}

/** Decode PDF text-string bytes (UTF-16BE with BOM, else Latin-1-ish PDFDocEncoding). */
export function decodeTextString(b: Uint8Array): string {
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    let s = '';
    for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i]! * 256 + b[i + 1]!);
    return s;
  }
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return s;
}
