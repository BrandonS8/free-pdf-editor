// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { OP, detectFromScan, detectTargets, scanPage } from './detect';
import type { PageScan } from './detect';
import { guessKind } from './kinds';
import { loadPdfjsLegacy, openFixture } from './fixtures.test-util';

async function flatTargets() {
  const pdf = await openFixture('form-flat.pdf');
  const page = await pdf.getPage(1);
  return { page, targets: await detectTargets(page) };
}

describe('OP constants', () => {
  it('match pdfjs OPS', async () => {
    const { OPS } = await loadPdfjsLegacy();
    for (const [k, v] of Object.entries(OP)) expect(OPS[k as keyof typeof OPS], k).toBe(v);
  });
});

describe('detectTargets on form-flat.pdf', () => {
  it('finds underlines with labels (model coords, y-down)', async () => {
    const { targets } = await flatTargets();
    const under = targets.filter((t) => t.shape === 'underline');
    const by = (label: string) => under.filter((t) => t.label === label);

    const name = by('Name');
    expect(name).toHaveLength(1);
    expect(name[0]!.kind).toBe('name');
    // line at pdf y=680 on a 792pt page -> model y=112; strip sits on the line
    expect(name[0]!.rect.x).toBeCloseTo(170, 0);
    expect(name[0]!.rect.w).toBeCloseTo(350, 0);
    expect(name[0]!.rect.y + name[0]!.rect.h).toBeCloseTo(112, 0);
    expect(name[0]!.baselineY).toBeCloseTo(110, 0);
    expect(name[0]!.suggestedFontSize).toBe(11);

    const address = by('Address');
    expect(address).toHaveLength(2); // second line inherits the label
    expect(address.every((t) => t.kind === 'address')).toBe(true);

    expect(by('Date:'.replace(':', '')).length).toBe(2); // "Date:" and "Date"
    const dates = by('Date');
    expect(dates.every((t) => t.kind === 'date')).toBe(true);
    expect(dates.map((d) => Math.round(d.rect.x)).sort()).toEqual([170, 460]);

    const sig = by('Signature');
    expect(sig).toHaveLength(1);
    expect(sig[0]!.kind).toBe('signature');
    expect(sig[0]!.rect.x).toBeCloseTo(170, 0);
    expect(sig[0]!.rect.w).toBeCloseTo(230, 0);
    expect(under).toHaveLength(6);
  });

  it('finds the 6-cell ZIP comb', async () => {
    const { targets } = await flatTargets();
    const combs = targets.filter((t) => t.shape === 'comb');
    expect(combs).toHaveLength(1);
    const zip = combs[0]!;
    expect(zip.comb).toBe(6);
    expect(zip.label).toBe('ZIP');
    expect(zip.kind).toBe('zip');
    expect(zip.rect.x).toBeCloseTo(170, 0);
    expect(zip.rect.w).toBeCloseTo(5 * 24 + 20, 0);
    expect(zip.rect.h).toBeCloseTo(24, 0);
    expect(zip.baselineY).toBeGreaterThan(zip.rect.y);
    expect(zip.baselineY).toBeLessThan(zip.rect.y + zip.rect.h);
  });

  it('finds the 3x3 table as 9 cells and no stray boxes', async () => {
    const { targets } = await flatTargets();
    const cells = targets.filter((t) => t.shape === 'cell');
    expect(cells).toHaveLength(9);
    expect(new Set(cells.map((c) => Math.round(c.rect.x))).size).toBe(3);
    expect(new Set(cells.map((c) => Math.round(c.rect.y))).size).toBe(3);
    expect(cells.every((c) => Math.abs(c.rect.w - 80) < 0.5 && Math.abs(c.rect.h - 30) < 0.5)).toBe(true);
    expect(targets.filter((t) => t.shape === 'box' || t.shape === 'checkbox')).toHaveLength(0);
    expect(targets).toHaveLength(6 + 1 + 9);
  });

  it('has stable reading-order ids and is fast', async () => {
    const { page, targets } = await flatTargets();
    expect(targets[0]!.id).toBe('p0-t0');
    for (let i = 1; i < targets.length; i++) {
      expect(targets[i]!.rect.y + 3).toBeGreaterThanOrEqual(targets[i - 1]!.rect.y - 3);
    }
    const scan = await scanPage(page);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) detectFromScan(scan);
    expect((performance.now() - t0) / 20).toBeLessThan(50);
  });
});

