import { Type } from 'lucide-react';
import { initTextRuntime } from '../../features/text/runtime';
import { registerPropertyEditor } from '../../features/overlay/propertyRegistry';
import { TextPropertyEditor } from '../../features/text/TextPropertyEditor';
import { textStrings } from '../../features/text/strings';
import { getToolDef, registerTool } from '../registry';
import { createTextTool, TEXT_TOOL_ID } from './textTool';

export { TEXT_TOOL_ID };

/** Register the text tool, its property editor and runtime services (idempotent). */
export function registerTextTools(): void {
  initTextRuntime();
  registerPropertyEditor('text', 'text-format', TextPropertyEditor);
  if (!getToolDef(TEXT_TOOL_ID)) {
    registerTool({ id: TEXT_TOOL_ID, label: textStrings.tool, icon: Type, shortcut: 't', group: 'text', alsoIn: ['forms'], create: createTextTool });
  }
}
