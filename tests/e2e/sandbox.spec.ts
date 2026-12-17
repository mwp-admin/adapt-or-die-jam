import { expect, test } from '@playwright/test';

test('?sandbox: spawn a germ and a boss by id, kill all', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./?sandbox');
  await page.waitForFunction(() => window.__game?.scene() === 'run');
  await expect(page.locator('#debug')).toBeVisible();

  const count = () => page.evaluate(() => (window.__game!.run.scene.game!.combat.characters.size));
  const before = await count();

  await page.locator('#debug .dbg-sandbox-list').getByRole('button', { name: 'chaser', exact: true }).click();
  expect(await count()).toBe(before + 1);
  await page.locator('#debug .dbg-sandbox-list').getByRole('button', { name: 'spore_queen', exact: true }).click();
  expect(await count()).toBe(before + 2);

  await page.getByRole('button', { name: 'Kill all germs' }).click();
  expect(await count()).toBe(before);

  await page.waitForTimeout(500);
  expect(errors, errors.join('\n')).toEqual([]);
});
