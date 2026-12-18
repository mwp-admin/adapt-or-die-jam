import { expect, test } from '@playwright/test';

test('death spill is liquid, a slam cracks the floor, an acid lob leaves a liquid zone (no errors)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => window.__game!.go('run', { incursion: 'gut', sandbox: true }));
  await page.waitForFunction(() => window.__game!.scene() === 'run');
  await page.waitForTimeout(600);
  const pools = () =>
    page.evaluate(() => {
      let n = 0;
      (window.__game!.run.scene as any).three.traverse((o: any) => o.material?.type === 'ShaderMaterial' && o.material.uniforms.uSpread && n++);
      return n;
    });
  const rooms = await pools(); // the room's own acid hazards

  await page.evaluate(() => {
    const sc = window.__game!.run.scene as any;
    for (const id of ['coccus', 'coccus']) sc.spawnNearPlayer(id, 4);
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const sc = window.__game!.run.scene as any;
    for (const ch of [...sc.game.combat.characters]) if (ch.defId !== 'player') sc.sim.look.fx.play('gibs', ch, {});
  });
  await page.waitForTimeout(300);
  expect(await pools()).toBeGreaterThan(rooms + 3);
  await page.screenshot({ path: 'test-results/fx/spill.png' });

  const where = await page.evaluate(() => ({ ...window.__game!.player }));
  await page.evaluate(([x, z]) => (window.__game!.run.scene as any).sim.look.feel.vfx('shockwave', { x: x! + 3, y: 0, z: z! }, { radius: 3.5, arc: 360, yaw: 0, color: '#c69bff' }), [where.x, where.z]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/fx/slam.png' });

  await page.evaluate(() => window.__game!.run.scene.spawnNearPlayer('puffball', 6));
  await page.waitForTimeout(4500);
  await page.screenshot({ path: 'test-results/fx/zone.png' });
  expect(errors).toEqual([]);
});
