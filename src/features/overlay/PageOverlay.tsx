import { memo, useMemo } from 'react';
import type { CSSProperties } from 'react';
import { useEditorStore } from '../../model/store';
import { compareZ } from '../../model/order';
import type { EditorObject, TextObject } from '../../model/types';
import { SELECT_TOOL_ID } from '../../tools/select/selectTool';
import { SvgObject, TextView } from './render';
import { PageStampsView } from '../pages/PageStampsView';
import { SelectionLayer } from './SelectionLayer';

function usePageObjects(pageId: string): EditorObject[] {
  const objects = useEditorStore((s) => s.doc.objects);
  return useMemo(
    () =>
      Object.values(objects)
        .filter((o) => o.pageId === pageId)
        .sort(compareZ),
    [objects, pageId],
  );
}

/** SVG children for a page's `<g data-overlay-root>`: objects (non-text) plus selection UI. */
export const PageSvgObjects = memo(function PageSvgObjects({ pageId, zoom }: { pageId: string; zoom: number }) {
  const objs = usePageObjects(pageId);
  const interactive = useEditorStore((s) => s.ui.tool === SELECT_TOOL_ID);
  return (
    <>
      {objs.map((o) => (
        <SvgObject key={o.id} o={o} interactive={interactive} />
      ))}
      <PageStampsView pageId={pageId} />
      <SelectionLayer pageId={pageId} objects={objs} zoom={zoom} />
    </>
  );
});

/**
 * HTML layer for text objects, stacked above the SVG. Sized in points and scaled to CSS px by
 * `zoom`, then mapped through the page's model->display matrix, so model coordinates apply.
 */
export const PageTextObjects = memo(function PageTextObjects({
  pageId,
  zoom,
  matrix,
}: {
  pageId: string;
  zoom: number;
  matrix: readonly number[];
}) {
  const objs = usePageObjects(pageId);
  const interactive = useEditorStore((s) => s.ui.tool === SELECT_TOOL_ID);
  const texts = useMemo(() => objs.filter((o): o is TextObject => o.type === 'text'), [objs]);
  if (texts.length === 0) return null;
  const clip: CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 'var(--z-page-objects)' };
  const inner: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    transformOrigin: '0 0',
    transform: `scale(${zoom}) matrix(${matrix.join(',')})`,
    pointerEvents: 'none',
  };
  return (
    <div data-overlay-text data-page-id={pageId} style={clip}>
      <div style={inner}>
        {texts.map((o) => (
          <TextView key={o.id} o={o} interactive={interactive} />
        ))}
      </div>
    </div>
  );
});
