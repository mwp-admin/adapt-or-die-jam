import { expect, test } from '@playwright/test';
import { K } from './arena';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

// The whole loop with the real encounters: only the player is made safe (god) and the germs are killed by damage.
test('main loop: town -> Lungs, real encounters in every room, boss dies, summary -> town', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game?.scene() === 'town');
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // drives the old room-by-room run

  await page.evaluate(() => {
    window.__game!.run.scene.dnaOffers = false;
    window.__game!.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  const god = () => page.evaluate(() => {
    const p = window.__game!.run.scene.playerState()!.ch;
    if (!p.tags.has('god')) p.tags.add('god');
  });
  await god();

  const exits: Record<string, [number, number]> = { open_pillars: [0, -(10 * K - 0.5)], cross_walls: [14 * K - 0.5, 0], split_hall: [6 * K, -(10 * K - 0.5)] };
  const seen: string[] = [];
  for (let i = 0; i < 5; i++) {
    const room = (await page.evaluate(() => window.__game!.run.state()))!.room;
    seen.push(room);
    // Germs spawn after their telegraph, in waves: keep killing until the room unlocks.
    await page.waitForFunction(
      () => {
        window.__game!.run.scene.slayAllGerms();
        return window.__game!.run.state()!.locked === false;
      },
      undefined,
      { timeout: 40_000, polling: 100 },
    );
    if (room === 'boss_arena') break;
    const [x, z] = exits[room] ?? [0, -(10 * K - 0.5)];
    await page.evaluate(([px, pz]) => window.__game!.run.scene.teleport(px!, pz!), [x, z]);
    await page.waitForFunction((r) => window.__game!.run.state()!.room !== r, room);
    await frames(page);
  }
  expect(seen.at(-1)).toBe('boss_arena');
  expect(seen.length).toBeGreaterThanOrEqual(3);

  await page.evaluate((z) => window.__game!.run.scene.teleport(0, z), -(13 * K - 0.5));
  await page.locator('[data-action="continue"]').click();
  await page.waitForFunction(() => window.__game!.scene() === 'town');
  expect(errors, errors.join('\n')).toEqual([]);
});
