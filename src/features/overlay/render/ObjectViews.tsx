import { memo, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { parseColor, luminance } from '../../../core/color';
import {
  inkPaths,
  isOpenShape,
  markupGeometry,
  noteGeometry,
  shapeGeometry,
  stampBorder,
  stampLayout,
  toSvgPath,
} from '../../../core/shapes';
import { vectorPathCmds } from '../../../core/shapes/svgPath';
import type { PathCmd } from '../../../core/shapes';
import type {
  EditorObject,
  InkObject,
  LinkObject,
  MarkupObject,
  NoteObject,
  RedactObject,
  ShapeObject,
  SignatureObject,
  StampObject,
  TextEditObject,
  WhiteoutObject,
} from '../../../model/types';
import { isSafeImageSrc } from '../../../model/sanitize';
import { clamp01, measureHelvetica, paintOf } from './paint';

/** SVG renderers, one per object type. Drawn in model coordinates inside the page overlay. */

export interface ViewProps<T extends EditorObject = EditorObject> {
  o: T;
  /** Receives pointer events (select tool active). */
  interactive: boolean;
}


/** Wrapper: translate to the box centre and rotate, so children use object-local coordinates. */
export function ObjectGroup({
  o,
  interactive,
  children,
  style,
}: ViewProps & { children: ReactNode; style?: CSSProperties }) {
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  return (
    <g
      data-object-id={o.id}
      data-object-type={o.type}
      transform={`translate(${cx} ${cy})${o.rotation ? ` rotate(${o.rotation})` : ''}`}
      style={{ pointerEvents: interactive ? 'visiblePainted' : 'none', ...style }}
    >
      {children}
    </g>
  );
}

const d = (cmds: readonly PathCmd[]): string => toSvgPath(cmds);

// ---- ink -------------------------------------------------------------------------------

function InkPaths({
  strokes,
  width,
  mode,
  color,
  opacity,
  cx,
  cy,
}: {
  strokes: InkObject['points'];
  width: number;
  mode: 'pen' | 'highlighter';
  color: string;
  opacity: number;
  cx: number;
  cy: number;
}) {
  const paths = useMemo(() => inkPaths(strokes, width, mode, cx, cy), [strokes, width, mode, cx, cy]);
  const p = paintOf(color, '#000000') ?? { color: '#000', alpha: 1 };
  return (
    <>
      {paths.map((cmds, i) => (
        <path key={i} d={d(cmds)} fill={p.color} fillOpacity={clamp01(opacity * p.alpha)} />
      ))}
    </>
  );
}

export const InkView = memo(function InkView({ o, interactive }: ViewProps<InkObject>) {
  return (
    <ObjectGroup o={o} interactive={interactive} style={o.mode === 'highlighter' ? { mixBlendMode: 'multiply' } : undefined}>
      <InkPaths
        strokes={o.points}
        width={o.width}
        mode={o.mode}
        color={o.color}
        opacity={o.opacity}
        cx={o.x + o.w / 2}
        cy={o.y + o.h / 2}
      />
    </ObjectGroup>
  );
});

// ---- shape -----------------------------------------------------------------------------

export const ShapeView = memo(function ShapeView({ o, interactive }: ViewProps<ShapeObject>) {
  const geom = useMemo(() => shapeGeometry(o), [o]);
  if (!geom) return null;
  const stroke = o.strokeWidth > 0 ? paintOf(o.stroke) : null;
  const fill = isOpenShape(o.shape) ? null : paintOf(o.fill);
  const dash = o.dash && o.dash.length && o.dash.some((v) => v > 0) ? o.dash.join(' ') : undefined;
  const strokeProps = stroke
    ? {
        stroke: stroke.color,
        strokeOpacity: clamp01(o.opacity * stroke.alpha),
        strokeWidth: o.strokeWidth,
        strokeLinecap: 'round' as const,
        strokeLinejoin: 'round' as const,
        strokeDasharray: dash,
      }
    : { stroke: 'none' };
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <g>
        {geom.fillStroke.map((cmds, i) => (
          <path
            key={`f${i}`}
            d={d(cmds)}
            fill={fill ? fill.color : 'none'}
            fillOpacity={fill ? clamp01(o.opacity * fill.alpha) : undefined}
            {...strokeProps}
          />
        ))}
        {geom.strokeOnly.map((cmds, i) => (
          <path key={`s${i}`} d={d(cmds)} fill="none" {...strokeProps} />
        ))}
        {stroke &&
          geom.heads.map((cmds, i) => (
            <path key={`h${i}`} d={d(cmds)} fill={stroke.color} fillOpacity={clamp01(o.opacity * stroke.alpha)} stroke="none" />
          ))}
      </g>
    </ObjectGroup>
  );
});

