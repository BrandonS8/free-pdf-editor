import { useEditorStore } from '../../model/store';
import { TextControls } from './TextControls';
import { textStrings } from './strings';
import { useTextStore } from './textStore';

/**
 * Floating format bar: shown while the text tool is active or a text box is being edited
 * (a bottom sheet on phones). With the select tool, selected text is formatted from the
 * properties panel, which hosts the same controls.
 */
export function TextFormatBar() {
  const tool = useEditorStore((s) => s.ui.tool);
  const editing = useTextStore((s) => s.editing !== null);
  if (tool !== 'text' && !editing) return null;
  return (
    <div
      role="toolbar"
      aria-label={textStrings.bar}
      data-text-ui
      className="fixed inset-x-0 bottom-0 z-20 max-h-[50dvh] overflow-y-auto rounded-t-xl border border-slate-200 bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-xl md:absolute md:inset-x-auto md:bottom-auto md:left-1/2 md:top-3 md:max-w-[min(56rem,calc(100%-20rem))] md:-translate-x-1/2 md:rounded-xl dark:border-slate-700 dark:bg-slate-800"
      onMouseDown={(e) => {
        const t = e.target as HTMLElement;
        if (!t.closest('input,select,textarea')) e.preventDefault(); // keep the editor's focus/selection
      }}
    >
      <TextControls />
    </div>
  );
}
