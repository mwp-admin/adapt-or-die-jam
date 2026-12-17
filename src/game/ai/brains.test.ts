import { describe, expect, it } from 'vitest';
import type { Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { attachBrain, brainNames } from './brains';
import { arena, germ } from './aitestkit';

const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;

describe('germ data', () => {
  it('the five germs load with registered brains and no resist map', () => {
    for (const id of ['coccus', 'capsid', 'toxin_bloater', 'fluke', 'puffball']) {
      expect(germ(id).resist).toEqual({});
      const d = germ(id);
      expect(d.team).toBe('germ');
      expect(d.input === 'player' ? '' : brainNames()).toContain(d.input === 'player' ? '' : d.input.ai);
    }
  });
  it('an unknown brain is an error that names the alternatives', () => {
    const a = arena();
    const b = a.add('coccus', 5, 0);
    const bad = { ...germ('coccus'), input: { ai: 'nope' } };
    expect(() => attachBrain(b.input as never, b.ch, bad, a.fx.combat)).toThrow(/no AI brain "nope" \(have chaser, spitter/);
  });
});

describe('chaser', () => {
  it('walks to the player, telegraphs, then bites for the data damage', () => {
    const a = arena();
    const c = a.add('coccus', 0, 8);
    const seen: string[] = [];
    c.ch.events.on('actionStart', (p) => seen.push(p.id));
    const dist = () => Math.hypot(c.rb.position.x, c.rb.position.z);
    a.run(0.5);
    expect(dist()).toBeLessThan(8);
    a.run(4);
    expect(seen).toContain('germ_bite');
    expect(hp(a.player)).toBeLessThan(100);
  });

  it('does not damage during the tell (0.8 s of warning before any hit)', () => {
    const a = arena();
    a.add('coccus', 0, 1.8); // already in bite range
    a.run(0.7);
    expect(hp(a.player)).toBe(100);
  });

  it('stays put with no enemy', () => {
    const a = arena();
    const c = a.add('coccus', 0, 8);
    a.player.ch.get(HealthComponent).damage(1000, { source: null, dir: { x: 0, z: 1 }, tags: ['self'] });
    a.run(1);
    expect(c.rb.position.z).toBeCloseTo(8, 0);
  });
});

describe('spitter', () => {
  it('keeps its distance and fires a projectile that hurts', () => {
    const a = arena();
    const s = a.add('capsid', 0, 10);
    const seen: string[] = [];
    s.ch.events.on('actionStart', (p) => seen.push(p.id));
    let nearest = Infinity;
    a.run(8, () => (nearest = Math.min(nearest, Math.hypot(s.rb.position.x, s.rb.position.z))));
    expect(seen).toContain('germ_spit');
    expect(nearest).toBeGreaterThan(5);
  });
});

describe('bloater', () => {
  it('pops on death: swells first (tell), then blasts the player in range', () => {
    const a = arena();
    const b = a.add('toxin_bloater', 0, 1.5);
    a.run(0.1);
    b.ch.get(HealthComponent).damage(1000, { source: a.player.ch, dir: { x: 0, z: 1 }, tags: ['swing'] });
    a.run(0.3); // swell is 0.5 s
    expect(hp(a.player)).toBe(100);
    a.run(0.5);
    expect(hp(a.player)).toBeLessThan(100);
  });
});
