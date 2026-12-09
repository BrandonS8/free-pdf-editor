import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { clickTool, expectObjects, openFixture, pdfText, savePdf, waitForPage } from './helpers';

/** Scroll to page 2 of simple.pdf (it holds the word "needle") and return the text line that has it. */
async function needleLine(page: Page) {
  await page.locator('[data-page-index="1"]').scrollIntoViewIfNeeded();
  await waitForPage(page, 1);
  const line = page.locator('.textLayer span', { hasText: 'needle' }).first();
  await expect(line).toBeVisible({ timeout: 15_000 });
  // Centre it so neither the toolbar nor the mobile dock covers it.
  await line.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
  return line;
}

test('Edit text tool rewrites the line containing "needle"', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'editText', 'Text & Edit');
  const line = await needleLine(page);
  const box = (await line.boundingBox())!;
  // The span can be wider than the glyphs it holds; aim near its start.
  await page.mouse.click(box.x + 12, box.y + box.height / 2);

  const editor = page.getByLabel('Edit this line of text');
  await expect(editor).toBeVisible({ timeout: 15_000 });
  const before = await editor.evaluate((el) => (el as HTMLInputElement).value ?? el.textContent ?? '');
  expect(before).toContain('needle');
  await editor.press('Control+a');
  await page.keyboard.type('The haystack is all that is left here.');
  await page.keyboard.press('Enter');

  const [edit] = await expectObjects(page, 'textEdit');
  expect(edit!.original).toContain('needle');
  expect(edit!.replacement).toBe('The haystack is all that is left here.');

  const text = (await pdfText(await savePdf(page))).join('\n');
  expect(text).toContain('haystack');
  expect(text).not.toContain('needle');
});

test('Redact search removes "needle" from the saved file', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'redact', 'Text & Edit');

  const panel = page.getByTestId('redact-panel');
  await panel.getByRole('textbox', { name: 'Text to find' }).fill('needle');
  await expect(panel.getByRole('status')).toContainText('1 match', { timeout: 20_000 });
  await panel.getByRole('button', { name: /Mark 1 for redaction/ }).click();
  await expectObjects(page, 'redact');

  const bytes = await savePdf(page);
  const text = await pdfText(bytes);
  expect(text.join('\n')).not.toContain('needle');
  expect(text[1]).toContain('Page 2'); // the rest of the page survives
});
