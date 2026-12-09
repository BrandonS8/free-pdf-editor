import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { FormFieldInfo, FormFieldType, FormOption, FormWidget, Rect } from './types';

/** The subset of a pdf.js widget annotation this module reads. */
export interface WidgetAnnotation {
  subtype?: string;
  fieldType?: string;
  fieldName?: string;
  rect?: number[];
  fieldValue?: unknown;
  exportValue?: string;
  buttonValue?: string;
  options?: Array<{ exportValue: string; displayValue: string }>;
  radioButton?: boolean;
  checkBox?: boolean;
  pushButton?: boolean;
  multiLine?: boolean;
  multiSelect?: boolean;
  combo?: boolean;
  readOnly?: boolean;
  required?: boolean;
  maxLen?: number;
  comb?: boolean;
  fieldFlags?: number;
  annotationFlags?: number;
  textAlignment?: number | null;
  defaultAppearanceData?: { fontSize?: number };
}

// Field flag bits (PDF 32000-1 table 221/226/228/230).
const FF_READONLY = 1 << 0;
const FF_REQUIRED = 1 << 1;
const FF_COMBO = 1 << 17;
const FF_EDIT = 1 << 18;
const FF_MULTISELECT = 1 << 21;
// Annotation flags: hidden = 2, noView = 32.
const AF_HIDDEN = 2;
const AF_NOVIEW = 32;

export function widgetRect(rect: number[], view: number[]): Rect {
  const x1 = Math.min(rect[0]!, rect[2]!);
  const x2 = Math.max(rect[0]!, rect[2]!);
  const y1 = Math.min(rect[1]!, rect[3]!);
  const y2 = Math.max(rect[1]!, rect[3]!);
  return { x: x1 - view[0]!, y: view[3]! - y2, w: x2 - x1, h: y2 - y1 };
}

