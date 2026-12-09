import { useEditorStore } from '../../model/store';
import { TextControls } from './TextControls';
import { textStrings } from './strings';
import { useTextStore } from './textStore';

/**
 * Format bar: shown while the text tool is active or a text box is being edited. It is an in-flow
 * row in the toolbar's option area (a bottom sheet in the mobile dock), so it never covers the
 * toolbar or the page. With the select tool, selected text is formatted from the properties panel,
 * which hosts the same controls.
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
      data-testid="text-format-bar"
      className="safe-x max-h-[40dvh] shrink-0 overflow-y-auto md:max-h-none md:overflow-visible [&>div]:flex-row [&>div]:flex-wrap [&>div]:items-center [&>div]:gap-x-4 border-b border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800/60"
      onMouseDown={(e) => {
        const t = e.target as HTMLElement;
        if (!t.closest('input,select,textarea')) e.preventDefault(); // keep the editor's focus/selection
      }}
    >
      <TextControls />
    </div>
  );
}
