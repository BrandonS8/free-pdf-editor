import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { clickTool, expectObjects, getDoc, objectsOfType, openFixture, pagePoint } from './helpers';

const textObjects = (page: Page) => objectsOfType(page, 'text');

test('add a text box, type, bold with Ctrl+B and change the size', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'text', 'Text & Edit');
  const at = await pagePoint(page, 0, 300, 300);
  await page.mouse.click(at.x, at.y);

  const editor = page.getByRole('textbox', { name: 'Text', exact: true });
  await expect(editor).toBeFocused();
  await page.keyboard.type('Hello Quokka');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');

  const size = page.getByRole('spinbutton', { name: 'Font size' }).or(page.getByRole('textbox', { name: 'Font size' }));
  await size.fill('30');
  await size.press('Enter');

  await expect
    .poll(async () => {
      const [t] = await textObjects(page);
      return t ? { text: t.runs.map((r: { text: string }) => r.text).join(''), bold: t.runs.every((r: { bold: boolean }) => r.bold), size: t.runs[0].fontSize } : null;
    })
    .toEqual({ text: 'Hello Quokka', bold: true, size: 30 });

  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  expect(await textObjects(page)).toHaveLength(1);
});

test('text click on a form line snaps to its baseline; Tab moves to the next line', async ({ page }) => {
  await openFixture(page, 'form-flat.pdf');
  await clickTool(page, 'text', 'Text & Edit');

  // "Name:" underline sits at PDF y=680 on a 792pt page -> 112pt from the top, x 170..520.
  const at = await pagePoint(page, 0, 300, 104);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused();
  await page.keyboard.type('Jane Doe');

  const [name] = await expectObjects(page, 'text');
  expect(name!.snapTargetId).toBeTruthy();
  // The text box straddles the underline: its box ends just below the line and starts above it.
  expect(name!.y).toBeLessThan(112);
  expect(name!.y + name!.h).toBeGreaterThan(108);
  expect(name!.y + name!.h).toBeLessThan(125);
  expect(name!.x).toBeGreaterThanOrEqual(165);
  expect(name!.x).toBeLessThan(200);

  // Tab jumps to the Address line (underline at PDF y=640 -> 152pt from the top).
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused();
  await page.keyboard.type('1 Main Street');
  await expect.poll(async () => (await textObjects(page)).length).toBe(2);
  const texts = await textObjects(page);
  const addr = texts.find((t) => t.id !== name!.id)!;
  expect(addr.snapTargetId).not.toBe(name!.snapTargetId);
  expect(addr.y + addr.h).toBeGreaterThan(148);
  expect(addr.y + addr.h).toBeLessThan(165);
  expect(Math.abs(addr.y - name!.y - 40)).toBeLessThan(3); // lines are 40pt apart, boxes align the same way
  await page.keyboard.press('Escape');
});

test('ZIP comb boxes take one character per cell', async ({ page }) => {
  await openFixture(page, 'form-flat.pdf');
  await clickTool(page, 'text', 'Text & Edit');
  // First ZIP box: x 170..190, PDF y 524..548 -> 244..268 from the top.
  const at = await pagePoint(page, 0, 180, 256);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused();
  await page.keyboard.type('90210');
  await page.keyboard.press('Escape');

  const [zip] = await expectObjects(page, 'text');
  expect(zip!.comb).toBeTruthy();
  expect(zip!.comb.cells).toBe(6);
  expect(zip!.runs.map((r: { text: string }) => r.text).join('')).toBe('90210');
  expect((await getDoc(page)).objects[zip!.id]!.w).toBeGreaterThan(100);
});
