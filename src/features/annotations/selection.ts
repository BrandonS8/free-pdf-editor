import { displayGeometry, displaySize } from '../viewer/layout';
import type { PageRef } from '../../model/types';
import { clientRectsToQuads } from './quads';
import type { ScreenRect } from './quads';
import type { SelectedTextPage } from './hooks';

/** Read the browser's text selection as per-page quads in model space (browser only). */

export interface ReadSelection {
  pages: SelectedTextPage[];
  /** Bounds of every selected rect, client px. */
  bounds: ScreenRect | null;
  text: string;
}

function textNodes(root: Element): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
  return out;
}

const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * Collect the selected text's client rects for one page's text layer. Each text node is clamped to
 * the selection range so partial words at the ends are measured correctly.
 */
function rectsInLayer(layer: Element, ranges: Range[]): { rects: ScreenRect[]; text: string } {
  const rects: ScreenRect[] = [];
  const pieces: string[] = [];
  for (const range of ranges) {
    if (!range.intersectsNode(layer)) continue;
    for (const node of textNodes(layer)) {
      if (!range.intersectsNode(node)) continue;
      const r = document.createRange();
      r.selectNodeContents(node);
      if (r.compareBoundaryPoints(Range.START_TO_START, range) < 0) r.setStart(range.startContainer, range.startOffset);
      if (r.compareBoundaryPoints(Range.END_TO_END, range) > 0) r.setEnd(range.endContainer, range.endOffset);
      if (r.collapsed) continue;
      pieces.push(r.toString());
      for (const c of Array.from(r.getClientRects())) {
        rects.push({ left: c.left, top: c.top, right: c.right, bottom: c.bottom });
      }
    }
  }
  return { rects, text: tidy(pieces.join(' ')) };
}

export function readSelection(selection: Selection | null, pages: readonly PageRef[], viewRotation: number): ReadSelection | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const ranges: Range[] = [];
  for (let i = 0; i < selection.rangeCount; i++) ranges.push(selection.getRangeAt(i));
  const result: SelectedTextPage[] = [];
  let bounds: ScreenRect | null = null;
  const texts: string[] = [];
  for (const pageEl of Array.from(document.querySelectorAll<HTMLElement>('[data-page-index]'))) {
    const layer = pageEl.querySelector('.textLayer');
    const pageId = pageEl.dataset['pageId'];
    if (!layer || !pageId) continue;
    const page = pages.find((p) => p.id === pageId);
    if (!page) continue;
    const { rects, text } = rectsInLayer(layer, ranges);
    if (rects.length === 0) continue;
    const box = pageEl.getBoundingClientRect();
    const size = displaySize(page, viewRotation);
    if (box.width <= 0 || size.width <= 0) continue;
    const quads = clientRectsToQuads(rects, {
      pageRect: box,
      geometry: displayGeometry(page, viewRotation),
      scale: box.width / size.width,
    });
    if (quads.length === 0) continue;
    result.push({ pageId, quads, text });
    texts.push(text);
    for (const r of rects) {
      bounds = bounds
        ? { left: Math.min(bounds.left, r.left), top: Math.min(bounds.top, r.top), right: Math.max(bounds.right, r.right), bottom: Math.max(bounds.bottom, r.bottom) }
        : { ...r };
    }
  }
  if (result.length === 0) return null;
  return { pages: result, bounds, text: tidy(texts.join(' ')) };
}
