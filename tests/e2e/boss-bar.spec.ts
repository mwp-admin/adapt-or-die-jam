import { expect, test } from '@playwright/test';
import { K } from './arena';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

test('boss room shows the boss HP bar, and it follows the boss HP', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => {
    const g = window.__game!;
    g.run.scene.encounters = false;
    g.run.scene.dnaOffers = false; // walk through the first rooms by hand
    g.run.scene.hooks = { enemiesAlive: () => 0 };
    g.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  const walkTo = async (x: number, z: number) => {
    await page.evaluate(([px, pz]) => window.__game!.run.scene.teleport(px!, pz!), [x, z]);
    await frames(page);
  };
  await walkTo(0, -(10 * K - 0.5));
  await walkTo(14 * K - 0.5, 0);
  await page.evaluate(() => { window.__game!.run.scene.encounters = true; }); // boss room runs its encounter
  await walkTo(6 * K, -(10 * K - 0.5));
  expect(await page.evaluate(() => window.__game!.run.state()?.room)).toBe('boss_arena');

  const bar = page.locator('#boss-bar');
  await expect(bar).toHaveClass(/on/, { timeout: 20_000 });
  await frames(page);
  await expect(page.locator('#boss-bar .boss-name')).not.toHaveText('');
  await page.screenshot({ path: 'test-results/boss-bar/boss_bar.png' });

  // Hurt the boss (find its health component by shape: the page has no class refs): the bar follows.
  expect(await bar.locator('.boss-fill').evaluate((e) => (e as HTMLElement).style.width)).toBe('100%');
  await page.evaluate(() => {
    const g = window.__game!.run.scene.game!;
    const player = window.__game!.run.scene.playerState()?.ch;
    for (const ch of g.combat.characters) {
      if (ch === player) continue;
      const h = (ch as any).components.find((c: any) => typeof c.damage === 'function' && 'maxHp' in c);
      if (h && h.maxHp > 100) h.damage(h.maxHp / 2, { source: null, dir: { x: 0, z: 0 }, tags: ['self'], stagger: true });
    }
  });
  await expect.poll(() => bar.locator('.boss-fill').evaluate((e) => parseFloat((e as HTMLElement).style.width))).toBeLessThan(70);
  expect(errors).toEqual([]);
});
