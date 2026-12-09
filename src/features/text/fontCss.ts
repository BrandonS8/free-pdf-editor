import { getFamily, resolveStyle } from '../../core/fonts/registry';
import { SCRIPT_SCALE, SUB_RISE, SUPER_RISE } from '../../core/text/layout';
import type { TextRun } from '../../model/types';
import { cssFontFamily } from '../overlay/render/paint';

const FALLBACK = {
  sans: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", serif',
  mono: '"Courier New", Courier, "Liberation Mono", monospace',
  script: 'cursive',
  standard: 'sans-serif',
  user: 'sans-serif',
} as const;

const DINGBATS = /^(zapfdingbats|zapf dingbats|dingbats)$/i;

/** CSS font-family for a model family: standard families get metric-compatible stacks. */
export function familyCss(family: string): string {
  const f = family.trim();
  if (DINGBATS.test(f)) return '"Zapf Dingbats", "Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", sans-serif';
  const d = getFamily(f);
  if (!d || d.standard) return cssFontFamily(f);
  return `"${f.replace(/"/g, '')}", ${FALLBACK[d.category]}`;
}

/** Weight/style actually drawn for a run (families without bold/italic render upright). */
export function weightStyle(run: Pick<TextRun, 'fontFamily' | 'bold' | 'italic'>): { fontWeight: 400 | 700; fontStyle: 'normal' | 'italic' } {
  const r = resolveStyle(run.fontFamily, run.bold, run.italic);
  return { fontWeight: r.bold ? 700 : 400, fontStyle: r.italic ? 'italic' : 'normal' };
}

/** Inline CSS (as a plain object) for a run inside the contenteditable. */
export function runInlineStyle(run: TextRun): Record<string, string> {
  const scripted = run.script !== 'normal';
  const size = scripted ? run.fontSize * SCRIPT_SCALE : run.fontSize;
  const rise = run.script === 'super' ? run.fontSize * SUPER_RISE : run.script === 'sub' ? run.fontSize * SUB_RISE : 0;
  const ws = weightStyle(run);
  const deco = [run.underline ? 'underline' : '', run.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  const out: Record<string, string> = {
    'font-family': familyCss(run.fontFamily),
    'font-size': `${size}px`,
    'font-weight': String(ws.fontWeight),
    'font-style': ws.fontStyle,
    color: run.color,
    'text-decoration-line': deco || 'none',
    'letter-spacing': run.letterSpacing ? `${run.letterSpacing}px` : 'normal',
    'font-kerning': 'none',
  };
  if (rise) {
    out['position'] = 'relative';
    out['top'] = `${-rise}px`;
  }
  return out;
}
