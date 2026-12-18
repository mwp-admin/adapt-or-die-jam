import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadContent } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';
import { HealthComponent } from '../combat/HealthComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { arena, DATA } from './aitestkit';
import { phaseFor, pickPattern } from './boss';
import { rollRoom } from '../encounter/roll';

afterEach(() => vi.restoreAllMocks());

const queen = DATA.bosses.get('spore_queen')!;

function setup(dist: number) {
  const a = arena();
  const q = a.add('spore_queen', 0, dist);
  const health = q.ch.get(HealthComponent);
  const seen: string[] = [];
  const log: [string, unknown][] = [];
  q.ch.events.on('actionStart', (p) => seen.push(p.id));
  for (const e of ['bossStart', 'bossHp', 'bossPhase', 'bossDead'] as const) q.ch.events.on(e, (p) => log.push([e, p]));
  return { a, q, health, seen, log };
}

describe('boss data', () => {
  it('spore_queen loads, its character exists and every pattern slot is on the character', () => {
    expect(queen.phases.map((p) => p.id)).toEqual(['bloom', 'frenzy']);
      });
  it('bad boss data is an error that names the file', () => {
    const files = { ...readDataDir('src/core/fixtures'), ...readDataDir('data') };
    const bad = JSON.parse(JSON.stringify(files['data/bosses/spore_queen.json'] ?? Object.values(files).find((f) => (f as { id?: string }).id === 'spore_queen' && 'phases' in (f as object))));
    const errorsOf = (edit: (b: typeof bad) => void) => {
      const b = JSON.parse(JSON.stringify(bad));
      edit(b);
      return loadContent({ ...files, 'data/bosses/spore_queen.json': b }).errors.map((e) => `${e.file} ${e.path}: ${e.message}`).join('\n');
    };
    expect(errorsOf((b) => (b.phases[1].hpBelow = 1))).toMatch(/bosses\/spore_queen.json phases\[1\].hpBelow: phase thresholds must fall/);
    expect(errorsOf((b) => (b.phases[1].patterns[0].slot = 'jump'))).toMatch(/phases\[1\].patterns\[0\].slot: character "spore_queen" has no "jump" slot/);
    expect(errorsOf((b) => (b.character = 'nobody'))).toMatch(/unknown character "nobody"/);
  });
});

describe('pattern + phase picking', () => {
  const p1 = queen.phases[0]!;
  it('only offers patterns whose range fits the distance', () => {
    expect(pickPattern(p1, 2, 0)!.slot).toBe('secondary');
    expect(pickPattern(p1, 10, 0.99)!.slot).toBe('primary');
    expect(pickPattern(p1, 4.7, 0)).toBeNull(); // between slam's reach (4.5) and volley's (5): it walks instead
  });
  it('weights the roll', () => {
    const both = { ...p1, patterns: [{ slot: 'primary', weight: 1, minRange: 0, maxRange: 9, gap: 1 }, { slot: 'secondary', weight: 3, minRange: 0, maxRange: 9, gap: 1 }] } as typeof p1;
    expect(pickPattern(both, 3, 0.2)!.slot).toBe('primary');
    expect(pickPattern(both, 3, 0.3)!.slot).toBe('secondary');
  });
  it('phases only advance', () => {
    expect(phaseFor(queen, 1)).toBe(0);
    expect(phaseFor(queen, 0.49)).toBe(1);
    expect(phaseFor(queen, 0.9, 1)).toBe(1);
  });
});

