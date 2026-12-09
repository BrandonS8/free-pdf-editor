import { useEditorStore } from '../../../model/store';
import { textStrings } from '../../text/strings';
import { fillAllFromProfile } from './fill';
import { useFormsStore } from './formsStore';
import { useProfileStore } from './profileStore';

/** Small floating controls for forms: highlight fields, autofill from profile, edit profile. */
export function FormsToolbar() {
  const highlight = useFormsStore((s) => s.highlight);
  const hasFields = useFormsStore((s) => Object.values(s.fields).some((f) => f.length > 0));
  const hasTargets = useFormsStore((s) => Object.values(s.targets).some((t) => t.length > 0));
  const tool = useEditorStore((s) => s.ui.tool);
  if (!hasFields && !hasTargets) return null;
  const btn = 'rounded px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-700';
  return (
    <div
      role="toolbar"
      aria-label={textStrings.fieldsToolbar}
      data-text-ui
      className="pointer-events-auto absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow dark:border-slate-700 dark:bg-slate-800/95"
      onMouseDown={(e) => e.preventDefault()}
    >
      {hasFields && (
        <label className="flex items-center gap-1 px-1 text-xs">
          <input type="checkbox" checked={highlight} onChange={(e) => useFormsStore.getState().setHighlight(e.target.checked)} />
          {textStrings.highlightFields}
        </label>
      )}
      {hasTargets && (
        <button type="button" className={btn} onClick={() => fillAllFromProfile()} data-active={tool === 'text'}>
          {textStrings.fillAll}
        </button>
      )}
      <button type="button" className={btn} onClick={() => useProfileStore.getState().openDialog(true)}>
        {textStrings.profile}
      </button>
    </div>
  );
}