// ---- image / signature / stamp ----------------------------------------------------------

function Img({ o, url }: { o: EditorObject; url: string }) {
  // Defense in depth: only raster data URLs and blob URLs ever reach `href`.
  if (!isSafeImageSrc(url)) return null;
  return (
    <image
      href={url}
      x={-o.w / 2}
      y={-o.h / 2}
      width={o.w}
      height={o.h}
      preserveAspectRatio="none"
      opacity={clamp01(o.opacity)}
    />
  );
}

export const ImageView = memo(function ImageView({ o, interactive }: ViewProps<Extract<EditorObject, { type: 'image' }>>) {
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <Img o={o} url={o.dataUrl} />
    </ObjectGroup>
  );
});

export const SignatureView = memo(function SignatureView({ o, interactive }: ViewProps<SignatureObject>) {
  const hasInk = !!o.ink?.length;
  const vector = useMemo(
    () => (!hasInk && o.svgPath && o.viewBox ? toSvgPath(vectorPathCmds(o.svgPath, o.viewBox, o.w, o.h)) : null),
    [hasInk, o.svgPath, o.viewBox, o.w, o.h],
  );
  const vp = paintOf(o.color, '#000000') ?? { color: '#000', alpha: 1 };
  return (
    <ObjectGroup o={o} interactive={interactive}>
      {hasInk ? (
        <InkPaths strokes={o.ink!} width={2.5} mode="pen" color={o.color} opacity={o.opacity} cx={o.x + o.w / 2} cy={o.y + o.h / 2} />
      ) : vector ? (
        <>
          <path d={vector} fill={vp.color} fillOpacity={clamp01(o.opacity * vp.alpha)} />
          {/* transparent body so the whole signature is hittable */}
          <rect x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} fill="transparent" />
        </>
      ) : o.dataUrl ? (
        <Img o={o} url={o.dataUrl} />
      ) : (
        <rect x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} fill="none" />
      )}
    </ObjectGroup>
  );
});

export const StampView = memo(function StampView({ o, interactive }: ViewProps<StampObject>) {
  if (o.dataUrl) {
    return (
      <ObjectGroup o={o} interactive={interactive}>
        <Img o={o} url={o.dataUrl} />
      </ObjectGroup>
    );
  }
  const p = paintOf(o.color, '#cc0000') ?? { color: 'rgb(204,0,0)', alpha: 1 };
  const border = stampBorder(o.w, o.h, o.preset);
  const label = o.label.toUpperCase();
  const w1 = measureHelvetica(label, true);
  const sub = o.subtitle ?? '';
  const lay = stampLayout(o.w, o.h, border.bw, w1, sub ? measureHelvetica(sub, false) : 1, !!sub);
  const size = lay.labelSize;
  const op = clamp01(o.opacity * p.alpha);
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <path d={d(border.cmds)} fill="none" stroke={p.color} strokeOpacity={op} strokeWidth={border.bw} strokeLinejoin="round" />
      {label && (
        <text
          textAnchor="middle"
          x={0}
          y={lay.labelY}
          fontFamily='Helvetica, Arial, "Liberation Sans", sans-serif'
          fontWeight="bold"
          fontSize={size}
          fill={p.color}
          fillOpacity={op}
        >
          {label}
        </text>
      )}
      {sub && (
        <text
          textAnchor="middle"
          x={0}
          y={lay.subY}
          fontFamily='Helvetica, Arial, "Liberation Sans", sans-serif'
          fontSize={lay.subSize}
          fill={p.color}
          fillOpacity={op}
        >
          {sub}
        </text>
      )}
      {/* transparent body so the whole stamp is hittable */}
      <rect x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} fill="transparent" />
    </ObjectGroup>
  );
});

// ---- note ------------------------------------------------------------------------------

export const NoteView = memo(function NoteView({ o, interactive }: ViewProps<NoteObject>) {
  const g = useMemo(() => noteGeometry(o.w, o.h), [o.w, o.h]);
  const p = paintOf(o.color, '#ffd933') ?? { color: 'rgb(255,217,51)', alpha: 1 };
  const op = clamp01(o.opacity * p.alpha);
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <path d={d(g.box)} fill={p.color} fillOpacity={op} stroke="rgb(89,77,13)" strokeOpacity={op} strokeWidth={g.lineWidth} />
      {g.lines.map((l, i) => (
        <path key={i} d={d(l)} fill="none" stroke="rgb(51,43,8)" strokeOpacity={op} strokeWidth={g.lineWidth} />
      ))}
    </ObjectGroup>
  );
});

