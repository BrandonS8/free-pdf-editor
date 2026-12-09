import { Highlighter, ImagePlus, Link2, StickyNote, Stamp, Strikethrough, Underline, Waves } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { registerAnnotatePropertyEditors } from '../../features/annotations/propertyEditors';
import { annotStrings as s } from '../../features/annotations/strings';
import type { MarkupKind } from '../../model/types';
import { getToolDef, registerTool } from '../registry';
import { createMarkupTool, MARKUP_TOOL_IDS } from './markupTools';
import {
  IMAGE_TOOL_ID,
  LINK_TOOL_ID,
  NOTE_TOOL_ID,
  STAMP_TOOL_ID,
  createImageTool,
  createLinkTool,
  createNoteTool,
  createStampTool,
} from './simpleTools';

export { MARKUP_TOOL_IDS, markupKindOfTool } from './markupTools';
export { IMAGE_TOOL_ID, LINK_TOOL_ID, NOTE_TOOL_ID, STAMP_TOOL_ID } from './simpleTools';

interface Spec {
  id: string;
  label: string;
  icon: LucideIcon;
  shortcut: string;
  create: () => ReturnType<typeof createNoteTool>;
}

const markupSpec = (kind: MarkupKind, label: string, icon: LucideIcon, shortcut: string): Spec => ({
  id: MARKUP_TOOL_IDS[kind],
  label,
  icon,
  shortcut,
  create: () => createMarkupTool(kind),
});

// Shortcuts avoid the ones taken elsewhere (v h p i e r o l a t s x w d).
const SPECS: Spec[] = [
  markupSpec('highlight', s.tools.highlight, Highlighter, 'y'),
  markupSpec('underline', s.tools.underline, Underline, 'u'),
  markupSpec('strike', s.tools.strike, Strikethrough, 'k'),
  markupSpec('squiggly', s.tools.squiggly, Waves, 'q'),
  { id: NOTE_TOOL_ID, label: s.tools.note, icon: StickyNote, shortcut: 'n', create: createNoteTool },
  { id: STAMP_TOOL_ID, label: s.tools.stamp, icon: Stamp, shortcut: 'm', create: createStampTool },
  { id: IMAGE_TOOL_ID, label: s.tools.image, icon: ImagePlus, shortcut: 'g', create: createImageTool },
  { id: LINK_TOOL_ID, label: s.tools.link, icon: Link2, shortcut: 'b', create: createLinkTool },
];

/**
 * Register the annotation tools (text markup, sticky note, stamp, image, link) and the markup /
 * note / stamp / image / link sections of the properties panel. Idempotent.
 *
 * Also mount `<AnnotateHost />` and `<AnnotateToolOptions />` (features/annotations) in the editor
 * shell, and `<CommentsPanel />` as a sidebar tab.
 */
export function registerAnnotateTools(): void {
  for (const spec of SPECS) {
    if (!getToolDef(spec.id)) registerTool({ ...spec, group: 'annotate' });
  }
  registerAnnotatePropertyEditors();
}
