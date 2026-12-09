/**
 * Create real AcroForm fields (for fields the user added in the editor) with pdf-lib.
 * Export calls `addFormFields(pdfDoc, fields)` before `applyFormValues`.
 */
import { PDFHexString, StandardFonts, TextAlignment, rgb } from '@cantoo/pdf-lib';
import type { PDFDocument, PDFForm, PDFPage } from '@cantoo/pdf-lib';
import { toPdfLibY } from '../../core/geometry';
import type { FormFieldSpec, Rect } from './types';

export interface AddFieldsResult {
  added: number;
  /** Names actually used (may differ from the spec when a name was already taken). */
  names: string[];
  warnings: string[];
}

/** Model rect (y-down, relative to the view box) -> pdf-lib widget rect (y-up, absolute). */
export function toWidgetRect(page: PDFPage, r: Rect): { x: number; y: number; width: number; height: number } {
  const box = page.getCropBox();
  return {
    x: box.x + r.x,
    y: box.y + toPdfLibY(r.y, r.h, box.height),
    width: r.w,
    height: r.h,
  };
}

function uniqueName(form: PDFForm, base: string, used: Set<string>): string {
  let name = base || 'field';
  let n = 2;
  while (used.has(name) || form.getFieldMaybe(name)) name = `${base}_${n++}`;
  used.add(name);
  return name;
}

const ALIGN = { left: TextAlignment.Left, center: TextAlignment.Center, right: TextAlignment.Right } as const;

/** Signature placeholder: pdf-lib cannot create /Sig fields, so build the widget dictionary by hand. */
function addSignatureField(pdfDoc: PDFDocument, form: PDFForm, page: PDFPage, name: string, r: Rect): void {
  const ctx = pdfDoc.context;
  const w = toWidgetRect(page, r);
  const dict = ctx.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    T: PDFHexString.fromText(name),
    Rect: [w.x, w.y, w.x + w.width, w.y + w.height],
    F: 4,
    P: page.ref,
    MK: { BC: [0.4, 0.4, 0.4], BG: [0.97, 0.97, 0.9] },
    BS: { W: 1, S: 'D', D: [3, 2] },
  });
  const ref = ctx.register(dict);
  page.node.addAnnot(ref);
  form.acroForm.addField(ref);
}

/**
 * Add the given fields to `pdfDoc` (page indexes refer to `pdfDoc`'s pages). Radio specs sharing a
 * name form one group. Problems are collected as warnings instead of thrown.
 */
export async function addFormFields(pdfDoc: PDFDocument, fields: readonly FormFieldSpec[]): Promise<AddFieldsResult> {
  const result: AddFieldsResult = { added: 0, names: [], warnings: [] };
  if (fields.length === 0) return result;
  const form = pdfDoc.getForm();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const used = new Set<string>();
  const radioGroups = new Map<string, ReturnType<PDFForm['createRadioGroup']>>();

  for (const spec of fields) {
    try {
      const page = pages[spec.pageIndex];
      if (!page) {
        result.warnings.push(`Field "${spec.name}": page ${spec.pageIndex + 1} does not exist.`);
        continue;
      }
      const box = toWidgetRect(page, spec.rect);
      const look = {
        ...box,
        font,
        borderWidth: spec.border ? 1 : 0,
        ...(spec.border ? { borderColor: rgb(0.2, 0.2, 0.2) } : {}),
      };

      if (spec.type === 'radio') {
        let group = radioGroups.get(spec.name);
        if (!group) {
          const name = uniqueName(form, spec.name, used);
          group = form.createRadioGroup(name);
          radioGroups.set(spec.name, group);
          result.names.push(name);
          result.added++;
        }
        const opt = spec.exportValue || `Option${group.getOptions().length + 1}`;
        group.addOptionToPage(opt, page, { ...look, borderWidth: spec.border === false ? 0 : 1, borderColor: rgb(0.2, 0.2, 0.2) });
        if (spec.value === true || spec.value === opt) group.select(opt);
        if (spec.readOnly) group.enableReadOnly();
        if (spec.required) group.enableRequired();
        continue;
      }

      const name = uniqueName(form, spec.name, used);
      switch (spec.type) {
        case 'text':
        case 'multiline': {
          const f = form.createTextField(name);
          if (spec.type === 'multiline') f.enableMultiline();
          if (spec.comb && spec.comb > 1) {
            f.setMaxLength(spec.comb);
            f.enableCombing();
          } else if (spec.maxLen) f.setMaxLength(spec.maxLen);
          f.addToPage(page, look);
          if (spec.fontSize) f.setFontSize(spec.fontSize);
          if (spec.align) f.setAlignment(ALIGN[spec.align]);
          if (typeof spec.value === 'string' && spec.value) f.setText(spec.value);
          if (spec.readOnly) f.enableReadOnly();
          if (spec.required) f.enableRequired();
          break;
        }
        case 'checkbox': {
          const f = form.createCheckBox(name);
          f.addToPage(page, { ...look, borderWidth: spec.border === false ? 0 : 1, borderColor: rgb(0.2, 0.2, 0.2) });
          if (spec.value === true) f.check();
          if (spec.readOnly) f.enableReadOnly();
          if (spec.required) f.enableRequired();
          break;
        }
        case 'dropdown': {
          const f = form.createDropdown(name);
          f.addOptions(spec.options ?? []);
          f.addToPage(page, look);
          if (spec.fontSize) f.setFontSize(spec.fontSize);
          if (typeof spec.value === 'string' && spec.value) f.select(spec.value);
          if (spec.readOnly) f.enableReadOnly();
          if (spec.required) f.enableRequired();
          break;
        }
        case 'signature':
          addSignatureField(pdfDoc, form, page, name, spec.rect);
          break;
      }
      result.names.push(name);
      result.added++;
    } catch (e) {
      result.warnings.push(`Could not add field "${spec.name}": ${(e as Error).message}`);
    }
  }

  try {
    form.updateFieldAppearances(font);
  } catch (e) {
    result.warnings.push(`Could not refresh field appearances: ${(e as Error).message}`);
  }
  return result;
}

/** Default spec for a new field drawn as `rect` (model coords). */
export function createFieldSpec(
  type: FormFieldSpec['type'],
  rect: Rect,
  opts: { pageIndex?: number; existingNames?: Iterable<string>; name?: string } = {},
): FormFieldSpec {
  const existing = new Set(opts.existingNames ?? []);
  const base = opts.name ?? { text: 'Text', multiline: 'Text', checkbox: 'Check', radio: 'Radio', dropdown: 'Dropdown', signature: 'Signature' }[type];
  let name = base;
  for (let n = 2; existing.has(name); n++) name = `${base}${n}`;
  const spec: FormFieldSpec = { name, type, pageIndex: opts.pageIndex ?? 0, rect: { ...rect } };
  switch (type) {
    case 'text':
      spec.fontSize = Math.max(6, Math.min(12, Math.round(rect.h * 0.55)));
      break;
    case 'multiline':
      spec.fontSize = 11;
      break;
    case 'checkbox':
      spec.exportValue = 'Yes';
      spec.border = true;
      break;
    case 'radio':
      spec.exportValue = 'Option1';
      break;
    case 'dropdown':
      spec.options = ['Option 1', 'Option 2'];
      spec.fontSize = Math.max(6, Math.min(12, Math.round(rect.h * 0.55)));
      break;
    case 'signature':
      break;
  }
  return spec;
}
