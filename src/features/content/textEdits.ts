/**
 * Pure helpers that turn engine lines and search matches into TextEditObjects, plus the single
 * store commit that applies a replace plan (one undo step).
 */
import { nanoid } from 'nanoid';
import { luhnValid, PATTERNS } from '../../core/content';
import type { ModelTextLine } from '../../core/content';
import { useEditorStore } from '../../model/store';
import type { DocState, EditorObject, PageRef, TextEditObject, TextRunRef } from '../../model/types';
import { charRangeBox, lineKey } from './geometry';
import type { Box } from './geometry';

export interface LineEntry {
  page: PageRef;
  line: ModelTextLine;
}

export interface EditStyle {
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  color: string;
}

/** Style of a line as the engine reports it (colour is not known to the engine: default black). */
export const lineStyle = (line: ModelTextLine, color = '#000000'): EditStyle => ({
  fontFamily: line.fontFamily,
  fontSize: line.fontSize,
  bold: line.bold,
  italic: line.italic,
  color,
});

export function runRefFor(page: PageRef, line: ModelTextLine): TextRunRef | null {
  if (!page.source) return null;
  return {
    source: page.source,
    sourceIndex: page.sourceIndex,
    contentIndex: 0,
    streamKey: line.streamKey || undefined,
    opStart: line.opStart,
    opEnd: line.opEnd,
  };
}

/** The existing edit of `line` on `page`, if any. */
export function findEditFor(
  objects: Record<string, EditorObject>,
  page: PageRef,
  line: Pick<ModelTextLine, 'streamKey' | 'opStart' | 'opEnd'>,
): TextEditObject | undefined {
  for (const o of Object.values(objects)) {
    if (o.type !== 'textEdit' || o.pageId !== page.id) continue;
    const r = o.runRef;
    if ((r.streamKey ?? '') === line.streamKey && r.opStart === line.opStart && r.opEnd === line.opEnd) return o;
  }
  return undefined;
}

/** True when the look (font, size, weight, colour) differs from the original text. */
export function isRestyled(o: TextEditObject): boolean {
  const b = o.baseStyle;
  if (!b) return false;
  return (
    b.fontFamily !== o.fontFamily ||
    Math.abs(b.fontSize - o.fontSize) > 0.5 ||
    b.bold !== o.bold ||
    b.italic !== o.italic ||
    b.color.toLowerCase() !== o.color.toLowerCase()
  );
}

/** An edit that changes the saved file (text or style differs from the original). */
export const isEffectiveEdit = (o: TextEditObject): boolean => o.replacement !== o.original || isRestyled(o);

export interface BuildEditOptions {
  replacement: string;
  style?: Partial<EditStyle>;
  background?: string;
  id?: string;
  createdAt?: number;
}

/** A TextEditObject for `line` (box = the original line box; the baseline is kept for drawing). */
export function buildTextEdit(page: PageRef, line: ModelTextLine, opts: BuildEditOptions): TextEditObject | null {
  const runRef = runRefFor(page, line);
  if (!runRef) return null;
  const base = lineStyle(line, opts.style?.color ?? '#000000');
  const style = { ...base, ...opts.style };
  return {
    id: opts.id ?? nanoid(),
    pageId: page.id,
    type: 'textEdit',
    x: line.x,
    y: line.y,
    w: line.w,
    h: line.h,
    rotation: 0,
    opacity: 1,
    createdAt: opts.createdAt ?? Date.now(),
    runRef,
    original: line.text,
    replacement: opts.replacement,
    fontFamily: style.fontFamily,
    fontName: line.fontName,
    fontSize: style.fontSize,
    color: style.color,
    bold: style.bold,
    italic: style.italic,
    baselineOffset: { x: line.baseline.x - line.x, y: line.baseline.y - line.y },
    angle: line.angle,
    background: opts.background,
    baseStyle: { ...base, color: opts.style?.color ?? base.color },
  };
}

// ---- searching lines ------------------------------------------------------------------

export interface TextQuery {
  text: string;
  regex?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Preset pattern ids (see PATTERNS); matches of any of them are found. */
  patterns?: string[];
}

export interface CompiledQuery {
  re: RegExp;
  /** Extra acceptance test (Luhn for card numbers). */
  accept: (matched: string) => boolean;
  regex: boolean;
}

const WORD = String.raw`[\w\u00C0-\u024F]`;
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Compile a query to one global RegExp, or null when empty/invalid (`error` tells which). */
export function compileQuery(q: TextQuery): { query: CompiledQuery | null; error: 'invalid' | null } {
  const parts: string[] = [];
  const acceptors: Array<{ test: RegExp; accept: (s: string) => boolean }> = [];
  const flags = q.caseSensitive ? 'g' : 'gi';
  try {
    if (q.text) {
      let src = q.regex ? q.text : escapeRe(q.text);
      if (q.wholeWord) src = `(?<!${WORD})(?:${src})(?!${WORD})`;
      new RegExp(src, flags);
      parts.push(src);
    }
    for (const id of q.patterns ?? []) {
      const p = PATTERNS[id];
      if (!p) continue;
      parts.push(`(?:${p.regex.source})`);
      if (id === 'creditCard') acceptors.push({ test: new RegExp(`^(?:${p.regex.source})$`), accept: luhnValid });
    }
    if (parts.length === 0) return { query: null, error: null };
    const re = new RegExp(parts.join('|'), !q.text ? 'g' : flags);
    return {
      query: {
        re,
        regex: !!q.regex,
        accept: (m) => {
          for (const a of acceptors) if (a.test.test(m) && !a.accept(m)) return false;
          return true;
        },
      },
      error: null,
    };
  } catch {
    return { query: null, error: 'invalid' };
  }
}

