import { expect, test } from '@playwright/test';

test('game boots, renders the town, has no console errors, and the player moves', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');

  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box?.width).toBeGreaterThan(0);
  expect(box?.height).toBeGreaterThan(0);

  await expect(page.locator('#build')).toContainText('build #');

  await page.waitForFunction(() => window.__game !== undefined && window.__game.scene() === 'town');
  const start = await page.evaluate(() => ({ ...window.__game!.player }));

  await canvas.click();
  // First visit starts with the dying cell's intro, which holds the player still. Esc skips it.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyD');

  const end = await page.evaluate(() => ({ ...window.__game!.player }));
  expect(end.x - start.x).toBeGreaterThan(0.5);

  expect(errors, errors.join('\n')).toEqual([]);
});
