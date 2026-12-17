import { expect, test } from '@playwright/test';

test('debug panel opens with ` and jumps to an incursion run', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./');
  await page.waitForFunction(() => window.__game?.scene() === 'town');
  await expect(page.locator('#debug')).toBeHidden();
  await page.keyboard.press('Backquote');
  await expect(page.locator('#debug')).toBeVisible();
  await expect(page.locator('#debug .dbg-scene-info')).toContainText('town');

  await page.getByRole('button', { name: 'Gut Outbreak' }).click();
  await page.waitForFunction(() => window.__game?.scene() === 'run');
  await expect(page.locator('#scene-label')).toContainText('Run: Gut');
  expect(errors, errors.join('\n')).toEqual([]);
});
