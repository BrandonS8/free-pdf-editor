import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useEditorStore } from '../../../model/store';
import type { FormValue } from '../../../model/types';
import { MAX_FONT_SIZE } from '../metrics';
import type { FormFieldInfo, FormWidget } from '../types';

/** Write one AcroForm value as an undoable step (no-op when unchanged). */
export function setFormValue(name: string, value: FormValue, label = 'Fill field'): void {
  useEditorStore.getState().commit(label, (doc) => {
    const prev = doc.formValues[name];
    const same = Array.isArray(prev) && Array.isArray(value) ? prev.length === value.length && prev.every((v, i) => v === value[i]) : prev === value;
    if (same) return doc;
    return { ...doc, formValues: { ...doc.formValues, [name]: value } };
  });
}

const asText = (v: FormValue | undefined, fallback: FormFieldInfo['value']): string => {
  const x = v ?? fallback;
  return typeof x === 'string' ? x : Array.isArray(x) ? x.join('\n') : '';
};
const asList = (v: FormValue | undefined, fallback: FormFieldInfo['value']): string[] => {
  const x = v ?? fallback;
  return Array.isArray(x) ? x : typeof x === 'string' && x ? [x] : [];
};

/** Font size (points) used inside a widget: the field's own, else fitted to its height. */
export function widgetFontSize(f: Pick<FormFieldInfo, 'fontSize' | 'type'>, w: FormWidget): number {
  if (f.fontSize > 0) return f.fontSize;
  const h = w.rect.h;
  return Math.max(5, Math.min(h * 0.7, f.type === 'multiline' ? 12 : MAX_FONT_SIZE));
}

function boxStyle(w: FormWidget, highlight: boolean, readOnly: boolean): CSSProperties {
  return {
    position: 'absolute',
    left: w.rect.x,
    top: w.rect.y,
    width: w.rect.w,
    height: w.rect.h,
    boxSizing: 'border-box',
    margin: 0,
    pointerEvents: 'auto',
    background: readOnly ? 'rgba(241,245,249,0.9)' : highlight ? 'rgba(191,219,254,0.85)' : 'rgb(255,255,255)',
    boxShadow: highlight && !readOnly ? 'inset 0 0 0 0.75px rgba(37,99,235,0.7)' : 'inset 0 0 0 0.5px rgba(0,0,0,0.3)',
    border: 'none',
    outlineOffset: 0,
    color: '#111',
  };
}

interface Props {
  field: FormFieldInfo;
  highlight: boolean;
}

