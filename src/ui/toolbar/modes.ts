import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import {
  Ellipsis,
  FileStack,
  Eye,
  FileSignature,
  FormInput,
  Highlighter,
  PenLine,
  Type,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import { getToolDef, listTools } from '../../tools/registry';
import type { ToolDef, ToolGroup } from '../../tools/types';

export interface ModeDef {
  id: ToolGroup;
  label: string;
  icon: LucideIcon;
}

/** Toolbar modes in tab order. */
export const MODES: ModeDef[] = [
  { id: 'view', label: 'View', icon: Eye },
  { id: 'annotate', label: 'Annotate', icon: Highlighter },
  { id: 'draw', label: 'Draw', icon: PenLine },
  { id: 'text', label: 'Text & Edit', icon: Type },
  { id: 'forms', label: 'Forms', icon: FormInput },
  { id: 'sign', label: 'Sign', icon: FileSignature },
  { id: 'pages', label: 'Pages', icon: FileStack },
  { id: 'more', label: 'More', icon: Ellipsis },
];

/** Whether a tool is shown in a mode's strip. */
export const toolInMode = (def: ToolDef, mode: ToolGroup): boolean =>
  def.group === mode || (def.alsoIn?.includes(mode) ?? false);

export const toolsForMode = (tools: readonly ToolDef[], mode: ToolGroup): ToolDef[] =>
  tools.filter((t) => toolInMode(t, mode));

interface ModeState {
  mode: ToolGroup;
  /** Tool a mode click just selected: the tool->mode sync must not bounce back for it. */
  syncedTool: string | null;
}

export const useModeStore = create<ModeState>()(() => ({ mode: 'view', syncedTool: null }));

/** Select a mode; switch to its first tool only if the current tool is not part of it. */
export function selectMode(mode: ToolGroup): void {
  const st = useEditorStore.getState();
  const cur = st.ui.tool;
  const tools = toolsForMode(listTools(), mode);
  let next = cur;
  if (tools.length > 0) {
    if (!tools.some((t) => t.id === cur)) next = tools[0]!.id;
  } else if (cur !== 'select') {
    next = 'select'; // Pages / More have no tools: do not leave a drawing tool armed
  }
  useModeStore.setState({ mode, syncedTool: next !== cur ? next : null });
  if (next !== cur) st.setTool(next);
}

/** Call from an always-mounted component: tool shortcuts / programmatic changes switch the mode. */
export function syncModeToTool(tool: string): void {
  const ms = useModeStore.getState();
  if (ms.syncedTool === tool) {
    useModeStore.setState({ syncedTool: null });
    return;
  }
  const def = getToolDef(tool);
  if (def && !toolInMode(def, ms.mode)) useModeStore.setState({ mode: def.group, syncedTool: null });
}

const MOBILE_MQ = '(max-width: 767px)';

/** True below the `md` breakpoint (768px). */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
      const mq = window.matchMedia(MOBILE_MQ);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(MOBILE_MQ).matches : false),
    () => false,
  );
}
