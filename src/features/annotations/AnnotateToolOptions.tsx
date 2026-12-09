import { useEffect } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import { ColorPicker } from '../../tools/draw/ColorPicker';
import { Chip, Divider, Group } from '../../tools/draw/controls';
import { MARKUP_TOOL_IDS, markupKindOfTool } from '../../tools/annotate/markupTools';
import { IMAGE_TOOL_ID, LINK_TOOL_ID, NOTE_TOOL_ID, STAMP_TOOL_ID } from '../../tools/annotate/simpleTools';
import { IMAGE_ACCEPT, normalizeImage } from './images';
import { useImageArm } from './imageArm';
import { BTN, INPUT, Swatches } from './parts';
import { NOTE_PALETTE, useAnnotateSettings } from './settings';
import { CUSTOM_TEXT_ID, STAMP_PRESETS } from './stamps';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';

/** Tool ids this options bar serves. */
export const ANNOTATE_TOOL_IDS: readonly string[] = [...Object.values(MARKUP_TOOL_IDS), NOTE_TOOL_ID, STAMP_TOOL_ID, IMAGE_TOOL_ID, LINK_TOOL_ID];
export const isAnnotateTool = (id: string): boolean => ANNOTATE_TOOL_IDS.includes(id);

const hint = 'shrink-0 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400';

function MarkupOptions({ tool }: { tool: string }) {
  const kind = markupKindOfTool(tool)!;
  const color = useAnnotateSettings((s) => s.markupColors[kind]);
  return (
    <>
      <ColorPicker label={t.options.color} value={color} onChange={(c) => c && useAnnotateSettings.getState().setMarkupColor(kind, c)} />
      <span className={hint}>{t.options.markupHint}</span>
    </>
  );
}

function NoteOptions() {
  const color = useAnnotateSettings((s) => s.noteColor);
  const author = useAnnotateSettings((s) => s.author);
  return (
    <>
      <Swatches colors={NOTE_PALETTE} value={color} label={t.options.color} onPick={(c) => useAnnotateSettings.getState().set({ noteColor: c })} />
      <label className="flex shrink-0 items-center gap-1 text-sm">
        <span className="text-slate-600 dark:text-slate-300">{t.options.author}</span>
        <input className={`${INPUT} w-32`} value={author} maxLength={80} onChange={(e) => useAnnotateSettings.getState().set({ author: e.target.value })} />
      </label>
      <span className={hint}>{t.options.noteHint}</span>
    </>
  );
}

function StampPreview({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="inline-block rounded-md border-2 px-1.5 text-[11px] font-bold uppercase leading-5"
      style={{ borderColor: color, color }}
    >
      {label}
    </span>
  );
}

