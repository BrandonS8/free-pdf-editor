import type { EditorObject, Point, ShapeObject } from '../../model/types';
import { shapeEndpoints } from '../../core/shapes';
import { boxCenter, rotatePoint, toObjectSpace } from '../select/math';
import type { HandleDrag, HandleProvider, HandleSet } from '../select/handles';
import { registerHandleProvider } from '../select/handles';
import { snapAngle } from './constrain';
import { bboxOfPoints, defaultCalloutTip } from './shapeFactory';

/**
 * Vertex handles for point-based shapes: line / arrow / doubleArrow end points, polygon and
 * polyline vertices (plus hollow mid-edge handles that insert a vertex), and a callout's leader tip.
 */

const LINES = new Set<ShapeObject['shape']>(['line', 'arrow', 'doubleArrow']);

const isPointShape = (o: EditorObject): o is ShapeObject =>
  o.type === 'shape' && (LINES.has(o.shape) || o.shape === 'polygon' || o.shape === 'polyline' || o.shape === 'callout');

/** The editable points of a shape, in its own frame. */
export function editablePoints(o: ShapeObject): Point[] {
  if (LINES.has(o.shape)) {
    const [a, b] = shapeEndpoints(o);
    return [a, b];
  }
  if (o.shape === 'callout') return [o.points?.[0] ?? defaultCalloutTip(o)];
  return (o.points ?? []).map((p) => ({ ...p }));
}

const parseId = (id: string): { kind: 'v' | 'm'; index: number } | null => {
  const m = /^(v|m):(\d+)$/.exec(id);
  return m ? { kind: m[1] as 'v' | 'm', index: Number(m[2]) } : null;
};

export function vertexHandlesFor(o: EditorObject): HandleSet | null {
  if (!isPointShape(o)) return null;
  const pts = editablePoints(o);
  const handles: HandleSet['handles'] = pts.map((point, i) => ({ id: `v:${i}`, point, kind: 'vertex' as const }));
  if (o.shape === 'polygon' || o.shape === 'polyline') {
    const n = o.shape === 'polygon' ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      handles.push({ id: `m:${i}`, point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, kind: 'mid' });
    }
  }
  return { handles, replaceBoxHandles: o.shape !== 'polygon' && o.shape !== 'callout' };
}

/** Points in page space with the object's rotation baked in (so the shape can be re-boxed upright). */
function worldPoints(o: ShapeObject, pts: Point[]): Point[] {
  return o.rotation === 0 ? pts : pts.map((p) => rotatePoint(p, boxCenter(o), o.rotation));
}

export function beginVertexDrag(o: EditorObject, handleId: string): HandleDrag | null {
  if (!isPointShape(o)) return null;
  const id = parseId(handleId);
  if (!id) return null;

  if (o.shape === 'callout') {
    if (id.kind !== 'v' || id.index !== 0) return null;
    return {
      label: 'Move leader',
      update: (pt) => ({ ...o, points: [toObjectSpace(o, pt)] }),
    };
  }

  const start = worldPoints(o, editablePoints(o));
  const isLine = LINES.has(o.shape);
  let index = id.index;
  let initial = start;
  if (id.kind === 'm') {
    if (isLine || index >= start.length) return null;
    // Insert a vertex after `index`; the drag then moves that new vertex.
    initial = [...start.slice(0, index + 1), { ...start[index]! }, ...start.slice(index + 1)];
    index += 1;
  } else if (index >= start.length) return null;

  return {
    label: id.kind === 'm' ? 'Add point' : 'Move point',
    update: (pt, mods) => {
      let p = pt;
      if (mods.shift && isLine) p = snapAngle(initial[index === 0 ? 1 : 0]!, pt, 45);
      const pts = initial.map((q, i) => (i === index ? { x: p.x, y: p.y } : q));
      const box = bboxOfPoints(pts);
      return { ...o, points: pts, x: box.x, y: box.y, w: box.w, h: box.h, rotation: 0 };
    },
  };
}

export const vertexHandleProvider: HandleProvider = {
  id: 'draw-vertices',
  handlesFor: vertexHandlesFor,
  begin: beginVertexDrag,
};

export function registerVertexHandles(): () => void {
  return registerHandleProvider(vertexHandleProvider);
}
