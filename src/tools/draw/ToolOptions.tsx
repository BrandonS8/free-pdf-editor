import { useEffect } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import { ColorPicker } from './ColorPicker';
import { Chip, Divider, Group, Range } from './controls';
import { ERASER_TOOL_ID } from './eraserTool';
import { HIGHLIGHTER_TOOL_ID, PEN_TOOL_ID } from './inkTool';
import { useDrawSettings } from './settings';
import { drawStrings as t } from './strings';
import {
  ARROW_TOOL_ID,
  CALLOUT_TOOL_ID,
  CLOUD_TOOL_ID,
  ELLIPSE_TOOL_ID,
  LINE_TOOL_ID,
  POLYGON_TOOL_ID,
  RECT_TOOL_ID,
} from './shapeTools';

const SHAPE_TOOLS: ReadonlySet<string> = new Set([
  RECT_TOOL_ID,
  ELLIPSE_TOOL_ID,
  LINE_TOOL_ID,
  ARROW_TOOL_ID,
  POLYGON_TOOL_ID,
  CLOUD_TOOL_ID,
  CALLOUT_TOOL_ID,
]);

/** Ids of every tool this options bar serves. */
export const DRAW_TOOL_IDS: readonly string[] = [PEN_TOOL_ID, HIGHLIGHTER_TOOL_ID, ERASER_TOOL_ID, ...SHAPE_TOOLS];

export const isDrawTool = (id: string): boolean => DRAW_TOOL_IDS.includes(id);

function InkOptions({ mode }: { mode: 'pen' | 'highlighter' }) {
  const cfg = useDrawSettings((s) => (mode === 'pen' ? s.pen : s.highlighter));
  const merge = useDrawSettings((s) => s.mergeStrokes);
  const smoothing = useDrawSettings((s) => s.smoothing);
  const set = useDrawSettings((s) => (mode === 'pen' ? s.setPen : s.setHighlighter));
  return (
    <>
      <ColorPicker label={t.options.color} value={cfg.color} onChange={(c) => c && set({ color: c })} />
      <Range
        label={t.options.width}
        value={cfg.width}
        min={mode === 'pen' ? 0.5 : 4}
        max={mode === 'pen' ? 24 : 48}
        step={0.5}
        unit="pt"
        onInput={(v) => set({ width: v })}
      />
      <Range
        label={t.options.opacity}
        value={Math.round(cfg.opacity * 100)}
        min={10}
        max={100}
        unit="%"
        onInput={(v) => set({ opacity: v / 100 })}
      />
      <Range
        label={t.options.smoothing}
        value={Math.round(smoothing * 100)}
        min={0}
        max={100}
        unit="%"
        onInput={(v) => useDrawSettings.getState().setGlobal({ smoothing: v / 100 })}
      />
      {mode === 'pen' ? (
        <Chip
          label={t.options.mergeStrokes}
          title={t.options.mergeStrokesHint}
          pressed={merge}
          onClick={() => useDrawSettings.getState().setGlobal({ mergeStrokes: !merge })}
        />
      ) : (
        <span className="shrink-0 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{t.options.straightHint}</span>
      )}
    </>
  );
}

function EraserOptions() {
  const eraser = useDrawSettings((s) => s.eraser);
  const setEraser = useDrawSettings((s) => s.setEraser);
  return (
    <>
      <Group label={t.options.eraserMode}>
        <Chip label={t.options.eraseObject} pressed={eraser.mode === 'object'} onClick={() => setEraser({ mode: 'object' })} />
        <Chip label={t.options.eraseStroke} pressed={eraser.mode === 'stroke'} onClick={() => setEraser({ mode: 'stroke' })} />
      </Group>
      <Range label={t.options.eraserSize} value={eraser.size} min={6} max={60} unit="px" onInput={(v) => setEraser({ size: v })} />
    </>
  );
}

