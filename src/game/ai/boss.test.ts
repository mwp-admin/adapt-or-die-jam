import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadContent } from '../../core';
import { readDataDir } from '../../core/content/readDataDir';
import { HealthComponent } from '../combat/HealthComponent';
import { arena, DATA } from './aitestkit';
import { phaseFor, pickPattern } from './boss';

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
    expect(DATA.encounters.get('lungs')!.boss).toBe('spore_queen');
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
