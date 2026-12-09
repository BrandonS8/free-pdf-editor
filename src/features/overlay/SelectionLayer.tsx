import { memo, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useEditorStore } from '../../model/store';
import type { EditorObject } from '../../model/types';
import { SELECT_TOOL_ID } from '../../tools/select/selectTool';
import {
  RESIZE_HANDLES,
  boxAabb,
  boxCenter,
  boxCorners,
  boxOf,
  handlePosition,
  rectToBox,
  rotatePoint,
} from '../../tools/select/math';
import { getHandleSet } from '../../tools/select/handles';
import type { Box, HandleId } from '../../tools/select/math';
import { useOverlayStore } from './overlayStore';
import { useCoarsePointer } from './useCoarsePointer';

const ACCENT = '#2563eb';
const NON_SCALING = { vectorEffect: 'non-scaling-stroke' } as CSSProperties;

const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'] as const;

/** Resize cursor for a handle given the box rotation (nearest 45 degrees). */
export function handleCursor(handle: HandleId, rotation: number): string {
  if (handle === 'rot') return 'grab';
  const base: Record<Exclude<HandleId, 'rot'>, number> = { n: 0, ne: 1, e: 2, se: 3, s: 4, sw: 5, w: 6, nw: 7 };
  const steps = Math.round(rotation / 45);
  const idx = (((base[handle] + steps) % 8) + 8) % 8;
  return CURSORS[idx % 4]!;
}

/**
 * Selection chrome for one page, drawn in model coordinates inside the overlay group. Sizes are
 * given in screen px and divided by `zoom` so handles stay constant on screen.
 */
export const SelectionLayer = memo(function SelectionLayer({
  pageId,
  objects,
  zoom,
}: {
  pageId: string;
  objects: EditorObject[];
  zoom: number;
}) {
  const selection = useEditorStore((s) => s.ui.selection);
  const isSelectTool = useEditorStore((s) => s.ui.tool === SELECT_TOOL_ID);
  const guides = useOverlayStore((s) => (s.guides?.pageId === pageId ? s.guides.guides : null));
  const marquee = useOverlayStore((s) => (s.marquee?.pageId === pageId ? s.marquee.rect : null));
  const coarse = useCoarsePointer();

  const selected = useMemo(() => {
    const ids = new Set(selection);
    return objects.filter((o) => ids.has(o.id));
  }, [objects, selection]);

  const px = 1 / zoom;
  const handleSize = (coarse ? 12 : 9) * px;
  const hitSize = (coarse ? 32 : 16) * px;
  const rotOffset = (coarse ? 34 : 26) * px;

  let chrome: ReactNode = null;
  if (selected.length > 0) {
    const locked = selected.some((o) => o.locked);
    const single = selected.length === 1;
    const box: Box = single ? boxOf(selected[0]!) : rectToBox(unionBounds(selected));
    const corners = boxCorners(box);
    const poly = corners.map((c) => `${c.x},${c.y}`).join(' ');
    const showHandles = isSelectTool && !locked;
    // Object-specific handles (polygon vertices, callout tip) from the handle-provider registry.
    const extra = showHandles && single ? getHandleSet(selected[0]!) : null;
    const showBox = showHandles && !extra?.replaceBoxHandles;
    chrome = (
      <g data-selection>
        {!single &&
          selected.map((o) => (
            <polygon
              key={o.id}
              points={boxCorners(boxOf(o))
                .map((c) => `${c.x},${c.y}`)
                .join(' ')}
              fill="none"
              stroke={ACCENT}
              strokeWidth={1}
              strokeDasharray="4 3"
              style={NON_SCALING}
              pointerEvents="none"
            />
          ))}
        <polygon
          points={poly}
          fill="none"
          stroke={locked ? '#64748b' : ACCENT}
          strokeWidth={1.5}
          strokeDasharray={locked ? '5 3' : undefined}
          style={NON_SCALING}
          pointerEvents="none"
        />
        {showBox && single && (
          <line
            x1={handlePosition(box, 'n', 0).x}
            y1={handlePosition(box, 'n', 0).y}
            x2={handlePosition(box, 'rot', rotOffset).x}
            y2={handlePosition(box, 'rot', rotOffset).y}
            stroke={ACCENT}
            strokeWidth={1}
            style={NON_SCALING}
            pointerEvents="none"
          />
        )}
        {showBox &&
          [...RESIZE_HANDLES, ...(single ? (['rot'] as const) : [])].map((h) => {
            const p = handlePosition(box, h, rotOffset);
            const cursor = handleCursor(h, box.rotation);
            return (
              <g
                key={h}
                data-handle={h}
                style={{ pointerEvents: 'all', cursor, touchAction: 'none' }}
                transform={`translate(${p.x} ${p.y})`}
              >
                <rect x={-hitSize / 2} y={-hitSize / 2} width={hitSize} height={hitSize} fill="transparent" />
                {h === 'rot' ? (
                  <circle r={handleSize / 2} fill="#fff" stroke={ACCENT} strokeWidth={1.5} style={NON_SCALING} />
                ) : (
                  <rect
                    x={-handleSize / 2}
                    y={-handleSize / 2}
                    width={handleSize}
                    height={handleSize}
                    fill="#fff"
                    stroke={ACCENT}
                    strokeWidth={1.5}
                    style={NON_SCALING}
                  />
                )}
              </g>
            );
          })}
        {extra &&
          extra.handles.map((h) => {
            const p = rotatePoint(h.point, boxCenter(box), box.rotation);
            const size = (h.kind === 'mid' ? 0.7 : 1) * handleSize;
            return (
              <g
                key={h.id}
                data-handle={h.id}
                style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
                transform={`translate(${p.x} ${p.y})`}
              >
                <circle r={hitSize / 2} fill="transparent" />
                <circle
                  r={size / 2 + px}
                  fill={h.kind === 'mid' ? 'rgba(255,255,255,0.8)' : ACCENT}
                  stroke={h.kind === 'mid' ? ACCENT : '#fff'}
                  strokeWidth={1.5}
                  style={NON_SCALING}
                />
              </g>
            );
          })}
      </g>
    );
  }

  return (
    <g data-selection-layer pointerEvents="none">
      {chrome}
      {guides?.map((g, i) =>
        g.axis === 'x' ? (
          <line key={i} x1={g.pos} x2={g.pos} y1={g.from} y2={g.to} stroke="#ec4899" strokeWidth={1} style={NON_SCALING} />
        ) : (
          <line key={i} y1={g.pos} y2={g.pos} x1={g.from} x2={g.to} stroke="#ec4899" strokeWidth={1} style={NON_SCALING} />
        ),
      )}
      {marquee && (
        <rect
          x={marquee.x0}
          y={marquee.y0}
          width={marquee.x1 - marquee.x0}
          height={marquee.y1 - marquee.y0}
          fill="rgba(37,99,235,0.1)"
          stroke={ACCENT}
          strokeWidth={1}
          strokeDasharray="4 3"
          style={NON_SCALING}
        />
      )}
    </g>
  );
});

function unionBounds(objs: EditorObject[]) {
  const rs = objs.map((o) => boxAabb(boxOf(o)));
  return {
    x0: Math.min(...rs.map((r) => r.x0)),
    y0: Math.min(...rs.map((r) => r.y0)),
    x1: Math.max(...rs.map((r) => r.x1)),
    y1: Math.max(...rs.map((r) => r.y1)),
  };
}