function ShapeOptions({ tool }: { tool: string }) {
  const s = useDrawSettings((st) => st.shape);
  const sticky = useDrawSettings((st) => st.sticky);
  const set = useDrawSettings((st) => st.setShape);
  const open = tool === LINE_TOOL_ID || tool === ARROW_TOOL_ID || (tool === POLYGON_TOOL_ID && !s.polygonClosed);
  return (
    <>
      <ColorPicker label={t.options.strokeColor} value={s.stroke} onChange={(c) => c && set({ stroke: c })} />
      {!open && (
        <ColorPicker label={t.options.fillColor} value={s.fill} allowNone onChange={(c) => set({ fill: c })} />
      )}
      <Range
        label={t.options.strokeWidth}
        value={s.strokeWidth}
        min={0}
        max={24}
        step={0.5}
        unit="pt"
        onInput={(v) => set({ strokeWidth: v })}
      />
      <Range
        label={t.options.opacity}
        value={Math.round(s.opacity * 100)}
        min={10}
        max={100}
        unit="%"
        onInput={(v) => set({ opacity: v / 100 })}
      />
      <Group label={t.options.dash}>
        <Chip label={t.options.solid} pressed={s.dash === 'solid'} onClick={() => set({ dash: 'solid' })} />
        <Chip label={t.options.dashed} pressed={s.dash === 'dashed'} onClick={() => set({ dash: 'dashed' })} />
        <Chip label={t.options.dotted} pressed={s.dash === 'dotted'} onClick={() => set({ dash: 'dotted' })} />
      </Group>
      {tool === RECT_TOOL_ID && (
        <Range
          label={t.options.cornerRadius}
          value={s.cornerRadius}
          min={0}
          max={40}
          unit="pt"
          onInput={(v) => set({ cornerRadius: v })}
        />
      )}
      {tool === ARROW_TOOL_ID && (
        <Group label={t.options.arrowhead}>
          <Chip label={t.options.arrowEnd} pressed={s.arrowhead === 'end'} onClick={() => set({ arrowhead: 'end' })} />
          <Chip label={t.options.arrowBoth} pressed={s.arrowhead === 'both'} onClick={() => set({ arrowhead: 'both' })} />
        </Group>
      )}
      {tool === POLYGON_TOOL_ID && (
        <>
          <Group label={t.options.shape}>
            <Chip label={t.options.closed} pressed={s.polygonClosed} onClick={() => set({ polygonClosed: true })} />
            <Chip label={t.options.open} pressed={!s.polygonClosed} onClick={() => set({ polygonClosed: false })} />
          </Group>
          <span className="hidden shrink-0 whitespace-nowrap text-xs text-slate-500 lg:inline dark:text-slate-400">
            {t.options.polygonHint}
          </span>
        </>
      )}
      <Chip
        label={t.options.sticky}
        title={t.options.stickyHint}
        pressed={sticky}
        onClick={() => useDrawSettings.getState().setGlobal({ sticky: !sticky })}
      >
        {sticky ? <Lock size={16} aria-hidden="true" /> : <LockOpen size={16} aria-hidden="true" />}
        {t.options.sticky}
      </Chip>
    </>
  );
}

/**
 * Compact options bar for the drawing tools. Mount it directly under the toolbar; it renders
 * nothing unless a pen / highlighter / eraser / shape tool is active. Scrolls horizontally on
 * narrow screens.
 */
export function ToolOptions() {
  const tool = useEditorStore((s) => s.ui.tool);
  const palm = useDrawSettings((s) => s.palmRejection);

  // Double-clicking the active tool's palette icon toggles "keep tool" for shape tools.
  useEffect(() => {
    if (!SHAPE_TOOLS.has(tool)) return;
    const onDbl = (e: MouseEvent): void => {
      const btn = e.target instanceof Element ? e.target.closest('[data-testid="tool-palette"] button') : null;
      if (btn?.getAttribute('aria-pressed') === 'true') {
        const st = useDrawSettings.getState();
        st.setGlobal({ sticky: !st.sticky });
      }
    };
    document.addEventListener('dblclick', onDbl);
    return () => document.removeEventListener('dblclick', onDbl);
  }, [tool]);

  if (!isDrawTool(tool)) return null;
  return (
    <div
      role="toolbar"
      aria-label={t.options.label}
      data-testid="tool-options"
      className="safe-x flex shrink-0 items-center gap-3 overflow-x-auto border-b border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800/60"
    >
      {tool === PEN_TOOL_ID && <InkOptions mode="pen" />}
      {tool === HIGHLIGHTER_TOOL_ID && <InkOptions mode="highlighter" />}
      {tool === ERASER_TOOL_ID && <EraserOptions />}
      {SHAPE_TOOLS.has(tool) && <ShapeOptions tool={tool} />}
      <Divider />
      <Chip
        label={t.options.palmRejection}
        title={t.options.palmRejectionHint}
        pressed={palm}
        onClick={() => useDrawSettings.getState().setGlobal({ palmRejection: !palm })}
      />
    </div>
  );
}
