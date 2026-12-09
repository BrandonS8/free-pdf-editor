import { expect, test } from '@playwright/test';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getDoc, openFixture, reopen, savePdf, waitForPage } from './helpers';

test('fill text, checkbox, radio and dropdown; values survive save and reopen', async ({ page }) => {
  await openFixture(page, 'form-fillable.pdf');
  await waitForPage(page);

  const name = page.getByLabel('name', { exact: true });
  await name.fill('Ada Lovelace');
  await name.press('Tab');
  await page.getByLabel('email', { exact: true }).fill('ada@example.com');
  await page.getByLabel('email', { exact: true }).press('Tab');
  await page.getByLabel('agree', { exact: true }).check();
  await page.getByLabel('size: M').check();
  await page.getByLabel('country', { exact: true }).selectOption({ index: 2 });
  const country = await page.getByLabel('country', { exact: true }).evaluate((el: HTMLSelectElement) => el.value);

  await expect.poll(async () => (await getDoc(page)).formValues).toMatchObject({
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    agree: true,
  });

  const bytes = await savePdf(page);

  // The saved file carries the values in its AcroForm.
  const form = (await PDFDocument.load(bytes)).getForm();
  expect(form.getTextField('name').getText()).toBe('Ada Lovelace');
  expect(form.getCheckBox('agree').isChecked()).toBe(true);
  expect(form.getRadioGroup('size').getSelected()).toBe('M');

  // Reopen the downloaded file: the fields show what we saved.
  await reopen(page, bytes, 'filled.pdf');
  await waitForPage(page);
  await expect(page.getByLabel('name', { exact: true })).toHaveValue('Ada Lovelace');
  await expect(page.getByLabel('email', { exact: true })).toHaveValue('ada@example.com');
  await expect(page.getByLabel('agree', { exact: true })).toBeChecked();
  await expect(page.getByLabel('size: M')).toBeChecked();
  await expect(page.getByLabel('country', { exact: true })).toHaveValue(country);
});

test('saved copy of an untouched form stays fillable', async ({ page }) => {
  await openFixture(page, 'form-fillable.pdf');
  const bytes = await savePdf(page);
  expect((await PDFDocument.load(bytes)).getForm().getFields().length).toBeGreaterThan(5);
});
