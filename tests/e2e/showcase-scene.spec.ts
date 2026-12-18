import { expect, test } from '@playwright/test';

test('showcase opens on the Scene: a room, a pack, the HUD, and the whole set swaps with the environment', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('showcase.html');
  await page.waitForFunction(() => (window as any).__scene?.player.actors.length > 8);
  await expect(page.locator('#tabs button.on')).toHaveText('Scene');
  await expect(page.locator('#dna-meter')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__scene.room().room.hazards.map((h: any) => h.kind))).toEqual(['gust']);
  // the cell fights: a skill starts within the loop
  await page.waitForFunction(() => (window as any).__scene.player.actors[0].body.ac.current?.id?.startsWith('sword'), null, { timeout: 20_000 });
  // Gut swaps room, germs and hazards together
  await page.getByRole('button', { name: 'Gut', exact: true }).click();
  await page.waitForFunction(() => (window as any).__scene.env().id === 'gut' && (window as any).__scene.player.actors.length > 8);
  expect(await page.evaluate(() => (window as any).__scene.room().biome.id)).toBe('gut');
  expect(await page.evaluate(() => (window as any).__scene.room().room.hazards.map((h: any) => h.kind).sort())).toEqual(['acid', 'mucus']);
  // Boss swaps the pack for the boss
  await page.getByRole('button', { name: 'Boss', exact: true }).click();
  await page.waitForFunction(() => (window as any).__scene.boss() && (window as any).__scene.player.actors.length === 2);
  expect(errors).toEqual([]);
});
