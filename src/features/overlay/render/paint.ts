import { parseColor } from '../../../core/color';

export interface Paint {
  color: string;
  alpha: number;
}

/** CSS colour + alpha for a model colour string; null when it paints nothing. */
export function paintOf(input: string | null | undefined, fallback?: string): Paint | null {
  const c = parseColor(input ?? fallback ?? null) ?? (fallback ? parseColor(fallback) : null);
  if (!c || c.a <= 0) return null;
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return { color: `rgb(${r},${g},${b})`, alpha: c.a };
}

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

type Kind = 'sans' | 'serif' | 'mono';

/** Same family classification the exporter uses to pick a standard-14 font. */
function fontKind(family: string): Kind {
  const f = family.trim().toLowerCase();
  if (/^(courier|courier new|monospace|mono)$/.test(f) || /courier|mono|consolas|menlo|code/.test(f)) return 'mono';
  if (/^(helvetica|arial|helvetica neue|sans|sans-serif)$/.test(f) || /sans|arial|helvet|verdana|calibri|segoe|roboto|inter|open/.test(f)) return 'sans';
  if (/^(times|times new roman|times-roman|serif)$/.test(f) || /times|serif|georgia|garamond|palatino|cambria|book/.test(f)) return 'serif';
  return 'sans';
}

const STACKS: Record<Kind, string> = {
  sans: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", serif',
  mono: '"Courier New", Courier, "Liberation Mono", "Nimbus Mono PS", monospace',
};

/** CSS font-family list for a model font family (standard families get metric-compatible stacks). */
export function cssFontFamily(family: string): string {
  const f = family.trim();
  const exact = /^(helvetica|arial|helvetica neue|sans|sans-serif|times|times new roman|times-roman|serif|courier|courier new|monospace|mono)$/i.test(f);
  if (exact || !f) return STACKS[fontKind(f)];
  return `"${f.replace(/"/g, '')}", ${STACKS[fontKind(f)]}`;
}

let ctx: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in Helvetica (bold optional) at size 1, with a rough fallback when no canvas. */
export function measureHelvetica(text: string, bold: boolean): number {
  if (ctx === undefined) {
    try {
      ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    } catch {
      ctx = null;
    }
  }
  if (!ctx) return text.length * 0.6;
  ctx.font = `${bold ? 'bold ' : ''}100px Helvetica, Arial, sans-serif`;
  const w = ctx.measureText(text).width / 100;
  return w > 0 ? w : text.length * 0.6;
}
