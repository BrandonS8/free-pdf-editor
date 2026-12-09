import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { expect, test } from '@playwright/test';

async function makePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) {
    const page = doc.addPage([400, 500]);
    page.drawText(`Page ${i} Quokka viewer`, { x: 40, y: 440, size: 24, font });
  }
  return Buffer.from(await doc.save());
}

test('opens a PDF, renders pages, zooms and searches', async ({ page }) => {
  await page.goto('/');

  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open PDF' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: await makePdf() });

  // Pages appear (virtualized: at least the first has a canvas).
  const firstPage = page.locator('[data-page-index="0"]');
  await expect(firstPage).toBeVisible();
  await expect(firstPage.locator('[data-canvas-host] canvas')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-page-index]')).toHaveCount(3);
  await expect(firstPage.locator('svg[data-overlay]')).toHaveCount(1);

  // Zoom in grows the page box.
  const before = (await firstPage.boundingBox())!.width;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect
    .poll(async () => (await firstPage.boundingBox())!.width)
    .toBeGreaterThan(before);

  // Search finds the text and highlights it.
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('searchbox', { name: 'Find in document' }).fill('quokka');
  await expect(page.getByTestId('search-count')).toHaveText('1 of 3', { timeout: 15_000 });
  await expect(page.locator('mark.search-hit').first()).toBeVisible({ timeout: 15_000 });
});
