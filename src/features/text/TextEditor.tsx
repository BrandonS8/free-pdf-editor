import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import {
  applyStyleToAll,
  applyStyleToRange,
  deleteRange,
  insertText,
  plainText,
  styleAt,
  styleOf,
} from '../../core/text/runs';
import type { RunStyle } from '../../core/text/runs';
import { useEditorStore } from '../../model/store';
import type { TextObject, TextRun } from '../../model/types';
import { jumpToAdjacentTarget } from '../forms/ui/tabNav';
import { getOffsets, readRuns, renderRuns, setOffsets } from './editorDom';
import { familyCss, weightStyle } from './fontCss';
import { computeFormatState, nudgeFontSize, setEditorHandle, setScript, toggleRunFlag } from './format';
import type { FormatState } from './format';
import { ensureRunFonts, finishEditing, previewRuns } from './ops';
import { useTextStore } from './textStore';

const SLACK = 1;

function currentFormat(): FormatState {
  const doc = useEditorStore.getState().doc;
  const ts = useTextStore.getState();
  const o = ts.editing ? doc.objects[ts.editing.id] : undefined;
  return computeFormatState({
    editingObject: o && o.type === 'text' ? o : null,
    sel: ts.sel,
    pending: ts.pending,
    selected: [],
    defaults: ts.defaults.style,
  });
}

/**
 * In-place editor for a text object: a contenteditable whose spans map 1:1 to `TextRun`s.
 * Plain-text paste, Enter = newline, IME-safe (the model is only re-read after composition
 * ends), Esc / click outside finishes. While editing the browser lays the text out; as soon as
 * editing ends the shared layout (identical to the export) takes over.
 */