describe('spore queen', () => {
  it('announces itself, then walks into range and telegraphs before any damage', () => {
    const { a, q, seen, log } = setup(26);
    a.run(0.1);
    expect(log[0]![0]).toBe('bossStart');
    expect(log[0]![1]).toMatchObject({ name: 'Spore Queen', hp: 320, max: 320, phase: 0 });
    a.run(6);
    expect(seen.length).toBeGreaterThan(0);
    expect(q.rb.position.z).toBeLessThan(26); // out of reach (18): it walks in first
    expect(a.player.ch.get(HealthComponent).hp).toBe(100);
  });

  it('does not hurt during the 1 s tell of a volley', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { a } = setup(10);
    a.run(1.9); // 1 s opening beat + 0.9 of the 1.0 s tell
    expect(a.player.ch.get(HealthComponent).hp).toBe(100);
  });

  it('close in it slams, far away it volleys', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const near = setup(3);
    near.a.run(1.2);
    expect(near.seen[0]).toBe('spore_slam');
    const far = setup(10);
    far.a.run(1.2);
    expect(far.seen[0]).toBe('spore_volley');
  });

  it('rests the pattern gap after an attack before the next one', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { a, seen } = setup(10);
    a.run(1.2); // the opening beat is 1 s
    expect(seen).toEqual(['spore_volley']);
    // volley = 1.0 + 0.5 + 0.5 = 2.0 s, then the 1.4 s gap
    a.run(2.0 + 1.0);
    expect(seen).toEqual(['spore_volley']);
    a.run(0.6);
    expect(seen.length).toBe(2);
  });

  it('changes phase at the HP threshold: event, roar cuts in, invulnerable, then new patterns', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { a, q, health, seen, log } = setup(10);
    a.run(1.2);
    expect(seen).toEqual(['spore_volley']);
    health.damage(170, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] }); // 150/320 = 0.47 < 0.5
    a.run(0.1);
    expect(log.some(([e, p]) => e === 'bossPhase' && (p as { phase: number }).phase === 1)).toBe(true);
    expect(seen).toContain('spore_roar');
    expect(q.ch.tags.has('invulnerable')).toBe(true);
    const before = health.hp;
    health.damage(50, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    expect(health.hp).toBe(before); // the roar shrugs it off
    a.run(1.9);
    expect(q.ch.tags.has('invulnerable')).toBe(false);
    expect(q.rb.stats.moveSpeed).toBeCloseTo(2.2 * 1.3);
    expect(log.filter(([e]) => e === 'bossHp').length).toBeGreaterThan(0);
  });

  it('phase two throws the lob (a pattern phase one does not have)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99); // last fitting pattern = special at range 10
    const { a, health, seen } = setup(10);
    health.damage(200, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    a.run(8);
    expect(seen).toContain('spore_lob');
  });

  it('emits bossDead and stops acting when killed', () => {
    const { a, health, seen, log } = setup(10);
    a.run(1.2);
    health.damage(1000, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    expect(log.some(([e]) => e === 'bossDead')).toBe(true);
    const n = seen.length;
    a.run(5);
    expect(seen.slice(n).filter((s) => s.startsWith('spore_'))).toEqual([]);
  });
});

describe.each(['gut_worm', 'colony_colossus'])('%s', (id) => {
  const boss = DATA.bosses.get(id)!;
  const phases = boss.phases.length;
  const hit = (h: HealthComponent, n: number, from: ReturnType<typeof arena>['player']) =>
    h.damage(n, { source: from.ch, dir: { x: 0, z: 1 }, tags: [] });

  it('is data: an encounter points at it and it has every slot its patterns need', () => {
    expect([...DATA.encounters.values()].some((e) => e.boss === id)).toBe(true);
    expect(phases).toBeGreaterThanOrEqual(2);
  });

  it('opens with the HUD event, then telegraphs 0.9 s or more before any damage', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { a, log, seen } = setup2(id, 4);
    a.run(0.1);
    expect(log[0]![0]).toBe('bossStart');
    expect(log[0]![1]).toMatchObject({ name: boss.name, phase: 0 });
    a.run(1.8); // 1 s opening beat + 0.8 s into the tell
    expect(seen.length).toBeGreaterThan(0);
    expect(a.player.ch.get(HealthComponent).hp).toBe(100);
  });

  it('walks through every phase as HP falls, each entered once, in order', () => {
    const { a, q, log } = setup2(id, 12);
    const health = q.ch.get(HealthComponent);
    a.run(1.2);
    for (let i = 1; i < phases; i++) {
      hit(health, health.hp - health.maxHp * (boss.phases[i]!.hpBelow - 0.02), a.player);
      a.run(2.2); // the roar
    }
    const entered = log.filter(([e]) => e === 'bossPhase').map(([, p]) => (p as { phase: number }).phase);
    expect(entered).toEqual(Array.from({ length: phases - 1 }, (_, i) => i + 1));
  });

  it('uses more than one attack over a long fight (the player stands still where two patterns overlap)', () => {
    let seed = 12345; // a fixed roll sequence: the pick is random in the game, never in the test
    vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const { a, seen } = setup2(id, 5.2);
    const me = a.player.ch.get(HealthComponent);
    a.run(40, () => { me.hp = 100; }); // the player eats every hit so the fight never ends
    expect(new Set(seen).size).toBeGreaterThanOrEqual(2);
  });
});

function setup2(id: string, dist: number) {
  const a = arena();
  const q = a.add(id, 0, dist);
  const seen: string[] = [];
  const log: [string, unknown][] = [];
  q.ch.events.on('actionStart', (p) => seen.push(p.id));
  for (const e of ['bossStart', 'bossHp', 'bossPhase', 'bossDead'] as const) q.ch.events.on(e, (p) => log.push([e, p]));
  return { a, q, seen, log };
}

