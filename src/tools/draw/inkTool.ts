import { nanoid } from 'nanoid';
import { useEditorStore } from '../../model/store';
import type { EditorObject, InkObject, InkPoint } from '../../model/types';
import type { Tool, ToolPointerEvent } from '../types';
import { actionFor, createPan, notePointer, setDrawTouchCapture } from './input';
import {
  appendSample,
  buildInkObject,
  canMergeInto,
  pressureFor,
  shouldMerge,
  smoothPoints,
  straightStroke,
  withStrokes,
} from './ink';
import type { InkStyle } from './ink';
import { drawSettings } from './settings';

export const PEN_TOOL_ID = 'pen';
export const HIGHLIGHTER_TOOL_ID = 'highlighter';

const store = () => useEditorStore.getState();

/** Samples closer than this (screen px) to the previous one are dropped. */
const MIN_SAMPLE_PX = 0.4;

interface DrawGesture {
  kind: 'draw';
  pageId: string;
  id: string;
  style: InkStyle;
  /** Existing object this stroke is being merged into. */
  base: InkObject | null;
  raw: InkPoint[];
  start: { x: number; y: number };
  straight: boolean;
  smoothing: number;
  minDist: number;
  pointerType: ToolPointerEvent['pointerType'];
}

/** Last committed stroke, for the "merge strokes made within 1.5 s" option. */
interface LastStroke {
  id: string;
  pageId: string;
  endTime: number;
  obj: InkObject;
}

/** The stroke as it will be stored (smoothed freehand, or a straight two-point line). */
function currentStroke(g: DrawGesture): InkPoint[] {
  if (g.straight && g.raw.length > 1) return straightStroke(g.start, g.raw[g.raw.length - 1]!);
  return smoothPoints(g.raw, g.smoothing);
}

function buildObject(g: DrawGesture): InkObject {
  const stroke = currentStroke(g);
  if (g.base) return withStrokes(g.base, [...g.base.points, stroke]);
  return buildInkObject({ id: g.id, pageId: g.pageId, strokes: [stroke], style: g.style, createdAt: Date.now() });
}

function showPreview(g: DrawGesture): void {
  const obj = buildObject(g);
  store().preview((doc) => ({ ...doc, objects: { ...doc.objects, [obj.id]: obj as EditorObject } }));
}

export function createInkTool(mode: 'pen' | 'highlighter'): Tool {
  let g: DrawGesture | { kind: 'pan' } | null = null;
  let last: LastStroke | null = null;
  const pan = createPan();

  const cancel = (): void => {
    if (g && g.kind === 'draw') store().cancelPreview();
    pan.end();
    g = null;
  };

  return {
    id: mode === 'pen' ? PEN_TOOL_ID : HIGHLIGHTER_TOOL_ID,
    cursor: 'crosshair',
    onActivate: () => setDrawTouchCapture(true),
    onDeactivate: () => {
      cancel();
      last = null;
      setDrawTouchCapture(false);
    },
    onHover: (e) => notePointer(e.pointerType),
    onPointerDown: (e) => {
      if (actionFor(e) === 'pan') {
        pan.start(e);
        g = { kind: 'pan' };
        return true;
      }
      const s = drawSettings();
      const cfg = mode === 'pen' ? s.pen : s.highlighter;
      const style: InkStyle = { color: cfg.color, width: cfg.width, opacity: cfg.opacity, mode };
      const now = e.native.timeStamp;
      let base: InkObject | null = null;
      let id = nanoid();
      if (mode === 'pen' && s.mergeStrokes && last && last.pageId === e.pageId && shouldMerge(last.endTime, now, s.mergeMs)) {
        const cur = store().doc.objects[last.id];
        // Only merge into the exact object we committed (an undo, edit or move breaks the chain).
        if (cur === last.obj && canMergeInto(last.obj, e.pageId, style)) {
          base = last.obj;
          id = last.id;
        }
      }
      const g0: DrawGesture = {
        kind: 'draw',
        pageId: e.pageId,
        id,
        style,
        base,
        raw: [{ x: e.point.x, y: e.point.y, p: pressureFor(e.pointerType, e.pressure) }],
        start: { x: e.point.x, y: e.point.y },
        straight: mode === 'highlighter' && e.shiftKey,
        smoothing: s.smoothing,
        minDist: MIN_SAMPLE_PX / e.scale,
        pointerType: e.pointerType,
      };
      g = g0;
      showPreview(g0);
      return true;
    },
    onPointerMove: (e, host) => {
      if (!g) return;
      if (g.kind === 'pan') {
        pan.move(e, host);
        return;
      }
      if (e.pageId !== g.pageId) return;
      g.straight = mode === 'highlighter' && e.shiftKey;
      for (const sample of e.samples) {
        appendSample(
          g.raw,
          { x: sample.point.x, y: sample.point.y, p: pressureFor(g.pointerType, sample.pressure) },
          g.minDist,
        );
      }
      showPreview(g);
    },
    onPointerUp: (e) => {
      if (!g) return;
      if (g.kind === 'pan') {
        pan.end();
        g = null;
        return;
      }
      const done = g;
      g = null;
      // The last move already carries the final position; the up event's pressure is 0 for pens,
      // so it is not appended.
      showPreview(done);
      store().commit(mode === 'pen' ? 'Draw' : 'Highlight', (doc) => doc);
      const obj = store().doc.objects[done.id];
      last = obj && obj.type === 'ink' ? { id: done.id, pageId: done.pageId, endTime: e.native.timeStamp, obj } : null;
    },
    onPointerCancel: cancel,
    onKeyDown: (e) => {
      if (e.key === 'Escape' && g) {
        e.preventDefault();
        cancel();
      }
    },
  };
}
