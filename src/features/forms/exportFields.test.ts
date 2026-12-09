// @vitest-environment node
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFRadioGroup, PDFSignature, PDFTextField } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { addFormFields, createFieldSpec, toWidgetRect } from './exportFields';
import { readPageFormFields } from './acroform';
import { loadPdfjsLegacy } from './fixtures.test-util';
import type { FormFieldSpec } from './types';

describe('addFormFields', () => {
  it('creates real fields at the right rects (y-flip) and round-trips', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    doc.addPage([300, 200]);
    const specs: FormFieldSpec[] = [
      { name: 'full', type: 'text', pageIndex: 0, rect: { x: 100, y: 100, w: 200, h: 20 }, fontSize: 11, value: 'Ada' },
      { name: 'zip', type: 'text', pageIndex: 0, rect: { x: 100, y: 140, w: 120, h: 24 }, comb: 5 },
      { name: 'notes', type: 'multiline', pageIndex: 0, rect: { x: 100, y: 180, w: 200, h: 60 } },
      { name: 'ok', type: 'checkbox', pageIndex: 0, rect: { x: 50, y: 50, w: 12, h: 12 }, value: true },
      { name: 'pick', type: 'radio', pageIndex: 0, rect: { x: 50, y: 300, w: 12, h: 12 }, exportValue: 'A' },
      { name: 'pick', type: 'radio', pageIndex: 0, rect: { x: 90, y: 300, w: 12, h: 12 }, exportValue: 'B', value: 'B' },
      { name: 'country', type: 'dropdown', pageIndex: 0, rect: { x: 100, y: 330, w: 150, h: 20 }, options: ['US', 'CA'], value: 'CA' },
      { name: 'sig', type: 'signature', pageIndex: 1, rect: { x: 10, y: 20, w: 100, h: 40 } },
      { name: 'full', type: 'text', pageIndex: 1, rect: { x: 10, y: 100, w: 100, h: 20 } }, // duplicate name
    ];
    const res = await addFormFields(doc, specs);
    expect(res.warnings).toEqual([]);
    expect(res.added).toBe(8);
    expect(res.names).toContain('full_2');

    const bytes = await doc.save();
    const re = await PDFDocument.load(bytes);
    const form = re.getForm();
    expect(form.getFields().map((f) => f.getName()).sort()).toEqual(
      ['country', 'full', 'full_2', 'notes', 'ok', 'pick', 'sig', 'zip'],
    );
    expect(form.getField('full')).toBeInstanceOf(PDFTextField);
    expect(form.getTextField('full').getText()).toBe('Ada');
    expect(form.getTextField('zip').isCombed()).toBe(true);
    expect(form.getTextField('zip').getMaxLength()).toBe(5);
    expect(form.getTextField('notes').isMultiline()).toBe(true);
    expect(form.getField('ok')).toBeInstanceOf(PDFCheckBox);
    expect(form.getCheckBox('ok').isChecked()).toBe(true);
    const radio = form.getField('pick') as PDFRadioGroup;
    expect(radio).toBeInstanceOf(PDFRadioGroup);
    expect(radio.getOptions()).toEqual(['A', 'B']);
    expect(radio.getSelected()).toBe('B');
    expect(form.getField('country')).toBeInstanceOf(PDFDropdown);
    expect(form.getDropdown('country').getSelected()).toEqual(['CA']);
    expect(form.getField('sig')).toBeInstanceOf(PDFSignature);

    // widget geometry: model y=100,h=20 on 792pt page -> pdf y = 792-100-20 = 672
    const w = form.getTextField('full').acroField.getWidgets()[0]!.getRectangle();
    expect(w).toEqual({ x: 100, y: 672, width: 200, height: 20 });
    const sigW = form.getField('sig').acroField.getWidgets()[0]!.getRectangle();
    expect(sigW).toEqual({ x: 10, y: 200 - 20 - 40, width: 100, height: 40 });
    expect(re.getPage(1).node.Annots()!.size()).toBe(2);
    expect(toWidgetRect(page, { x: 0, y: 0, w: 10, h: 10 })).toEqual({ x: 0, y: 782, width: 10, height: 10 });

    // and pdf.js reads them back at the same model rects
    const pdfjs = await loadPdfjsLegacy();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    const read = await readPageFormFields(await pdf.getPage(1), 0);
    const full = read.find((f) => f.name === 'full')!;
    expect(full.rect).toEqual({ x: 100, y: 100, w: 200, h: 20 });
    expect(read.find((f) => f.name === 'pick')!.options.map((o) => o.value)).toEqual(['A', 'B']);
    expect(read.find((f) => f.name === 'zip')!.comb).toBe(true);
  });

  it('honors a non-zero crop box origin and reports bad pages', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    page.setCropBox(50, 100, 400, 500);
    const res = await addFormFields(doc, [
      { name: 'a', type: 'text', pageIndex: 0, rect: { x: 10, y: 10, w: 100, h: 20 } },
      { name: 'b', type: 'text', pageIndex: 5, rect: { x: 0, y: 0, w: 10, h: 10 } },
    ]);
    expect(res.added).toBe(1);
    expect(res.warnings).toHaveLength(1);
    const r = doc.getForm().getTextField('a').acroField.getWidgets()[0]!.getRectangle();
    expect(r).toEqual({ x: 60, y: 100 + 500 - 10 - 20, width: 100, height: 20 });
  });

  it('createFieldSpec picks unique names and defaults', () => {
    const s = createFieldSpec('text', { x: 0, y: 0, w: 100, h: 20 }, { existingNames: ['Text', 'Text2'] });
    expect(s.name).toBe('Text3');
    expect(s.fontSize).toBe(11);
    expect(createFieldSpec('dropdown', { x: 0, y: 0, w: 10, h: 10 }).options).toHaveLength(2);
    expect(createFieldSpec('checkbox', { x: 0, y: 0, w: 10, h: 10 }).exportValue).toBe('Yes');
  });
});
