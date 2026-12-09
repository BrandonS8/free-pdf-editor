import { listFamilies } from '../../core/fonts/registry';
import { useEditorStore } from '../../model/store';
import type { EditorObject, RedactObject, TextEditObject, WhiteoutObject } from '../../model/types';
import { registerPropertyEditor } from '../overlay/propertyRegistry';
import type { PropertyEditorProps } from '../overlay/propertyRegistry';
import { useViewerStore } from '../viewer/viewerStore';
import { sampleBackground } from './sample';
import { contentStrings as t } from './strings';
import { isRestyled } from './textEdits';

const input =
  'h-8 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const toggle = (on: boolean): string =>
  `size-8 rounded-md border text-sm font-semibold ${on ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200' : 'border-slate-300 dark:border-slate-600'}`;

const patch = (objs: EditorObject[], p: Record<string, unknown>, label: string): void => {
  const patches: Record<string, Partial<EditorObject>> = {};
  for (const o of objs) patches[o.id] = p as Partial<EditorObject>;
  useEditorStore.getState().updateObjects(patches, label);
};

const hex6 = (c: string): string => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000');

function TextEditProps({ objects }: PropertyEditorProps) {
  const edits = objects.filter((o): o is TextEditObject => o.type === 'textEdit');
  const o = edits[0];
  if (!o) return null;
  const families = listFamilies().map((f) => f.family);
  const names = families.includes(o.fontFamily) ? families : [o.fontFamily, ...families];
  const label = (s: string): string => `Edit text: ${s}`;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex flex-col gap-1">
        <span className="text-slate-600 dark:text-slate-300">{t.props.text}</span>
        <input
          className={input}
          key={`${o.id}:${o.replacement}`}
          defaultValue={o.replacement}
          onBlur={(e) => e.currentTarget.value !== o.replacement && patch(edits, { replacement: e.currentTarget.value }, label('text'))}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <div className="text-xs text-slate-500 dark:text-slate-400">
        {t.props.original}: {o.original}
      </div>
      <label className="flex items-center gap-2">
        <span className="w-12 shrink-0 text-slate-600 dark:text-slate-300">{t.props.font}</span>
        <select className={`${input} flex-1`} value={o.fontFamily} onChange={(e) => patch(edits, { fontFamily: e.target.value }, label('font'))}>
          {names.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2">
          <span className="w-12 shrink-0 text-slate-600 dark:text-slate-300">{t.props.size}</span>
          <input
            type="number"
            min={4}
            max={200}
            step={0.5}
            className={`${input} w-16`}
            value={Math.round(o.fontSize * 10) / 10}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v >= 1) patch(edits, { fontSize: v }, label('size'));
            }}
          />
        </label>
        <button type="button" aria-pressed={o.bold} aria-label={t.props.bold} className={toggle(o.bold)} onClick={() => patch(edits, { bold: !o.bold }, label('bold'))}>
          B
        </button>
        <button type="button" aria-pressed={o.italic} aria-label={t.props.italic} className={`${toggle(o.italic)} italic`} onClick={() => patch(edits, { italic: !o.italic }, label('italic'))}>
          I
        </button>
        <input type="color" aria-label={t.props.color} className="size-8 rounded border border-slate-300 p-0.5 dark:border-slate-600" value={hex6(o.color)} onChange={(e) => patch(edits, { color: e.target.value }, label('color'))} />
      </div>
      {isRestyled(o) && <p className="text-xs text-amber-700 dark:text-amber-300">{t.props.restyled}</p>}
      <button
        type="button"
        className="min-h-8 rounded-md border border-slate-300 px-2 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
        onClick={() => {
          const b = o.baseStyle;
          patch(edits, { replacement: o.original, ...(b ? { fontFamily: b.fontFamily, fontSize: b.fontSize, bold: b.bold, italic: b.italic, color: b.color } : {}) }, label('revert'));
        }}
      >
        {t.props.revert}
      </button>
    </div>
  );
}

function WhiteoutProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is WhiteoutObject => o.type === 'whiteout');
  const o = items[0];
  if (!o) return null;
  const pick = (): void => {
    const doc = useEditorStore.getState().doc;
    const vr = useViewerStore.getState().viewRotation;
    const updates: Record<string, Partial<EditorObject>> = {};
    for (const w of items) {
      const page = doc.pages.find((p) => p.id === w.pageId);
      const c = page ? sampleBackground(page, w, vr) : null;
      if (c) updates[w.id] = { color: c } as Partial<EditorObject>;
    }
    useEditorStore.getState().updateObjects(updates, 'Pick whiteout color');
  };
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-slate-600 dark:text-slate-300">{t.props.whiteoutColor}</span>
      <input type="color" aria-label={t.props.whiteoutColor} className="size-8 rounded border border-slate-300 p-0.5 dark:border-slate-600" value={hex6(o.color)} onChange={(e) => patch(items, { color: e.target.value }, 'Whiteout color')} />
      <button type="button" className="min-h-8 rounded-md border border-slate-300 px-2 text-xs hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700" onClick={pick}>
        {t.props.pickColor}
      </button>
    </div>
  );
}

function RedactProps({ objects }: PropertyEditorProps) {
  const items = objects.filter((o): o is RedactObject => o.type === 'redact');
  const o = items[0];
  if (!o) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="text-xs text-rose-700 dark:text-rose-300">{t.redact.permanent}</p>
      <label className="flex items-center gap-2">
        <span className="text-slate-600 dark:text-slate-300">{t.props.redactFill}</span>
        <input type="color" aria-label={t.props.redactFill} className="size-8 rounded border border-slate-300 p-0.5 dark:border-slate-600" value={hex6(o.fill)} onChange={(e) => patch(items, { fill: e.target.value }, 'Redaction color')} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-slate-600 dark:text-slate-300">{t.props.overlayText}</span>
        <input className={input} placeholder={t.props.overlayPlaceholder} value={o.overlayText ?? ''} onChange={(e) => patch(items, { overlayText: e.target.value || undefined }, 'Redaction text')} />
      </label>
    </div>
  );
}

export function registerContentPropertyEditors(): void {
  registerPropertyEditor('textEdit', 'content-textEdit', TextEditProps);
  registerPropertyEditor('whiteout', 'content-whiteout', WhiteoutProps);
  registerPropertyEditor('redact', 'content-redact', RedactProps);
}
