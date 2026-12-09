import { expect, test } from '@playwright/test';

test('landing page renders the Open PDF button', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Free PDF Editor' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open PDF' })).toBeVisible();
  await expect(page.getByText('Your files never leave your device')).toBeVisible();
});
