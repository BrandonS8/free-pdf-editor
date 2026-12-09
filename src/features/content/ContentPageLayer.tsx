import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useEditorStore } from '../../model/store';
import type { PageRef } from '../../model/types';
import { cssFontFamily } from '../overlay/render/paint';
import { useCoarsePointer } from '../overlay/useCoarsePointer';
import { useContentStore } from './contentStore';
import type { EditingState } from './contentStore';
import { commitLineEditor, cancelLineEditor } from './editSession';
import { editableLines, lineKey } from './geometry';
import type { Box } from './geometry';
import { EDIT_TEXT_TOOL_ID } from './ids';
import { contentStrings as t } from './strings';
import { usePageText } from './usePageText';

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Width in points of `text` in the given CSS font at `size` points. */
function measure(text: string, font: string, fallbackPerChar: number): number {
  if (measureCtx === undefined) {
    try {
      measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) return text.length * fallbackPerChar;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

const boxStyle = (b: Box, extra: CSSProperties): CSSProperties => ({
  position: 'absolute',
  left: b.x,
  top: b.y,
  width: b.w,
  height: b.h,
  boxSizing: 'border-box',
  pointerEvents: 'none',
  ...extra,
});

/** Inline editor: an input over the line, with a page-coloured mask hiding the original glyphs. */
function LineEditor({ ed }: { ed: EditingState }) {
  const [value, setValue] = useState(ed.initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);
  const { line, style } = ed;
  const fs = style.fontSize;
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${fs}px ${cssFontFamily(style.fontFamily)}`;
  const width = Math.max(line.w, measure(value, font, fs * 0.5)) + fs * 0.8;
  const finish = (commit: boolean): void => {
    if (done.current) return;
    done.current = true;
    if (commit) commitLineEditor(value);
    else cancelLineEditor();
  };
  const pad = 1;
  return (
    <>
      <div style={boxStyle({ x: line.x - pad, y: line.y - pad, w: line.w + 2 * pad, h: line.h + 2 * pad }, { background: ed.background })} />
      <div
        data-content-editor
        style={{ position: 'absolute', left: line.baseline.x, top: line.baseline.y, transform: line.angle ? `rotate(${line.angle}deg)` : undefined, transformOrigin: '0 0', pointerEvents: 'auto' }}
      >
        <input
          ref={ref}
          type="text"
          value={value}
          aria-label={t.editText.editorLabel}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finish(false);
            }
          }}
          style={{
            position: 'absolute',
            left: -2,
            top: -fs * 0.95 - 1,
            width,
            height: fs * 1.2 + 2,
            margin: 0,
            padding: '0 2px',
            border: 'none',
            outline: `${1.5}px solid #3b82f6`,
            outlineOffset: 0,
            background: ed.background,
            color: style.color,
            font,
            lineHeight: 1.2,
            fontKerning: 'none',
            whiteSpace: 'pre',
            boxSizing: 'border-box',
          }}
        />
      </div>
    </>
  );
}

/**
 * Per-page HTML layer for content editing: line outlines for the Edit text tool, the inline
 * editor, find & replace highlights and search-and-redact previews. Lives in the same
 * model-to-display transform as the text objects layer, so it follows page rotation and zoom.
 */
export const ContentPageLayer = memo(function ContentPageLayer({
  page,
  zoom,
  matrix,
}: {
  page: PageRef;
  zoom: number;
  matrix: readonly number[];
}) {
  const active = useEditorStore((s) => s.ui.tool === EDIT_TEXT_TOOL_ID);
  const editing = useContentStore((s) => (s.editing?.pageId === page.id ? s.editing : null));
  const hoverKey = useContentStore((s) => (s.hover?.pageId === page.id ? s.hover.key : null));
  const hits = useContentStore((s) => s.hits.byPage[page.id]);
  const currentHit = useContentStore((s) => (s.hits.current?.pageId === page.id ? s.hits.current.index : -1));
  const preview = useContentStore((s) => s.redactPreview[page.id]);
  const coarse = useCoarsePointer();
  const text = usePageText(page, active);
  if (!active && !editing && !hits?.length && !preview?.length) return null;

  const outlineW = 1.5 / zoom;
  const lines = active && text ? editableLines(text.lines) : [];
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
    <div data-content-layer data-page-id={page.id} style={clip}>
      <div style={inner}>
        {lines.map((l) => {
          const key = lineKey(l);
          const hovered = key === hoverKey;
          if (!hovered && !coarse) return null;
          if (editing && lineKey(editing.line) === key) return null;
          return (
            <div
              key={key}
              data-line-outline
              style={boxStyle(l, {
                border: `${outlineW}px ${hovered ? 'solid' : 'dashed'} ${hovered ? '#3b82f6' : 'rgba(59,130,246,0.45)'}`,
                background: hovered ? 'rgba(59,130,246,0.08)' : 'transparent',
                borderRadius: 1,
              })}
            />
          );
        })}
        {hits?.map((b, i) => (
          <div
            key={`h${i}`}
            data-find-hit={i === currentHit ? 'current' : 'hit'}
            style={boxStyle(b, {
              background: i === currentHit ? 'rgba(249,115,22,0.35)' : 'rgba(250,204,21,0.4)',
              outline: i === currentHit ? `${outlineW}px solid #f97316` : undefined,
            })}
          />
        ))}
        {preview?.map((b, i) => (
          <div
            key={`r${i}`}
            data-redact-preview
            style={boxStyle(b, { background: 'rgba(244,63,94,0.18)', outline: `${outlineW}px solid #f43f5e` })}
          />
        ))}
        {editing && <LineEditor key={`${editing.pageId}:${lineKey(editing.line)}`} ed={editing} />}
      </div>
    </div>
  );
});