// ---- markup ----------------------------------------------------------------------------

export const MarkupView = memo(function MarkupView({ o, interactive }: ViewProps<MarkupObject>) {
  const geom = useMemo(
    () => markupGeometry(o.markup, o.quads, o.x + o.w / 2, o.y + o.h / 2),
    [o.markup, o.quads, o.x, o.y, o.w, o.h],
  );
  const p = paintOf(o.color, '#ffff00') ?? { color: 'rgb(255,255,0)', alpha: 1 };
  const op = clamp01(o.opacity * p.alpha);
  return (
    <ObjectGroup o={o} interactive={interactive} style={o.markup === 'highlight' ? { mixBlendMode: 'multiply' } : undefined}>
      <g>
        {geom.fills.map((cmds, i) => (
          <path key={`f${i}`} d={d(cmds)} fill={p.color} fillOpacity={op} />
        ))}
        {geom.strokes.map((s, i) => (
          <path key={`s${i}`} d={d(s.cmds)} fill="none" stroke={p.color} strokeOpacity={op} strokeWidth={s.width} strokeLinecap="butt" strokeLinejoin="miter" />
        ))}
      </g>
    </ObjectGroup>
  );
});

// ---- whiteout / redact / link / textEdit -----------------------------------------------------

const EDIT_OUTLINE = { vectorEffect: 'non-scaling-stroke' } as CSSProperties;

export const WhiteoutView = memo(function WhiteoutView({ o, interactive }: ViewProps<WhiteoutObject>) {
  const p = paintOf(o.color, '#ffffff') ?? { color: '#fff', alpha: 1 };
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <rect
        x={-o.w / 2}
        y={-o.h / 2}
        width={o.w}
        height={o.h}
        fill={p.color}
        fillOpacity={clamp01(o.opacity * p.alpha)}
        stroke="#94a3b8"
        strokeWidth={1}
        strokeDasharray="3 3"
        style={EDIT_OUTLINE}
      />
    </ObjectGroup>
  );
});

export const RedactView = memo(function RedactView({ o, interactive }: ViewProps<RedactObject>) {
  const p = paintOf(o.fill, '#000000') ?? { color: '#000', alpha: 1 };
  const parsed = parseColor(o.fill);
  const fg = parsed && luminance(parsed) >= 0.5 ? '#000' : '#fff';
  const size = Math.max(4, Math.min(o.h * 0.6, 14));
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <rect
        x={-o.w / 2}
        y={-o.h / 2}
        width={o.w}
        height={o.h}
        fill={p.color}
        stroke="#f43f5e"
        strokeWidth={1.5}
        strokeDasharray="5 3"
        style={EDIT_OUTLINE}
      />
      {o.overlayText && (
        <text
          textAnchor="middle"
          x={0}
          y={size * 0.35}
          fontFamily='Helvetica, Arial, "Liberation Sans", sans-serif'
          fontWeight="bold"
          fontSize={size}
          fill={fg}
        >
          {o.overlayText}
        </text>
      )}
    </ObjectGroup>
  );
});

/** Link regions only exist visibly in the editor (they are invisible annotations in the PDF). */
export const LinkView = memo(function LinkView({ o, interactive }: ViewProps<LinkObject>) {
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <rect
        x={-o.w / 2}
        y={-o.h / 2}
        width={o.w}
        height={o.h}
        fill="rgba(59,130,246,0.12)"
        stroke="#3b82f6"
        strokeWidth={1}
        strokeDasharray="4 3"
        style={EDIT_OUTLINE}
      />
    </ObjectGroup>
  );
});

/** Placeholder until the content engine milestone: an outlined box over the edited run. */
export const TextEditView = memo(function TextEditView({ o, interactive }: ViewProps<TextEditObject>) {
  return (
    <ObjectGroup o={o} interactive={interactive}>
      <rect
        x={-o.w / 2}
        y={-o.h / 2}
        width={o.w}
        height={o.h}
        fill="rgba(245,158,11,0.08)"
        stroke="#f59e0b"
        strokeWidth={1}
        strokeDasharray="3 2"
        style={EDIT_OUTLINE}
      />
    </ObjectGroup>
  );
});
