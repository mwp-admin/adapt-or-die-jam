// The invisible-wall guard: (1) every solid has a visible mesh over its footprint, (2) a bot playing the real input can walk
// to every chamber, corridor and doorway centre of generated levels, and to every spot in the town.
import { expect, test, type Page } from '@playwright/test';
import { installBot, type Shapes, type WalkResult } from './support/walkbot';
import type { LevelDef } from '../../src/world/level';

const SEEDS = [11, 5];
const SHOTS = 'test-results/colliders';

const frames = (page: Page, n = 4) =>
  page.evaluate((k) => window.__game!.frames() + k, n).then((t) => page.waitForFunction((x) => window.__game!.frames() > x, t));

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?dev');
  await page.waitForFunction(() => window.__game && window.__game.frames() > 5);
  await page.evaluate(() => {
    window.__game!.town.setFlag('introSeen');
    window.__game!.ui.closeAll(); // the dying cell's intro talk would freeze the player
  });
  await page.evaluate(installBot);
  return errors;
}

const walk = (page: Page, x: number, z: number, tol: number) =>
  page.evaluate(([a, b, t]) => (window as any).__bot.walk({ x: a, z: b }, t) as Promise<WalkResult>, [x, z, tol] as const);

const fmt = (label: string, r: WalkResult) =>
  `${label}: ${r.why} | target ${r.target.x.toFixed(1)},${r.target.z.toFixed(1)} | blocker ${r.blocker ?? '-'}`;

async function audit(page: Page) {
  const checks = await page.evaluate(() => window.__game!.colliders.audit());
  // a solid is invisible when most of its footprint has nothing visible over it
  return checks
    .filter((c) => c.seen / c.total < 0.5)
    .map((c) => `invisible solid at ${c.box.x.toFixed(2)},${c.box.z.toFixed(2)} (half ${c.box.hx.toFixed(2)}x${c.box.hz.toFixed(2)}): ${c.seen}/${c.total} samples see a mesh`);
}

test('town: every solid has a visible mesh, and the bot reaches every spot', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await boot(page);
  expect(await page.evaluate(() => window.__game!.scene())).toBe('town');
  await page.evaluate(() => ((window.__game!.colliders.scene() as any).overview = true));
  await frames(page, 6);
  await page.screenshot({ path: `${SHOTS}/town.png` });
  await page.evaluate(() => ((window.__game!.colliders.scene() as any).overview = false));

  const invisible = await audit(page);
  const spots = await page.evaluate(() => {
    const s = window.__game!.colliders.scene() as any;
    return (s.interactables as { id: string; x: number; z: number; radius: number }[]).map(({ id, x, z, radius }) => ({ id, x, z, radius }));
  });
  expect(spots.length).toBeGreaterThan(3);
  const failures: string[] = [];
  for (const sp of spots) {
    const r = await walk(page, sp.x, sp.z, Math.max(0.6, sp.radius - 0.4));
    if (!r.ok) failures.push(fmt(`town spot ${sp.id}`, r));
  }
  // and the edges of the walkable ground
  for (const [x, z] of [[0, -12], [-17, 0], [17, 0], [0, 13], [0, 10]] as const) {
    const r = await walk(page, x, z, 1);
    if (!r.ok) failures.push(fmt(`town point ${x},${z}`, r));
  }
  expect([...invisible, ...failures]).toEqual([]);
  expect(errors).toEqual([]);
});