export function TextFieldInput({ field, highlight }: Props) {
  const stored = useEditorStore((s) => s.doc.formValues[field.name]);
  const value = asText(stored, field.value);
  // A draft is only valid for the stored value it was typed over (undo/redo drops it).
  const [d, setD] = useState<{ base: string; v: string } | null>(null);
  const draft = d && d.base === value ? d.v : null;
  const setDraft = (v: string | null): void => setD(v === null ? null : { base: value, v });
  const w = field.widgets[0]!;
  const fs = widgetFontSize(field, w);
  const commit = (): void => {
    if (draft !== null) setFormValue(field.name, draft);
    setDraft(null);
  };

  const common = {
    value: draft ?? value,
    disabled: false,
    readOnly: field.readOnly,
    maxLength: field.maxLen,
    'data-no-tool': '',
    'data-field-name': field.name,
    'aria-label': field.name,
    tabIndex: field.readOnly ? -1 : 0,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: commit,
  };
  const base = boxStyle(w, highlight, field.readOnly);
  if (field.type === 'multiline') {
    return (
      <textarea
        {...common}
        style={{ ...base, fontSize: fs, lineHeight: 1.15, padding: '1px 2px', resize: 'none', textAlign: field.align, fontFamily: 'Helvetica, Arial, sans-serif' }}
      />
    );
  }
  const cells = field.comb ? (field.maxLen ?? 0) : 0;
  const comb: CSSProperties =
    cells > 0
      ? (() => {
          const cw = w.rect.w / cells;
          const glyph = fs * 0.6;
          return {
            fontFamily: '"Courier New", Courier, monospace',
            letterSpacing: cw - glyph,
            paddingLeft: (cw - glyph) / 2,
            backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${cw - 0.5}px, rgba(0,0,0,0.35) ${cw - 0.5}px, rgba(0,0,0,0.35) ${cw}px)`,
          };
        })()
      : {};
  return (
    <input
      {...common}
      type="text"
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
      style={{ ...base, fontSize: fs, padding: cells > 0 ? 0 : '0 2px', textAlign: field.align, fontFamily: 'Helvetica, Arial, sans-serif', ...comb }}
    />
  );
}

export function CheckboxInput({ field, highlight }: Props) {
  const stored = useEditorStore((s) => s.doc.formValues[field.name]);
  const checked = typeof stored === 'boolean' ? stored : typeof field.value === 'boolean' ? field.value : false;
  const w = field.widgets[0]!;
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={field.readOnly}
      data-no-tool=""
      data-field-name={field.name}
      aria-label={field.name}
      onChange={(e) => setFormValue(field.name, e.target.checked, e.target.checked ? 'Check box' : 'Uncheck box')}
      style={{ ...boxStyle(w, highlight, field.readOnly), accentColor: '#2563eb', cursor: field.readOnly ? 'default' : 'pointer' }}
    />
  );
}

export function RadioInputs({ field, highlight }: Props) {
  const stored = useEditorStore((s) => s.doc.formValues[field.name]);
  const value = typeof stored === 'string' ? stored : typeof field.value === 'string' ? field.value : '';
  return (
    <>
      {field.widgets.map((w, i) => (
        <input
          key={`${field.name}-${w.exportValue ?? i}-${i}`}
          type="radio"
          name={field.name}
          checked={value !== '' && value === w.exportValue}
          disabled={field.readOnly}
          data-no-tool=""
          data-field-name={field.name}
          aria-label={`${field.name}: ${w.exportValue ?? i + 1}`}
          onChange={() => setFormValue(field.name, w.exportValue ?? '', 'Select option')}
          style={{ ...boxStyle(w, highlight, field.readOnly), borderRadius: '50%', accentColor: '#2563eb', cursor: field.readOnly ? 'default' : 'pointer' }}
        />
      ))}
    </>
  );
}

export function ChoiceInput({ field, highlight }: Props) {
  const stored = useEditorStore((s) => s.doc.formValues[field.name]);
  const w = field.widgets[0]!;
  const fs = widgetFontSize(field, w);
  const base = { ...boxStyle(w, highlight, field.readOnly), fontSize: fs, padding: '0 1px', fontFamily: 'Helvetica, Arial, sans-serif' };
  if (field.type === 'listbox') {
    const sel = asList(stored, field.value);
    return (
      <select
        multiple={field.multiSelect}
        size={Math.max(2, field.options.length)}
        value={field.multiSelect ? sel : (sel[0] ?? '')}
        disabled={field.readOnly}
        data-no-tool=""
        data-field-name={field.name}
        aria-label={field.name}
        onChange={(e) => setFormValue(field.name, Array.from(e.target.selectedOptions, (o) => o.value))}
        style={base}
      >
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const current = asText(stored, field.value);
  if (field.editable) {
    return <EditableCombo field={field} style={base} current={current} />;
  }
  return (
    <select
      value={current}
      disabled={field.readOnly}
      data-no-tool=""
      data-field-name={field.name}
      aria-label={field.name}
      onChange={(e) => setFormValue(field.name, e.target.value)}
      style={base}
    >
      <option value="" />
      {field.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function EditableCombo({ field, style, current }: { field: FormFieldInfo; style: CSSProperties; current: string }) {
  const [d, setD] = useState<{ base: string; v: string } | null>(null);
  const draft = d && d.base === current ? d.v : null;
  const setDraft = (v: string | null): void => setD(v === null ? null : { base: current, v });
  const listId = `fpe-list-${field.name.replace(/\W/g, '_')}`;
  const commit = (): void => {
    if (draft !== null) setFormValue(field.name, draft);
    setDraft(null);
  };
  return (
    <>
      <input
        type="text"
        list={listId}
        value={draft ?? current}
        disabled={field.readOnly}
        data-no-tool=""
        data-field-name={field.name}
        aria-label={field.name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        style={style}
      />
      <datalist id={listId}>
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </datalist>
    </>
  );
}

/** The right input for a field type (null for signature/button fields). */
export function FieldInput({ field, highlight }: Props) {
  switch (field.type) {
    case 'text':
    case 'multiline':
      return <TextFieldInput field={field} highlight={highlight} />;
    case 'checkbox':
      return <CheckboxInput field={field} highlight={highlight} />;
    case 'radio':
      return <RadioInputs field={field} highlight={highlight} />;
    case 'dropdown':
    case 'listbox':
      return <ChoiceInput field={field} highlight={highlight} />;
    default:
      return null;
  }
}
