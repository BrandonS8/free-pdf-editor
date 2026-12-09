import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import type { EditorObject } from '../../model/types';
import { IconButton } from '../../ui/IconButton';
import { addReplyPatch, cleanAuthor, isCommentable, mainText, newReply, orderedReplies, removeReplyPatch, setMainText } from './comments';
import type { Commentable } from './comments';
import { BTN, BTN_PRIMARY, INPUT, Swatches } from './parts';
import { MARKUP_PALETTE, NOTE_PALETTE, useAnnotateSettings } from './settings';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';

const store = () => useEditorStore.getState();

interface Pos {
  left: number;
  top: number;
}

const POPUP_W = 300;

/** Position the popup beside the annotation's on-screen box, kept inside the viewport. */
function anchorPos(id: string): Pos {
  const el = document.querySelector(`[data-object-id="${CSS.escape(id)}"]`);
  const r = el?.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = r ? r.right + 8 : vw / 2 - POPUP_W / 2;
  let top = r ? r.top : 80;
  if (left + POPUP_W > vw - 8) left = r ? Math.max(8, r.left - POPUP_W - 8) : 8;
  if (left + POPUP_W > vw - 8) left = Math.max(8, vw - POPUP_W - 8);
  top = Math.min(Math.max(8, top), Math.max(8, vh - 380));
  return { left, top };
}

function PopupBody({ o }: { o: Commentable }) {
  const author = useAnnotateSettings((s) => s.author);
  const [draft, setDraft] = useState(() => mainText(o));
  const [reply, setReply] = useState('');
  const [pos, setPos] = useState<Pos>(() => anchorPos(o.id));
  const draftRef = useRef(draft);
  useLayoutEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLTextAreaElement>(null);
  const small = typeof window !== 'undefined' && window.innerWidth < 640;

  const commitMain = (): void => {
    const live = store().doc.objects[o.id];
    if (!live || !isCommentable(live)) return;
    const text = draftRef.current;
    if (text !== mainText(live)) store().updateObject(o.id, setMainText(live, text) as Partial<EditorObject>, live.type === 'note' ? 'Edit note' : 'Edit comment');
  };

  useEffect(() => {
    mainRef.current?.focus();
    return commitMain; // commit on unmount (close / switch)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const update = (): void => setPos(anchorPos(o.id));
    // The annotation's SVG may not be in the DOM yet on the first render.
    const raf = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [o.id]);

  const close = (): void => {
    commitMain();
    useAnnotateUi.getState().openPopup(null);
  };

  const addReply = (): void => {
    const text = reply.trim();
    if (!text) return;
    commitMain();
    const patch = addReplyPatch(o, newReply(cleanAuthor(author), text));
    if (patch) store().updateObject(o.id, patch as Partial<EditorObject>, 'Add reply');
    setReply('');
  };

  const replies = orderedReplies(o);
  const isNote = o.type === 'note';

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={t.popup.label}
      data-no-tool
      data-testid="note-popup"
      className="fixed z-40 flex max-h-[70dvh] flex-col gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-xl max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[60dvh] max-sm:rounded-b-none max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-700 dark:bg-slate-800"
      style={small ? undefined : { left: pos.left, top: pos.top, width: POPUP_W }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{o.author ?? 'User'}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">{new Date(o.createdAt).toLocaleString()}</div>
        </div>
        <IconButton
          label={t.popup.delete}
          className="size-8 md:size-8"
          onClick={() => {
            store().removeObjects([o.id], isNote ? 'Delete note' : 'Delete comment');
            useAnnotateUi.getState().openPopup(null);
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
        </IconButton>
        <IconButton label={t.popup.close} className="size-8 md:size-8" onClick={close}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>

      {o.type === 'markup' && o.text && (
        <blockquote className="line-clamp-3 border-l-2 border-slate-300 pl-2 text-xs italic text-slate-500 dark:border-slate-600 dark:text-slate-400" aria-label={t.popup.quote}>
          {o.text}
        </blockquote>
      )}

      <textarea
        ref={mainRef}
        className={`${INPUT} min-h-20 resize-y`}
        aria-label={isNote ? t.popup.note : t.popup.comment}
        placeholder={isNote ? t.popup.textPlaceholder : t.popup.commentPlaceholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitMain}
      />

      <div className="flex items-center justify-between gap-2">
        <Swatches
          colors={isNote ? NOTE_PALETTE : MARKUP_PALETTE}
          value={o.color}
          label={t.popup.color}
          onPick={(c) => store().updateObject(o.id, { color: c } as Partial<EditorObject>, 'Change color')}
        />
        <label className="flex shrink-0 items-center gap-1">
          <input
            type="checkbox"
            checked={!!o.resolved}
            onChange={(e) => store().updateObject(o.id, { resolved: e.target.checked } as Partial<EditorObject>, e.target.checked ? 'Resolve' : 'Reopen')}
          />
          <Check size={14} aria-hidden="true" />
          {t.popup.resolve}
        </label>
      </div>

      {replies.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-slate-200 pt-2 dark:border-slate-700" aria-label={t.popup.reply}>
          {replies.map((r) => (
            <li key={r.id} className="rounded-md bg-slate-50 p-2 dark:bg-slate-900">
              <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">{r.author}</span>
                <span>{new Date(r.createdAt).toLocaleString()}</span>
                <button
                  type="button"
                  aria-label={t.popup.deleteReply}
                  title={t.popup.deleteReply}
                  className="rounded p-1 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-700"
                  onClick={() => {
                    const p = removeReplyPatch(o, r.id);
                    if (p) store().updateObject(o.id, p as Partial<EditorObject>, 'Delete reply');
                  }}
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </div>
              <p className="whitespace-pre-wrap break-words">{r.text}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-1">
        <textarea
          className={`${INPUT} min-h-12 resize-y`}
          aria-label={t.popup.reply}
          placeholder={t.popup.replyPlaceholder}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              addReply();
            }
          }}
        />
        <div className="flex items-center gap-2">
          <input
            className={`${INPUT} min-w-0 flex-1`}
            aria-label={t.popup.author}
            title={t.popup.author}
            value={author}
            maxLength={80}
            onChange={(e) => useAnnotateSettings.getState().set({ author: e.target.value })}
            onBlur={(e) => useAnnotateSettings.getState().set({ author: cleanAuthor(e.target.value) })}
          />
          <button type="button" className={reply.trim() ? BTN_PRIMARY : BTN} disabled={!reply.trim()} onClick={addReply}>
            {t.popup.reply}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Comment editor for the note / markup selected in `useAnnotateUi().popupId`. */
export function NotePopup() {
  const id = useAnnotateUi((s) => s.popupId);
  const obj = useEditorStore((s) => (id ? s.doc.objects[id] : undefined));
  useEffect(() => {
    if (id && !obj) useAnnotateUi.getState().openPopup(null);
  }, [id, obj]);
  if (!id || !obj || !isCommentable(obj)) return null;
  return <PopupBody key={id} o={obj} />;
}