for (const seed of SEEDS) {
  test(`level seed ${seed}: every solid has a visible mesh, and the bot reaches every chamber, corridor and doorway`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await boot(page);
    await page.evaluate((sd) => {
      const g = window.__game!;
      g.town.setFlag('introSeen');
      g.run.scene.dnaOffers = false;
      g.run.scene.levelSeed = sd;
      g.go('run', { incursion: 'lungs' });
    }, seed);
    await page.waitForFunction(() => window.__game!.scene() === 'run');
    await frames(page, 10);
    const level = await page.evaluate(() => (window.__game!.run.scene as any).level as LevelDef);
    expect(level.seed).toBe(seed);

    await page.evaluate(() => ((window.__game!.run.scene as any).overview = true));
    await frames(page, 6);
    await page.screenshot({ path: `${SHOTS}/level_${seed}.png` });
    await page.evaluate(() => ((window.__game!.run.scene as any).overview = false));

    const invisible = await audit(page);

    // god mode and no germs: the bot tests the walls, not the fights
    const calm = () =>
      page.evaluate(() => {
        const s = window.__game!.run.scene;
        s.fight?.player.ch.tags.add('god');
        s.killAllGerms();
      });
    const boss = level.chambers.find((c) => c.kind === 'boss')!;
    const targets: { label: string; x: number; z: number; tol: number }[] = [];
    for (const c of level.chambers) if (c.kind !== 'boss') targets.push({ label: `chamber ${c.id} centre`, x: c.cx, z: c.cz, tol: 2.5 });
    for (const k of level.corridors) {
      const r = k.rect;
      const mx = (r.x0 + r.x1) / 2, mz = (r.z0 + r.z1) / 2;
      const horizontal = r.x1 - r.x0 >= r.z1 - r.z0;
      targets.push({ label: `corridor ${k.from}→${k.to} centre`, x: mx, z: mz, tol: 1 });
      // the doorways: the corridor's two ends, stepped in so the player stands in the opening
      const ends = horizontal ? [[r.x0 + 0.8, mz], [r.x1 - 0.8, mz]] : [[mx, r.z0 + 0.8], [mx, r.z1 - 0.8]];
      for (const [i, [x, z]] of ends.entries()) {
        if (k.to === boss.id || k.from === boss.id) continue; // past the gate the boss chamber seals behind the player
        targets.push({ label: `doorway ${k.from}→${k.to} end ${i}`, x: x!, z: z!, tol: 1 });
      }
    }
    // the way into the boss chamber, up to (not past) the seal line
    const gateCorridor = level.corridors.find((k) => k.to === boss.id || k.from === boss.id)!;
    targets.push({ label: `corridor ${gateCorridor.from}→${gateCorridor.to} centre`, x: (gateCorridor.rect.x0 + gateCorridor.rect.x1) / 2, z: (gateCorridor.rect.z0 + gateCorridor.rect.z1) / 2, tol: 1 });
    // (the boss chamber's own crate waits until the boss is dead: walking in seals the gate behind the player)
    const inBoss = (x: number, z: number) => Math.abs(x - boss.cx) <= boss.halfX && Math.abs(z - boss.cz) <= boss.halfZ;
    for (const c of level.chests) if (!inBoss(c.x, c.z)) targets.push({ label: `chest ${c.id}`, x: c.x, z: c.z, tol: 2 });

    const failures: string[] = [];
    await calm();
    for (const t of targets) {
      const r = await walk(page, t.x, t.z, t.tol);
      if (!r.ok) failures.push(fmt(t.label, r));
      await calm();
    }
    // the exit: walk into the boss chamber (it seals), clear it, walk to the pad
    const seal = level.sealRect;
    const sealed = await walk(page, (seal.x0 + seal.x1) / 2, (seal.z0 + seal.z1) / 2, 1);
    if (!sealed.ok) failures.push(fmt('boss chamber (seal line)', sealed));
    await page.evaluate(() => window.__game!.run.scene.debugClear());
    await calm();
    for (const c of level.chests) {
      if (!inBoss(c.x, c.z)) continue;
      const r = await walk(page, c.x, c.z, 2);
      if (!r.ok) failures.push(fmt(`chest ${c.id}`, r));
    }
    const pad = await page.evaluate(() => window.__game!.run.scene.debugExitPoint()!);
    const exit = await walk(page, pad.x, pad.z, Math.max(0.5, Math.min(level.exitPad.hx, level.exitPad.hz) - 0.3));
    // stepping on the pad ends the run (the summary opens and freezes the player): that is the success
    const ended = await page.locator('[data-action="continue"]').isVisible();
    if (!exit.ok && !ended) failures.push(fmt('exit pad', exit));
    expect(ended).toBe(true);

    expect([...invisible, ...failures]).toEqual([]);
    expect(errors).toEqual([]);
  });
}
