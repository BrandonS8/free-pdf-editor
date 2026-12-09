import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { clickTool, dragOnPage, expectObjects, getDoc, openFixture, pagePoint, reopen, savePdf, selectMode } from './helpers';

async function addRectAndNote(page: Page): Promise<void> {
  await clickTool(page, 'rect', 'Draw');
  await dragOnPage(page, 0, [80, 400], [260, 480]);
  await expectObjects(page, 'shape');
  await clickTool(page, 'note', 'Annotate');
  const at = await pagePoint(page, 0, 400, 300);
  await page.mouse.click(at.x, at.y);
  const popup = page.getByRole('dialog', { name: 'Comment' });
  await popup.getByRole('textbox', { name: 'Note' }).fill('Round trip note');
  await popup.getByRole('button', { name: 'Close' }).click();
  await expectObjects(page, 'note');
}

test('saving with editable annotations restores them as objects on reopen', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await addRectAndNote(page);

  const bytes = await savePdf(page);
  await reopen(page, bytes, 'annotated.pdf');

  const doc = await getDoc(page);
  const types = Object.values(doc.objects).map((o) => o.type);
  expect(types).toContain('shape');
  expect(types).toContain('note');
  const note = Object.values(doc.objects).find((o) => o.type === 'note')!;
  expect(note.text).toBe('Round trip note');

  // Restored objects are real, editable objects: select the rectangle and delete it.
  const rect = Object.values(doc.objects).find((o) => o.type === 'shape')!;
  await selectMode(page, 'View');
  await page.getByTestId('tool-select').click();
  const edge = await pagePoint(page, 0, rect.x + 45, rect.y);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(async () => (await getDoc(page)).selection).toEqual([rect.id]);
  await page.keyboard.press('Delete');
  await expect.poll(async () => Object.values((await getDoc(page)).objects).some((o) => o.type === 'shape')).toBe(false);
});

test('flatten mode bakes annotations into the page', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await addRectAndNote(page);

  const bytes = await savePdf(page, { flatten: true });
  await reopen(page, bytes, 'flat.pdf');
  expect(Object.keys((await getDoc(page)).objects)).toHaveLength(0);
});

test('export pages as images downloads a zip', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await selectMode(page, 'More');
  await page.getByTestId('tool-strip').getByRole('button', { name: 'Export pages as images' }).click();

  const dialog = page.getByRole('dialog', { name: 'Save' });
  await expect(dialog.getByRole('tab', { name: 'Export as images' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByLabel('Resolution (DPI)').selectOption('72');
  const dl = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export images (.zip)' }).click();
  const download = await dl;
  expect(download.suggestedFilename()).toMatch(/-images\.zip$/);

  const files = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
  const names = Object.keys(files);
  expect(names).toHaveLength(3);
  for (const n of names) expect(n).toMatch(/\.png$/);
  // PNG signature
  expect(Array.from(files[names[0]!]!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  await expect(dialog).toContainText('Exported 3 images');
});
