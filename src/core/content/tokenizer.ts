/**
 * PDF content-stream lexer / parser / serializer. Pure TS, binary-safe, never throws on garbage:
 * unparsable bytes are skipped. Operators come out as `Op`s carrying their operands and the byte
 * range they occupy in the source, so callers can splice edits back in.
 */

export type Operand =
  | { t: 'num'; v: number; raw?: string }
  | { t: 'str'; v: Uint8Array; hex: boolean }
  | { t: 'name'; v: string }
  | { t: 'arr'; v: Operand[] }
  | { t: 'dict'; v: Array<[string, Operand]> }
  | { t: 'bool'; v: boolean }
  | { t: 'null' };

export interface InlineImage {
  /** Dictionary entries exactly as written (abbreviated keys are NOT expanded). */
  dict: Array<[string, Operand]>;
  data: Uint8Array;
}

export interface Op {
  op: string;
  operands: Operand[];
  /** Byte offset of the first operand (or the operator when there are none). */
  start: number;
  /** One past the last byte of the operator (for BI: past the EI). */
  end: number;
  inline?: InlineImage;
}

export const num = (v: number): Operand => ({ t: 'num', v });
export const name = (v: string): Operand => ({ t: 'name', v });
export const str = (v: Uint8Array, hex = false): Operand => ({ t: 'str', v, hex });
export const arr = (v: Operand[]): Operand => ({ t: 'arr', v });
export const mkOp = (op: string, ...operands: Operand[]): Op => ({
  op,
  operands,
  start: -1,
  end: -1,
});

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256);
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;
const isWs = (c: number): boolean => WS[c] === 1;
const isRegular = (c: number): boolean => WS[c] === 0 && DELIM[c] === 0;

function hexVal(c: number): number {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 65 && c <= 70) return c - 55;
  if (c >= 97 && c <= 102) return c - 87;
  return -1;
}

const MAX_DEPTH = 64;

class Lexer {
  pos = 0;
  constructor(
    readonly b: Uint8Array,
    readonly limit: number = b.length,
  ) {}

