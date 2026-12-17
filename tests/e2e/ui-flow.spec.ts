import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__game?.scene() === 'town');
  // Skip the intro so the panels are reachable; the intro itself is covered in flow.spec.
  await page.evaluate(() => window.__game!.town.setFlag('introSeen'));
  await page.keyboard.press('Escape');
});

test('Forge: short on resources -> Build disabled; give resources -> build L1 -> equip the spear', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.evaluate(() => window.__game!.ui.openBuilding('bone_forge'));
  await expect(page.locator('.panel h2')).toHaveText('Bone Forge');
  await expect(page.locator('[data-action="build"]')).toBeDisabled();
  await expect(page.locator('.cost.short').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/ui/forge-short.png' });

  await page.evaluate(() => window.__game!.town.debugGive(50));
  await expect(page.locator('[data-action="build"]')).toBeEnabled();
  await page.locator('[data-action="build"]').click();
  await expect(page.locator('.panel .lvl')).toHaveText('Level 1/3');
  await page.locator('[data-key="equip:weapon:spear"]').click();
  expect(await page.evaluate(() => window.__game!.town.loadout.weapon)).toBe('spear');
  await page.screenshot({ path: 'test-results/ui/forge-built.png' });

  await page.keyboard.press('Escape');
  await expect(page.locator('#modal')).not.toHaveClass(/open/);
  expect(errors).toEqual([]);
});

test('Body map: locked incursion cannot start; open one starts the run', async ({ page }) => {
  await page.evaluate(() => window.__game!.go('map'));
  await page.waitForFunction(() => window.__game!.scene() === 'map');
  await page.locator('[data-incursion="gut"]').click();
  await expect(page.locator('#map .lockbox')).toContainText('Bloodstream Tree');
  await expect(page.locator('[data-action="go"]')).toBeDisabled();
  await page.screenshot({ path: 'test-results/ui/map-locked.png' });
  await page.locator('[data-incursion="lungs"]').click();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game!.scene() === 'run');
});

test('Resource HUD follows the stash', async ({ page }) => {
  await page.evaluate(() => window.__game!.town.add({ oxygen: 7 }));
  await expect(page.locator('#res-hud [data-resource="oxygen"] .num')).toHaveText('7');
});
