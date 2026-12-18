import { expect, test } from '@playwright/test';

test('scene flow: town -> Tree -> map -> run (room 1 -> room 2) -> summary -> town', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');
  await page.waitForFunction(() => window.__game?.scene() === 'town');
  await page.evaluate(() => ((window.__game!.run.scene as any).legacyRooms = true)); // drives the old room-by-room run
  await page.locator('canvas').first().click();

  // The dying cell speaks first; three lines, E to advance.
  await expect(page.locator('#dialog')).toHaveClass(/open/);
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(250);
    await page.keyboard.press('KeyE');
  }
  await expect(page.locator('#dialog')).not.toHaveClass(/open/);
  await page.waitForTimeout(250);

  // Start (0, 10) -> Tree at (0, 0), interact radius 5: walk up the screen until the prompt shows.
  await page.keyboard.down('KeyW');
  await expect(page.locator('#prompt')).toContainText('open the Tree', { timeout: 10_000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__game?.scene() === 'map');

  await page.locator('[data-incursion="lungs"]').click();
  await page.locator('[data-action="go"]').click();
  await page.waitForFunction(() => window.__game?.scene() === 'run');
  await expect(page.locator('#scene-label')).toContainText('Lung Infection');

  // Room 1 holds real germs now: open it by hand, then step into its exit zone (walking there takes
  // wall-clock time that a loaded CI/dev machine doesn't have; the walk itself is covered by run-rooms).
  await page.evaluate(() => {
    window.__game!.run.scene.dnaOffers = false; // the DNA offer has its own spec
    window.__game!.run.scene.debugClear();
    const at = window.__game!.run.scene.debugExitPoint()!;
    window.__game!.run.scene.teleport(at.x, at.z);
  });
  await page.waitForFunction(() => window.__game?.run.state()?.index === 1, undefined, { timeout: 30_000 });

  // Boss exit / death end the run: the summary shows, Continue goes home.
  await page.evaluate(() => window.__game!.run.scene.finish(true));
  await page.locator('[data-action="continue"]').click();
  await page.waitForFunction(() => window.__game?.scene() === 'town');

  expect(errors, errors.join('\n')).toEqual([]);
});
