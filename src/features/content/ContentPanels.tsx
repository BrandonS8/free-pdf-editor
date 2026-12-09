import { useEffect } from 'react';
import { useEditorStore } from '../../model/store';
import { useCoarsePointer } from '../overlay/useCoarsePointer';
import { useContentStore } from './contentStore';
import { EDIT_TEXT_TOOL_ID, REDACT_TOOL_ID, WHITEOUT_TOOL_ID } from './ids';
import { RedactPanel } from './RedactPanel';
import { ReplacePanel } from './ReplacePanel';
import { contentStrings as t } from './strings';

const card =
  'pointer-events-auto absolute left-2 top-2 z-20 max-w-[calc(100%-1rem)] rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow dark:border-slate-700 dark:bg-slate-800/95';

function WhiteoutPanel() {
  const w = useContentStore((s) => s.whiteout);
  const set = useContentStore((s) => s.setWhiteout);
  return (
    <div className={card} data-testid="whiteout-panel">
      <div className="mb-1 font-semibold">{t.whiteout.title}</div>
      <p className="mb-2 max-w-64 text-slate-600 dark:text-slate-300">{t.whiteout.hint}</p>
      <label className="mb-1 flex items-center gap-2">
        <input type="checkbox" checked={w.auto} onChange={(e) => set({ auto: e.target.checked })} />
        {t.whiteout.auto}
      </label>
      <label className="flex items-center gap-2">
        <span>{t.whiteout.color}</span>
        <input type="color" aria-label={t.whiteout.color} disabled={w.auto} className="size-7 rounded border border-slate-300 p-0.5 dark:border-slate-600" value={w.color} onChange={(e) => set({ color: e.target.value })} />
      </label>
    </div>
  );
}

/**
 * Mount once inside the editor's page area: tool side panels (Redact, Whiteout, Edit text hint)
 * and the Find & Replace panel (Ctrl/Cmd+H).
 */
export function ContentPanels() {
  const tool = useEditorStore((s) => s.ui.tool);
  const coarse = useCoarsePointer();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        const s = useContentStore.getState();
        s.setReplaceOpen(!s.replaceOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      {tool === REDACT_TOOL_ID && <RedactPanel />}
      {tool === WHITEOUT_TOOL_ID && <WhiteoutPanel />}
      {tool === EDIT_TEXT_TOOL_ID && (
        <div className={card} data-testid="edit-text-hint">
          {coarse ? t.editText.hintTouch : t.editText.hint}
        </div>
      )}
      <ReplacePanel />
    </>
  );
}