export interface LineMatch {
  pageId: string;
  key: string;
  /** Index into the `entries` array passed to `findMatches`. */
  entry: number;
  start: number;
  end: number;
  text: string;
  /** Box of the match in model coordinates. */
  box: Box;
}

/** The text of a line as it currently reads (an existing edit's replacement, else the original). */
export function currentLineText(
  objects: Record<string, EditorObject>,
  e: LineEntry,
): { text: string; edit: TextEditObject | undefined } {
  const edit = findEditFor(objects, e.page, e.line);
  return { text: edit ? edit.replacement : e.line.text, edit };
}

/** All matches of `q` in the editable lines. Matches never span lines. */
export function findMatches(entries: readonly LineEntry[], objects: Record<string, EditorObject>, q: CompiledQuery): LineMatch[] {
  const out: LineMatch[] = [];
  entries.forEach((e, entry) => {
    if (e.line.invisible || !e.page.source) return;
    const { text, edit } = currentLineText(objects, e);
    const re = new RegExp(q.re.source, q.re.flags.includes('g') ? q.re.flags : `${q.re.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      if (!q.accept(m[0])) continue;
      const start = m.index;
      const end = m.index + m[0].length;
      // Glyph boxes only describe the original text; edited lines use proportional boxes.
      const box = edit
        ? { x: e.line.x + (e.line.w * start) / Math.max(1, text.length), y: e.line.y, w: (e.line.w * (end - start)) / Math.max(1, text.length), h: e.line.h }
        : charRangeBox(e.line, start, end);
      out.push({ pageId: e.page.id, key: lineKey(e.line), entry, start, end, text: m[0], box });
    }
  });
  return out;
}

export interface ReplacePlan {
  add: TextEditObject[];
  update: Record<string, Partial<TextEditObject>>;
  remove: string[];
  /** Number of matches replaced. */
  count: number;
}

export interface PlanOptions {
  replacement: string;
  /** Style/background for newly created edits (e.g. sampled from the rendered page). */
  styleFor?: (e: LineEntry) => { style?: Partial<EditStyle>; background?: string } | undefined;
  newId?: () => string;
}

/** Apply `replacement` to `matches` (grouped by line) and describe the resulting store changes. */
export function planReplace(
  entries: readonly LineEntry[],
  objects: Record<string, EditorObject>,
  matches: readonly LineMatch[],
  q: CompiledQuery,
  opts: PlanOptions,
): ReplacePlan {
  const plan: ReplacePlan = { add: [], update: {}, remove: [], count: 0 };
  const byEntry = new Map<number, LineMatch[]>();
  for (const m of matches) byEntry.set(m.entry, [...(byEntry.get(m.entry) ?? []), m]);
  const single = new RegExp(q.re.source, q.re.flags.replace('g', ''));
  for (const [entryIndex, list] of byEntry) {
    const e = entries[entryIndex];
    if (!e) continue;
    const { text, edit } = currentLineText(objects, e);
    let next = text;
    for (const m of [...list].sort((a, b) => b.start - a.start)) {
      const piece = q.regex ? m.text.replace(single, opts.replacement) : opts.replacement;
      next = next.slice(0, m.start) + piece + next.slice(m.end);
    }
    plan.count += list.length;
    if (edit) {
      if (next === edit.original && !isRestyled(edit)) plan.remove.push(edit.id);
      else plan.update[edit.id] = { replacement: next };
    } else if (next !== e.line.text) {
      const extra = opts.styleFor?.(e);
      const obj = buildTextEdit(e.page, e.line, { replacement: next, style: extra?.style, background: extra?.background, id: opts.newId?.() });
      if (obj) plan.add.push(obj);
    }
  }
  return plan;
}

/** Pure application of a plan to a document (used by `applyPlan` and by tests). */
export function applyPlanToDoc(doc: DocState, plan: ReplacePlan): DocState {
  if (!plan.add.length && !plan.remove.length && !Object.keys(plan.update).length) return doc;
  const objects = { ...doc.objects };
  for (const id of plan.remove) delete objects[id];
  for (const [id, patch] of Object.entries(plan.update)) {
    const o = objects[id];
    if (o?.type === 'textEdit') objects[id] = { ...o, ...patch };
  }
  for (const o of plan.add) objects[o.id] = o;
  return { ...doc, objects };
}

/** Apply a plan as ONE undoable step. */
export function applyPlan(plan: ReplacePlan, label: string): boolean {
  return useEditorStore.getState().commit(label, (doc) => applyPlanToDoc(doc, plan));
}
