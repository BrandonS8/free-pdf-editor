import { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BringToFront,
  Copy,
  Lock,
  SendToBack,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useEditorStore } from '../../model/store';
import type { EditorObject } from '../../model/types';
import {
  deleteSelection,
  duplicateSelection,
  reorderSelection,
  setSelectionOpacity,
  toggleLockSelection,
} from '../../tools/commands';
import { IconButton } from '../../ui/IconButton';
import { strings } from '../../ui/strings';
import { getPropertyEditors } from './propertyRegistry';

/**
 * Floating properties panel for the current selection: a card at the top-right on desktop, a
 * bottom sheet on phones. Type-specific sections come from `registerPropertyEditor`.
 */
export function PropertiesPanel() {
  const selection = useEditorStore((s) => s.ui.selection);
  const objects = useEditorStore((s) => s.doc.objects);
  const selected = useMemo(
    () => selection.map((id) => objects[id]).filter((o): o is EditorObject => !!o),
    [selection, objects],
  );
  if (selected.length === 0) return null;

  const types = new Set(selected.map((o) => o.type));
  const sameType = types.size === 1 ? selected[0]!.type : null;
  const editors = sameType ? getPropertyEditors(sameType) : [];
  const allLocked = selected.every((o) => o.locked);
  const opacity = Math.round((selected.reduce((a, o) => a + o.opacity, 0) / selected.length) * 100);
  const title = sameType ? strings.props.types[sameType] : strings.props.selected(selected.length);

  const commitOpacity = (v: number): void => setSelectionOpacity(v / 100, true);

  return (
    <aside
      role="region"
      aria-label={strings.props.label}
      data-testid="properties-panel"
      className="fixed inset-x-0 bottom-[var(--dock-h,0px)] z-20 max-h-[60dvh] overflow-y-auto rounded-t-xl border border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-xl md:absolute md:inset-x-auto md:right-4 md:top-4 md:bottom-auto md:w-64 md:rounded-xl dark:border-slate-700 dark:bg-slate-800"
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold">{title}</div>
        <IconButton label={strings.props.close} onClick={() => useEditorStore.getState().select([])} className="-mr-1 size-8 md:size-7">
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>

      <label className="mb-2 flex items-center gap-2 text-sm">
        <span className="w-16 shrink-0 text-slate-600 dark:text-slate-300">{strings.props.opacity}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={opacity}
          aria-label={strings.props.opacity}
          className="min-w-0 flex-1"
          onChange={(e) => setSelectionOpacity(Number(e.target.value) / 100, false)}
          onPointerUp={(e) => commitOpacity(Number(e.currentTarget.value))}
          onKeyUp={(e) => commitOpacity(Number(e.currentTarget.value))}
          onBlur={(e) => commitOpacity(Number(e.currentTarget.value))}
        />
        <span className="w-9 text-right tabular-nums text-slate-600 dark:text-slate-300">{opacity}%</span>
      </label>

      <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label={strings.props.arrange}>
        <IconButton label={allLocked ? strings.props.unlock : strings.props.lock} pressed={allLocked} onClick={toggleLockSelection}>
          {allLocked ? <Lock size={18} aria-hidden="true" /> : <Unlock size={18} aria-hidden="true" />}
        </IconButton>
        <IconButton label={strings.props.duplicate} onClick={duplicateSelection}>
          <Copy size={18} aria-hidden="true" />
        </IconButton>
        <IconButton label={strings.props.delete} disabled={allLocked} onClick={deleteSelection}>
          <Trash2 size={18} aria-hidden="true" />
        </IconButton>
        <span className="mx-1 h-6 w-px bg-slate-200 dark:bg-slate-600" aria-hidden="true" />
        <IconButton label={strings.props.bringToFront} onClick={() => reorderSelection('front')}>
          <BringToFront size={18} aria-hidden="true" />
        </IconButton>
        <IconButton label={strings.props.bringForward} onClick={() => reorderSelection('forward')}>
          <ArrowUp size={18} aria-hidden="true" />
        </IconButton>
        <IconButton label={strings.props.sendBackward} onClick={() => reorderSelection('backward')}>
          <ArrowDown size={18} aria-hidden="true" />
        </IconButton>
        <IconButton label={strings.props.sendToBack} onClick={() => reorderSelection('back')}>
          <SendToBack size={18} aria-hidden="true" />
        </IconButton>
      </div>

      {editors.map(({ id, Component }) => (
        <div key={id} className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700">
          <Component objects={selected} />
        </div>
      ))}
    </aside>
  );
}
