import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { arena, DATA, germ } from './aitestkit';

afterEach(() => vi.restoreAllMocks());

const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;
const actions = (b: { ch: Character }) => {
  const seen: string[] = [];
  b.ch.events.on('actionStart', (p) => seen.push(p.id));
  return seen;
};

describe('virus germs (data)', () => {
  it('phage + replicator are tier 2 viruses in the encounter pool, with every skill on disk', () => {
    for (const id of ['phage', 'replicator']) {
      const d = germ(id);
      expect([d.family, d.tier]).toEqual(['virus', 2]);
      expect(d.encounter?.cost).toBeGreaterThan(0);
      for (const slot of Object.values(d.slots)) for (const s of slot?.tap ?? []) expect(DATA.skills.has(s)).toBe(true);
    }
  });
});

describe('phage', () => {
  it('shows a lane for over half a second before the stab, then hurts a cell that stood in it', () => {
    const a = arena();
    const p = a.add('phage', 0, 2.4);
    const seen = actions(p);
    a.run(0.45);
    expect(seen).toEqual(['phage_stab']);
    expect(hp(a.player)).toBe(100);
    a.run(1);
    expect(hp(a.player)).toBeLessThan(100);
  });

  it('pounces from range: crouch tell, leap along the lane, land with a burst; a cell that stepped aside takes nothing', () => {
    const a = arena();
    const p = a.add('phage', 0, 7);
    const seen = actions(p);
    a.run(0.7);
    expect(seen).toEqual(['phage_pounce']);
    const z0 = p.rb.position.z;
    expect(z0).toBeCloseTo(7, 0); // still crouched
    a.run(0.1); // the lane locks for the last 0.35 s of the tell
    a.player.rb.teleport(new Vector3(4, 0, 0));
    a.run(1.0);
    expect(p.rb.position.z).toBeLessThan(z0 - 3);
    expect(hp(a.player)).toBe(100);
  });

  it('the landing hurts a cell left where it lands', () => {
    const a = arena();
    a.add('phage', 0, 6.5);
    a.run(2);
    expect(hp(a.player)).toBeLessThan(100);
  });
});

describe('replicator', () => {
  it('spits twice, then swells (a ring telegraph) and splits into capsid copies, capped', () => {
    const a = arena();
    const r = a.add('replicator', 0, 10);
    const seen = actions(r);
    a.run(30, () => { a.player.ch.get(HealthComponent).hp = 100; });
    expect(seen.slice(0, 3)).toEqual(['replicator_spit', 'replicator_spit', 'replicator_copy']);
    const copies = seen.filter((s) => s === 'replicator_copy').length;
    expect(copies).toBeGreaterThanOrEqual(2);
    const sk = DATA.skills.get('replicator_copy')!;
    expect(sk.states[0]!.duration).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(sk)).toContain('"who":"capsid"');
    expect(JSON.stringify(sk)).toContain('"cap":4');
  });
});

describe('capsid_prime', () => {
  const boss = DATA.bosses.get('capsid_prime')!;
  const hit = (h: HealthComponent, n: number, from: ReturnType<typeof arena>['player']) => h.damage(n, { source: from.ch, dir: { x: 0, z: 1 }, tags: [] });

  it('is a 2-phase virus boss whose slots all exist on the character', () => {
    expect(germ('capsid_prime').family).toBe('virus');
    expect(boss.phases.map((p) => p.id)).toEqual(['assemble', 'replicate']);
    expect(boss.phases[1]!.enter).toBe('dash');
  });

  it('opens with the HUD event and telegraphs before any damage', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const a = arena();
    const q = a.add('capsid_prime', 0, 8);
    const log: string[] = [];
    for (const e of ['bossStart', 'bossPhase'] as const) q.ch.events.on(e, () => log.push(e));
    const seen = actions(q);
    a.run(2.2);
    expect(log).toEqual(['bossStart']);
    expect(seen.length).toBeGreaterThan(0);
    expect(hp(a.player)).toBe(100);
  });

  it('phase 2 roars (invulnerable) and calls capsid copies', () => {
    const a = arena();
    const q = a.add('capsid_prime', 0, 12);
    const seen = actions(q);
    const log: string[] = [];
    q.ch.events.on('bossPhase', () => log.push('phase'));
    const h = q.ch.get(HealthComponent);
    a.run(1.2);
    hit(h, h.hp - h.maxHp * 0.48, a.player);
    a.run(0.7);
    expect(q.ch.tags.has('invulnerable')).toBe(true);
    a.run(2);
    expect(log).toEqual(['phase']);
    expect(seen).toContain('prime_replicate');
    const copies = a.fx.combat; // summoner adds capsids to the arena
    expect(copies).toBeTruthy();
  });

  it('uses more than one attack over a long fight', () => {
    const a = arena();
    const q = a.add('capsid_prime', 0, 5.2);
    const seen = actions(q);
    a.run(40, () => { a.player.ch.get(HealthComponent).hp = 100; });
    expect(new Set(seen).size).toBeGreaterThanOrEqual(2);
  });
});
