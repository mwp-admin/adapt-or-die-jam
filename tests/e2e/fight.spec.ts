import { expect, test } from '@playwright/test';

const F = '(window.__game.run.scene.fight)';

test('run: the cell and germs are bodies, LMB swings, and equipping the spear changes the combo', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?lowfx');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => window.__game!.go('run', { incursion: 'lungs' }));
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await page.locator('canvas').first().click(); // the first click only focuses

  // The encounter's first wave arrives after its delay and the spawn tell.
  await page.waitForFunction(`[...${F}.game.combat.characters].some((c) => c.defId !== 'player')`, undefined, { timeout: 20_000 });
  await page.screenshot({ path: 'test-results/fight/germs.png' });

  const swing = async () => {
    await page.mouse.click(400, 250);
    await page.waitForFunction(`${F}.player.ac.current`, undefined, { timeout: 5_000 });
    return page.evaluate(`${F}.player.ac.current.id`) as Promise<string>;
  };
  expect(await swing()).toMatch(/^sword/);
  await page.screenshot({ path: 'test-results/fight/sword_swing.png' });

  await page.evaluate(() => {
    const g = window.__game!;
    (g.run.scene.fight as unknown as { equip(w: unknown): void }).equip(g.town.meta.weapons.get('spear'));
  });
  await page.waitForFunction(`!${F}.player.ac.current`, undefined, { timeout: 5_000 });
  expect(await swing()).toMatch(/^spear/);
  await page.screenshot({ path: 'test-results/fight/spear_thrust.png' });

  expect(errors, errors.join('\n')).toEqual([]);
});
