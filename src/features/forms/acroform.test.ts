// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { initialFormValues, normalizeWidgets, readFormFields } from './acroform';
import { openFixture } from './fixtures.test-util';

describe('readFormFields on form-fillable.pdf', () => {
  it('reads every field with type, rect and options', async () => {
    const pdf = await openFixture('form-fillable.pdf');
    const fields = await readFormFields(pdf);
    const by = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(fields.map((f) => f.name).sort()).toEqual(['agree', 'comments', 'country', 'date', 'email', 'name', 'size']);

    expect(by.name!.type).toBe('text');
    expect(by.email!.type).toBe('text');
    expect(by.date!.type).toBe('text');
    expect(by.comments!.type).toBe('multiline');
    expect(by.agree!.type).toBe('checkbox');
    expect(by.agree!.value).toBe(false);
    expect(by.agree!.exportValue).toBe('Yes');
    expect(by.size!.type).toBe('radio');
    expect(by.size!.options.map((o) => o.value)).toEqual(['S', 'M', 'L']);
    expect(by.size!.widgets).toHaveLength(3);
    expect(by.size!.value).toBe('');
    expect(by.country!.type).toBe('dropdown');
    expect(by.country!.options.map((o) => o.value)).toEqual(['United States', 'Canada', 'United Kingdom', 'Germany', 'Other']);
    expect(by.country!.value).toBe('Canada');

    // widget rect [179.5, 677.5, 480.5, 698.5] on a 792pt page -> model y-down
    expect(by.name!.rect.x).toBeCloseTo(179.5);
    expect(by.name!.rect.y).toBeCloseTo(792 - 698.5);
    expect(by.name!.rect.w).toBeCloseTo(301);
    expect(by.name!.rect.h).toBeCloseTo(21);
    expect(by.name!.pageIndex).toBe(0);
    expect(by.name!.readOnly).toBe(false);
    expect(by.name!.align).toBe('left');

    expect(initialFormValues(fields)).toEqual({ country: 'Canada' });
  });

  it('returns [] for a PDF without a form', async () => {
    const pdf = await openFixture('simple.pdf');
    expect(await readFormFields(pdf)).toEqual([]);
  });
});

describe('normalizeWidgets', () => {
  it('honors the view box offset, flags and radio selection', () => {
    const fields = normalizeWidgets(
      [
        { subtype: 'Widget', fieldType: 'Tx', fieldName: 't', rect: [110, 120, 210, 140], fieldValue: 'hi', maxLen: 5, comb: true, fieldFlags: 3, textAlignment: 1 },
        { subtype: 'Widget', fieldType: 'Btn', fieldName: 'r', rect: [0, 0, 10, 10], radioButton: true, buttonValue: 'A', fieldValue: 'B' },
        { subtype: 'Widget', fieldType: 'Btn', fieldName: 'r', rect: [20, 0, 30, 10], radioButton: true, buttonValue: 'B', fieldValue: 'B' },
        { subtype: 'Widget', fieldType: 'Ch', fieldName: 'l', rect: [0, 0, 10, 10], fieldValue: ['a', 'b'], fieldFlags: 1 << 21, options: [{ exportValue: 'a', displayValue: 'A' }] },
        { subtype: 'Widget', fieldType: 'Sig', fieldName: 's', rect: [0, 0, 10, 10] },
        { subtype: 'Widget', fieldType: 'Tx', fieldName: 'hidden', rect: [0, 0, 10, 10], annotationFlags: 2 },
        { subtype: 'Link', rect: [0, 0, 1, 1] },
      ],
      2,
      [100, 100, 400, 500],
    );
    expect(fields.map((f) => f.type)).toEqual(['text', 'radio', 'listbox', 'signature']);
    const t = fields[0]!;
    expect(t.rect).toEqual({ x: 10, y: 500 - 140, w: 100, h: 20 });
    expect(t).toMatchObject({ pageIndex: 2, value: 'hi', maxLen: 5, comb: true, readOnly: true, required: true, align: 'center' });
    expect(fields[1]!.value).toBe('B');
    expect(fields[1]!.widgets).toHaveLength(2);
    expect(fields[2]!.value).toEqual(['a', 'b']);
    expect(fields[2]!.multiSelect).toBe(true);
  });
});
