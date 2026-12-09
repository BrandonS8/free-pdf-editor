import { Hand, MousePointer2 } from 'lucide-react';
import { strings } from '../ui/strings';
import { createHandTool, HAND_TOOL_ID } from './hand/handTool';
import { getToolDef, registerTool } from './registry';
import { createSelectTool, SELECT_TOOL_ID } from './select/selectTool';
import { registerSignatureTools } from './signature';
import { registerDrawTools } from './draw';
import { registerTextTools } from './text';
import { registerContentTools } from './content';
import { registerAnnotateTools } from './annotate';

/** Register the built-in tools (idempotent). Later milestones add theirs next to these. */
export function registerBuiltinTools(): void {
  if (!getToolDef(SELECT_TOOL_ID)) {
    registerTool({
      id: SELECT_TOOL_ID,
      label: strings.tools.select,
      icon: MousePointer2,
      shortcut: 'v',
      group: 'view',
      create: createSelectTool,
    });
  }
  if (!getToolDef(HAND_TOOL_ID)) {
    registerTool({
      id: HAND_TOOL_ID,
      label: strings.tools.hand,
      icon: Hand,
      shortcut: 'h',
      group: 'view',
      create: createHandTool,
    });
  }
  registerDrawTools();
  registerTextTools();
  registerContentTools();
  registerAnnotateTools();
  registerSignatureTools();
}
