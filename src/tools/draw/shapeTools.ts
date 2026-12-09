import { nanoid } from 'nanoid';
import { useEditorStore } from '../../model/store';
import type { EditorObject, Point, ShapeKind, ShapeObject } from '../../model/types';
import { SELECT_TOOL_ID } from '../select/selectTool';
import type { Tool } from '../types';
import { dragRect, lineEnd } from './constrain';
import { actionFor, createPan, notePointer, setDrawTouchCapture } from './input';
import { drawSettings } from './settings';
import type { ShapeStyle } from './shapeFactory';
import {
  CLICK_SIZE,
  clickRect,
  currentShapeStyle,
  makeBoxShape,
  makeCalloutShape,
  makeLineShape,
} from './shapeFactory';

export const RECT_TOOL_ID = 'rect';
export const ELLIPSE_TOOL_ID = 'ellipse';
export const LINE_TOOL_ID = 'line';
export const ARROW_TOOL_ID = 'arrow';
export const POLYGON_TOOL_ID = 'polygon';
export const CLOUD_TOOL_ID = 'cloud';
export const CALLOUT_TOOL_ID = 'callout';

const store = () => useEditorStore.getState();
const DRAG_THRESHOLD_PX = 3;

/** Select the new object and go back to the select tool unless the tools are "sticky". */
export function afterCreate(id: string): void {
  store().select([id]);
  if (!drawSettings().sticky) store().setTool(SELECT_TOOL_ID);
}

/** Put `obj` into the (previewed) document. */
export function previewObject(obj: EditorObject): void {
  store().preview((doc) => ({ ...doc, objects: { ...doc.objects, [obj.id]: obj } }));
}

type Family = 'box' | 'line';

interface Gesture {
  pageId: string;
  id: string;
  kind: ShapeKind;
  style: ShapeStyle;
  start: Point;
  startClient: { x: number; y: number };
  moved: boolean;
  createdAt: number;
}

function build(g: Gesture, family: Family, end: Point, shift: boolean, alt: boolean, click: boolean): ShapeObject {
  const common = { id: g.id, pageId: g.pageId, style: g.style, createdAt: g.createdAt };
  if (family === 'line') {
    const a = g.start;
    const b = click ? { x: a.x + CLICK_SIZE.line, y: a.y } : lineEnd(a, end, shift);
    return makeLineShape(common, g.kind as 'line' | 'arrow' | 'doubleArrow', a, b);
  }
  const rect = click ? clickRect(g.start) : dragRect(g.start, end, { square: shift, center: alt });
  if (g.kind === 'callout') return makeCalloutShape(common, rect);
  return makeBoxShape(common, g.kind as 'rect' | 'roundRect' | 'ellipse' | 'cloud', rect);
}

interface DragToolOptions {
  id: string;
  family: Family;
  /** Shape kind for the next object, from the current settings. */
  resolveKind: () => ShapeKind;
}

/** Drag-to-create tool (rect, ellipse, cloud, callout, line, arrow). A plain click drops a default-sized shape. */
export function createDragShapeTool(opts: DragToolOptions): Tool {
  let g: Gesture | { kind: 'pan' } | null = null;
  const pan = createPan();

  const cancel = (): void => {
    if (g && g.kind !== 'pan') store().cancelPreview();
    pan.end();
    g = null;
  };

  return {
    id: opts.id,
    cursor: 'crosshair',
    onActivate: () => setDrawTouchCapture(true),
    onDeactivate: () => {
      cancel();
      setDrawTouchCapture(false);
    },
    onHover: (e) => notePointer(e.pointerType),
    onPointerDown: (e) => {
      if (actionFor(e) === 'pan') {
        pan.start(e);
        g = { kind: 'pan' };
        return true;
      }
      const kind = opts.resolveKind();
      g = {
        pageId: e.pageId,
        id: nanoid(),
        kind,
        style: currentShapeStyle(kind),
        start: e.point,
        startClient: { x: e.clientX, y: e.clientY },
        moved: false,
        createdAt: Date.now(),
      };
      return true;
    },
    onPointerMove: (e, host) => {
      if (!g) return;
      if (g.kind === 'pan') {
        pan.move(e, host);
        return;
      }
      if (e.pageId !== g.pageId) return;
      if (!g.moved) {
        if (Math.hypot(e.clientX - g.startClient.x, e.clientY - g.startClient.y) < DRAG_THRESHOLD_PX) return;
        g.moved = true;
      }
      previewObject(build(g, opts.family, e.point, e.shiftKey, e.altKey, false));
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
      const obj = done.moved
        ? build(done, opts.family, e.pageId === done.pageId ? e.point : done.start, e.shiftKey, e.altKey, false)
        : build(done, opts.family, done.start, false, false, true);
      previewObject(obj);
      store().commit(`Add ${done.kind}`, (doc) => doc);
      afterCreate(done.id);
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

export const createRectTool = (): Tool =>
  createDragShapeTool({
    id: RECT_TOOL_ID,
    family: 'box',
    resolveKind: () => (drawSettings().shape.cornerRadius > 0 ? 'roundRect' : 'rect'),
  });

export const createEllipseTool = (): Tool =>
  createDragShapeTool({ id: ELLIPSE_TOOL_ID, family: 'box', resolveKind: () => 'ellipse' });

export const createCloudTool = (): Tool =>
  createDragShapeTool({ id: CLOUD_TOOL_ID, family: 'box', resolveKind: () => 'cloud' });

export const createCalloutTool = (): Tool =>
  createDragShapeTool({ id: CALLOUT_TOOL_ID, family: 'box', resolveKind: () => 'callout' });

export const createLineTool = (): Tool =>
  createDragShapeTool({ id: LINE_TOOL_ID, family: 'line', resolveKind: () => 'line' });

export const createArrowTool = (): Tool =>
  createDragShapeTool({
    id: ARROW_TOOL_ID,
    family: 'line',
    resolveKind: () => (drawSettings().shape.arrowhead === 'both' ? 'doubleArrow' : 'arrow'),
  });
