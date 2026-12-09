/// <reference types="node" />
// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { analyzePage } from './interpreter';
import { redactRegions } from './redact';
import { findText, matchRects } from './search';
import { replaceText } from './edit';
import { getPageTextRunsSync } from './pageRuns';

const DIR = resolve(process.cwd(), 'tests/fixtures');
const load = async (name: string, pages?: number) => {
  const bytes = new Uint8Array(readFileSync(join(DIR, name)));
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return { doc, count: Math.min(pages ?? Infinity, doc.getPageCount()) };
};

async function pdfjsText(bytes: Uint8Array, pageNo: number): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes, verbosity: 0, useSystemFonts: false });
  const pdf = await task.promise;
  const page = await pdf.getPage(pageNo);
  const tc = await page.getTextContent();
  const s = tc.items.map((i) => ('str' in i ? i.str : '')).join(' ');
  await task.destroy();
  return s;
}

describe('fixtures', () => {
  const files = readdirSync(DIR).filter(
    (f) => f.endsWith('.pdf') && f !== 'encrypted.pdf' && f !== 'large.pdf',
  );
  for (const f of files) {
    it(`analyzes every page of ${f} without errors`, async () => {
      const { doc, count } = await load(f);
      for (let i = 0; i < count; i++) {
        const an = analyzePage(doc, i);
        for (const r of an.runs) {
          expect(Number.isFinite(r.bbox.x + r.bbox.y + r.bbox.w + r.bbox.h)).toBe(true);
        }
        const pt = getPageTextRunsSync(doc, i);
        expect(pt.width).toBeGreaterThan(0);
      }
    });
  }

  it('reads the same text as pdf.js on simple.pdf', async () => {
    const { doc } = await load('simple.pdf');
    const mine = analyzePage(doc, 1)
      .runs.map((r) => r.text)
      .join(' ');
    const theirs = await pdfjsText(await doc.save(), 2);
    const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
    expect(norm(mine)).toBe(norm(theirs));
    expect(findText(doc, 1, 'needle').length).toBeGreaterThan(0);
  });

  it('decodes WinAnsi accents in unicode.pdf', async () => {
    const { doc } = await load('unicode.pdf');
    const all = analyzePage(doc, 0)
      .runs.map((r) => r.text)
      .join(' ');
    expect(all).toContain('café');
  });

  it('redacts "needle" from simple.pdf: pdf.js no longer extracts it, neighbours stay', async () => {
    const { doc } = await load('simple.pdf');
    const before = await pdfjsText(await doc.save(), 2);
    expect(before).toContain('needle');
    const hits = findText(doc, 1, 'needle');
    await redactRegions(doc, 1, matchRects(hits));
    const bytes = await doc.save();
    const after = await pdfjsText(bytes, 2);
    expect(after).not.toContain('needle');
    expect(after).toContain('Page 2');
    expect(after.length).toBeGreaterThan(before.length / 2);
  });

  it('replaces a word in simple.pdf in place', async () => {
    const { doc } = await load('simple.pdf');
    const run = analyzePage(doc, 0).runs.find((r) => r.text.startsWith('Page'))!;
    const res = replaceText(doc, 0, { opStart: run.opIndex }, 'Seite 1');
    expect(res.ok).toBe(true);
    expect(await pdfjsText(await doc.save(), 1)).toContain('Seite 1');
  });
});
