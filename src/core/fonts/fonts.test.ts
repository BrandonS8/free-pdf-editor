/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => mem.get(k),
  set: async (k: string, v: unknown) => void mem.set(k, v),
  del: async (k: string) => void mem.delete(k),
}));

import { missingChars, suggestFamilies } from './coverage';
import { getFamily, resolveStyle, registerFamily } from './registry';
import { addUserFont, listStoredFonts, loadUserFonts, resetUserFontsForTests, USER_FONTS_KEY } from './service';
import { standardFontFor } from './index';
import { StandardFonts } from '@cantoo/pdf-lib';

const woff2 = (f: string): Uint8Array => new Uint8Array(readFileSync(`node_modules/@fontsource/${f}`));

describe('font coverage', () => {
  it('finds missing characters and suggests covering families', () => {
    const latin = new Set([...'abc'].map((c) => c.codePointAt(0)!));
    const greek = new Set([...'abcα'].map((c) => c.codePointAt(0)!));
    expect(missingChars(latin, 'a b α α')).toEqual(['α']);
    expect(suggestFamilies('abα', [{ family: 'L', charset: latin }, { family: 'G', charset: greek }])).toEqual(['G']);
  });
});

describe('registry', () => {
  it('falls back to the nearest available style', () => {
    registerFamily({ family: 'Script X', category: 'script', standard: false, styles: { regular: { kind: 'bytes', bytes: new Uint8Array() } } });
    expect(resolveStyle('Script X', true, true)).toMatchObject({ bold: false, italic: false });
    expect(resolveStyle('Helvetica', true, true)).toMatchObject({ bold: true, italic: true });
    expect(getFamily('helvetica')?.standard).toBe(true);
    expect(standardFontFor('ZapfDingbats', false, false)).toBe(StandardFonts.ZapfDingbats);
  });
});

describe('user fonts', () => {
  beforeEach(() => {
    mem.clear();
    resetUserFontsForTests();
  });
  it('parses, registers and persists an uploaded font under fpe:fonts:v1', async () => {
    expect(USER_FONTS_KEY).toBe('fpe:fonts:v1');
    const r = await addUserFont('roboto.woff2', woff2('roboto/files/roboto-latin-700-normal.woff2'));
    expect(r.family).toBe('Roboto');
    expect(r.key).toBe('bold');
    expect(mem.has('fpe:fonts:v1')).toBe(true);
    resetUserFontsForTests();
    await loadUserFonts();
    expect(listStoredFonts()).toHaveLength(1);
    expect(getFamily('Roboto')?.styles.bold).toBeDefined();
  });
  it('rejects non-fonts', async () => {
    await expect(addUserFont('x.ttf', new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});
