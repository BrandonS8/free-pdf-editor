import { beforeEach, describe, expect, it } from 'vitest';
import { emptyDoc } from '../../model/types';
import type { InkObject, Point, ShapeObject } from '../../model/types';
import { useEditorStore } from '../../model/store';
import type { Tool, ToolHostApi, ToolPointerEvent } from '../types';
import { beginHandleDrag, getHandleSet, registerHandleProvider } from '../select/handles';
import { createEraserTool } from './eraserTool';
import { resetPenSeen } from './input';
import { createInkTool } from './inkTool';
import { createPolygonTool } from './polygonTool';
import { useDrawSettings } from './settings';
import { createArrowTool, createRectTool } from './shapeTools';
import { beginVertexDrag, vertexHandleProvider, vertexHandlesFor } from './vertexHandles';

const host: ToolHostApi = { scrollBy: () => undefined };
const st = () => useEditorStore.getState();
const objs = () => Object.values(st().doc.objects);

function ev(p: Point, o: Partial<ToolPointerEvent> & { t?: number } = {}): ToolPointerEvent {
  const { t = 0, ...rest } = o;
  return {
    pageId: 'p1',
    page: { id: 'p1', source: null, sourceIndex: 0, width: 600, height: 800, rotation: 0 },
    point: p,
    scale: 1,
    pointerId: 1,
    pointerType: 'mouse',
    pressure: 0.5,
    button: 0,
    buttons: 1,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    clientX: p.x,
    clientY: p.y,
    handle: null,
    onText: false,
    samples: [{ point: p, pressure: 0.5, time: t }],
    target: null,
    native: { timeStamp: t } as PointerEvent,
    ...rest,
  };
}

function stroke(tool: Tool, pts: Point[], t0: number, extra: Partial<ToolPointerEvent> = {}): number {
  tool.onPointerDown?.(ev(pts[0]!, { t: t0, ...extra }), host);
  let t = t0;
  for (const p of pts.slice(1)) {
    t += 10;
    tool.onPointerMove?.(ev(p, { t, ...extra }), host);
  }
  tool.onPointerUp?.(ev(pts[pts.length - 1]!, { t: t + 10, ...extra }), host);
  return t + 10;
}

beforeEach(() => {
  localStorage.clear();
  useDrawSettings.getState().reset();
  resetPenSeen();
  st().loadDoc({ ...emptyDoc(), pages: [{ id: 'p1', source: null, sourceIndex: 0, width: 600, height: 800, rotation: 0 }] });
  st().setTool('pen');
});

