import { expect, test } from '@playwright/test';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

test('lungs room 1 spawns its germs after a telegraph and stays locked until they are dead', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => window.__game!.go('run', { incursion: 'lungs' }));
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  expect((await page.evaluate(() => window.__game!.run.state()))?.locked).toBe(true);

  const germs = () => page.evaluate(() => { const g = window.__game!.run.scene.game!; return [...g.combat.characters].length - 1; });
  expect(await germs()).toBe(0); // first wave is still waiting out its delay
  await page.waitForFunction(() => { const g = window.__game!.run.scene.game!; return [...g.combat.characters].length > 1; }, undefined, { timeout: 15_000 });
  await frames(page);
  await page.screenshot({ path: 'test-results/encounter/lungs_room1_germs.png' });
  expect((await page.evaluate(() => window.__game!.run.state()))?.locked).toBe(true);
  expect(errors).toEqual([]);
});
