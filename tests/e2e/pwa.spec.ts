import { expect, test } from '@playwright/test';

// Service workers are exercised in the Chromium family only (production build served by `vite preview`).
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium-family only');

test('service worker registers and the app loads offline', async ({ page, context }) => {
  test.slow(); // the worker precaches the whole app; slow CI machines need the headroom
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Free PDF Editor' })).toBeVisible();

  // Wait for registration and activation.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          return reg?.active?.state ?? null;
        }),
      { timeout: 60_000 },
    )
    .toBe('activated');

  // Give the precache install a moment, then reload under the worker's control.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20_000 }).toBe(true);

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Free PDF Editor' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Open PDF' })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
