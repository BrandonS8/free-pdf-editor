import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { expectObjects, objectsOfType, openFixture, pagePoint, selectMode } from './helpers';

async function createTypedSignature(page: Page, name: string): Promise<void> {
  await selectMode(page, 'Sign');
  const dialog = page.getByRole('dialog', { name: 'Create signature' });
  // With no saved signature the Sign tool opens the creator by itself; otherwise ask for it.
  if (!(await dialog.isVisible({ timeout: 1500 }).catch(() => false))) {
    await page.getByTestId('tool-strip').getByRole('button', { name: 'New signature', exact: true }).click();
  }
  await expect(dialog).toBeVisible();
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByLabel('Type your name').fill(name);
  const save = dialog.getByLabel('Save for future use');
  if (!(await save.isChecked())) await save.check();
  await expect(dialog.getByTestId('signature-save')).toBeEnabled({ timeout: 15_000 });
  await dialog.getByTestId('signature-save').click();
  await expect(dialog).toBeHidden();
}

test('create a typed signature and place it on the page', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await createTypedSignature(page, 'Ada Lovelace');

  // The new signature is armed: a click on the page places it.
  const at = await pagePoint(page, 0, 300, 300);
  await page.mouse.click(at.x, at.y);
  const [sig] = await expectObjects(page, 'signature');
  expect(sig!.kind).toBe('signature');
  expect(sig!.w).toBeGreaterThan(20);
  expect(sig!.h).toBeGreaterThan(5);
  expect(sig!.svgPath || sig!.ink || sig!.dataUrl).toBeTruthy();
});

test('auto-sign places the signature and the date on a flat form', async ({ page }) => {
  await openFixture(page, 'form-flat.pdf');
  await createTypedSignature(page, 'Ada Lovelace');
  await selectMode(page, 'Sign');

  await page.getByTestId('tool-strip').getByRole('button', { name: 'Auto-sign', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Auto-sign' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/Found \d+ signature/, { timeout: 15_000 });
  await dialog.getByTestId('autosign-apply').click();
  await expect(dialog).toBeHidden();

  // Signature line near the bottom (underline at PDF y=146 -> 646pt from the top), plus date text.
  const [sig] = await expectObjects(page, 'signature');
  expect(sig!.y + sig!.h).toBeGreaterThan(600);
  expect(sig!.y + sig!.h).toBeLessThan(665);
  const dates = (await objectsOfType(page, 'text')).filter((t) => /\d/.test(t.runs.map((r: { text: string }) => r.text).join('')));
  expect(dates.length).toBeGreaterThan(0);
  expect(dates.some((d) => d.y > 580)).toBe(true);
});
