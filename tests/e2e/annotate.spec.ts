import { expect, test } from '@playwright/test';
import { clickTool, expectObjects, openFixture, pagePoint } from './helpers';

test('highlighting selected text creates a markup object', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'highlight', 'Annotate');

  const line = page.locator('.textLayer span', { hasText: 'Lorem ipsum' }).first();
  await expect(line).toBeVisible({ timeout: 15_000 });
  await line.scrollIntoViewIfNeeded();
  const box = (await line.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 8 });
  await page.mouse.up();

  const [markup] = await expectObjects(page, 'markup');
  expect(markup!.markup).toBe('highlight');
  expect(markup!.quads.length).toBeGreaterThan(0);
  expect(String(markup!.text)).toContain('Lorem');
});

test('sticky note with a reply shows up in the Comments tab', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'note', 'Annotate');
  const at = await pagePoint(page, 0, 300, 250);
  await page.mouse.click(at.x, at.y);

  const popup = page.getByRole('dialog', { name: 'Comment' });
  await expect(popup).toBeVisible();
  await popup.getByRole('textbox', { name: 'Note' }).fill('Check the figures here');
  await popup.getByRole('textbox', { name: 'Reply' }).fill('Done, thanks');
  await popup.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(popup.getByText('Done, thanks')).toBeVisible();
  await popup.getByRole('button', { name: 'Close' }).click();

  const [note] = await expectObjects(page, 'note');
  expect(note!.text).toBe('Check the figures here');
  expect(note!.replies).toHaveLength(1);

  // Sidebar: Comments tab (the sidebar toggle is in the top bar on every viewport).
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  if (!(await sidebar.isVisible())) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('tab', { name: 'Comments' }).click();
  await expect(page.getByText('Check the figures here')).toBeVisible();
  await expect(page.getByText('Done, thanks')).toBeVisible();
});