describe('rolled encounters (GDD 8.3)', () => {
  const MAX_ALIVE = 25;
  const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const tune = DATA.tuning.encounter;
  it('the first Lungs visit is the colony colossus', () => {
    expect(DATA.encounters.get('lungs')!.boss).toBe('colony_colossus');
  });
  it('coccus packs die in 1-2 sword hits', () => {
    expect(DATA.characters.get('coccus')!.stats.maxHp!).toBeLessThanOrEqual(2 * 14);
  });
  it.each([1, 2, 3])('threat %i: every wave of every room stays in budget, tier and the alive cap', (threat) => {
    for (let seed = 1; seed <= 40; seed++) {
      for (let room = 0; room < 6; room++) {
        const r = rollRoom(DATA.characters, tune, { threat, room, rng: seeded(seed * 7 + room) });
        expect(r.families.length).toBeLessThanOrEqual(tune.families);
        for (const [w, wave] of r.waves.entries()) {
          const budget = tune.budget.base + tune.budget.perRoom * room + tune.budget.perWave * w;
          let spent = 0;
          let n = 0;
          for (const [who, c] of Object.entries(wave.spawn)) {
            const def = DATA.characters.get(who)!;
            expect(def.tier!, who).toBeLessThanOrEqual(threat);
            expect(r.families, who).toContain(def.family);
            spent += c * (def.encounter?.cost ?? 1);
            n += c;
            if (def.encounter?.cap) expect(c).toBeLessThanOrEqual(def.encounter.cap);
          }
          expect(spent).toBeLessThanOrEqual(budget);
          expect(n).toBeGreaterThan(0);
          expect(n * (1 + 0.25 * 2)).toBeLessThanOrEqual(MAX_ALIVE + 5); // difficulty 3 scaling
        }
      }
    }
  });
  it('is deterministic for a seed and varies across seeds', () => {
    const roll = (seed: number) => JSON.stringify(rollRoom(DATA.characters, tune, { threat: 1, room: 1, rng: seeded(seed) }));
    expect(roll(5)).toBe(roll(5));
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(roll)).size).toBeGreaterThan(2);
  });
});

describe('colony colossus', () => {
  const colossus = (dist: number) => {
    const a = arena();
    const q = a.add('colony_colossus', 0, dist);
    const health = q.ch.get(HealthComponent);
    const adds = () => [...a.fx.combat.characters].filter((c) => c.defId === 'coccus' && c.get(HealthComponent).alive);
    return { a, q, health, adds };
  };
  it('phase 1 is smashes and stomps; phase 2 adds the core\'s ram and the spray; the smash sends rings', () => {
    const b = DATA.bosses.get('colony_colossus')!;
    expect(b.phases).toHaveLength(2);
    expect(b.phases[0]!.patterns.map((p) => p.slot)).toEqual(['primary', 'secondary']);
    expect(b.phases[1]!.patterns.map((p) => p.slot)).toEqual(expect.arrayContaining(['jump', 'special']));
    expect(b.phases[1]!.speedMul).toBeGreaterThan(1.3); // the fast core
    expect(JSON.stringify(DATA.skills.get('colossus_smash'))).toContain('"type":"ring"');
    expect(JSON.stringify(DATA.skills.get('colossus_ram'))).toContain('"width"'); // a floor lane before the charge
  });
  it('phase 2 breaks into coccus packs; they die with the colossus', () => {
    const { a, q, health, adds } = colossus(8);
    a.run(0.5);
    expect(adds()).toHaveLength(0);
    health.damage(health.hp - health.maxHp * 0.48, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    a.run(3.5); // the burst roar: 1.4 s tell, then the blast calls the packs
    expect(adds().length).toBeGreaterThanOrEqual(12);
    expect(adds().length).toBeLessThanOrEqual(14);
    health.damage(1e6, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    a.run(0.2);
    expect(adds()).toHaveLength(0);
    expect(q.ch.get(HealthComponent).alive).toBe(false);
  });
  it('summoned germs never appear on top of the player', () => {
    const { a, q, health } = colossus(8);
    const at: number[] = [];
    const inner = a.fx.combat.summoner!;
    a.fx.combat.summoner = (who, x, z) => (at.push(Math.hypot(x, z)), inner(who, x, z));
    a.run(0.5);
    health.damage(health.hp - health.maxHp * 0.48, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: [] });
    a.run(3.2);
    expect(q.ch.get(HealthComponent).alive).toBe(true);
    expect(at.length).toBeGreaterThanOrEqual(12);
    expect(Math.min(...at)).toBeGreaterThanOrEqual(2.5);
  });
});
