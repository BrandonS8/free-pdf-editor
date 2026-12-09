import { ALargeSmall, Eraser, ShieldX } from 'lucide-react';
import { registerContentPropertyEditors } from '../../features/content/propertyEditors';
import { contentStrings } from '../../features/content/strings';
import { getToolDef, registerTool } from '../registry';
import { createEditTextTool, EDIT_TEXT_TOOL_ID } from './editTextTool';
import { createRedactTool, createWhiteoutTool, REDACT_TOOL_ID, WHITEOUT_TOOL_ID } from './rectTools';

export { EDIT_TEXT_TOOL_ID, REDACT_TOOL_ID, WHITEOUT_TOOL_ID };

/**
 * Register the content-editing tools (Edit text `x`, Whiteout `w`, Redact `d`) and the property
 * editors for text edits, whiteouts and redactions. Idempotent.
 */
export function registerContentTools(): void {
  if (!getToolDef(EDIT_TEXT_TOOL_ID)) {
    registerTool({ id: EDIT_TEXT_TOOL_ID, label: contentStrings.tools.editText, icon: ALargeSmall, shortcut: 'x', group: 'text', create: createEditTextTool });
  }
  if (!getToolDef(WHITEOUT_TOOL_ID)) {
    registerTool({ id: WHITEOUT_TOOL_ID, label: contentStrings.tools.whiteout, icon: Eraser, shortcut: 'w', group: 'text', create: createWhiteoutTool });
  }
  if (!getToolDef(REDACT_TOOL_ID)) {
    registerTool({ id: REDACT_TOOL_ID, label: contentStrings.tools.redact, icon: ShieldX, shortcut: 'd', group: 'text', create: createRedactTool });
  }
  registerContentPropertyEditors();
}
