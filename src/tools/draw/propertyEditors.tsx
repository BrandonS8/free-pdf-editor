import { useEditorStore } from '../../model/store';
import type { EditorObject, InkObject, ShapeObject } from '../../model/types';
import { isInk, isShape } from '../../model/types';
import { registerPropertyEditor } from '../../features/overlay/propertyRegistry';
import type { PropertyEditorProps } from '../../features/overlay/propertyRegistry';
import { isOpenShape } from '../../core/shapes';
import { ColorPicker } from './ColorPicker';
import { Chip, Group, Range } from './controls';
import { withStrokes } from './ink';
import { dashPattern, dashStyleOf } from './settings';
import type { DashStyle } from './settings';
import { drawStrings as t } from './strings';
import { vertexHandlesFor } from './vertexHandles';

/**
 * Property editors for ink and shape objects. Discrete controls commit one undo step per click;
 * continuous ones (sliders, the colour dialog) `preview` while dragging and `commit` once on release.
 */

type PatchFn = (o: EditorObject) => EditorObject;

/** Apply `fn` to the given objects as a live preview or as one undoable step. */
export function editObjects(ids: readonly string[], fn: PatchFn, commit: boolean, label: string): void {
  const st = useEditorStore.getState();
  const map = (doc: ReturnType<typeof useEditorStore.getState>['doc']) => {
    let objects = doc.objects;
    for (const id of ids) {
      const cur = doc.objects[id];
      if (!cur || cur.locked) continue;
      const next = fn(cur);
      if (next === cur) continue;
      if (objects === doc.objects) objects = { ...doc.objects };
      objects[id] = next;
    }
    return objects === doc.objects ? doc : { ...doc, objects };
  };
  if (commit) st.commit(label, map);
  else st.preview(map);
}

const idsOf = (objs: readonly EditorObject[]): string[] => objs.map((o) => o.id);

/** Rescale the dash pattern with the stroke width so dashed lines keep their look. */
function withStrokeWidth(o: ShapeObject, w: number): ShapeObject {
  return { ...o, strokeWidth: w, dash: dashPattern(dashStyleOf(o.dash, o.strokeWidth), w) };
}

// ---- ink --------------------------------------------------------------------------------

function InkEditor({ objects }: PropertyEditorProps) {
  const inks = objects.filter(isInk);
  const first = inks[0];
  if (!first) return null;
  const ids = idsOf(inks);
  const setColor = (color: string | null, commit: boolean): void => {
    if (!color) return;
    editObjects(ids, (o) => (isInk(o) ? { ...o, color } : o), commit, 'Change color');
  };
  const setWidth = (width: number, commit: boolean): void =>
    editObjects(ids, (o) => (isInk(o) ? withStrokes({ ...o, width } as InkObject, o.points) : o), commit, 'Change width');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <ColorPicker label={t.options.color} value={first.color} onChange={setColor} />
      </div>
      <Range
        label={t.options.width}
        value={first.width}
        min={first.mode === 'highlighter' ? 4 : 0.5}
        max={first.mode === 'highlighter' ? 48 : 24}
        step={0.5}
        unit="pt"
        onInput={(v) => setWidth(v, false)}
        onCommit={(v) => setWidth(v, true)}
      />
    </div>
  );
}

// ---- shape ------------------------------------------------------------------------------

function ShapeEditor({ objects }: PropertyEditorProps) {
  const shapes = objects.filter(isShape);
  const first = shapes[0];
  if (!first) return null;
  const ids = idsOf(shapes);
  const edit = (fn: (o: ShapeObject) => ShapeObject, commit: boolean, label: string): void =>
    editObjects(ids, (o) => (isShape(o) ? fn(o) : o), commit, label);

  const allOpen = shapes.every((o) => isOpenShape(o.shape));
  const allRound = shapes.every((o) => o.shape === 'roundRect');
  const allArrows = shapes.every((o) => o.shape === 'arrow' || o.shape === 'doubleArrow');
  const dashStyle = dashStyleOf(first.dash, first.strokeWidth);
  const setDash = (style: DashStyle): void =>
    edit((o) => ({ ...o, dash: dashPattern(style, o.strokeWidth) }), true, 'Change line style');
  const hasHandles = shapes.length === 1 && vertexHandlesFor(first) !== null;
  const radius = first.cornerRadius ?? Math.round(Math.min(first.w, first.h) * 0.15);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <ColorPicker
          label={t.options.strokeColor}
          value={first.stroke}
          onChange={(c, commit) => c && edit((o) => ({ ...o, stroke: c }), commit, 'Change stroke color')}
        />
        {!allOpen && (
          <ColorPicker
            label={t.options.fillColor}
            value={first.fill}
            allowNone
            onChange={(c, commit) => edit((o) => ({ ...o, fill: c }), commit, 'Change fill')}
          />
        )}
      </div>
      <Range
        label={t.options.strokeWidth}
        value={first.strokeWidth}
        min={0}
        max={24}
        step={0.5}
        unit="pt"
        onInput={(v) => edit((o) => withStrokeWidth(o, v), false, 'Change width')}
        onCommit={(v) => edit((o) => withStrokeWidth(o, v), true, 'Change width')}
      />
      <Group label={t.options.dash}>
        <Chip label={t.options.solid} pressed={dashStyle === 'solid'} onClick={() => setDash('solid')} />
        <Chip label={t.options.dashed} pressed={dashStyle === 'dashed'} onClick={() => setDash('dashed')} />
        <Chip label={t.options.dotted} pressed={dashStyle === 'dotted'} onClick={() => setDash('dotted')} />
      </Group>
      {allRound && (
        <Range
          label={t.options.cornerRadius}
          value={radius}
          min={0}
          max={Math.max(1, Math.round(Math.min(first.w, first.h) / 2))}
          unit="pt"
          onInput={(v) => edit((o) => ({ ...o, cornerRadius: v }), false, 'Change corner radius')}
          onCommit={(v) => edit((o) => ({ ...o, cornerRadius: v }), true, 'Change corner radius')}
        />
      )}
      {allArrows && (
        <Group label={t.options.arrowhead}>
          <Chip
            label={t.options.arrowEnd}
            pressed={first.shape === 'arrow'}
            onClick={() => edit((o) => ({ ...o, shape: 'arrow' }), true, 'Change arrowheads')}
          />
          <Chip
            label={t.options.arrowBoth}
            pressed={first.shape === 'doubleArrow'}
            onClick={() => edit((o) => ({ ...o, shape: 'doubleArrow' }), true, 'Change arrowheads')}
          />
        </Group>
      )}
      {hasHandles && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {first.shape === 'callout' ? t.props.leaderHint : t.props.pointsHint}
        </p>
      )}
    </div>
  );
}

/** Register the ink and shape property editors (idempotent: re-registering replaces by id). */
export function registerDrawPropertyEditors(): void {
  registerPropertyEditor('ink', 'draw-ink', InkEditor);
  registerPropertyEditor('shape', 'draw-shape', ShapeEditor);
}
