import { expect, test } from '@playwright/test';

test('scene flow: town -> Tree -> map -> run -> exit pad -> town', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');
  await page.waitForFunction(() => window.__game?.scene() === 'town');
  await page.locator('canvas').first().click();

  // The dying cell speaks first; three lines, E to advance.
  await expect(page.locator('#dialog')).toHaveClass(/open/);
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(250);
    await page.keyboard.press('KeyE');
  }
  await expect(page.locator('#dialog')).not.toHaveClass(/open/);
  await page.waitForTimeout(250);

  // Start (0, 10) -> Tree at (0, 0), interact radius 5: walk up the screen until the prompt shows.
  await page.keyboard.down('KeyW');
  await expect(page.locator('#prompt')).toContainText('open the Tree', { timeout: 10_000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__game?.scene() === 'map');

  await page.locator('[data-incursion="lungs"]').click();
  await page.locator('[data-action="go"]').click();
  await page.waitForFunction(() => window.__game?.scene() === 'run');
  await expect(page.locator('#scene-label')).toContainText('Lung Infection');

  // Run start (0, 7) -> exit pad at (0, -7).
  await page.keyboard.down('KeyW');
  await expect(page.locator('#prompt')).toContainText('return to town', { timeout: 10_000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyE');
  await page.locator('[data-action="continue"]').click();
  await page.waitForFunction(() => window.__game?.scene() === 'town');

  expect(errors, errors.join('\n')).toEqual([]);
});
