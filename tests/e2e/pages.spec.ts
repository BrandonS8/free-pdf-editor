import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { getDoc, openFixture, reopen, savePdf, selectMode, waitForPage } from './helpers';

async function openOrganizer(page: Page) {
  await selectMode(page, 'Pages');
  await page.getByTestId('tool-strip').getByRole('button', { name: 'Organize pages' }).click();
  const dialog = page.getByTestId('pages-organizer');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('organizer-page')).not.toHaveCount(0);
  return dialog;
}

test('organizer: rotate and delete pages, then save and reopen', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  const original = (await getDoc(page)).pages;
  const organizer = await openOrganizer(page);
  await expect(organizer.getByTestId('organizer-page')).toHaveCount(3);

  // Rotate page 1 to the right.
  await organizer.getByRole('option', { name: 'Page 1' }).click();
  await organizer.getByRole('button', { name: 'Rotate right' }).click();
  await expect.poll(async () => (await getDoc(page)).pages[0]!.rotation).toBe((original[0]!.rotation + 90) % 360);

  // Delete page 3.
  await organizer.getByRole('option', { name: 'Page 3' }).click();
  await organizer.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(organizer.getByTestId('organizer-page')).toHaveCount(2);
  await expect(organizer.getByText('2 pages')).toBeVisible();

  await organizer.getByRole('button', { name: 'Done' }).click();
  await expect(organizer).toBeHidden();
  expect((await getDoc(page)).pages).toHaveLength(2);
  await expect(page.locator('[data-page-index]')).toHaveCount(2);

  const bytes = await savePdf(page);
  await reopen(page, bytes, 'organized.pdf');
  await expect(page.locator('[data-page-index]')).toHaveCount(2);
  const pages = (await getDoc(page)).pages;
  expect(pages).toHaveLength(2);
  expect(pages[0]!.rotation).toBe((original[0]!.rotation + 90) % 360);
});

test('organizer: dragging a thumbnail reorders pages', async ({ page }) => {
  await openFixture(page, 'mixed-sizes.pdf');
  const before = (await getDoc(page)).pages.map((p) => p.id);
  expect(before).toHaveLength(4);

  const organizer = await openOrganizer(page);
  const first = organizer.getByRole('option', { name: 'Page 1' });
  const last = organizer.getByRole('option', { name: 'Page 4' });
  const a = (await first.boundingBox())!;
  const b = (await last.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();

  await expect.poll(async () => (await getDoc(page)).pages.map((p) => p.id)).toEqual([before[1], before[2], before[3], before[0]]);
  await organizer.getByRole('button', { name: 'Done' }).click();
  await waitForPage(page);
});