export function TextEditor({ o }: { o: TextObject }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = o.id;
  const first = o.runs[0];

  useLayoutEffect(() => {
    const root = ref.current;
    if (root) renderRuns(root, useEditorStore.getState().doc.objects[id]?.type === 'text' ? o.runs : []);
    // Only on mount: afterwards the DOM is the source of truth while editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const el: HTMLDivElement = root;
    let composing = false;

    const objNow = (): TextObject | null => {
      const x = useEditorStore.getState().doc.objects[id];
      return x && x.type === 'text' ? x : null;
    };
    const fallback = (): RunStyle => {
      const r = objNow()?.runs[0];
      return r ? styleOf(r) : useTextStore.getState().defaults.style;
    };
    const sel = (): { start: number; end: number } => getOffsets(el) ?? useTextStore.getState().sel;
    const sync = (): void => {
      const runs = readRuns(el, fallback());
      previewRuns(id, runs, SLACK);
      void ensureRunFonts(runs);
      const s = getOffsets(el);
      if (s) useTextStore.getState().setSel(s.start, s.end);
    };
    const paint = (runs: TextRun[], start: number, end = start): void => {
      renderRuns(el, runs);
      el.focus({ preventScroll: true });
      setOffsets(el, start, end);
    };
    const insertAtSelection = (text: string, style?: RunStyle): void => {
      const cur = readRuns(el, fallback());
      const { start, end } = sel();
      let runs = deleteRange(cur, start, end);
      runs = insertText(runs, start, text, style);
      paint(runs, start + text.length);
      sync();
    };

    setEditorHandle({
      focus: () => el.focus({ preventScroll: true }),
      apply: (patch) => {
        const ts = useTextStore.getState();
        const cur = readRuns(el, fallback());
        const { start, end } = sel();
        if (plainText(cur) === '') {
          previewRuns(id, applyStyleToAll(cur, patch), SLACK);
          return;
        }
        if (start === end) {
          ts.setPending({ ...(ts.pending ?? {}), ...patch });
          el.focus({ preventScroll: true });
          return;
        }
        paint(applyStyleToRange(cur, start, end, patch), start, end);
        sync();
      },
    });

    const onBeforeInput = (e: InputEvent): void => {
      if (composing || e.isComposing) return;
      if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
        e.preventDefault();
        insertAtSelection('\n');
      } else if (e.inputType === 'insertText' && e.data) {
        const ts = useTextStore.getState();
        const { start, end } = sel();
        if (ts.pending && start === end) {
          e.preventDefault();
          const cur = readRuns(el, fallback());
          insertAtSelection(e.data, { ...styleAt(cur, start), ...ts.pending });
          ts.setPending(null);
        }
      } else if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault();
      }
    };
    const onInput = (): void => {
      if (!composing) sync();
    };
    const onCompositionStart = (): void => {
      composing = true;
    };
    const onCompositionEnd = (): void => {
      composing = false;
      sync();
    };
    const onPaste = (e: ClipboardEvent): void => {
      e.preventDefault();
      const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n');
      if (text) insertAtSelection(text);
    };
    const stop = (e: Event): void => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.isComposing) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        finishEditing();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const cur = objNow();
        if (cur) {
          const dir = e.shiftKey ? -1 : 1;
          finishEditing();
          jumpToAdjacentTarget(cur, dir);
        }
        return;
      }
      if (mod && !e.altKey && (k === 'z' || k === 'y')) {
        e.preventDefault();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && (k === 'b' || k === 'i' || k === 'u')) {
        e.preventDefault();
        toggleRunFlag(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline', currentFormat());
        return;
      }
      if (mod && e.shiftKey && (e.key === '>' || e.key === '.' || e.key === '<' || e.key === ',')) {
        e.preventDefault();
        nudgeFontSize(e.key === '>' || e.key === '.' ? 1 : -1, currentFormat());
        return;
      }
      if (mod && e.shiftKey && k === 'x') {
        e.preventDefault();
        toggleRunFlag('strike', currentFormat());
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === '.' || e.key === ',')) {
        e.preventDefault();
        setScript(e.key === '.' ? 'super' : 'sub', currentFormat());
      }
    };

    const onSelectionChange = (): void => {
      const s = getOffsets(el);
      if (s) useTextStore.getState().setSel(s.start, s.end);
    };
    const onBlur = (e: FocusEvent): void => {
      const next = e.relatedTarget instanceof Element ? e.relatedTarget : null;
      if (next?.closest('[data-text-ui]')) return;
      if (composing || !document.hasFocus()) return;
      // Browsers may fire blur when this editor is removed (e.g. after Tab moved editing to the
      // next box). Only end the session if it is still ours, or the new box would be dropped.
      if (useTextStore.getState().editing?.id !== id) return;
      finishEditing();
    };
    const onWindowPointerDown = (e: PointerEvent): void => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && (el.parentElement?.contains(t) || t.closest('[data-text-ui]'))) return;
      finishEditing();
    };
    const onViewport = (): void => el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const onFocus = (): void => {
      // On-screen keyboards shrink the visual viewport; keep the box in view.
      window.setTimeout(onViewport, 250);
    };

    el.addEventListener('beforeinput', onBeforeInput);
    el.addEventListener('input', onInput);
    el.addEventListener('compositionstart', onCompositionStart);
    el.addEventListener('compositionend', onCompositionEnd);
    el.addEventListener('paste', onPaste);
    el.addEventListener('drop', stop);
    el.addEventListener('dragstart', stop);
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('blur', onBlur);
    el.addEventListener('focus', onFocus);
    document.addEventListener('selectionchange', onSelectionChange);
    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.visualViewport?.addEventListener('resize', onViewport);

    el.focus({ preventScroll: true });
    const len = plainText(objNow()?.runs ?? []).length;
    setOffsets(el, len);
    useTextStore.getState().setSel(len, len);

    return () => {
      el.removeEventListener('beforeinput', onBeforeInput);
      el.removeEventListener('input', onInput);
      el.removeEventListener('compositionstart', onCompositionStart);
      el.removeEventListener('compositionend', onCompositionEnd);
      el.removeEventListener('paste', onPaste);
      el.removeEventListener('drop', stop);
      el.removeEventListener('dragstart', stop);
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('blur', onBlur);
      el.removeEventListener('focus', onFocus);
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('pointerdown', onWindowPointerDown, true);
      window.visualViewport?.removeEventListener('resize', onViewport);
      setEditorHandle(null);
    };
  }, [id]);

  const pad = o.padding ?? 0;
  const lh = o.lineHeight > 0 ? o.lineHeight : 1.2;
  const ws = first ? weightStyle(first) : { fontWeight: 400, fontStyle: 'normal' as const };
  const box: CSSProperties = {
    position: 'absolute',
    left: o.x,
    top: o.y,
    width: o.w,
    height: o.h,
    boxSizing: 'border-box',
    transformOrigin: '50% 50%',
    transform: o.rotation ? `rotate(${o.rotation}deg)` : undefined,
    opacity: Math.min(1, Math.max(0, o.opacity)),
    background: o.background ?? undefined,
    boxShadow: o.border && o.border.width > 0 ? `inset 0 0 0 ${o.border.width}px ${o.border.color}` : undefined,
    outline: '1px dashed #2563eb',
    outlineOffset: 1,
    pointerEvents: 'auto',
    userSelect: 'text',
  };
  const editor: CSSProperties = {
    position: 'absolute',
    left: pad,
    top: pad,
    width: Math.max(1, o.w - pad * 2),
    minHeight: Math.max(1, o.h - pad * 2),
    outline: 'none',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    textAlign: o.align === 'justify' ? 'justify' : o.align,
    lineHeight: lh,
    fontFamily: familyCss(first?.fontFamily ?? 'Helvetica'),
    fontSize: first?.fontSize ?? 12,
    fontWeight: ws.fontWeight,
    fontStyle: ws.fontStyle,
    color: first?.color ?? '#000',
    fontKerning: 'none',
    caretColor: first?.color ?? '#000',
    cursor: 'text',
    touchAction: 'auto',
  };
  return (
    <div data-object-id={o.id} data-object-type="text" data-text-editing data-no-tool style={box}>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Text"
        spellCheck={false}
        style={editor}
      />
    </div>
  );
}
