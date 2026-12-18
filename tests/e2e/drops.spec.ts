import { expect, test } from '@playwright/test';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

test('germs drop DNA and resources; clearing the room vacuums them into the haul and the DNA meter', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => {
    const run = window.__game!.run.scene as any;
    run.dnaOffers = false; // the pick panel has its own spec
    window.__game!.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  expect(await page.evaluate(() => window.__game!.run.scene.haul())).toEqual({});

  // Fight the room: kill what has spawned, again and again, until the doors open.
  let sawDrops = false;
  for (let i = 0; i < 200; i++) {
    if (!(await page.evaluate(() => window.__game!.run.state()?.locked))) break;
    if (await page.evaluate(() => window.__game!.run.scene.debugKillGerms()) > 0) {
      await frames(page, 1);
      const d = await page.evaluate(() => window.__game!.run.scene.floorDrops());
      if (d.dna > 0) sawDrops = true;
    }
    await frames(page, 6);
  }
  expect(sawDrops).toBe(true);
  expect((await page.evaluate(() => window.__game!.run.state()))?.locked).toBe(false);

  // the clear vacuums every drop in
  await page.waitForFunction(() => { const d = window.__game!.run.scene.floorDrops(); return d.dna + d.loot === 0; }, undefined, { timeout: 20_000 });
  const haul = await page.evaluate(() => window.__game!.run.scene.haul());
  expect(Object.values(haul).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  expect((await page.evaluate(() => window.__game!.run.scene.dnaMeter())).collected).toBeGreaterThan(0);
  // the HUD shows both: the DNA bar and the haul chips
  await frames(page, 4);
  await expect(page.locator('#dna-meter')).toBeVisible();
  expect(Number(await page.locator('#dna-meter .dna-count').textContent())).toBeGreaterThan(0);
  const chips = await page.locator('#res-hud .chip .num').allTextContents();
  expect(chips.reduce((a, b) => a + Number(b), 0)).toBe(Object.values(haul).reduce((a, b) => a + b, 0));
  await page.screenshot({ path: 'test-results/drops/lungs_room1_cleared.png' });
  expect(errors).toEqual([]);
});
