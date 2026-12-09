import { rgb } from '@cantoo/pdf-lib';
import type { RGB } from '@cantoo/pdf-lib';

export interface ParsedColor {
  r: number; // 0..1
  g: number;
  b: number;
  a: number; // 0..1
}

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  orange: '#ffa500',
  gray: '#808080',
  grey: '#808080',
};

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/**
 * Parse '#rgb', '#rgba', '#rrggbb', '#rrggbbaa', 'rgb(...)', 'rgba(...)', 'transparent' and a
 * few names. Returns null when the string is empty, 'none' or unparseable.
 */
export function parseColor(input: string | null | undefined): ParsedColor | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (s === '' || s === 'none') return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  s = NAMED[s] ?? s;
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16) / 255;
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
  }
  const m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (m && m[1] !== undefined) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const ch = (p: string): number => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255);
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return {
      r: clamp01(ch(parts[0] ?? '0')),
      g: clamp01(ch(parts[1] ?? '0')),
      b: clamp01(ch(parts[2] ?? '0')),
      a: clamp01(alpha),
    };
  }
  return null;
}

/** pdf-lib colour (black if unparseable) plus alpha. */
export function toPdfColor(input: string | null | undefined): { color: RGB; alpha: number } {
  const c = parseColor(input) ?? { r: 0, g: 0, b: 0, a: 1 };
  return { color: rgb(c.r, c.g, c.b), alpha: c.a };
}

/** Relative luminance 0..1, used to pick a readable text colour. */
export function luminance(c: ParsedColor): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}
