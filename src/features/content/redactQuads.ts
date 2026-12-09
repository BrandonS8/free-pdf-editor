import { useEditorStore } from '../../model/store';
import type { RedactObject } from '../../model/types';
import type { SelectedTextPage } from '../annotations';
import { makeRedact, newRedactBoxes } from './boxObjects';
import { useContentStore } from './contentStore';
import { redactSelection } from './RedactPanel';

/**
 * Handler for the selection mini-menu's Redact button: marks the selected text's quads for
 * redaction (page coordinates, so it does not depend on the DOM selection surviving the click).
 * Falls back to the DOM selection when no quads were given.
 */
export function redactSelectedPages(pages: SelectedTextPage[]): void {
  const store = useEditorStore.getState();
  const { fill, overlayText } = useContentStore.getState().redact;
  const objs: RedactObject[] = [];
  const existing = Object.values(store.doc.objects).filter((o): o is RedactObject => o.type === 'redact');
  for (const page of pages) {
    const boxes = page.quads.map((q) => {
      const xs = q.map((p) => p.x);
      const ys = q.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    });
    for (const b of newRedactBoxes([...existing, ...objs], { id: page.pageId }, boxes)) {
      objs.push(makeRedact(page.pageId, b, fill, overlayText));
    }
  }
  if (objs.length) store.addObjects(objs, 'Redact selection');
  else if (pages.length === 0) redactSelection();
}
