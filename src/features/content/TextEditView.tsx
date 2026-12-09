import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { TextEditObject } from '../../model/types';
import { ObjectGroup } from '../overlay/render/ObjectViews';
import type { ViewProps } from '../overlay/render/ObjectViews';
import { cssFontFamily, paintOf } from '../overlay/render/paint';
import { isEffectiveEdit } from './textEdits';

const HIT = { vectorEffect: 'non-scaling-stroke' } as CSSProperties;

/**
 * Overlay rendering of an edited line: a page-coloured mask over the original glyphs (which are
 * still in the rendered canvas) and the replacement text drawn from the original baseline.
 * Unchanged edits render nothing so the original shows through.
 */
export const TextEditView = memo(function TextEditView({ o, interactive }: ViewProps<TextEditObject>) {
  const hit = <rect x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} fill="transparent" style={HIT} />;
  if (!isEffectiveEdit(o)) {
    return (
      <ObjectGroup o={o} interactive={interactive}>
        {hit}
      </ObjectGroup>
    );
  }
  const bg = paintOf(o.background, '#ffffff') ?? { color: '#fff', alpha: 1 };
  const ink = paintOf(o.color, '#000000') ?? { color: '#000', alpha: 1 };
  const bx = -o.w / 2 + (o.baselineOffset?.x ?? 0);
  const by = -o.h / 2 + (o.baselineOffset?.y ?? o.h * 0.8);
  const lines = o.replacement.split(/\r?\n/);
  const pad = 0.6;
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <rect x={-o.w / 2 - pad} y={-o.h / 2 - pad} width={o.w + 2 * pad} height={o.h + 2 * pad} fill={bg.color} />
      <g transform={`translate(${bx} ${by})${o.angle ? ` rotate(${o.angle})` : ''}`}>
        <text
          fontFamily={cssFontFamily(o.fontFamily)}
          fontSize={o.fontSize}
          fontWeight={o.bold ? 700 : 400}
          fontStyle={o.italic ? 'italic' : 'normal'}
          fill={ink.color}
          fillOpacity={ink.alpha * o.opacity}
          style={{ whiteSpace: 'pre' }}
        >
          {lines.map((t, i) => (
            <tspan key={i} x={0} dy={i === 0 ? 0 : o.fontSize * 1.2}>
              {t || ' '}
            </tspan>
          ))}
        </text>
      </g>
      {hit}
    </ObjectGroup>
  );
});
