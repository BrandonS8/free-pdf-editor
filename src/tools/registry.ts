import type { Tool, ToolDef, ToolId } from './types';

/**
 * Data-driven tool registry. The toolbar palette renders `listTools()`; future tools just call
 * `registerTool({ id, label, icon, shortcut, create })`.
 */
const defs = new Map<ToolId, ToolDef>();
const instances = new Map<ToolId, Tool>();
const listeners = new Set<() => void>();
let snapshot: ToolDef[] = [];

export function registerTool(def: ToolDef): void {
  defs.set(def.id, def);
  instances.delete(def.id);
  snapshot = [...defs.values()];
  for (const l of listeners) l();
}

export function unregisterTool(id: ToolId): void {
  defs.delete(id);
  instances.delete(id);
  snapshot = [...defs.values()];
  for (const l of listeners) l();
}

/** Registered tools in registration order. The array identity changes only when it changes. */
export const listTools = (): ToolDef[] => snapshot;

export const getToolDef = (id: ToolId): ToolDef | undefined => defs.get(id);

/** Lazily created singleton instance of a tool. */
export function getTool(id: ToolId): Tool | undefined {
  let t = instances.get(id);
  if (!t) {
    const d = defs.get(id);
    if (!d) return undefined;
    t = d.create();
    instances.set(id, t);
  }
  return t;
}

export function subscribeTools(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
