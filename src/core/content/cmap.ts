import { tokenize } from './tokenizer';
import type { Operand } from './tokenizer';

export interface CodespaceRange {
  lo: number;
  hi: number;
  len: number;
}

export interface CMap {
  codespaces: CodespaceRange[];
  /** ToUnicode: code -> unicode string. */
  bf: Map<number, string>;
  /** CID mappings: ranges [lo, hi, cidStart]. */
  cidRanges: Array<[number, number, number]>;
  wmode: number;
  useCMap?: string;
}

const code = (b: Uint8Array): number => {
  let v = 0;
  for (const c of b) v = v * 256 + c;
  return v;
};

function utf16(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i]! * 256 + b[i + 1]!);
  if (b.length === 1) s = String.fromCharCode(b[0]!);
  return s;
}

const bytesOf = (o: Operand | undefined): Uint8Array | undefined =>
  o?.t === 'str' ? o.v : undefined;

/** Parse a CMap / ToUnicode CMap stream. Tolerant: unknown constructs are ignored. */
export function parseCMap(bytes: Uint8Array): CMap {
  const cm: CMap = { codespaces: [], bf: new Map(), cidRanges: [], wmode: 0 };
  const ops = tokenize(bytes);
  for (const op of ops) {
    const o = op.operands;
    switch (op.op) {
      case 'endcodespacerange':
        for (let i = 0; i + 1 < o.length; i += 2) {
          const lo = bytesOf(o[i]);
          const hi = bytesOf(o[i + 1]);
          if (lo && hi) cm.codespaces.push({ lo: code(lo), hi: code(hi), len: lo.length });
        }
        break;
      case 'endbfchar':
        for (let i = 0; i + 1 < o.length; i += 2) {
          const s = bytesOf(o[i]);
          const d = bytesOf(o[i + 1]);
          if (s && d) cm.bf.set(code(s), utf16(d));
          else if (s && o[i + 1]?.t === 'name') cm.bf.set(code(s), '');
        }
        break;
      case 'endbfrange':
        for (let i = 0; i + 2 < o.length; i += 3) {
          const lo = bytesOf(o[i]);
          const hi = bytesOf(o[i + 1]);
          const dst = o[i + 2];
          if (!lo || !hi || !dst) continue;
          const a = code(lo);
          const z = Math.min(code(hi), a + 0xffff);
          if (dst.t === 'arr') {
            for (let k = 0; k <= z - a && k < dst.v.length; k++) {
              const d = bytesOf(dst.v[k]);
              if (d) cm.bf.set(a + k, utf16(d));
            }
          } else {
            const d = bytesOf(dst);
            if (!d) continue;
            const base = utf16(d);
            for (let k = 0; k <= z - a; k++) {
              if (base.length === 0) break;
              const last = base.charCodeAt(base.length - 1) + k;
              cm.bf.set(a + k, base.slice(0, -1) + String.fromCharCode(last & 0xffff));
            }
          }
        }
        break;
      case 'endcidrange':
        for (let i = 0; i + 2 < o.length; i += 3) {
          const lo = bytesOf(o[i]);
          const hi = bytesOf(o[i + 1]);
          const c = o[i + 2];
          if (lo && hi && c?.t === 'num') cm.cidRanges.push([code(lo), code(hi), c.v]);
        }
        break;
      case 'endcidchar':
        for (let i = 0; i + 1 < o.length; i += 2) {
          const s = bytesOf(o[i]);
          const c = o[i + 1];
          if (s && c?.t === 'num') cm.cidRanges.push([code(s), code(s), c.v]);
        }
        break;
      case 'def':
        if (
          o.length >= 2 &&
          o[o.length - 2]?.t === 'name' &&
          (o[o.length - 2] as { v: string }).v === 'WMode'
        ) {
          const w = o[o.length - 1];
          if (w?.t === 'num') cm.wmode = w.v;
        }
        break;
      case 'usecmap':
        if (o[0]?.t === 'name') cm.useCMap = o[0].v;
        break;
    }
  }
  return cm;
}

/** Split a string into character codes using codespace ranges (defaults to `defaultLen` bytes). */
export function splitCodes(
  b: Uint8Array,
  spaces: CodespaceRange[],
  defaultLen: number,
): Array<{ code: number; len: number }> {
  const out: Array<{ code: number; len: number }> = [];
  if (spaces.length === 0) {
    for (let i = 0; i < b.length; i += defaultLen) {
      let v = 0;
      const n = Math.min(defaultLen, b.length - i);
      for (let k = 0; k < n; k++) v = v * 256 + b[i + k]!;
      out.push({ code: v, len: n });
    }
    return out;
  }
  const lens = [...new Set(spaces.map((s) => s.len))].sort((x, y) => x - y);
  let i = 0;
  while (i < b.length) {
    let matched = false;
    for (const len of lens) {
      if (i + len > b.length) break;
      let v = 0;
      for (let k = 0; k < len; k++) v = v * 256 + b[i + k]!;
      if (spaces.some((s) => s.len === len && inRange(v, s, len))) {
        out.push({ code: v, len });
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const len = Math.min(lens[0] ?? 1, b.length - i);
      let v = 0;
      for (let k = 0; k < len; k++) v = v * 256 + b[i + k]!;
      out.push({ code: v, len });
      i += len;
    }
  }
  return out;
}

// per-byte range check (codespace ranges constrain each byte independently)
function inRange(v: number, s: CodespaceRange, len: number): boolean {
  for (let k = 0; k < len; k++) {
    const shift = 8 * (len - 1 - k);
    const byte = Math.floor(v / 2 ** shift) & 0xff;
    const lo = Math.floor(s.lo / 2 ** shift) & 0xff;
    const hi = Math.floor(s.hi / 2 ** shift) & 0xff;
    if (byte < lo || byte > hi) return false;
  }
  return true;
}