describe('ink tool', () => {
  it('commits one InkObject per stroke with a box around the points', () => {
    const pen = createInkTool('pen');
    useDrawSettings.getState().setGlobal({ mergeStrokes: false });
    stroke(pen, [{ x: 10, y: 10 }, { x: 40, y: 20 }, { x: 70, y: 60 }], 0);
    expect(objs()).toHaveLength(1);
    const o = objs()[0] as InkObject;
    expect(o.type).toBe('ink');
    expect(o.points).toHaveLength(1);
    expect(o.x).toBeCloseTo(10 - o.width / 2);
    expect(o.y).toBeCloseTo(10 - o.width / 2);
    expect(o.points[0]![0]).toMatchObject({ x: 10, y: 10, p: 0.5 });
    expect(st().past).toHaveLength(1);
  });

  it('merges strokes made within 1.5 s into one object; later strokes start a new one', () => {
    const pen = createInkTool('pen');
    const t1 = stroke(pen, [{ x: 0, y: 0 }, { x: 20, y: 20 }], 0);
    stroke(pen, [{ x: 50, y: 50 }, { x: 80, y: 80 }], t1 + 500);
    expect(objs()).toHaveLength(1);
    expect((objs()[0] as InkObject).points).toHaveLength(2);
    expect(st().past).toHaveLength(2); // each stroke is its own undo step
    st().undo();
    expect((objs()[0] as InkObject).points).toHaveLength(1);
    st().redo();

    const t2 = 100000;
    stroke(pen, [{ x: 200, y: 200 }, { x: 220, y: 220 }], t2);
    expect(objs()).toHaveLength(2);
  });

  it('does not merge after the window or after an undo', () => {
    const pen = createInkTool('pen');
    const t1 = stroke(pen, [{ x: 0, y: 0 }, { x: 20, y: 20 }], 0);
    stroke(pen, [{ x: 50, y: 50 }, { x: 80, y: 80 }], t1 + 2000);
    expect(objs()).toHaveLength(2);
    st().undo();
    const t3 = stroke(pen, [{ x: 5, y: 5 }, { x: 9, y: 9 }], 5000);
    void t3;
    st().undo();
    stroke(pen, [{ x: 7, y: 7 }, { x: 19, y: 9 }], 5100);
    expect(objs()).toHaveLength(2);
  });

  it('highlighter: straight line with shift, multiply-mode ink at 40% opacity', () => {
    const hl = createInkTool('highlighter');
    stroke(hl, [{ x: 10, y: 10 }, { x: 40, y: 50 }, { x: 90, y: 12 }], 0, { shiftKey: true });
    const o = objs()[0] as InkObject;
    expect(o.mode).toBe('highlighter');
    expect(o.opacity).toBe(0.4);
    expect(o.points[0]).toHaveLength(2);
    expect(o.points[0]![1]).toMatchObject({ x: 90, y: 12 });
  });

  it('uses real pen pressure; touch is rejected into panning once a pen has been seen', () => {
    const pen = createInkTool('pen');
    stroke(pen, [{ x: 0, y: 0 }, { x: 30, y: 0 }], 0, {
      pointerType: 'pen',
      pressure: 0.9,
      samples: [{ point: { x: 30, y: 0 }, pressure: 0.9, time: 5 }],
    });
    expect((objs()[0] as InkObject).points[0]![0]!.p).toBe(0.9);
    const before = objs().length;
    stroke(pen, [{ x: 100, y: 100 }, { x: 150, y: 150 }], 10, { pointerType: 'touch' });
    expect(objs()).toHaveLength(before);
    useDrawSettings.getState().setGlobal({ palmRejection: false });
    stroke(pen, [{ x: 100, y: 100 }, { x: 150, y: 150 }], 5000, { pointerType: 'touch' });
    expect(objs().length).toBeGreaterThan(before);
  });

  it('escape cancels a stroke in progress', () => {
    const pen = createInkTool('pen');
    pen.onPointerDown?.(ev({ x: 1, y: 1 }), host);
    pen.onPointerMove?.(ev({ x: 9, y: 9 }), host);
    expect(objs()).toHaveLength(1); // live preview
    pen.onKeyDown?.(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(objs()).toHaveLength(0);
    expect(st().past).toHaveLength(0);
  });
});

describe('eraser tool', () => {
  const draw = (): void => {
    useDrawSettings.getState().setGlobal({ mergeStrokes: false });
    const pen = createInkTool('pen');
    stroke(pen, [{ x: 0, y: 100 }, { x: 100, y: 100 }, { x: 200, y: 100 }], 0);
  };

  it('object mode removes the touched ink as one undo step', () => {
    draw();
    const er = createEraserTool();
    stroke(er, [{ x: 100, y: 105 }, { x: 110, y: 105 }], 1000);
    expect(objs()).toHaveLength(0);
    st().undo();
    expect(objs()).toHaveLength(1);
  });

  it('stroke mode splits ink into new objects', () => {
    draw();
    useDrawSettings.getState().setEraser({ mode: 'stroke', size: 20 });
    const er = createEraserTool();
    stroke(er, [{ x: 100, y: 100 }, { x: 101, y: 100 }], 1000);
    const inks = objs() as InkObject[];
    expect(inks).toHaveLength(2);
    expect(new Set(inks.map((o) => o.id)).size).toBe(2);
    expect(st().past).toHaveLength(2); // draw + erase
    st().undo();
    expect(objs()).toHaveLength(1);
  });

  it('missing everything commits nothing', () => {
    draw();
    const er = createEraserTool();
    stroke(er, [{ x: 400, y: 400 }, { x: 410, y: 410 }], 1000);
    expect(objs()).toHaveLength(1);
    expect(st().past).toHaveLength(1);
  });
});

describe('shape tools', () => {
  it('rect: drag creates a shape, selects it, and returns to select', () => {
    const rect = createRectTool();
    stroke(rect, [{ x: 10, y: 10 }, { x: 110, y: 60 }], 0);
    const o = objs()[0] as ShapeObject;
    expect(o).toMatchObject({ shape: 'rect', x: 10, y: 10, w: 100, h: 50, fill: null });
    expect(st().ui.selection).toEqual([o.id]);
    expect(st().ui.tool).toBe('select');
  });

  it('sticky keeps the tool; shift makes squares; click makes a default shape', () => {
    useDrawSettings.getState().setGlobal({ sticky: true });
    const rect = createRectTool();
    st().setTool('rect');
    stroke(rect, [{ x: 10, y: 10 }, { x: 110, y: 40 }], 0, { shiftKey: true });
    expect(objs()[0]).toMatchObject({ w: 100, h: 100 });
    expect(st().ui.tool).toBe('rect');
    stroke(rect, [{ x: 300, y: 300 }], 100);
    expect(objs()).toHaveLength(2);
    expect(objs()[1]).toMatchObject({ w: 120, h: 80 });
  });

  it('rounded rect when the corner radius setting is above 0; arrow heads from settings', () => {
    useDrawSettings.getState().setShape({ cornerRadius: 8, arrowhead: 'both', dash: 'dashed', strokeWidth: 2 });
    stroke(createRectTool(), [{ x: 0, y: 0 }, { x: 50, y: 50 }], 0);
    expect(objs()[0]).toMatchObject({ shape: 'roundRect', cornerRadius: 8, dash: [8, 6] });
    stroke(createArrowTool(), [{ x: 0, y: 0 }, { x: 100, y: 7 }], 100, { shiftKey: true });
    const arrow = objs()[1] as ShapeObject;
    expect(arrow.shape).toBe('doubleArrow');
    expect(arrow.points![1]!.y).toBeCloseTo(0);
    expect(arrow).toMatchObject({ x: 0, y: 0, h: 0 });
  });
});

describe('polygon tool', () => {
  const click = (tool: Tool, p: Point, t: number): void => {
    tool.onPointerDown?.(ev(p, { t }), host);
    tool.onPointerUp?.(ev(p, { t: t + 20 }), host);
  };

  it('click points, click first point closes, creates one polygon', () => {
    const tool = createPolygonTool();
    st().setTool('polygon');
    click(tool, { x: 0, y: 0 }, 0);
    click(tool, { x: 100, y: 0 }, 1000);
    click(tool, { x: 100, y: 100 }, 2000);
    expect(objs()).toHaveLength(1); // live preview of the polygon
    click(tool, { x: 2, y: 2 }, 3000);
    const o = objs()[0] as ShapeObject;
    expect(o.shape).toBe('polygon');
    expect(o.points).toHaveLength(3);
    expect(st().past).toHaveLength(1);
    expect(st().ui.tool).toBe('select');
  });

  it('double click finishes a polyline; backspace removes a point; escape cancels', () => {
    useDrawSettings.getState().setShape({ polygonClosed: false });
    const tool = createPolygonTool();
    click(tool, { x: 0, y: 0 }, 0);
    click(tool, { x: 50, y: 50 }, 1000);
    click(tool, { x: 80, y: 20 }, 2000);
    tool.onKeyDown?.(new KeyboardEvent('keydown', { key: 'Backspace' }));
    click(tool, { x: 90, y: 90 }, 3000);
    click(tool, { x: 90, y: 90 }, 3100); // double
    const o = objs()[0] as ShapeObject;
    expect(o.shape).toBe('polyline');
    expect(o.points).toEqual([{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 90, y: 90 }]);

    st().loadDoc({ ...st().doc, objects: {} });
    st().setTool('polygon');
    click(tool, { x: 0, y: 0 }, 10000);
    click(tool, { x: 50, y: 50 }, 11000);
    tool.onKeyDown?.(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(objs()).toHaveLength(0);
    expect(st().past).toHaveLength(0);
  });

  it('Enter with too few points discards', () => {
    const tool = createPolygonTool();
    click(tool, { x: 0, y: 0 }, 0);
    click(tool, { x: 50, y: 50 }, 1000);
    tool.onKeyDown?.(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(objs()).toHaveLength(0);
  });
});

describe('vertex handles', () => {
  const poly = (): ShapeObject => ({
    id: 's',
    pageId: 'p1',
    type: 'shape',
    shape: 'polygon',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    opacity: 1,
    createdAt: 1,
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
    stroke: '#000',
    fill: null,
    strokeWidth: 2,
    dash: null,
  });

  it('exposes vertices and mid-edge handles; lines hide box handles', () => {
    const set = vertexHandlesFor(poly())!;
    expect(set.handles.filter((h) => h.kind === 'vertex')).toHaveLength(3);
    expect(set.handles.filter((h) => h.kind === 'mid')).toHaveLength(3);
    const line = { ...poly(), shape: 'line' as const, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] };
    expect(vertexHandlesFor(line)!.replaceBoxHandles).toBe(true);
    expect(vertexHandlesFor({ ...poly(), shape: 'rect' as const })).toBeNull();
  });

  it('dragging a vertex re-boxes the shape; a mid handle inserts a point', () => {
    const moved = beginVertexDrag(poly(), 'v:2')!.update({ x: 150, y: 120 }, { shift: false, alt: false }) as ShapeObject;
    expect(moved.points![2]).toEqual({ x: 150, y: 120 });
    expect(moved).toMatchObject({ x: 0, y: 0, w: 150, h: 120 });
    const added = beginVertexDrag(poly(), 'm:0')!.update({ x: 50, y: -20 }, { shift: false, alt: false }) as ShapeObject;
    expect(added.points).toHaveLength(4);
    expect(added.points![1]).toEqual({ x: 50, y: -20 });
    expect(added.y).toBe(-20);
  });

  it('line end points snap to 45 degrees with shift; callout moves only the tip', () => {
    const line: ShapeObject = { ...poly(), shape: 'line', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] };
    const l2 = beginVertexDrag(line, 'v:1')!.update({ x: 100, y: 8 }, { shift: true, alt: false }) as ShapeObject;
    expect(l2.points![1]!.y).toBeCloseTo(0);
    const callout: ShapeObject = { ...poly(), shape: 'callout', points: [{ x: 10, y: 150 }] };
    const c2 = beginVertexDrag(callout, 'v:0')!.update({ x: 30, y: 200 }, { shift: false, alt: false }) as ShapeObject;
    expect(c2.points).toEqual([{ x: 30, y: 200 }]);
    expect(c2).toMatchObject({ x: 0, y: 0, w: 100, h: 100 });
  });

  it('is reachable through the select-tool handle registry', () => {
    const off = registerHandleProvider(vertexHandleProvider);
    expect(getHandleSet(poly())).not.toBeNull();
    expect(beginHandleDrag(poly(), 'v:0')).not.toBeNull();
    expect(beginHandleDrag(poly(), 'nw')).toBeNull();
    off();
    expect(getHandleSet(poly())).toBeNull();
  });
});