describe('detectFromScan heuristics', () => {
  const base = (over: Partial<PageScan>): PageScan => ({ width: 612, height: 792, shapes: [], texts: [], ...over });
  const rect = (x: number, y: number, w: number, h: number) => ({
    kind: 'rect' as const, x, y, w, h, stroked: true, filled: false, lineWidth: 1, fillLum: null,
  });

  it('detects checkboxes with a label on the right', () => {
    const t = detectFromScan(
      base({
        shapes: [rect(100, 100, 10, 10)],
        texts: [{ str: 'I agree', x: 116, y: 109, w: 36, h: 11 }],
      }),
    );
    expect(t).toHaveLength(1);
    expect(t[0]!.shape).toBe('checkbox');
    expect(t[0]!.label).toBe('I agree');
  });

  it('drops frames that contain lots of text or other boxes', () => {
    const t = detectFromScan(
      base({
        shapes: [rect(50, 50, 400, 100), rect(60, 60, 100, 20)],
        texts: [{ str: 'x', x: 70, y: 70, w: 3, h: 3 }],
      }),
    );
    expect(t).toHaveLength(1);
    expect(t[0]!.rect.w).toBe(100);
    const text = detectFromScan(
      base({
        shapes: [rect(50, 50, 400, 100)],
        texts: [{ str: 'This is a paragraph of printed text', x: 60, y: 80, w: 250, h: 11 }],
      }),
    );
    expect(text).toHaveLength(0);
  });

  it('ignores lines under text and thick/full-width rules; finds label above', () => {
    const line = (x: number, y: number, w: number, lw = 0.75) => ({
      kind: 'hline' as const, x, y, w, h: 0, stroked: true, filled: false, lineWidth: lw, fillLum: null,
    });
    const t = detectFromScan(
      base({
        shapes: [line(72, 200, 200), line(36, 120, 560), line(72, 300, 100, 4), line(72, 400, 200)],
        texts: [
          { str: 'Underlined heading text here', x: 72, y: 198, w: 200, h: 11 },
          { str: 'Employer name', x: 72, y: 380, w: 70, h: 9 },
        ],
      }),
    );
    expect(t).toHaveLength(1);
    expect(t[0]!.label).toBe('Employer name');
    expect(t[0]!.kind).toBe('company');
  });

  it('turns underscore runs in text into targets (via textsFromItems)', async () => {
    const { textsFromItems } = await import('./detect');
    const { texts, underscoreLines } = textsFromItems(
      [{ str: 'Name: __________', transform: [11, 0, 0, 11, 72, 700], width: 88, height: 11 }],
      [0, 0, 612, 792],
    );
    expect(texts[0]!.str).toBe('Name:');
    expect(underscoreLines).toHaveLength(1);
    expect(underscoreLines[0]!.w).toBeGreaterThan(40);
  });
});

describe('guessKind', () => {
  it.each([
    ['First Name', 'firstName'],
    ['Last name', 'lastName'],
    ['Surname', 'lastName'],
    ['E-mail address', 'email'],
    ['Phone number', 'phone'],
    ['ZIP code', 'zip'],
    ['Postal Code', 'zip'],
    ['State', 'state'],
    ['City', 'city'],
    ['Street Address', 'address'],
    ['Date of birth', 'dob'],
    ['Date', 'date'],
    ['Signature', 'signature'],
    ['Initials', 'initials'],
    ['Company name', 'company'],
    ['Full name', 'name'],
    ['Comments', 'generic'],
    ['', 'generic'],
  ])('%s -> %s', (label, kind) => {
    expect(guessKind(label)).toBe(kind);
  });
});
