import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { TextObject, TextRun } from '../../../model/types';
import { clamp01, cssFontFamily, paintOf } from './paint';

/**
 * Text objects are rendered as an HTML layer above the page's SVG, not with <foreignObject>.
 * Safari mishandles foreignObject inside transformed/viewBox-scaled SVG groups (wrong offsets,
 * blurry or unscaled content), and our overlay group is both. HTML under a single CSS transform
 * is reliable everywhere and gives native wrapping/shaping. Trade-off: text objects always
 * stack above SVG objects regardless of z-order.
 */

function runStyle(run: TextRun, lineHeight: number): CSSProperties {
  const scripted = run.script !== 'normal';
  const size = scripted ? run.fontSize * 0.65 : run.fontSize;
  const rise = run.script === 'super' ? run.fontSize * 0.35 : run.script === 'sub' ? -run.fontSize * 0.15 : 0;
  const deco = [run.underline ? 'underline' : '', run.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  const p = paintOf(run.color, '#000000');
  return {
    fontFamily: cssFontFamily(run.fontFamily),
    fontSize: size,
    fontWeight: run.bold ? 700 : 400,
    fontStyle: run.italic ? 'italic' : 'normal',
    color: p ? p.color : '#000',
    textDecorationLine: deco || 'none',
    letterSpacing: run.letterSpacing ? `${run.letterSpacing}px` : undefined,
    lineHeight,
    position: rise ? 'relative' : undefined,
    top: rise ? -rise : undefined,
  };
}

export const TextView = memo(function TextView({ o, interactive }: { o: TextObject; interactive: boolean }) {
  const lh = o.lineHeight > 0 ? o.lineHeight : 1.2;
  const bg = paintOf(o.background);
  const border = o.border && o.border.width > 0 ? paintOf(o.border.color) : null;
  const first = o.runs[0];
  const style: CSSProperties = {
    position: 'absolute',
    left: o.x,
    top: o.y,
    width: o.w,
    height: o.h,
    boxSizing: 'border-box',
    padding: o.padding ?? 0,
    transformOrigin: '50% 50%',
    transform: o.rotation ? `rotate(${o.rotation}deg)` : undefined,
    opacity: clamp01(o.opacity),
    background: bg ? bg.color : undefined,
    // The exporter strokes the border inside the box; an inset shadow matches it exactly.
    boxShadow: border && o.border ? `inset 0 0 0 ${o.border.width}px ${border.color}` : undefined,
    fontSize: first?.fontSize ?? 12,
    fontFamily: cssFontFamily(first?.fontFamily ?? 'Helvetica'),
    lineHeight: lh,
    textAlign: o.align,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    wordBreak: 'normal',
    fontKerning: 'none',
    pointerEvents: interactive ? 'auto' : 'none',
    touchAction: interactive ? 'none' : undefined,
    userSelect: 'none',
  };
  return (
    <div data-object-id={o.id} data-object-type="text" style={style}>
      {o.runs.map((r, i) => (
        <span key={i} style={runStyle(r, lh)}>
          {r.text}
        </span>
      ))}
    </div>
  );
});
