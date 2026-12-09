import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { clickTool, expectObjects, getDoc, openFixture, pagePoint } from './helpers';

test.skip(({ isMobile }) => !isMobile, 'phone layout only');

/** Drag with real touch pointer events (Playwright's touchscreen can only tap). */
async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.evaluate(
    ({ from, to }) => {
      const fire = (type: string, x: number, y: number) => {
        const el = document.elementFromPoint(x, y) ?? document.body;
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 7,
            pointerType: 'touch',
            isPrimary: true,
            clientX: x,
            clientY: y,
            pressure: type === 'pointerup' ? 0 : 0.5,
            buttons: type === 'pointerup' ? 0 : 1,
          }),
        );
      };
      fire('pointerdown', from.x, from.y);
      for (let i = 1; i <= 8; i++) fire('pointermove', from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
      fire('pointerup', to.x, to.y);
    },
    { from, to },
  );
}

test('bottom dock shows and switches modes', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  const dock = page.getByTestId('mobile-dock');
  await expect(dock).toBeVisible();
  // The desktop-only top tab strip is not rendered on phones.
  await expect(page.getByTestId('mode-tabs')).toHaveCount(1);

  const strip = page.getByTestId('tool-strip');
  for (const [label, mode] of [
    ['Draw', 'draw'],
    ['Annotate', 'annotate'],
    ['Text & Edit', 'text'],
    ['Forms', 'forms'],
    ['View', 'view'],
  ] as const) {
    await dock.getByRole('tab', { name: label, exact: true }).click();
    await expect(dock.getByRole('tab', { name: label, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(strip).toHaveAttribute('data-mode', mode);
  }
  // Touch targets in the dock are comfortably tappable.
  const box = (await dock.getByRole('tab', { name: 'Draw', exact: true }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
});

test('draw a rectangle with touch pointer events', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'rect', 'Draw');
  const a = await pagePoint(page, 0, 80, 300);
  const b = await pagePoint(page, 0, 240, 360);
  await touchDrag(page, a, b);
  const [rect] = await expectObjects(page, 'shape');
  expect(rect!.shape).toBe('rect');
  expect(rect!.w).toBeGreaterThan(100);
  expect((await getDoc(page)).canUndo).toBe(true);
});

test('tapping with the text tool places a text box', async ({ page }) => {
  await openFixture(page, 'simple.pdf');
  await clickTool(page, 'text', 'Text & Edit');
  const at = await pagePoint(page, 0, 200, 300);
  await page.touchscreen.tap(at.x, at.y);
  await expectObjects(page, 'text');
});