function StampOptions() {
  const s = useAnnotateSettings();
  const images = useAnnotateUi((u) => u.imageStamps);
  useEffect(() => {
    void useAnnotateUi.getState().loadStamps();
  }, []);

  const addImage = async (file: File): Promise<void> => {
    try {
      const img = await normalizeImage(file);
      await useAnnotateUi.getState().saveImageStamp({
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image',
        dataUrl: img.dataUrl,
        width: img.width,
        height: img.height,
      });
      const list = useAnnotateUi.getState().imageStamps;
      const last = list[list.length - 1];
      if (last) s.set({ stampId: last.id });
    } catch {
      useAnnotateUi.getState().setNotice(t.image.decodeError);
    }
  };

  return (
    <>
      <div role="radiogroup" aria-label={t.options.stamp} className="flex shrink-0 items-center gap-1">
        {STAMP_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={s.stampId === p.id}
            aria-label={p.label}
            onClick={() => s.set({ stampId: p.id })}
            className={`rounded-md p-1 focus-visible:outline-2 focus-visible:outline-blue-500 ${s.stampId === p.id ? 'bg-blue-50 ring-2 ring-blue-400 dark:bg-blue-950' : 'hover:bg-slate-100 dark:hover:bg-slate-700'}`}
          >
            <StampPreview label={p.label} color={s.stampColor ?? p.color} />
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={s.stampId === CUSTOM_TEXT_ID}
          onClick={() => s.set({ stampId: CUSTOM_TEXT_ID })}
          className={`rounded-md p-1 text-xs focus-visible:outline-2 focus-visible:outline-blue-500 ${s.stampId === CUSTOM_TEXT_ID ? 'bg-blue-50 ring-2 ring-blue-400 dark:bg-blue-950' : 'hover:bg-slate-100 dark:hover:bg-slate-700'}`}
        >
          {t.options.customStamp}
        </button>
        {images.map((im) => (
          <span key={im.id} className="relative shrink-0">
            <button
              type="button"
              role="radio"
              aria-checked={s.stampId === im.id}
              aria-label={im.name}
              title={im.name}
              onClick={() => s.set({ stampId: im.id })}
              className={`block h-8 rounded-md bg-white p-0.5 focus-visible:outline-2 focus-visible:outline-blue-500 ${s.stampId === im.id ? 'ring-2 ring-blue-400' : 'border border-slate-300'}`}
            >
              <img src={im.dataUrl} alt="" className="h-full w-auto max-w-20 object-contain" />
            </button>
            <button
              type="button"
              aria-label={`${t.options.removeImageStamp}: ${im.name}`}
              title={t.options.removeImageStamp}
              onClick={() => void useAnnotateUi.getState().deleteImageStamp(im.id)}
              className="absolute -right-1 -top-1 rounded-full bg-slate-700 p-0.5 text-white"
            >
              <X size={10} aria-hidden="true" />
            </button>
          </span>
        ))}
        <label className={`${BTN} cursor-pointer`} title={t.options.addImageStamp}>
          <ImagePlus size={16} aria-hidden="true" />
          <span className="sr-only">{t.options.addImageStamp}</span>
          <input
            type="file"
            accept={IMAGE_ACCEPT}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void addImage(f);
            }}
          />
        </label>
      </div>
      <Divider />
      {s.stampId === CUSTOM_TEXT_ID && (
        <input
          className={`${INPUT} w-36 shrink-0`}
          aria-label={t.options.customText}
          value={s.customStampText}
          maxLength={40}
          onChange={(e) => s.set({ customStampText: e.target.value })}
        />
      )}
      <Group label={t.options.stamp}>
        <Chip label={t.options.date} pressed={s.stampDate} onClick={() => s.set({ stampDate: !s.stampDate })} />
        <Chip label={t.options.time} pressed={s.stampTime} onClick={() => s.set({ stampTime: !s.stampTime })} />
        <Chip label={t.options.user} pressed={s.stampUser} onClick={() => s.set({ stampUser: !s.stampUser })} />
      </Group>
      {s.stampUser && (
        <input
          className={`${INPUT} w-28 shrink-0`}
          aria-label={t.options.author}
          value={s.author}
          maxLength={80}
          onChange={(e) => s.set({ author: e.target.value })}
        />
      )}
      <ColorPicker label={t.options.stampColor} value={s.stampColor ?? '#c62828'} onChange={(c) => s.set({ stampColor: c })} />
      {s.stampColor && <Chip label={t.options.ownColor} pressed={false} onClick={() => s.set({ stampColor: null })} />}
      <span className={hint}>{t.options.stampHint}</span>
    </>
  );
}

function ImageOptions() {
  const armed = useImageArm((s) => s.armed);
  return (
    <>
      <button type="button" className={BTN} onClick={() => useImageArm.getState().pick()}>
        <ImagePlus size={16} aria-hidden="true" /> {t.options.insertImage}
      </button>
      {armed && <img src={armed.dataUrl} alt="" className="h-8 w-auto max-w-24 rounded border border-slate-300 object-contain" />}
      <span className={hint}>{t.options.imageHint}</span>
    </>
  );
}

/**
 * Options bar for the annotation tools (markup colours, note colour + author, stamp library, image
 * picker, link hint). Mount it next to the drawing `ToolOptions`; it renders nothing for other tools.
 */
export function AnnotateToolOptions() {
  const tool = useEditorStore((s) => s.ui.tool);
  if (!isAnnotateTool(tool)) return null;
  return (
    <div
      role="toolbar"
      aria-label={t.options.label}
      data-testid="annotate-options"
      className="safe-x flex shrink-0 items-center gap-3 overflow-x-auto border-b border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800/60"
    >
      {markupKindOfTool(tool) && <MarkupOptions tool={tool} />}
      {tool === NOTE_TOOL_ID && <NoteOptions />}
      {tool === STAMP_TOOL_ID && <StampOptions />}
      {tool === IMAGE_TOOL_ID && <ImageOptions />}
      {tool === LINK_TOOL_ID && <span className={hint}>{t.options.linkHint}</span>}
    </div>
  );
}
