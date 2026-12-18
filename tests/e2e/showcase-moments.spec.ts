import { expect, test } from '@playwright/test';

test('showcase Moments tab plays the real game: no errors, the cell fights', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('showcase.html#moments');
  await page.waitForFunction(() => (window as any).__moments?.actors().length > 1);
  expect(await page.locator('#tab-body .sc-sfx .sc-btn').count()).toBeGreaterThan(5);
  // pick the sword combo (the first entry is the stage-only Brain cluster): the cell must start a skill within its loop
  await page.locator('#tab-body .sc-sfx .sc-btn', { hasText: 'Sword combo' }).click();
  await page.waitForFunction(() => (window as any).__moments.actors()[0].body.ac.current?.id?.startsWith('sword'), null, { timeout: 20_000 });
  expect(errors).toEqual([]);
});
