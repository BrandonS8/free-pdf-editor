import { Circle, Cloud, Eraser, Highlighter, MessageSquare, Minus, MoveUpRight, Pen, Pentagon, Square } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getToolDef, registerTool } from '../registry';
import type { Tool, ToolGroup } from '../types';
import { createEraserTool, ERASER_TOOL_ID } from './eraserTool';
import { createInkTool, HIGHLIGHTER_TOOL_ID, PEN_TOOL_ID } from './inkTool';
import { createPolygonTool } from './polygonTool';
import { registerDrawPropertyEditors } from './propertyEditors';
import {
  ARROW_TOOL_ID,
  CALLOUT_TOOL_ID,
  CLOUD_TOOL_ID,
  ELLIPSE_TOOL_ID,
  LINE_TOOL_ID,
  POLYGON_TOOL_ID,
  RECT_TOOL_ID,
  createArrowTool,
  createCalloutTool,
  createCloudTool,
  createEllipseTool,
  createLineTool,
  createRectTool,
} from './shapeTools';
import { drawStrings } from './strings';
import { registerVertexHandles } from './vertexHandles';

export { ToolOptions, DRAW_TOOL_IDS, isDrawTool } from './ToolOptions';
export { useDrawSettings, drawSettings, DEFAULT_SETTINGS } from './settings';
export type { DrawSettings } from './settings';
export { drawStrings } from './strings';

interface DrawToolSpec {
  id: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  group: ToolGroup;
  create: () => Tool;
}

const SPECS: Omit<DrawToolSpec, 'group'>[] = [
  { id: PEN_TOOL_ID, label: drawStrings.tools.pen, icon: Pen, shortcut: 'p', create: () => createInkTool('pen') },
  {
    id: HIGHLIGHTER_TOOL_ID,
    label: drawStrings.tools.highlighter,
    icon: Highlighter,
    shortcut: 'i',
    create: () => createInkTool('highlighter'),
  },
  { id: ERASER_TOOL_ID, label: drawStrings.tools.eraser, icon: Eraser, shortcut: 'e', create: createEraserTool },
  { id: RECT_TOOL_ID, label: drawStrings.tools.rect, icon: Square, shortcut: 'r', create: createRectTool },
  { id: ELLIPSE_TOOL_ID, label: drawStrings.tools.ellipse, icon: Circle, shortcut: 'o', create: createEllipseTool },
  { id: LINE_TOOL_ID, label: drawStrings.tools.line, icon: Minus, shortcut: 'l', create: createLineTool },
  { id: ARROW_TOOL_ID, label: drawStrings.tools.arrow, icon: MoveUpRight, shortcut: 'a', create: createArrowTool },
  { id: POLYGON_TOOL_ID, label: drawStrings.tools.polygon, icon: Pentagon, create: createPolygonTool },
  { id: CLOUD_TOOL_ID, label: drawStrings.tools.cloud, icon: Cloud, create: createCloudTool },
  { id: CALLOUT_TOOL_ID, label: drawStrings.tools.callout, icon: MessageSquare, create: createCalloutTool },
];

/**
 * Register the drawing tools (pen, highlighter, eraser, rect, ellipse, line, arrow, polygon /
 * polyline, cloud, callout), the vertex-handle provider for the select tool, and the ink/shape
 * property editors. Idempotent.
 */
export function registerDrawTools(): void {
  for (const spec of SPECS) {
    if (!getToolDef(spec.id)) registerTool({ ...spec, group: 'draw' });
  }
  registerVertexHandles();
  registerDrawPropertyEditors();
}
