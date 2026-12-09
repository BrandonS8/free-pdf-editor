import { useState } from 'react';
import { FlipHorizontal2, FlipVertical2, ImageUp, Crop, MessageSquare, Link2, Pencil } from 'lucide-react';
import { useEditorStore } from '../../model/store';
import type { EditorObject, ImageObject, LinkObject, MarkupKind, MarkupObject, NoteObject, StampObject } from '../../model/types';
import { registerPropertyEditor } from '../overlay/propertyRegistry';
import type { PropertyEditorProps } from '../overlay/propertyRegistry';
import { CropEditor } from './CropEditor';
import { cropBox, cropImage, flipImage, IMAGE_ACCEPT, normalizeImage } from './images';
import type { CropFraction } from './images';
import { describeLink } from './links';
import { MARKUP_PALETTE, NOTE_PALETTE } from './settings';
import { BTN, INPUT, Row, Swatches } from './parts';
import { annotStrings as t } from './strings';
import { useAnnotateUi } from './uiStore';
import { STAMP_PRESETS } from './stamps';

const store = () => useEditorStore.getState();

const patchAll = (objs: readonly EditorObject[], patch: Partial<EditorObject>, label: string): void => {
  const patches: Record<string, Partial<EditorObject>> = {};
  for (const o of objs) patches[o.id] = patch;
  store().updateObjects(patches, label);
};

// ---- markup --------------------------------------------------------------------------------------------

const KINDS: { kind: MarkupKind; label: string }[] = [
  { kind: 'highlight', label: t.menu.highlight },
  { kind: 'underline', label: t.menu.underline },
  { kind: 'strike', label: t.menu.strike },
  { kind: 'squiggly', label: t.tools.squiggly },
];

function MarkupProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is MarkupObject => o.type === 'markup');
  if (items.length === 0) return null;
  const first = items[0]!;
  const single = items.length === 1 ? first : null;
  return (
    <div className="flex flex-col gap-2">
      <Row label={t.options.color}>
        <Swatches
          colors={MARKUP_PALETTE}
          value={first.color}
          label={t.options.color}
          onPick={(c) => patchAll(items, { color: c } as Partial<EditorObject>, 'Change markup color')}
        />
      </Row>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t.options.label}>
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={items.every((o) => o.markup === k.kind)}
            onClick={() => patchAll(items, { markup: k.kind } as Partial<EditorObject>, 'Change markup type')}
            className={`${BTN} ${items.every((o) => o.markup === k.kind) ? 'border-blue-500 bg-blue-50 dark:bg-blue-950' : ''}`}
          >
            {k.label}
          </button>
        ))}
      </div>
      {single && (
        <>
          {single.text && <p className="line-clamp-3 text-xs italic text-slate-500 dark:text-slate-400">{single.text}</p>}
          <button type="button" className={BTN} onClick={() => useAnnotateUi.getState().openPopup(single.id)}>
            <MessageSquare size={16} aria-hidden="true" /> {single.comment ? t.popup.comment : t.menu.comment}
          </button>
        </>
      )}
    </div>
  );
}

// ---- note ------------------------------------------------------------------------------------------------

function NoteProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is NoteObject => o.type === 'note');
  if (items.length === 0) return null;
  const single = items.length === 1 ? items[0]! : null;
  return (
    <div className="flex flex-col gap-2">
      <Row label={t.popup.color}>
        <Swatches
          colors={NOTE_PALETTE}
          value={items[0]!.color}
          label={t.popup.color}
          onPick={(c) => patchAll(items, { color: c } as Partial<EditorObject>, 'Change note color')}
        />
      </Row>
      {single && (
        <button type="button" className={BTN} onClick={() => useAnnotateUi.getState().openPopup(single.id)}>
          <Pencil size={16} aria-hidden="true" /> {t.popup.note}
        </button>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={items.every((o) => !!o.resolved)}
          onChange={(e) => patchAll(items, { resolved: e.target.checked } as Partial<EditorObject>, 'Resolve note')}
        />
        {t.popup.resolve}
      </label>
    </div>
  );
}

// ---- stamp ------------------------------------------------------------------------------------------------

const STAMP_COLORS = ['#c62828', '#2e7d32', '#1565c0', '#e65100', '#6a1b9a', '#000000'] as const;

function StampProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is StampObject => o.type === 'stamp');
  const [label, setLabel] = useState<{ id: string; text: string } | null>(null);
  if (items.length === 0) return null;
  const single = items.length === 1 ? items[0]! : null;
  const textStamp = single && !single.dataUrl;
  const shown = single && label?.id === single.id ? label.text : (single?.label ?? '');
  const commit = (): void => {
    if (single && label?.id === single.id && label.text.trim() && label.text !== single.label) {
      store().updateObject(single.id, { label: label.text.trim() } as Partial<EditorObject>, 'Edit stamp text');
    }
    setLabel(null);
  };
  return (
    <div className="flex flex-col gap-2">
      {items.every((o) => !o.dataUrl) && (
        <Row label={t.options.stampColor}>
          <Swatches
            colors={STAMP_COLORS}
            value={items[0]!.color}
            label={t.options.stampColor}
            onPick={(c) => patchAll(items, { color: c } as Partial<EditorObject>, 'Change stamp color')}
          />
        </Row>
      )}
      {textStamp && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-slate-600 dark:text-slate-300">{t.options.customText}</span>
          <input
            className={INPUT}
            value={shown}
            maxLength={40}
            list="stamp-labels"
            onChange={(e) => setLabel({ id: single.id, text: e.target.value })}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <datalist id="stamp-labels">
            {STAMP_PRESETS.map((p) => (
              <option key={p.id} value={p.label} />
            ))}
          </datalist>
        </label>
      )}
    </div>
  );
}

