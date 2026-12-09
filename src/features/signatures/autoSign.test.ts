// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PageRef } from '../../model/types';
import { openFixture } from '../forms/fixtures.test-util';
import type { FieldTarget, FormFieldInfo } from '../forms/types';
import { classifyTargets, countTargets, planAutoSign, planInitialEveryPage, scanForTargets } from './autoSign';
import type { AutoTarget } from './autoSign';
import type { SavedSignature } from './types';

const sig = (kind: 'signature' | 'initials', over: Partial<SavedSignature> = {}): SavedSignature => ({
  id: kind,
  kind,
  createdAt: 1,
  color: '#111111',
  width: kind === 'signature' ? 200 : 60,
  height: kind === 'signature' ? 50 : 40,
  svgPath: 'M0 0L1 1',
  isDefault: true,
  ...over,
});

const page = (i: number): PageRef => ({ id: `p${i}`, source: 's', sourceIndex: i, width: 612, height: 792, rotation: 0 });

describe('scanForTargets on form-flat.pdf', () => {
  it('finds the signature line and date fields', async () => {
    const pdf = await openFixture('form-flat.pdf');
    const targets = await scanForTargets([page(0)], () => pdf);
    const c = countTargets(targets);
    expect(c.signature).toBeGreaterThanOrEqual(1);
    expect(c.date).toBe(2);
    expect(targets.every((t) => t.pageId === 'p0' && t.pageIndex === 0)).toBe(true);
  });

  it('plans one placement per usable target, signature sitting on its line, dates as Helvetica text', async () => {
    const pdf = await openFixture('form-flat.pdf');
    const targets = await scanForTargets([page(0)], () => pdf);
    const objs = planAutoSign(targets, { signature: sig('signature'), initials: sig('initials'), dateText: '01/02/2026' });
    const sigs = objs.filter((o) => o.type === 'signature');
    const dates = objs.filter((o) => o.type === 'text');
    expect(sigs).toHaveLength(targets.filter((t) => t.kind === 'signature').length);
    expect(dates).toHaveLength(2);
    const line = targets.find((t) => t.kind === 'signature')!;
    const s = sigs[0]!;
    expect(s.x).toBeGreaterThanOrEqual(line.rect.x);
    expect(s.x + s.w).toBeLessThanOrEqual(line.rect.x + line.rect.w + 0.01);
    expect(s.y + s.h).toBeGreaterThanOrEqual(line.rect.y + line.rect.h);
    expect(s.y + s.h).toBeLessThanOrEqual(line.rect.y + line.rect.h + 2.5);
    if (dates[0]!.type === 'text') expect(dates[0]!.runs[0]!.text).toBe('01/02/2026');
  });

  it('skips signature lines when there is no signature, still places dates', async () => {
    const pdf = await openFixture('form-flat.pdf');
    const targets = await scanForTargets([page(0)], () => pdf);
    const objs = planAutoSign(targets, { dateText: 'x' });
    expect(objs.every((o) => o.type === 'text')).toBe(true);
  });

  it('skips blank pages', async () => {
    const t = await scanForTargets([{ ...page(0), source: null }], () => undefined);
    expect(t).toEqual([]);
  });
});

describe('classifyTargets', () => {
  const det = (over: Partial<FieldTarget>): FieldTarget => ({
    id: 'd',
    pageIndex: 0,
    rect: { x: 10, y: 10, w: 100, h: 10 },
    shape: 'underline',
    kind: 'signature',
    label: 'Signature',
    baselineY: 18,
    suggestedFontSize: 11,
    ...over,
  });
  const sigField = (rect = { x: 300, y: 300, w: 120, h: 30 }, over: Partial<FormFieldInfo> = {}): FormFieldInfo => ({
    name: 'Sign1',
    type: 'signature',
    pageIndex: 0,
    rect,
    widgets: [{ rect }],
    value: '',
    options: [],
    comb: false,
    readOnly: false,
    required: false,
    fontSize: 0,
    align: 'left',
    ...over,
  });

  it('keeps only signature/initials/date kinds and drops checkboxes', () => {
    const out = classifyTargets(
      [det({}), det({ id: 'n', kind: 'name' }), det({ id: 'c', kind: 'date', shape: 'checkbox' }), det({ id: 'dd', kind: 'date' }), det({ id: 'i', kind: 'initials', shape: 'box' })],
      [],
      { id: 'p0' },
      0,
    );
    expect(out.map((t) => t.id)).toEqual(['d', 'dd', 'i']);
  });

  it('adds AcroForm /Sig fields and lets them win over overlapping detections', () => {
    const f = sigField({ x: 10, y: 0, w: 120, h: 30 });
    const out = classifyTargets([det({})], [f], { id: 'p0' }, 0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ source: 'acroform', shape: 'widget', kind: 'signature' });
  });

  it('ignores read-only signature fields', () => {
    expect(classifyTargets([], [sigField(undefined, { readOnly: true })], { id: 'p0' }, 0)).toEqual([]);
  });

  it('fits a signature inside a widget and a date inside a box', () => {
    const f = sigField({ x: 300, y: 300, w: 120, h: 30 });
    const targets: AutoTarget[] = [
      ...classifyTargets([], [f], { id: 'p0' }, 0),
      ...classifyTargets([det({ id: 'bd', kind: 'date', shape: 'box', rect: { x: 50, y: 50, w: 80, h: 20 } })], [], { id: 'p0' }, 0),
    ];
    const objs = planAutoSign(targets, { signature: sig('signature'), dateText: '2026-01-02' });
    const s = objs.find((o) => o.type === 'signature')!;
    expect(s.x).toBeGreaterThanOrEqual(300);
    expect(s.x + s.w).toBeLessThanOrEqual(420);
    expect(s.y).toBeGreaterThanOrEqual(300);
    expect(s.y + s.h).toBeLessThanOrEqual(330);
    const d = objs.find((o) => o.type === 'text')!;
    expect(d.y).toBeGreaterThanOrEqual(50);
    expect(d.y + d.h).toBeLessThanOrEqual(70.01);
  });
});

describe('planInitialEveryPage', () => {
  it('places initials bottom-right with margin on all pages', () => {
    const objs = planInitialEveryPage([page(0), page(1), page(2)], sig('initials'), { corner: 'bottom-right', margin: 24 });
    expect(objs).toHaveLength(3);
    const o = objs[1]!;
    expect(o.pageId).toBe('p1');
    expect(o.x + o.w).toBeCloseTo(612 - 24, 5);
    expect(o.y + o.h).toBeCloseTo(792 - 24, 5);
    expect(o.w).toBe(60);
  });

  it('honours a page subset', () => {
    const objs = planInitialEveryPage([page(0), page(1), page(2)], sig('initials'), { corner: 'top-left', margin: 10, pageIds: ['p0', 'p2'] });
    expect(objs.map((o) => o.pageId)).toEqual(['p0', 'p2']);
    expect(objs[0]).toMatchObject({ x: 10, y: 10 });
  });
});