function unionRect(rs: Rect[]): Rect {
  const x1 = Math.min(...rs.map((r) => r.x));
  const y1 = Math.min(...rs.map((r) => r.y));
  const x2 = Math.max(...rs.map((r) => r.x + r.w));
  const y2 = Math.max(...rs.map((r) => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function fieldTypeOf(a: WidgetAnnotation): FormFieldType | null {
  switch (a.fieldType) {
    case 'Tx':
      return a.multiLine ? 'multiline' : 'text';
    case 'Btn':
      if (a.radioButton) return 'radio';
      if (a.checkBox) return 'checkbox';
      return 'button';
    case 'Ch':
      return (a.fieldFlags ?? 0) & FF_COMBO || a.combo ? 'dropdown' : 'listbox';
    case 'Sig':
      return 'signature';
    default:
      return null;
  }
}

const asStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)];

function valueOf(type: FormFieldType, a: WidgetAnnotation): FormFieldInfo['value'] {
  const fv = a.fieldValue;
  switch (type) {
    case 'checkbox':
      return fv != null && fv !== '' && fv !== 'Off' && fv !== false;
    case 'radio':
      return fv == null || fv === 'Off' ? '' : String(fv);
    case 'listbox':
      return asStrings(fv);
    case 'dropdown':
      return asStrings(fv)[0] ?? '';
    case 'signature':
    case 'button':
      return '';
    default:
      return Array.isArray(fv) ? fv.join('\n') : fv == null ? '' : String(fv);
  }
}

/**
 * Pure normalization of one page's widget annotations (radio widgets of the same name are
 * grouped into one field). `view` is `page.view`.
 */
export function normalizeWidgets(
  annotations: WidgetAnnotation[],
  pageIndex: number,
  view: number[],
): FormFieldInfo[] {
  const out: FormFieldInfo[] = [];
  const radios = new Map<string, FormFieldInfo>();

  for (const a of annotations) {
    if (a.subtype !== 'Widget' || !a.fieldName || !a.rect) continue;
    if ((a.annotationFlags ?? 0) & (AF_HIDDEN | AF_NOVIEW)) continue;
    const type = fieldTypeOf(a);
    if (!type) continue;
    const rect = widgetRect(a.rect, view);
    const flags = a.fieldFlags ?? 0;
    const widget: FormWidget = { rect };

    if (type === 'radio') {
      const val = a.buttonValue ?? a.exportValue ?? '';
      widget.exportValue = val;
      const existing = radios.get(a.fieldName);
      const selected = a.fieldValue != null && a.fieldValue !== 'Off' && String(a.fieldValue) === val;
      if (existing) {
        existing.widgets.push(widget);
        existing.options.push({ value: val, label: val });
        existing.rect = unionRect(existing.widgets.map((w) => w.rect));
        if (selected) existing.value = val;
        continue;
      }
      const info: FormFieldInfo = {
        name: a.fieldName,
        type,
        pageIndex,
        rect,
        widgets: [widget],
        value: selected ? val : '',
        options: [{ value: val, label: val }],
        comb: false,
        readOnly: !!a.readOnly || !!(flags & FF_READONLY),
        required: !!a.required || !!(flags & FF_REQUIRED),
        fontSize: 0,
        align: 'left',
      };
      radios.set(a.fieldName, info);
      out.push(info);
      continue;
    }

    const options: FormOption[] =
      type === 'dropdown' || type === 'listbox'
        ? (a.options ?? []).map((o) => ({ value: o.exportValue, label: o.displayValue }))
        : [];
    const info: FormFieldInfo = {
      name: a.fieldName,
      type,
      pageIndex,
      rect,
      widgets: [widget],
      value: valueOf(type, a),
      options,
      comb: !!a.comb,
      readOnly: !!a.readOnly || !!(flags & FF_READONLY),
      required: !!a.required || !!(flags & FF_REQUIRED),
      fontSize: a.defaultAppearanceData?.fontSize ?? 0,
      align: a.textAlignment === 1 ? 'center' : a.textAlignment === 2 ? 'right' : 'left',
    };
    if (a.maxLen && a.maxLen > 0) info.maxLen = a.maxLen;
    if (type === 'checkbox') {
      info.exportValue = a.exportValue && a.exportValue !== 'Off' ? a.exportValue : 'Yes';
      widget.exportValue = info.exportValue;
    }
    if (type === 'dropdown' && flags & FF_EDIT) info.editable = true;
    if (type === 'listbox' && (a.multiSelect || flags & FF_MULTISELECT)) info.multiSelect = true;
    out.push(info);
  }
  return out;
}

/** Read the form fields of one pdf.js page. */
export async function readPageFormFields(
  page: PDFPageProxy,
  pageIndex = page.pageNumber - 1,
): Promise<FormFieldInfo[]> {
  const annots = (await page.getAnnotations()) as WidgetAnnotation[];
  return normalizeWidgets(annots, pageIndex, page.view);
}

/** Read every form field in the document (empty array for non-form PDFs). */
export async function readFormFields(pdf: PDFDocumentProxy): Promise<FormFieldInfo[]> {
  // Cheap early-out: no AcroForm means no widgets worth scanning.
  try {
    if ((await pdf.getFieldObjects()) === null) return [];
  } catch {
    // fall through and scan the pages
  }
  const all: FormFieldInfo[] = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    all.push(...(await readPageFormFields(page, i)));
  }
  return all;
}

/** Initial `formValues` map (name -> value) for a document, skipping empty/default values. */
export function initialFormValues(fields: FormFieldInfo[]): Record<string, string | boolean | string[]> {
  const out: Record<string, string | boolean | string[]> = {};
  for (const f of fields) {
    if (f.type === 'signature' || f.type === 'button') continue;
    const v = f.value;
    if (v === '' || v === false || (Array.isArray(v) && v.length === 0)) continue;
    out[f.name] = v;
  }
  return out;
}
