import { memo, useEffect, useMemo } from 'react';
import type { CSSProperties } from 'react';
import { useFacesStore } from '../../../core/fonts/service';
import { layoutText } from '../../../core/text/layout';
import { screenMetrics, useMetricsVersion } from '../../../core/text/measure';
import type { TextObject } from '../../../model/types';
import { familyCss, weightStyle } from '../../text/fontCss';
import { ensureRunFonts } from '../../text/ops';
import { TextEditor } from '../../text/TextEditor';
import { useTextStore } from '../../text/textStore';
import { clamp01, paintOf } from './paint';

/**
 * Text objects are rendered as an HTML layer above the page's SVG, not with <foreignObject>.
 * Safari mishandles foreignObject inside transformed/viewBox-scaled SVG groups (wrong offsets,
 * blurry or unscaled content), and our overlay group is both. HTML under a single CSS transform
 * is reliable everywhere. Trade-off: text objects always stack above SVG objects regardless of
 * z-order.
 *
 * The text itself is NOT wrapped by the browser: lines come from the shared layout in
 * `core/text/layout` (the same code the PDF exporter runs, with the same font metrics) and each
 * piece is placed at its computed x / baseline in a plain <svg>, so line breaks, alignment,
 * justification, letter spacing and super/subscript offsets match the exported file.
 * While a box is being edited, `TextEditor` (a contenteditable) is shown instead.
 */
export const TextView = memo(function TextView({ o, interactive }: { o: TextObject; interactive: boolean }) {
  const editing = useTextStore((s) => s.editing?.id === o.id);
  const metricsVersion = useMetricsVersion((s) => s.version);
  const facesVersion = useFacesStore((s) => s.version);
  const fontSig = o.runs.map((r) => `${r.fontFamily}|${r.bold}|${r.italic}`).join(',');

  useEffect(() => {
    void ensureRunFonts(o.runs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontSig]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => layoutText(o, screenMetrics().measurer()), [o, metricsVersion]);

  if (editing) return <TextEditor o={o} />;

  const bg = paintOf(o.background);
  const border = o.border && o.border.width > 0 ? paintOf(o.border.color) : null;
  const style: CSSProperties = {
    position: 'absolute',
    left: o.x,
    top: o.y,
    width: o.w,
    height: o.h,
    boxSizing: 'border-box',
    transformOrigin: '50% 50%',
    transform: o.rotation ? `rotate(${o.rotation}deg)` : undefined,
    opacity: clamp01(o.opacity),
    background: bg ? bg.color : undefined,
    // The exporter strokes the border inside the box; an inset shadow matches it exactly.
    boxShadow: border && o.border ? `inset 0 0 0 ${o.border.width}px ${border.color}` : undefined,
    pointerEvents: interactive ? 'auto' : 'none',
    touchAction: interactive ? 'none' : undefined,
    userSelect: 'none',
  };
  return (
    <div data-object-id={o.id} data-object-type="text" data-faces={facesVersion} style={style}>
      <svg
        width={o.w}
        height={o.h}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
        aria-hidden="true"
      >
        {layout.lines.map((line, li) =>
          line.segs.map((seg, si) => {
            const run = seg.run;
            const p = paintOf(run.color, '#000000');
            const col = p ? p.color : '#000';
            const y = line.baseline - seg.rise;
            const ws = weightStyle(run);
            const t = Math.max(0.5, seg.size * 0.06);
            return (
              <g key={`${li}-${si}`}>
                {!seg.isSpace && seg.text ? (
                  <text
                    x={seg.x}
                    y={y}
                    fill={col}
                    fontFamily={familyCss(run.fontFamily)}
                    fontSize={seg.size}
                    fontWeight={ws.fontWeight}
                    fontStyle={ws.fontStyle}
                    letterSpacing={run.letterSpacing || undefined}
                    style={{ whiteSpace: 'pre', fontKerning: 'none' }}
                  >
                    {seg.text}
                  </text>
                ) : null}
                {run.underline && seg.width > 0 ? (
                  <line x1={seg.x} x2={seg.x + seg.width} y1={y + seg.size * 0.12} y2={y + seg.size * 0.12} stroke={col} strokeWidth={t} />
                ) : null}
                {run.strike && seg.width > 0 ? (
                  <line x1={seg.x} x2={seg.x + seg.width} y1={y - seg.size * 0.3} y2={y - seg.size * 0.3} stroke={col} strokeWidth={t} />
                ) : null}
              </g>
            );
          }),
        )}
      </svg>
    </div>
  );
});

