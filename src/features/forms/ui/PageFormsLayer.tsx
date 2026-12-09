import { memo, useEffect, useMemo } from 'react';
import type { CSSProperties } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEditorStore } from '../../../model/store';
import type { PageRef, TextObject } from '../../../model/types';
import { plainText } from '../../../core/text/runs';
import { useTextStore } from '../../text/textStore';
import { textStrings } from '../../text/strings';
import type { FieldTarget } from '../types';
import { FieldInput } from './FieldInputs';
import { fillTarget, objectsOnTarget, suggestionFor } from './fill';
import { pageKey, requestFields, requestTargets, useFormsStore } from './formsStore';
import { fieldTabOrder } from './order';
import { useProfileStore } from './profileStore';

interface Props {
  page: PageRef;
  pdf: PDFDocumentProxy | undefined;
  /** Page is (near) the viewport: detection runs lazily only then. */
  active: boolean;
  zoom: number;
  matrix: readonly number[];
}

const EMPTY: never[] = [];

/**
 * Per-page forms layer, mounted by PageView above the text layer: real HTML inputs over
 * AcroForm widgets, plus (text tool) outlines of detected flat-form targets, the drag rubber
 * band and autofill suggestion chips. Sized in points under the same transform as text objects.
 */
export const PageFormsLayer = memo(function PageFormsLayer({ page, pdf, active, zoom, matrix }: Props) {
  useEffect(() => {
    if (!active || !pdf || !page.source) return;
    void requestFields(page.source, pdf);
    void requestTargets(page, pdf);
  }, [active, pdf, page]);

  const allFields = useFormsStore((s) => (page.source ? s.fields[page.source] : undefined)) ?? EMPTY;
  const targets = useFormsStore((s) => s.targets[pageKey(page)]) ?? EMPTY;
  const highlight = useFormsStore((s) => s.highlight);
  const tool = useEditorStore((s) => s.ui.tool);
  const hover = useTextStore((s) => s.hover);
  const draft = useTextStore((s) => s.draft);
  const editing = useTextStore((s) => s.editing);
  const profile = useProfileStore((s) => s.profile);
  const objects = useEditorStore((s) => s.doc.objects);
  const fields = useMemo(() => fieldTabOrder(allFields.filter((f) => f.pageIndex === page.sourceIndex)), [allFields, page.sourceIndex]);

  const showTargets = tool === 'text' || (hover?.pageId === page.id);
  if (fields.length === 0 && !showTargets && !draft) return null;

  const clip: CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 'var(--z-page-forms)', colorScheme: 'light' };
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

  // Chip: suggestion for the hovered target, or for the empty box being edited on a target.
  let chipTarget: FieldTarget | undefined;
  if (tool === 'text' || editing) {
    const hovered = hover?.pageId === page.id ? targets.find((t) => t.id === hover.targetId) : undefined;
    const editObj = editing && editing.pageId === page.id ? (objects[editing.id] as TextObject | undefined) : undefined;
    const editTarget = editObj?.snapTargetId && plainText(editObj.runs) === '' ? targets.find((t) => t.id === editObj.snapTargetId) : undefined;
    chipTarget = editTarget ?? hovered;
  }
  void profile;
  const chipText = chipTarget && objectsOnTarget(page.id, chipTarget.id).every((o) => plainText(o.runs) === '') ? suggestionFor(chipTarget) : undefined;

  return (
    <div data-forms-layer data-page-id={page.id} style={clip}>
      <div style={inner}>
        {showTargets &&
          targets.map((t) => {
            const hot = hover?.pageId === page.id && hover.targetId === t.id;
            return (
              <div
                key={t.id}
                data-target-id={t.id}
                style={{
                  position: 'absolute',
                  left: t.rect.x,
                  top: t.rect.y,
                  width: t.rect.w,
                  height: t.rect.h,
                  boxSizing: 'border-box',
                  border: hot ? `${1.5 / zoom}px solid rgba(37,99,235,0.9)` : `${1 / zoom}px dashed rgba(37,99,235,0.28)`,
                  background: hot ? 'rgba(37,99,235,0.10)' : 'transparent',
                  borderRadius: 1,
                }}
              />
            );
          })}
        {draft && draft.pageId === page.id && (
          <div
            style={{
              position: 'absolute',
              left: draft.rect.x,
              top: draft.rect.y,
              width: draft.rect.w,
              height: draft.rect.h,
              border: `${1 / zoom}px dashed #2563eb`,
              background: 'rgba(37,99,235,0.06)',
            }}
          />
        )}
        {fields.map((f) => (
          <FieldInput key={f.name + ':' + f.pageIndex} field={f} highlight={highlight} />
        ))}
        {chipTarget && chipText && (
          <button
            type="button"
            data-text-ui
            data-no-tool
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => fillTarget(page.id, chipTarget, chipText)}
            style={{
              position: 'absolute',
              left: chipTarget.rect.x,
              top: chipTarget.rect.y,
              transform: `scale(${1 / zoom}) translateY(-100%)`,
              transformOrigin: '0 0',
              pointerEvents: 'auto',
              font: '12px system-ui, sans-serif',
              padding: '2px 8px',
              borderRadius: 999,
              border: '1px solid #2563eb',
              background: '#eff6ff',
              color: '#1d4ed8',
              whiteSpace: 'nowrap',
              cursor: 'pointer',
              boxShadow: '0 1px 3px rgba(0,0,0,.2)',
            }}
          >
            {textStrings.suggest(chipText)}
          </button>
        )}
      </div>
    </div>
  );
});
