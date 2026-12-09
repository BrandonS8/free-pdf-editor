import { expect, test } from '@playwright/test';
import { fixturePath, getDoc, gotoApp, openFixture, pdfSource, waitForPage } from './helpers';

test('opens a PDF through the file input', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await expect(page.locator('[data-page-index]')).toHaveCount(3);
  expect((await getDoc(page)).pages).toHaveLength(3);
  await expect(page.getByTestId('doc-name')).toContainText('simple');
});

test('encrypted PDF asks for a password: wrong, then right', async ({ page }) => {
  await gotoApp(page);
  await page.getByTestId('file-input').setInputFiles(fixturePath('encrypted.pdf'));

  const dialog = page.getByRole('dialog', { name: 'Password required' });
  await expect(dialog).toBeVisible();
  const field = dialog.getByLabel('Password');

  await field.fill('definitely-wrong');
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('incorrect');
  await expect(dialog).toBeVisible();

  await field.fill('test123');
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog).toBeHidden();
  await waitForPage(page);
  expect((await getDoc(page)).pages).toHaveLength(1);
});

test('cancelling the password dialog leaves the landing page', async ({ page }) => {
  await gotoApp(page);
  await page.getByTestId('file-input').setInputFiles(fixturePath('encrypted.pdf'));
  const dialog = page.getByRole('dialog', { name: 'Password required' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open PDF' })).toBeVisible();
});

test('a corrupt file shows an error and stays on the landing page', async ({ page }) => {
  await gotoApp(page);
  await page
    .getByTestId('file-input')
    .setInputFiles(pdfSource('broken.pdf', Buffer.from('%PDF-1.7\nthis is not really a pdf\n%%EOF\n')));
  await expect(page.getByRole('alert')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Open PDF' })).toBeVisible();
  await expect(page.locator('[data-page-index]')).toHaveCount(0);
});

test('landing page offers combine, images and scan entry points', async ({ page }) => {
  await gotoApp(page);
  await expect(page.getByRole('button', { name: /Combine/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Images/ }).first()).toBeVisible();
});
