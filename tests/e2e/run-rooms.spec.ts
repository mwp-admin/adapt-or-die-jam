import { expect, test } from '@playwright/test';
import { K } from './arena';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

test('lungs run: rooms in order, doors lock until cleared, boss exit returns to town', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run

  // A germ hook that never dies keeps the room locked.
  await page.evaluate(() => {
    const g = window.__game!;
    (g as any).alive = 1;
    g.run.scene.encounters = false;
    g.run.scene.dnaOffers = false;
    g.run.scene.hooks = { enemiesAlive: () => (g as any).alive };
    g.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  let s = await page.evaluate(() => window.__game!.run.state());
  expect(s).toMatchObject({ index: 0, locked: true, room: 'open_pillars' });
  await page.screenshot({ path: 'test-results/rooms/lungs_room1_locked.png' });

  const walkTo = (x: number, z: number) => page.evaluate(([px, pz]) => window.__game!.run.scene.teleport(px!, pz!), [x, z]);
  await walkTo(0, -(10 * K - 0.5)); // standing in the exit zone while locked does nothing
  await frames(page);
  expect((await page.evaluate(() => window.__game!.run.state()))?.index).toBe(0);

  await page.evaluate(() => ((window as any).__game.alive = 0));
  await frames(page);
  expect((await page.evaluate(() => window.__game!.run.state()))?.locked).toBe(false);
  await page.screenshot({ path: 'test-results/rooms/lungs_room1_open.png' });

  await walkTo(0, -(10 * K - 0.5));
  await frames(page);
  s = await page.evaluate(() => window.__game!.run.state());
  expect(s).toMatchObject({ index: 1, room: 'cross_walls' });
  await page.screenshot({ path: 'test-results/rooms/lungs_room2.png' });

  // Rooms clear at once now (alive = 0): walk the exits to the boss room.
  await walkTo(14 * K - 0.5, 0);
  await frames(page);
  s = await page.evaluate(() => window.__game!.run.state());
  expect(s).toMatchObject({ index: 2, room: 'split_hall' });
  await walkTo(6 * K, -(10 * K - 0.5));
  await frames(page);
  s = await page.evaluate(() => window.__game!.run.state());
  expect(s).toMatchObject({ room: 'boss_arena' });
  await page.screenshot({ path: 'test-results/rooms/lungs_boss.png' });

  await walkTo(0, -(13 * K - 0.5));
  await page.locator('[data-action="continue"]').click();
  await page.waitForFunction(() => window.__game!.scene() === 'town');
  expect(errors).toEqual([]);
});

test('every biome tints the same rooms differently', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  for (const inc of ['gut', 'brain']) {
    await page.evaluate((id) => window.__game!.go('run', { incursion: id }), inc);
    await page.waitForFunction(() => window.__game!.scene() === 'run');
    await frames(page);
    await page.screenshot({ path: `test-results/rooms/${inc}_room1.png` });
  }
});

test('room extras (gut): acid hurts the player, a chest breaks and drops loot', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => {
    const g = window.__game!;
    (g as any).hurt = [];
    (g as any).loot = [];
    g.run.scene.events.on('hazardHit', (h) => (g as any).hurt.push(h.damage));
    g.run.scene.events.on('chestBroken', (b) => (g as any).loot.push(b.loot));
    g.go('run', { incursion: 'gut' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  expect(await page.evaluate(() => (window as any).__game.hurt)).toEqual([]);

  await page.evaluate(([x, z]) => window.__game!.run.scene.teleport(x!, z!), [-6 * K, 3.5 * K]); // middle of the acid pool (gut starts in split_hall)
  await frames(page);
  expect((await page.evaluate(() => (window as any).__game.hurt)).length).toBeGreaterThan(0);
  await page.screenshot({ path: 'test-results/rooms/gut_room1_extras.png' });

  await page.evaluate(() => window.__game!.run.scene.debugBreakChests());
  expect(await page.evaluate(() => (window as any).__game.loot)).toEqual([{ iron: 2 }]);
  await frames(page);
  expect(errors).toEqual([]);
});

test('lungs air gust shoves the player along its push and spares them outside it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => {
    const g = window.__game!;
    g.run.scene.encounters = false;
    g.run.scene.hooks = { enemiesAlive: () => 1 };
    g.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  const pos = () => page.evaluate(() => ({ ...window.__game!.run.scene.playerState()! }));

  await page.evaluate(([x, z]) => window.__game!.run.scene.teleport(x!, z!), [2 * K, -K]); // outside every gust
  await frames(page, 30);
  expect(Math.abs((await pos()).x - 2 * K)).toBeLessThan(0.05);

  await page.evaluate(([x, z]) => window.__game!.run.scene.teleport(x!, z!), [2 * K, 5.2 * K]); // inside the gust, which pushes towards -x
  await frames(page, 30);
  expect((await pos()).x).toBeLessThan(2 * K - 1);
  await page.screenshot({ path: 'test-results/rooms/lungs_gust.png' });
  expect(errors).toEqual([]);
});

test('player in the run: keys move them, a chaser bites, acid hurts real HP, death ends the run', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => {
    const g = window.__game!;
    g.run.scene.hooks = { enemiesAlive: () => 1 }; // keep the room locked
    g.go('run', { incursion: 'gut' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);

  const pos = () => page.evaluate(() => ({ ...window.__game!.run.scene.playerState()! }));
  const before = await pos();
  await page.keyboard.down('KeyD');
  await frames(page, 30);
  await page.keyboard.up('KeyD');
  const after = await pos();
  expect(after.x).toBeGreaterThan(before.x + 1);

  // A chaser spawned next to the player comes for them and bites: the sword's first swing is on click.
  await page.evaluate((k) => {
    const s = window.__game!.run.scene;
    s.teleport(0, 6 * k);
    (window as any).chaser = s.spawnGerm('coccus', 3, 6 * k);
  }, K);
  await frames(page, 90);
  expect((await pos()).hp).toBeLessThan((await pos()).maxHp);
  await page.screenshot({ path: 'test-results/rooms/lungs_player.png' });

  // Acid is real HP now, not just a counter.
  await page.evaluate((k) => {
    const s = window.__game!.run.scene;
    s.despawn((window as any).chaser);
    s.teleport(-6 * k, 3.5 * k);
  }, K);
  const full = (await pos()).hp;
  await frames(page, 40);
  expect((await pos()).hp).toBeLessThan(full);

  // Death ends the run: the summary shows and Continue goes home.
  await page.evaluate(() => window.__game!.run.scene.debugKillPlayer());
  await page.locator('[data-action="continue"]').click({ timeout: 5000 });
  await page.waitForFunction(() => window.__game!.scene() === 'town');
  expect(errors).toEqual([]);
});

test('an open panel freezes the run: WASD does nothing until it closes', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // these tests drive the old room-by-room run
  await page.evaluate(() => {
    window.__game!.town.setFlag('introSeen');
    window.__game!.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  const x = () => page.evaluate(() => window.__game!.run.scene.playerState()!.x);
  const x0 = await x();

  await page.evaluate(() => window.__game!.ui.openBuilding('armory'));
  await page.keyboard.down('KeyD');
  await frames(page, 30);
  expect(await x()).toBe(x0);

  await page.keyboard.up('KeyD');
  await page.keyboard.press('Escape');
  await page.keyboard.down('KeyD');
  await frames(page, 30);
  expect(await x()).toBeGreaterThan(x0);
  await page.keyboard.up('KeyD');
});
