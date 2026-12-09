/* eslint-disable @typescript-eslint/no-explicit-any -- object snapshots from the page are dynamic by nature */
import fs from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');

/** Read-only snapshot installed by the app when the URL has `?e2e` (see features/overlay/devHooks.ts). */
export interface E2eState {
  tool: string;
  selection: string[];
  pages: { id: string; width: number; height: number; rotation: number; source: string | null; sourceIndex: number }[];
  objects: Record<string, Record<string, any>>;
  formValues: Record<string, unknown>;
  canUndo: boolean;
  canRedo: boolean;
}

export const fixturePath = (name: string): string => path.join(FIXTURES, name);

/**
 * Go to the app with the e2e hook enabled. Forces the download fallback (no File System Access
 * picker) so `page.waitForEvent('download')` sees every save.
 */
export async function gotoApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await page.goto('/?e2e');
  await expect(page.getByTestId('file-input')).toBeAttached();
}

export interface FileSource {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export const pdfSource = (name: string, buffer: Buffer): FileSource => ({ name, mimeType: 'application/pdf', buffer });

/** Open a file from tests/fixtures (or an in-memory PDF) through the file input and wait for the first page. */
export async function openFixture(page: Page, file: string | FileSource, opts: { waitPages?: boolean } = {}): Promise<void> {
  await gotoApp(page);
  await openFile(page, file, opts);
}

export async function openFile(page: Page, file: string | FileSource, opts: { waitPages?: boolean } = {}): Promise<void> {
  const input = page.getByTestId('file-input');
  await input.setInputFiles(typeof file === 'string' ? fixturePath(file) : file);
  if (opts.waitPages !== false) await waitForPage(page);
}

export async function waitForPage(page: Page, index = 0): Promise<Locator> {
  const p = page.locator(`[data-page-index="${index}"]`);
  await expect(p).toBeVisible({ timeout: 20_000 });
  await expect(p.locator('[data-canvas-host] canvas')).toBeVisible({ timeout: 20_000 });
  return p;
}

export async function getDoc(page: Page): Promise<E2eState> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __e2e?: { getState: () => unknown } }).__e2e;
    if (!hook) throw new Error('window.__e2e missing (open the app with ?e2e)');
    return hook.getState();
  }) as Promise<E2eState>;
}

export async function objectsOfType(page: Page, type: string): Promise<Record<string, any>[]> {
  return Object.values((await getDoc(page)).objects).filter((o) => o.type === type);
}

/** Wait until at least `n` objects of `type` exist and return them. */
export async function expectObjects(page: Page, type: string, n = 1): Promise<Record<string, any>[]> {
  await expect.poll(async () => (await objectsOfType(page, type)).length).toBeGreaterThanOrEqual(n);
  return objectsOfType(page, type);
}

/**
 * Convert a page-local point (PDF points, y-down) to viewport coordinates, scrolling the viewer
 * first so the point is on screen.
 */
export async function pagePoint(page: Page, pageIndex: number, x: number, y: number): Promise<{ x: number; y: number }> {
  const doc = await getDoc(page);
  const pg = doc.pages[pageIndex]!;
  const el = page.locator(`[data-page-index="${pageIndex}"]`);
  const vh = page.viewportSize()!.height;
  for (let i = 0; i < 6; i++) {
    const box = (await el.boundingBox())!;
    const pt = { x: box.x + (x * box.width) / pg.width, y: box.y + (y * box.height) / pg.height };
    // Keep clear of the toolbar (top) and the mobile dock (bottom).
    const top = ((await page.getByTestId('toolbar').boundingBox())?.height ?? 100) + 20;
    const dockEl = page.getByTestId('mobile-dock');
    const dock = (await dockEl.count()) > 0 ? await dockEl.boundingBox() : null;
    const bottom = (dock && dock.height > 0 ? dock.y : vh) - 20;
    if (pt.y > top && pt.y < bottom) return pt;
    await page.mouse.move(Math.max(5, Math.min(box.x + box.width / 2, 300)), vh / 2);
    await page.mouse.wheel(0, pt.y - (top + bottom) / 2);
    await page.waitForTimeout(150);
  }
  throw new Error(`could not scroll page point ${x},${y} into view`);
}

/** Mouse-drag between two page-local points. */
export async function dragOnPage(
  page: Page,
  pageIndex: number,
  from: [number, number],
  to: [number, number],
  steps = 8,
): Promise<void> {
  const a = await pagePoint(page, pageIndex, ...from);
  const b = await pagePoint(page, pageIndex, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

/** Switch tool by its single-key shortcut (focus is moved off any input first). */
export async function pressTool(page: Page, key: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(key);
}

/** Pick a toolbar mode tab (works for the desktop top tabs and the mobile bottom dock). */
export async function selectMode(page: Page, label: string): Promise<void> {
  await page.getByRole('tab', { name: label, exact: true }).click();
}

/** Select a tool in the current mode strip by clicking its button (data-testid `tool-<id>`). */
export async function clickTool(page: Page, toolId: string, mode: string): Promise<void> {
  await selectMode(page, mode);
  await page.getByTestId(`tool-${toolId}`).click();
}

/** Open the Save dialog, optionally choose flatten, save and return the downloaded bytes. */
export async function savePdf(page: Page, opts: { flatten?: boolean; name?: string } = {}): Promise<Buffer> {
  await page.getByRole('button', { name: 'Save or export (Ctrl+S)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save' });
  await expect(dialog).toBeVisible();
  if (opts.name) await dialog.getByLabel('File name').fill(opts.name);
  if (opts.flatten) await dialog.getByRole('radio', { name: /Flatten everything/ }).check();
  const dl = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const download = await dl;
  const file = await download.path();
  const bytes = fs.readFileSync(file);
  await expect(dialog.getByRole('status')).toContainText('Downloaded');
  await dialog.getByRole('button', { name: 'Close' }).click();
  return bytes;
}

export const toSource = (name: string, bytes: Buffer): FileSource => pdfSource(name, bytes);

/** Open previously saved bytes in a fresh page load (simulates reopening the downloaded file). */
export async function reopen(page: Page, bytes: Buffer, name = 'saved.pdf'): Promise<void> {
  await page.goto('about:blank');
  await openFixture(page, pdfSource(name, bytes));
}

/** Text of every page of a PDF (extracted with pdf.js in Node). */
export async function pdfText(bytes: Buffer): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    out.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  await task.destroy();
  return out;
}
