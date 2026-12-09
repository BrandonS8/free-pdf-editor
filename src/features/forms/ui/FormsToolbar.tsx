import { useEditorStore } from '../../../model/store';
import { textStrings } from '../../text/strings';
import { fillAllFromProfile } from './fill';
import { useFormsStore } from './formsStore';
import { useProfileStore } from './profileStore';

const btn =
  'inline-flex min-h-10 shrink-0 items-center rounded-lg px-3 text-sm hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40 dark:hover:bg-slate-700';

/**
 * The forms controls (highlight fields, fill from profile, edit profile) as an inline fragment,
 * for the toolbar's Forms strip.
 */
export function FormsControls() {
  const highlight = useFormsStore((s) => s.highlight);
  const hasFields = useFormsStore((s) => Object.values(s.fields).some((f) => f.length > 0));
  const hasTargets = useFormsStore((s) => Object.values(s.targets).some((t) => t.length > 0));
  const tool = useEditorStore((s) => s.ui.tool);
  return (
    <>
      <label
        className={`flex min-h-10 shrink-0 items-center gap-1.5 px-2 text-sm ${hasFields ? '' : 'opacity-40'}`}
        title={hasFields ? textStrings.highlightFields : 'This document has no fillable fields'}
      >
        <input
          type="checkbox"
          disabled={!hasFields}
          checked={highlight}
          onChange={(e) => useFormsStore.getState().setHighlight(e.target.checked)}
        />
        {textStrings.highlightFields}
      </label>
      <button
        type="button"
        className={btn}
        disabled={!hasTargets}
        onClick={() => fillAllFromProfile()}
        data-active={tool === 'text'}
      >
        {textStrings.fillAll}
      </button>
      <button type="button" className={btn} onClick={() => useProfileStore.getState().openDialog(true)}>
        {textStrings.profile}
      </button>
    </>
  );
}

/** Floating variant of the forms controls (kept for hosts without the mode strip). */
export function FormsToolbar() {
  const hasFields = useFormsStore((s) => Object.values(s.fields).some((f) => f.length > 0));
  const hasTargets = useFormsStore((s) => Object.values(s.targets).some((t) => t.length > 0));
  if (!hasFields && !hasTargets) return null;
  return (
    <div
      role="toolbar"
      aria-label={textStrings.fieldsToolbar}
      data-text-ui
      className="pointer-events-auto absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow dark:border-slate-700 dark:bg-slate-800/95"
      onMouseDown={(e) => e.preventDefault()}
    >
      <FormsControls />
    </div>
  );
}