// ---- image ------------------------------------------------------------------------------------------------

function ImageProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is ImageObject => o.type === 'image');
  const [cropping, setCropping] = useState(false);
  const [busy, setBusy] = useState(false);
  if (items.length === 0) return null;
  const single = items.length === 1 ? items[0]! : null;

  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await fn();
    } catch {
      useAnnotateUi.getState().setNotice(t.image.decodeError);
    } finally {
      setBusy(false);
    }
  };

  const flip = (h: boolean, v: boolean): Promise<void> =>
    run(async () => {
      const patches: Record<string, Partial<EditorObject>> = {};
      for (const o of items) {
        const r = await flipImage(o.dataUrl, o.mime, h, v);
        patches[o.id] = { dataUrl: r.dataUrl, mime: r.mime } as Partial<EditorObject>;
      }
      store().updateObjects(patches, 'Flip image');
    });

  const replace = (file: File): Promise<void> =>
    run(async () => {
      if (!single) return;
      const r = await normalizeImage(file);
      // Keep the centre and width; the height follows the new image's aspect ratio.
      const aspect = r.height / r.width;
      const w = single.w;
      const h = w * aspect;
      store().updateObject(
        single.id,
        {
          dataUrl: r.dataUrl,
          mime: r.mime,
          naturalW: r.width,
          naturalH: r.height,
          x: single.x + single.w / 2 - w / 2,
          y: single.y + single.h / 2 - h / 2,
          h,
        } as Partial<EditorObject>,
        'Replace image',
      );
    });

  const applyCrop = (c: CropFraction): Promise<void> =>
    run(async () => {
      if (!single) return;
      const r = await cropImage(single.dataUrl, single.mime, c);
      const box = cropBox(single, c);
      store().updateObject(
        single.id,
        { dataUrl: r.dataUrl, mime: r.mime, naturalW: r.width, naturalH: r.height, ...box } as Partial<EditorObject>,
        'Crop image',
      );
      setCropping(false);
    });

  if (cropping && single) {
    return (
      <CropEditor
        src={single.dataUrl}
        aspect={single.naturalH / Math.max(1, single.naturalW)}
        onApply={(c) => void applyCrop(c)}
        onCancel={() => setCropping(false)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={BTN} disabled={busy} onClick={() => void flip(true, false)} aria-label={t.image.flipH} title={t.image.flipH}>
          <FlipHorizontal2 size={16} aria-hidden="true" />
        </button>
        <button type="button" className={BTN} disabled={busy} onClick={() => void flip(false, true)} aria-label={t.image.flipV} title={t.image.flipV}>
          <FlipVertical2 size={16} aria-hidden="true" />
        </button>
        {single && (
          <button type="button" className={BTN} disabled={busy} onClick={() => setCropping(true)}>
            <Crop size={16} aria-hidden="true" /> {t.image.crop}
          </button>
        )}
        {single && (
          <label className={`${BTN} cursor-pointer`}>
            <ImageUp size={16} aria-hidden="true" /> {t.image.replace}
            <input
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void replace(f);
              }}
            />
          </label>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={items.every((o) => o.lockAspect !== false)}
          onChange={(e) => patchAll(items, { lockAspect: e.target.checked } as Partial<EditorObject>, 'Toggle aspect lock')}
        />
        {t.image.lockAspect}
      </label>
    </div>
  );
}

// ---- link -------------------------------------------------------------------------------------------------

function LinkProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is LinkObject => o.type === 'link');
  const single = items.length === 1 ? items[0]! : null;
  if (!single) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="break-all text-sm text-slate-600 dark:text-slate-300">{describeLink(single) || '-'}</p>
      <button type="button" className={BTN} onClick={() => useAnnotateUi.getState().openLinkEditor(single.id)}>
        <Link2 size={16} aria-hidden="true" /> {t.link.label}
      </button>
    </div>
  );
}

/** Register the markup / note / stamp / image / link sections of the properties panel (idempotent). */
export function registerAnnotatePropertyEditors(): () => void {
  const offs = [
    registerPropertyEditor('markup', 'annot-markup', MarkupProps),
    registerPropertyEditor('note', 'annot-note', NoteProps),
    registerPropertyEditor('stamp', 'annot-stamp', StampProps),
    registerPropertyEditor('image', 'annot-image', ImageProps),
    registerPropertyEditor('link', 'annot-link', LinkProps),
  ];
  return () => offs.forEach((f) => f());
}
