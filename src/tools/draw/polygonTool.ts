import { nanoid } from 'nanoid';
import { useEditorStore } from '../../model/store';
import type { Point } from '../../model/types';
import type { Tool } from '../types';
import { actionFor, createPan, notePointer, setDrawTouchCapture } from './input';
import { isDoubleClick, polyBackspace, polyClick, polyFinish } from './polygon';
import { drawSettings } from './settings';
import { currentShapeStyle, makePointsShape } from './shapeFactory';
import { POLYGON_TOOL_ID, afterCreate, previewObject } from './shapeTools';

const store = () => useEditorStore.getState();

const DOUBLE_MS = 400;
/** Close-on-first-point tolerance and duplicate tolerance, in screen px. */
const CLOSE_PX = 10;
const CLOSE_PX_COARSE = 16;
const DUP_PX = 1.5;

interface Session {
  pageId: string;
  id: string;
  points: Point[];
  hover: Point | null;
  closed: boolean;
  createdAt: number;
  lastClick: { t: number; p: Point } | null;
}

/**
 * Polygon / polyline: click (or tap) to add points; double-click, Enter, or clicking the first
 * point closes a polygon; Backspace removes the last point; Escape cancels. `settings.shape.polygonClosed`
 * picks polygon vs polyline.
 */
export function createPolygonTool(): Tool {
  let s: Session | null = null;
  let down: { pageId: string; client: { x: number; y: number }; t: number } | null = null;
  let panning = false;
  const pan = createPan();

  const showPreview = (): void => {
    if (!s) return;
    const pts = s.hover ? [...s.points, s.hover] : s.points;
    if (pts.length < 2) {
      // Nothing drawable yet: make sure no stale preview is left behind.
      store().cancelPreview();
      return;
    }
    const kind = s.closed ? 'polygon' : 'polyline';
    previewObject(
      makePointsShape({ id: s.id, pageId: s.pageId, style: currentShapeStyle(kind), createdAt: s.createdAt }, kind, pts),
    );
  };

  const cancel = (): void => {
    if (s) store().cancelPreview();
    s = null;
    down = null;
    panning = false;
    pan.end();
  };

  const finish = (): void => {
    if (!s) return;
    const points = polyFinish(s.points, s.closed);
    if (!points) {
      cancel();
      return;
    }
    s.hover = null;
    s.points = points;
    showPreview();
    const id = s.id;
    s = null;
    store().commit(drawSettings().shape.polygonClosed ? 'Add polygon' : 'Add polyline', (doc) => doc);
    afterCreate(id);
  };

  const addClick = (pageId: string, pt: Point, t: number, scale: number, coarse: boolean): void => {
    if (!s) {
      s = {
        pageId,
        id: nanoid(),
        points: [],
        hover: null,
        closed: drawSettings().shape.polygonClosed,
        createdAt: Date.now(),
        lastClick: null,
      };
    }
    if (s.pageId !== pageId) return;
    const double = isDoubleClick(s.lastClick, t, pt, DOUBLE_MS, (CLOSE_PX_COARSE / scale) * 0.6);
    const res = polyClick(
      s.points,
      pt,
      { closed: s.closed, closeTol: (coarse ? CLOSE_PX_COARSE : CLOSE_PX) / scale, dupTol: DUP_PX / scale },
      double,
    );
    s.points = res.points;
    s.lastClick = { t, p: pt };
    if (res.outcome === 'finish') finish();
    else showPreview();
  };

  return {
    id: POLYGON_TOOL_ID,
    cursor: 'crosshair',
    onActivate: () => setDrawTouchCapture(true),
    onDeactivate: () => {
      cancel();
      setDrawTouchCapture(false);
    },
    onHover: (e) => {
      notePointer(e.pointerType);
      if (!s || s.pageId !== e.pageId) return;
      s.hover = e.point;
      showPreview();
    },
    onPointerDown: (e) => {
      if (actionFor(e) === 'pan') {
        pan.start(e);
        panning = true;
        return true;
      }
      down = { pageId: e.pageId, client: { x: e.clientX, y: e.clientY }, t: e.native.timeStamp };
      return true;
    },
    onPointerMove: (e, host) => {
      if (panning) pan.move(e, host);
      else if (s && s.pageId === e.pageId && e.pointerType !== 'touch') {
        s.hover = e.point;
        showPreview();
      }
    },
    onPointerUp: (e) => {
      if (panning) {
        panning = false;
        pan.end();
        return;
      }
      if (!down) return;
      const d = down;
      down = null;
      if (d.pageId !== e.pageId) return;
      addClick(e.pageId, e.point, e.native.timeStamp, e.scale, e.pointerType === 'touch');
    },
    onPointerCancel: () => {
      down = null;
      panning = false;
      pan.end();
    },
    onKeyDown: (e) => {
      if (!s) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        finish();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        s.points = polyBackspace(s.points);
        if (s.points.length === 0) cancel();
        else showPreview();
      }
    },
  };
}
