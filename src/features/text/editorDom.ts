/**
 * Mapping between the contenteditable DOM and `TextRun[]`. Each run is a `<span data-run>`
 * carrying its style as JSON; a trailing `<br data-s>` keeps a final empty line visible.
 * Offsets are UTF-16 offsets into the concatenated text, `\n` being one character.
 */
import { DEFAULT_STYLE, normalizeRuns, runsFromPieces } from '../../core/text/runs';
import type { RunStyle } from '../../core/text/runs';
import type { TextRun } from '../../model/types';
import { runInlineStyle } from './fontCss';

const STRIP = new RegExp('[\r' + String.fromCharCode(92) + 'u200b]', 'g');
const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as (keyof RunStyle)[];

function parseStyle(el: Element | null, root: HTMLElement): RunStyle | null {
  for (let n: Element | null = el; n && n !== root; n = n.parentElement) {
    const raw = n.getAttribute('data-run');
    if (raw) {
      try {
        const v = JSON.parse(raw) as Partial<RunStyle>;
        const out = { ...DEFAULT_STYLE };
        for (const k of STYLE_KEYS) if (v[k] !== undefined) (out as Record<string, unknown>)[k] = v[k];
        return out;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Rebuild the editor's children from `runs`. */
export function renderRuns(root: HTMLElement, runs: readonly TextRun[]): void {
  const frag = document.createDocumentFragment();
  for (const run of runs) {
    if (run.text === '') continue;
    const span = document.createElement('span');
    const { text, ...style } = run;
    span.setAttribute('data-run', JSON.stringify(style));
    for (const [k, v] of Object.entries(runInlineStyle(run))) span.style.setProperty(k, v);
    span.textContent = text;
    frag.append(span);
  }
  const br = document.createElement('br');
  br.setAttribute('data-s', '');
  frag.append(br);
  root.replaceChildren(frag);
}

/** Read the runs out of the editor DOM. `fallback` styles text that is not inside a run span. */
export function readRuns(root: HTMLElement, fallback: RunStyle): TextRun[] {
  const pieces: { text: string; style: RunStyle }[] = [];
  let last = fallback;
  const push = (text: string, style: RunStyle | null): void => {
    const st = style ?? last;
    last = st;
    if (text) pieces.push({ text, style: st });
  };
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        push((child.textContent ?? '').replace(STRIP, ''), parseStyle(child.parentElement, root));
      } else if (child instanceof HTMLElement) {
        if (child.tagName === 'BR') {
          if (!child.hasAttribute('data-s')) push('\n', parseStyle(child.parentElement, root));
        } else if (child.tagName === 'DIV' || child.tagName === 'P') {
          // Blocks only appear if the browser sneaks one in; treat each as a new line.
          if (pieces.length > 0) push('\n', last);
          walk(child);
        } else walk(child);
      }
    }
  };
  walk(root);
  const runs = runsFromPieces(pieces);
  return runs.length ? runs : normalizeRuns([{ ...fallback, text: '' }]);
}

/** Text length contributed by `node` up to (container, offset), counted like `readRuns`. */
function offsetOf(root: HTMLElement, container: Node, offset: number): number {
  let count = 0;
  let found = false;
  const walk = (node: Node): void => {
    if (found) return;
    if (node === container) {
      if (node.nodeType === Node.TEXT_NODE) count += offset;
      else {
        for (let i = 0; i < offset && i < node.childNodes.length; i++) count += lengthOf(node.childNodes[i]!);
      }
      found = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      count += (node.textContent ?? '').replace(STRIP, '').length;
      return;
    }
    if (node instanceof HTMLElement && node.tagName === 'BR') {
      if (!node.hasAttribute('data-s')) count += 1;
      return;
    }
    for (const c of Array.from(node.childNodes)) {
      walk(c);
      if (found) return;
    }
  };
  walk(root);
  return count;
}

function lengthOf(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(STRIP, '').length;
  if (node instanceof HTMLElement && node.tagName === 'BR') return node.hasAttribute('data-s') ? 0 : 1;
  return Array.from(node.childNodes).reduce((n, c) => n + lengthOf(c), 0);
}

/** Selection inside `root` as offsets, or null when the selection is elsewhere. */
export function getOffsets(root: HTMLElement): { start: number; end: number } | null {
  const sel = root.ownerDocument.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !sel.focusNode) return null;
  if (!root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) return null;
  const a = offsetOf(root, sel.anchorNode, sel.anchorOffset);
  const b = offsetOf(root, sel.focusNode, sel.focusOffset);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

function locate(root: HTMLElement, target: number): { node: Node; offset: number } {
  let remaining = target;
  let result: { node: Node; offset: number } | null = null;
  const walk = (node: Node): void => {
    if (result) return;
    for (const child of Array.from(node.childNodes)) {
      if (result) return;
      if (child.nodeType === Node.TEXT_NODE) {
        const len = (child.textContent ?? '').length;
        if (remaining <= len) {
          result = { node: child, offset: remaining };
          return;
        }
        remaining -= len;
      } else if (child instanceof HTMLElement && child.tagName === 'BR') {
        if (child.hasAttribute('data-s')) {
          result = { node: node, offset: Array.prototype.indexOf.call(node.childNodes, child) };
          return;
        }
        if (remaining === 0) {
          result = { node, offset: Array.prototype.indexOf.call(node.childNodes, child) };
          return;
        }
        remaining -= 1;
      } else walk(child);
    }
  };
  walk(root);
  return result ?? { node: root, offset: root.childNodes.length };
}

/** Put the selection at `[start, end]` offsets. */
export function setOffsets(root: HTMLElement, start: number, end: number = start): void {
  const sel = root.ownerDocument.getSelection();
  if (!sel) return;
  const a = locate(root, start);
  const b = locate(root, end);
  const range = root.ownerDocument.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}
