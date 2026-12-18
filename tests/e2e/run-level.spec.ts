import { expect, test } from '@playwright/test';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

test('lungs level: one generated level, start → chambers → boss seals → exit pad ends the run', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => {
    const g = window.__game!;
    g.run.scene.dnaOffers = false;
    g.run.scene.levelSeed = 11;
    g.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page, 10);
  const info = () => page.evaluate(() => (window.__game!.run.scene as any).level as import('../../src/world/level').LevelDef);
  const level = await info();
  expect(level.seed).toBe(11);
  expect(level.chambers.filter((c) => c.kind === 'boss')).toHaveLength(1);
  expect((await page.evaluate(() => window.__game!.run.state()))).toMatchObject({ room: 'start', locked: false });
  await page.screenshot({ path: 'test-results/level/lungs_start.png' });
  await page.evaluate(() => ((window.__game!.run.scene as any).overview = true));
  await frames(page, 4);
  await page.screenshot({ path: 'test-results/level/lungs_overview.png' });
  await page.evaluate(() => ((window.__game!.run.scene as any).overview = false));

  // walk the main path chamber by chamber (teleport to each centre)
  const path = level.chambers.filter((c) => c.onPath);
  for (const c of path.slice(1, -1)) {
    await page.evaluate(([x, z]) => window.__game!.run.scene.teleport(x!, z!), [c.cx, c.cz]);
    await frames(page, 12);
    expect((await page.evaluate(() => window.__game!.run.state()))?.room).toBe(c.id);
    // the chamber's pack woke when the player got near
    expect(await page.evaluate(() => [...window.__game!.run.scene.game!.combat.characters].filter((x) => x.defId !== 'player').length)).toBeGreaterThan(0);
    await page.screenshot({ path: `test-results/level/lungs_${c.id}.png` });
  }

  // the boss chamber: seals behind the player
  const boss = path.at(-1)!;
  await page.evaluate(([x, z]) => window.__game!.run.scene.teleport(x!, z!), [boss.cx, boss.cz + 3]);
  await frames(page, 12);
  expect((await page.evaluate(() => window.__game!.run.state()))).toMatchObject({ room: 'boss' });
  await page.screenshot({ path: 'test-results/level/lungs_boss.png' });
  // the seal started the boss fight: the boss is in the world and the gate is shut
  await page.waitForFunction(() => [...window.__game!.run.scene.game!.combat.characters].some((x) => x.tags.has('boss')), null, { timeout: 15_000 });
  expect(await page.evaluate(() => (window.__game!.run.scene as any).lrt.sealed)).toBe(true);

  // the boss dies (debug clear): the pad is live; standing on it ends the run
  await page.evaluate(() => window.__game!.run.scene.debugClear());
  const pad = await page.evaluate(() => window.__game!.run.scene.debugExitPoint()!);
  await page.evaluate(([x, z]) => window.__game!.run.scene.teleport(x!, z!), [pad.x, pad.z]);
  await frames(page, 6);
  await page.locator('[data-action="continue"]').click();
  await page.waitForFunction(() => window.__game!.scene() === 'town');
  expect(errors).toEqual([]);
});

test('every biome builds a level and draws it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  for (const inc of ['lungs', 'gut', 'marrow']) {
    await page.evaluate((id) => {
      window.__game!.run.scene.levelSeed = 3;
      window.__game!.go('run', { incursion: id });
    }, inc);
    await page.waitForFunction(() => window.__game!.scene() === 'run');
    await frames(page, 8);
    await page.screenshot({ path: `test-results/level/${inc}_start.png` });
    await page.evaluate(() => ((window.__game!.run.scene as any).overview = true));
    await frames(page, 4);
    await page.screenshot({ path: `test-results/level/${inc}_overview.png` });
  }
  expect(errors).toEqual([]);
});
