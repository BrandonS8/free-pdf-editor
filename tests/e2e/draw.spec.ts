import { expect, test } from '@playwright/test';
import { clickTool, dragOnPage, expectObjects, getDoc, objectsOfType, openFixture, pagePoint, selectMode } from './helpers';

test.beforeEach(async ({ page }) => {
  await openFixture(page, 'simple.pdf');
});

test('pen stroke creates an ink object', async ({ page }) => {
  await clickTool(page, 'pen', 'Draw');
  const a = await pagePoint(page, 0, 100, 400);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const p = await pagePoint(page, 0, 100 + i * 15, 400 + Math.sin(i) * 20);
    await page.mouse.move(p.x, p.y);
  }
  await page.mouse.up();
  const [ink] = await expectObjects(page, 'ink');
  expect(ink!.mode).toBe('pen');
  expect(ink!.points[0].length).toBeGreaterThan(3);
});

test('rectangle and arrow shapes', async ({ page }) => {
  await clickTool(page, 'rect', 'Draw');
  await dragOnPage(page, 0, [80, 400], [260, 480]);
  await clickTool(page, 'arrow', 'Draw');
  await dragOnPage(page, 0, [300, 420], [450, 520]);

  const shapes = await expectObjects(page, 'shape', 2);
  const rect = shapes.find((s) => s.shape === 'rect')!;
  const arrow = shapes.find((s) => s.shape === 'arrow')!;
  expect(rect.w).toBeGreaterThan(150);
  expect(rect.h).toBeGreaterThan(60);
  expect(arrow.points).toHaveLength(2);
});

test('undo and redo', async ({ page }) => {
  await clickTool(page, 'rect', 'Draw');
  await dragOnPage(page, 0, [80, 400], [260, 480]);
  await expectObjects(page, 'shape');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await objectsOfType(page, 'shape')).length).toBe(0);
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect.poll(async () => (await objectsOfType(page, 'shape')).length).toBe(1);
});

test('select, move and delete a shape', async ({ page }) => {
  await clickTool(page, 'rect', 'Draw');
  await dragOnPage(page, 0, [80, 400], [260, 480]);
  const [rect] = await expectObjects(page, 'shape');

  await selectMode(page, 'View');
  await page.getByTestId('tool-select').click();
  // Click the top edge (clear of the resize handles), then drag it 60pt right and 40pt down.
  const edge = await pagePoint(page, 0, 125, 400);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(async () => (await getDoc(page)).selection).toEqual([rect!.id]);

  const to = await pagePoint(page, 0, 185, 440);
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move((edge.x + to.x) / 2, (edge.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await objectsOfType(page, 'shape'))[0]!.x).toBeGreaterThan(rect!.x + 40);
  expect((await objectsOfType(page, 'shape'))[0]!.y).toBeGreaterThan(rect!.y + 25);

  await page.keyboard.press('Delete');
  await expect.poll(async () => (await objectsOfType(page, 'shape')).length).toBe(0);
});