  skipWs(): void {
    const b = this.b;
    while (this.pos < this.limit) {
      const c = b[this.pos]!;
      if (isWs(c)) this.pos++;
      else if (c === 0x25) {
        while (this.pos < this.limit && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }

  literalString(): Operand {
    const b = this.b;
    this.pos++; // (
    const out: number[] = [];
    let depth = 1;
    while (this.pos < this.limit) {
      let c = b[this.pos++]!;
      if (c === 0x5c) {
        if (this.pos >= this.limit) break;
        c = b[this.pos++]!;
        switch (c) {
          case 110:
            out.push(10);
            break;
          case 114:
            out.push(13);
            break;
          case 116:
            out.push(9);
            break;
          case 98:
            out.push(8);
            break;
          case 102:
            out.push(12);
            break;
          case 13:
            if (b[this.pos] === 10) this.pos++;
            break;
          case 10:
            break;
          default:
            if (c >= 48 && c <= 55) {
              let v = c - 48;
              for (let i = 0; i < 2 && this.pos < this.limit; i++) {
                const d = b[this.pos]!;
                if (d >= 48 && d <= 55) {
                  v = v * 8 + (d - 48);
                  this.pos++;
                } else break;
              }
              out.push(v & 0xff);
            } else out.push(c);
        }
      } else if (c === 0x28) {
        depth++;
        out.push(c);
      } else if (c === 0x29) {
        if (--depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return { t: 'str', v: Uint8Array.from(out), hex: false };
  }

  hexString(): Operand {
    const b = this.b;
    this.pos++; // <
    const out: number[] = [];
    let hi = -1;
    while (this.pos < this.limit) {
      const c = b[this.pos++]!;
      if (c === 0x3e) break;
      const h = hexVal(c);
      if (h < 0) continue;
      if (hi < 0) hi = h;
      else {
        out.push(hi * 16 + h);
        hi = -1;
      }
    }
    if (hi >= 0) out.push(hi * 16);
    return { t: 'str', v: Uint8Array.from(out), hex: true };
  }

  nameToken(): Operand {
    const b = this.b;
    this.pos++; // /
    let s = '';
    while (this.pos < this.limit && isRegular(b[this.pos]!)) {
      const c = b[this.pos]!;
      if (
        c === 0x23 &&
        this.pos + 2 < this.limit &&
        hexVal(b[this.pos + 1]!) >= 0 &&
        hexVal(b[this.pos + 2]!) >= 0
      ) {
        s += String.fromCharCode(hexVal(b[this.pos + 1]!) * 16 + hexVal(b[this.pos + 2]!));
        this.pos += 3;
      } else {
        s += String.fromCharCode(c);
        this.pos++;
      }
    }
    return { t: 'name', v: s };
  }

  /** Read a run of regular characters. */
  word(): string {
    const b = this.b;
    const s = this.pos;
    while (this.pos < this.limit && isRegular(b[this.pos]!)) this.pos++;
    let out = '';
    for (let i = s; i < this.pos; i++) out += String.fromCharCode(b[i]!);
    return out;
  }
}

const NUM_RE = /^[+-]*(\d+\.?\d*|\.\d+)$/;

function parseNumber(w: string): number | null {
  if (!/^[+\-.\d]+$/.test(w)) return null;
  // Tolerate "--5" (treated as -5) and "1.2.3"/"5-3" (truncate at the second dot / sign).
  let t = w.replace(/^([+-])[+-]+/, '$1');
  const m = /^[+-]?\d*\.?\d*/.exec(t);
  t = m ? m[0] : t;
  if (!NUM_RE.test(t)) return null;
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
}

type Item =
  | { kind: 'operand'; v: Operand }
  | { kind: 'keyword'; w: string }
  | { kind: 'close'; c: string }
  | { kind: 'eof' };

function nextItem(lx: Lexer, depth: number): Item {
  const b = lx.b;
  for (;;) {
    lx.skipWs();
    if (lx.pos >= lx.limit) return { kind: 'eof' };
    const c = b[lx.pos]!;
    switch (c) {
      case 0x28:
        return { kind: 'operand', v: lx.literalString() };
      case 0x3c:
        if (b[lx.pos + 1] === 0x3c) {
          lx.pos += 2;
          return { kind: 'operand', v: parseDict(lx, depth + 1) };
        }
        return { kind: 'operand', v: lx.hexString() };
      case 0x3e:
        lx.pos += b[lx.pos + 1] === 0x3e ? 2 : 1;
        return { kind: 'close', c: '>>' };
      case 0x5b:
        lx.pos++;
        return { kind: 'operand', v: parseArray(lx, depth + 1) };
      case 0x5d:
        lx.pos++;
        return { kind: 'close', c: ']' };
      case 0x29:
      case 0x7b:
      case 0x7d:
        lx.pos++;
        continue; // stray delimiter: skip
      case 0x2f:
        return { kind: 'operand', v: lx.nameToken() };
      default: {
        const w = lx.word();
        if (w === '') {
          lx.pos++;
          continue;
        }
        const n = parseNumber(w);
        if (n !== null) return { kind: 'operand', v: { t: 'num', v: n, raw: w } };
        if (w === 'true') return { kind: 'operand', v: { t: 'bool', v: true } };
        if (w === 'false') return { kind: 'operand', v: { t: 'bool', v: false } };
        if (w === 'null') return { kind: 'operand', v: { t: 'null' } };
        return { kind: 'keyword', w };
      }
    }
  }
}

function parseArray(lx: Lexer, depth: number): Operand {
  const items: Operand[] = [];
  if (depth > MAX_DEPTH) return { t: 'arr', v: items };
  for (;;) {
    const it = nextItem(lx, depth);
    if (it.kind === 'eof') break;
    if (it.kind === 'close') {
      if (it.c === ']') break;
      continue;
    }
    if (it.kind === 'operand') items.push(it.v);
    // keywords inside arrays are garbage; skip
  }
  return { t: 'arr', v: items };
}

function parseDict(lx: Lexer, depth: number): Operand {
  const entries: Array<[string, Operand]> = [];
  if (depth > MAX_DEPTH) return { t: 'dict', v: entries };
  let key: string | null = null;
  for (;;) {
    const it = nextItem(lx, depth);
    if (it.kind === 'eof') break;
    if (it.kind === 'close') {
      if (it.c === '>>') break;
      continue;
    }
    if (it.kind === 'keyword') continue;
    if (key === null) {
      if (it.v.t === 'name') key = it.v.v;
    } else {
      entries.push([key, it.v]);
      key = null;
    }
  }
  return { t: 'dict', v: entries };
}

const inlineKey = (dict: Array<[string, Operand]>, ...keys: string[]): Operand | undefined => {
  for (const [k, v] of dict) if (keys.includes(k)) return v;
  return undefined;
};

/** Length in bytes of unfiltered inline image data, or -1 when it cannot be determined. */
function inlineDataLength(dict: Array<[string, Operand]>): number {
  if (inlineKey(dict, 'F', 'Filter')) return -1;
  const w = inlineKey(dict, 'W', 'Width');
  const h = inlineKey(dict, 'H', 'Height');
  if (w?.t !== 'num' || h?.t !== 'num') return -1;
  const mask = inlineKey(dict, 'IM', 'ImageMask');
  let bpc: number;
  let comps = 1;
  if (mask?.t === 'bool' && mask.v) bpc = 1;
  else {
    const b = inlineKey(dict, 'BPC', 'BitsPerComponent');
    if (b?.t !== 'num') return -1;
    bpc = b.v;
    const cs = inlineKey(dict, 'CS', 'ColorSpace');
    if (cs?.t === 'name') {
      const n = cs.v;
      if (n === 'G' || n === 'DeviceGray' || n === 'CalGray') comps = 1;
      else if (n === 'RGB' || n === 'DeviceRGB' || n === 'CalRGB') comps = 3;
      else if (n === 'CMYK' || n === 'DeviceCMYK') comps = 4;
      else return -1;
    } else if (cs?.t === 'arr') {
      const f = cs.v[0];
      if (f?.t === 'name' && (f.v === 'I' || f.v === 'Indexed')) comps = 1;
      else return -1;
    } else return -1;
  }
  return Math.ceil((w.v * bpc * comps) / 8) * h.v;
}

function looksLikeContent(b: Uint8Array, from: number, limit: number): boolean {
  const end = Math.min(limit, from + 24);
  for (let i = from; i < end; i++) {
    const c = b[i]!;
    if (c > 126 || (c < 32 && !isWs(c))) return false;
  }
  return true;
}

function isEI(b: Uint8Array, i: number, limit: number): boolean {
  return (
    b[i] === 0x45 &&
    b[i + 1] === 0x49 &&
    (i + 2 >= limit || isWs(b[i + 2]!) || DELIM[b[i + 2]!] === 1)
  );
}

/** Locate the end of inline image data starting at `dataStart`. Returns [dataEnd, afterEI]. */
function findInlineEnd(
  b: Uint8Array,
  dataStart: number,
  limit: number,
  dict: Array<[string, Operand]>,
): [number, number] {
  const known = inlineDataLength(dict);
  if (known >= 0 && dataStart + known <= limit) {
    let p = dataStart + known;
    while (p < limit && isWs(b[p]!)) p++;
    if (isEI(b, p, limit)) return [dataStart + known, p + 2];
  }
  for (let i = dataStart; i + 1 < limit; i++) {
    if (
      (i === dataStart || isWs(b[i - 1]!)) &&
      isEI(b, i, limit) &&
      looksLikeContent(b, i + 2, limit)
    ) {
      let end = i;
      if (end > dataStart && isWs(b[end - 1]!)) end--;
      return [end, i + 2];
    }
  }
  return [limit, limit];
}

export function tokenize(bytes: Uint8Array): Op[] {
  const ops: Op[] = [];
  const lx = new Lexer(bytes);
  let operands: Operand[] = [];
  let startPos = -1;
  for (;;) {
    lx.skipWs();
    const before = lx.pos;
    const it = nextItem(lx, 0);
    if (it.kind === 'eof') break;
    if (startPos < 0) startPos = before;
    if (it.kind === 'operand') {
      operands.push(it.v);
      if (operands.length > 4096) operands = operands.slice(-64);
      continue;
    }
    if (it.kind === 'close') continue;
    const w = it.w;
    if (w === 'BI') {
      const dict: Array<[string, Operand]> = [];
      let key: string | null = null;
      for (;;) {
        const x = nextItem(lx, 0);
        if (x.kind === 'eof') break;
        if (x.kind === 'keyword') {
          if (x.w === 'ID') break;
          continue;
        }
        if (x.kind === 'close') continue;
        if (key === null) {
          if (x.v.t === 'name') key = x.v.v;
        } else {
          dict.push([key, x.v]);
          key = null;
        }
      }
      // exactly one whitespace byte (CRLF counts as one) follows ID
      if (lx.pos < lx.limit && isWs(bytes[lx.pos]!)) {
        if (bytes[lx.pos] === 13 && bytes[lx.pos + 1] === 10) lx.pos += 2;
        else lx.pos++;
      }
      const [dEnd, after] = findInlineEnd(bytes, lx.pos, lx.limit, dict);
      const data = bytes.slice(lx.pos, dEnd);
      lx.pos = after;
      ops.push({ op: 'BI', operands: [], start: startPos, end: after, inline: { dict, data } });
    } else {
      ops.push({ op: w, operands, start: startPos, end: lx.pos });
    }
    operands = [];
    startPos = -1;
  }
  return ops;
}

// --------------------------------------------------------------------------- serializer

function fmtNum(n: number): string {
  if (Number.isInteger(n)) return String(n);
  let s = n.toFixed(6);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

const enc = (s: string): Uint8Array => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

class Out {
  private chunks: Uint8Array[] = [];
  private len = 0;
  push(b: Uint8Array | string): void {
    const u = typeof b === 'string' ? enc(b) : b;
    this.chunks.push(u);
    this.len += u.length;
  }
  done(): Uint8Array {
    const r = new Uint8Array(this.len);
    let o = 0;
    for (const c of this.chunks) {
      r.set(c, o);
      o += c.length;
    }
    return r;
  }
}

function writeName(s: string): string {
  let o = '/';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 33 || c > 126 || DELIM[c] === 1 || c === 0x23)
      o += '#' + c.toString(16).padStart(2, '0');
    else o += s[i];
  }
  return o;
}

function writeOperand(o: Out, v: Operand): void {
  switch (v.t) {
    case 'num':
      o.push(v.raw !== undefined && Number(v.raw) === v.v ? v.raw : fmtNum(v.v));
      break;
    case 'name':
      o.push(writeName(v.v));
      break;
    case 'bool':
      o.push(v.v ? 'true' : 'false');
      break;
    case 'null':
      o.push('null');
      break;
    case 'str':
      if (v.hex) {
        let h = '<';
        for (const c of v.v) h += c.toString(16).padStart(2, '0');
        o.push(h + '>');
      } else {
        const parts: number[] = [0x28];
        for (const c of v.v) {
          if (c === 0x28 || c === 0x29 || c === 0x5c) parts.push(0x5c, c);
          else if (c === 13) parts.push(0x5c, 0x72);
          else if (c === 10) parts.push(0x5c, 0x6e);
          else parts.push(c);
        }
        parts.push(0x29);
        o.push(Uint8Array.from(parts));
      }
      break;
    case 'arr':
      o.push('[');
      v.v.forEach((x, i) => {
        if (i) o.push(' ');
        writeOperand(o, x);
      });
      o.push(']');
      break;
    case 'dict':
      o.push('<<');
      for (const [k, x] of v.v) {
        o.push(writeName(k) + ' ');
        writeOperand(o, x);
        o.push(' ');
      }
      o.push('>>');
      break;
  }
}

export function serialize(ops: readonly Op[]): Uint8Array {
  const o = new Out();
  for (const op of ops) {
    if (op.inline) {
      o.push('BI\n');
      for (const [k, v] of op.inline.dict) {
        o.push(writeName(k) + ' ');
        writeOperand(o, v);
        o.push('\n');
      }
      o.push('ID\n');
      o.push(op.inline.data);
      o.push('\nEI\n');
      continue;
    }
    for (const v of op.operands) {
      writeOperand(o, v);
      o.push(' ');
    }
    o.push(op.op + '\n');
  }
  return o.done();
}

/** Latin-1 string of a byte array (for tests and debugging). */
export function bytesToLatin1(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return s;
}

export function latin1ToBytes(s: string): Uint8Array {
  return enc(s);
}
