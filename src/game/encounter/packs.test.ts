import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { arena, DATA, germ } from '../ai/aitestkit';
import { spawnGerm } from '../ai/spawnGerm';
import { HealthComponent } from '../combat/HealthComponent';
import type { EncounterHost } from './RoomEncounter';
import { layoutPack, packCount, PackField, rollPacks } from './packs';

const tune = DATA.tuning.packs;
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const fam = (id: string) => DATA.characters.get(id)!.family;

describe('rollPacks', () => {
  it('is deterministic per seed and gives the asked number of packs, ordered along the path', () => {
    const a = rollPacks(DATA.characters, tune, { threat: 3, packs: 8, rng: seeded(7) });
    const b = rollPacks(DATA.characters, tune, { threat: 3, packs: 8, rng: seeded(7) });
    expect(a).toEqual(b);
    expect(a).toHaveLength(8);
    expect(a.map((p) => p.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(a.map((p) => p.section)).toEqual([...a.map((p) => p.section)].sort());
    expect(new Set(a.map((p) => p.section))).toEqual(new Set([0, 1, 2]));
  });

  it('every pack of a section uses only that section\'s 2 families, and opens with one germ of each', () => {
    for (let seed = 1; seed < 30; seed++) {
      const packs = rollPacks(DATA.characters, tune, { threat: 3, packs: 9, rng: seeded(seed) });
      for (const p of packs) {
        expect(p.families.length).toBeLessThanOrEqual(2);
        expect(new Set(p.germs.map(fam))).toEqual(new Set(p.families.filter((f) => p.germs.some((g) => fam(g) === f))));
        for (const g of p.germs) expect(p.families).toContain(fam(g));
      }
      for (const s of [0, 1, 2]) {
        const inSection = packs.filter((p) => p.section === s);
        expect(new Set(inSection.map((p) => p.families.join()))).toHaveLength(1);
      }
    }
  });

  it('keeps to the threat tier, the pack size cap and the per-germ cap', () => {
    for (let seed = 1; seed < 40; seed++) {
      const packs = rollPacks(DATA.characters, tune, { threat: 1, packs: 6, rng: seeded(seed) });
      for (const p of packs) {
        expect(p.germs.length).toBeGreaterThan(0);
        expect(p.germs.length).toBeLessThanOrEqual(tune.maxGerms);
        for (const g of p.germs) {
          expect(DATA.characters.get(g)!.tier!).toBeLessThanOrEqual(1);
          const cap = DATA.characters.get(g)!.encounter?.cap ?? Infinity;
          expect(p.germs.filter((x) => x === g).length).toBeLessThanOrEqual(cap);
        }
      }
    }
  });

  it('threat grows toward the boss: later sections carry more cost on average', () => {
    let first = 0, last = 0, n = 0;
    for (let seed = 1; seed < 40; seed++) {
      const packs = rollPacks(DATA.characters, tune, { threat: 3, packs: 6, rng: seeded(seed) });
      first += packs.filter((p) => p.section === 0).reduce((a, p) => a + p.cost, 0);
      last += packs.filter((p) => p.section === 2).reduce((a, p) => a + p.cost, 0);
      n++;
    }
    expect(last / n).toBeGreaterThan(first / n);
  });

  it('difficulty raises the budget and a higher threat opens the pool', () => {
    const def = { countMulPerDifficulty: 0.5 };
    const cost = (d: number) => rollPacks(DATA.characters, tune, { threat: 3, packs: 6, difficulty: d, def, rng: () => 0.3 }).reduce((n, p) => n + p.cost, 0);
    expect(cost(3)).toBeGreaterThan(cost(1));
    const lo = new Set(rollPacks(DATA.characters, tune, { threat: 1, packs: 9, rng: seeded(3) }).flatMap((p) => p.germs));
    for (const g of lo) expect(DATA.characters.get(g)!.tier!).toBe(1);
  });

  it('no packs for 0, and an empty pool gives none rather than throwing', () => {
    expect(rollPacks(DATA.characters, tune, { threat: 3, packs: 0 })).toEqual([]);
    expect(rollPacks(new Map(), tune, { threat: 3, packs: 4 })).toEqual([]);
  });
});

describe('layoutPack', () => {
  it('keeps germs inside the spread, spaced apart, and off rejected ground', () => {
    const germs = ['coccus', 'coccus', 'coccus', 'capsid', 'capsid'];
    const at = { x: 10, z: -4 };
    const placed = layoutPack({ germs }, at, tune, seeded(5), (x) => x > 9);
    expect(placed.map((g) => g.who)).toEqual(germs);
    for (const g of placed) {
      expect(Math.hypot(g.x - at.x, g.z - at.z)).toBeLessThanOrEqual(tune.spread + 1e-6);
      expect(g.x).toBeGreaterThan(9);
    }
  });
  it('with no valid point a germ stands on the centre', () => {
    expect(layoutPack({ germs: ['coccus'] }, { x: 1, z: 2 }, tune, seeded(1), () => false)).toEqual([{ who: 'coccus', x: 1, z: 2 }]);
  });
});

describe('pack density (arena size)', () => {
  it('packCount keeps the authored count on a small level, grows with floor area, and stops at maxPacks', () => {
    expect(packCount(tune, 6, 100)).toBe(6);
    expect(packCount(tune, 6, tune.areaPerPack * 10)).toBe(10);
    expect(packCount(tune, 6, tune.areaPerPack * 1000)).toBe(tune.maxPacks);
    expect(packCount(tune, 20, 100)).toBe(20); // authored count is never cut
  });

  it('every pack has at least minGerms (caps allowing) and at most maxGerms', () => {
    for (let seed = 1; seed < 30; seed++) {
      for (const p of rollPacks(DATA.characters, tune, { threat: 3, packs: 9, rng: seeded(seed) })) {
        expect(p.germs.length).toBeLessThanOrEqual(tune.maxGerms);
        expect(p.germs.length).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe('PackField', () => {
  function setup(playerAt = { x: 0, z: 0 }) {
    const a = arena();
    const me = { ...playerAt };
    const spawned: string[] = [];
    const telegraphs: string[] = [];
    const host: EncounterHost = {
      spawn: (c) => {
        spawned.push(c.who);
        return spawnGerm(germ(c.who), a.store, a.registry, a.world, new Vector3(c.x, 0, c.z), a.fx.combat).ch;
      },
      telegraph: (c) => telegraphs.push(c.who),
      despawn: (ch) => a.fx.combat.remove(ch),
      player: () => me,
    };
    const field = new PackField(host, { tune, def: { hpMulPerDifficulty: 0.25 }, tell: 0.8, difficulty: 1, rng: seeded(2) });
    const packs = rollPacks(DATA.characters, tune, { threat: 3, packs: 3, rng: seeded(4) }).map((spec, i) => ({ spec, at: { x: 40 * (i + 1), z: 0 } }));
    field.add(packs);
    const tick = (s: number) => a.run(s, () => field.update(1 / 60));
    return { a, field, me, spawned, telegraphs, tick, packs };
  }

  it('keeps packs dormant (nothing spawned, nothing hunting) until the player is within the wake radius', () => {
    const s = setup();
    s.tick(2);
    expect(s.spawned).toHaveLength(0);
    expect(s.field.dormant).toBe(3);
    expect(s.field.remaining()).toBe(s.field.planned);
  });

  it('holds a pack at its wake radius while waking it would put more than maxAlive germs on the floor', () => {
    const s = setup();
    const [a, b] = s.packs.map((p) => p.spec.germs.length) as [number, number];
    const capped = new PackField(
      { spawn: (c) => (s.spawned.push(c.who), spawnGerm(germ(c.who), s.a.store, s.a.registry, s.a.world, new Vector3(c.x, 0, c.z), s.a.fx.combat).ch), telegraph: () => {}, despawn: () => {}, player: () => s.me },
      { tune: { ...tune, maxAlive: a + b - 1 }, def: { hpMulPerDifficulty: 0 }, tell: 0.1, difficulty: 1, rng: seeded(2) },
    );
    capped.add([{ spec: s.packs[0]!.spec, at: { x: 0, z: 0 } }, { spec: s.packs[1]!.spec, at: { x: 5, z: 0 } }]);
    s.a.run(1, () => capped.update(1 / 60));
    expect(s.spawned).toEqual(s.packs[0]!.spec.germs); // second one waits: a + b > cap
    expect(capped.dormant).toBe(1);
  });

  it('wakes only the near pack: telegraph first, then the germs appear, no door locks the rest', () => {
    const s = setup();
    s.me.x = 40 - tune.wakeRadius + 1;
    s.tick(0.4);
    expect(s.telegraphs).toHaveLength(s.packs[0]!.spec.germs.length);
    expect(s.spawned).toHaveLength(0);
    s.tick(0.6);
    expect(s.spawned).toEqual(s.packs[0]!.spec.germs);
    expect(s.field.dormant).toBe(2);
    s.tick(3);
    expect(s.spawned).toHaveLength(s.packs[0]!.spec.germs.length); // others stay asleep
  });

  it('remaining counts alive + not-yet-woken germs and drops as germs die', () => {
    const s = setup();
    s.me.x = 40;
    s.tick(1.2);
    const total = s.field.planned;
    const woken = s.packs[0]!.spec.germs.length;
    expect(s.field.remaining()).toBe(total);
    for (const c of s.a.fx.combat.characters) if (c !== s.a.player.ch) c.get(HealthComponent).damage(1e6, { source: s.a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    s.tick(0.1);
    expect(s.field.remaining()).toBe(total - woken);
  });

  it('end() takes the live germs out of the world', () => {
    const s = setup();
    s.me.x = 40;
    s.tick(1.2);
    s.field.end();
    expect([...s.a.fx.combat.characters].filter((c) => c !== s.a.player.ch)).toHaveLength(0);
    expect(s.field.planned).toBe(0);
  });
});
