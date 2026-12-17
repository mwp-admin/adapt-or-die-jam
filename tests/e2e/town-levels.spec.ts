import { expect, test } from '@playwright/test';

const BUILDINGS = ['armory', 'adaptation_lab', 'marrow_gym', 'medicine_lab'];

test('town renders at every building level (screenshots in test-results/town)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  for (let level = 0; level <= 3; level++) {
    await page.evaluate(
      ([ids, lv]) => ids.forEach((id) => window.__game!.setBuildingLevel(id, lv)),
      [BUILDINGS, level] as const,
    );
    const f = await page.evaluate(() => window.__game!.frames());
    await page.waitForFunction((n) => window.__game!.frames() > n + 3, f);
    await page.screenshot({ path: `test-results/town/town_L${level}.png` });
  }
  expect(errors).toEqual([]);
});
