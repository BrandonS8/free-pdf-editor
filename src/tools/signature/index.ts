import { FileSignature } from 'lucide-react';
import { registerSignaturePropertyEditor } from '../../features/signatures/SignatureEditor';
import { sigStrings } from '../../features/signatures/strings';
import { getToolDef, registerTool } from '../registry';
import { createSignatureTool, SIGN_TOOL_ID } from './signatureTool';

export { SIGN_TOOL_ID } from './signatureTool';

/** Register the Sign tool and the signature properties section (idempotent). */
export function registerSignatureTools(): void {
  if (!getToolDef(SIGN_TOOL_ID)) {
    registerTool({
      id: SIGN_TOOL_ID,
      label: sigStrings.tool,
      icon: FileSignature,
      shortcut: 's',
      group: 'sign',
      create: createSignatureTool,
    });
  }
  registerSignaturePropertyEditor();
}
