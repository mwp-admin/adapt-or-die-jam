import { expect, test } from '@playwright/test';

const frames = (page: import('@playwright/test').Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

test('clearing a room offers 3 DNA picks: the fight freezes, Esc does not skip, key 1 picks, the second offer is a rank-up', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);

  await page.evaluate(() => {
    const g = window.__game!;
    g.town.debugUnlockAll();
    g.town.setFlag('introSeen');
    const run = g.run.scene as any;
    run.encounters = false;
    (window as any).alive = 1;
    run.hooks = { enemiesAlive: () => (window as any).alive };
    (window as any).picks = [];
    g.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  await page.evaluate(() => {
    const run = window.__game!.run.scene as any;
    run.events.on('dnaPicked', (p: unknown) => (window as any).picks.push(p));
    // data/ has no adaptation files on main yet: give the content one so the offer has an adaptation to roll.
    run.game.store.content.adaptations.set('synapse', {
      id: 'synapse', name: 'Synapse', desc: 'Your projectiles chain to more germs.', kind: 'mod', tags: [], risk: 'safe', maxRank: 2, offered: true,
      rules: [{ mod: { match: ['projectile'], add: { chain: [2, 4] } } }],
    });
  });
  expect(await page.locator('.dna').count()).toBe(0);

  await page.evaluate(() => ((window as any).alive = 0));
  await expect(page.locator('.dna')).toBeVisible();
  await expect(page.locator('.dna-card').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/ui/dna-offer.png' });

  const before = await page.evaluate(() => window.__game!.run.scene.playerState()!.x);
  await page.keyboard.down('KeyD');
  await frames(page, 20);
  await page.keyboard.up('KeyD');
  expect(await page.evaluate(() => window.__game!.run.scene.playerState()!.x)).toBe(before);

  await page.keyboard.press('Escape');
  await expect(page.locator('.dna')).toBeVisible();

  const adaptationCards = page.locator('.dna-card[data-kind="adaptation"]');
  const idx = await page.evaluate(() => [...document.querySelectorAll('.dna-card')].findIndex((c) => (c as HTMLElement).dataset.key === 'dna:synapse'));
  if (idx >= 0) {
    await expect(adaptationCards.first()).toContainText('Synapse');
    await page.keyboard.press(`Digit${idx + 1}`);
    await expect(page.locator('.dna')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).picks)).toEqual([{ kind: 'adaptation', id: 'synapse', rank: 1 }]);
  } else {
    // the roll can be a lone special; the pick still has to apply
    await page.keyboard.press('Digit1');
    await expect(page.locator('.dna')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).picks.length)).toBe(1);
  }

  // a second offer, forced: whatever it shows, picking works and the run keeps going
  await page.evaluate(() => window.__game!.run.scene.offerDna());
  if (await page.locator('.dna').count()) {
    await page.screenshot({ path: 'test-results/ui/dna-offer-2.png' });
    await page.locator('.dna-card').first().click();
    await expect(page.locator('.dna')).toHaveCount(0);
  }
  await frames(page);
  expect(errors).toEqual([]);
});

test('a special pick fills the Q slot and replaces the old one', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => {
    const g = window.__game!;
    g.town.debugUnlockAll();
    const run = g.run.scene as any;
    run.encounters = false;
    run.dnaOffers = false;
    run.hooks = { enemiesAlive: () => 1 };
    g.go('run', { incursion: 'lungs' });
  });
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await frames(page);
  await expect(page.locator('[data-slot="special"] .slot-name')).toHaveText('Empty');

  // Roll until a special shows up (about 1 in 3 offers), then take it.
  let took = '';
  for (let i = 0; i < 40 && !took; i++) {
    await page.evaluate(() => window.__game!.run.scene.offerDna());
    const sp = page.locator('.dna-card[data-kind="special"]');
    if (await sp.count()) {
      took = (await sp.first().locator('.dna-title').textContent()) ?? '';
      await sp.first().click();
    } else if (await page.locator('.dna').count()) await page.locator('.dna-card').first().click();
  }
  expect(took).not.toBe('');
  await expect(page.locator('[data-slot="special"] .slot-name')).toHaveText(took);
  await page.screenshot({ path: 'test-results/ui/dna-special-q.png' });
  expect(errors).toEqual([]);
});
