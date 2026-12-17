import { describe, expect, it } from 'vitest';
import type { Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { arena, germ } from './aitestkit';

const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;
const hit = (b: { ch: Character }, n = 1) => b.ch.get(HealthComponent).damage(n, { source: null, dir: { x: 0, z: 1 }, tags: ['swing'] });
const stateOf = (b: { ac: { current: unknown } }) => ((b.ac.current as { state?: { name: string } } | null)?.state?.name ?? null);

describe('germ data (Fungi + Parasites)', () => {
  it('each loads on a germ brain and has a primary skill', () => {
    for (const id of ['burrower', 'hypha']) {
      const d = germ(id);
      expect(d.team).toBe('germ');
      expect(d.slots.primary?.tap?.length).toBeGreaterThan(0);
    }
  });
});

describe('burrower', () => {
  it('dives, tracks underground (cannot be hurt, shows as a bump), shakes, then erupts for damage', () => {
    const a = arena();
    const b = a.add('burrower', 0, 8.5); // inside the 9 m trigger
    const seen: string[] = [];
    let underground = 0;
    let hurtWhileTracking = 0;
    a.run(6, () => {
      const s = stateOf(b);
      if (s && seen[seen.length - 1] !== s) seen.push(s);
      if (b.ch.tags.has('underground')) underground++;
      if (s === 'track' && underground === 1) hurtWhileTracking = hit(b);
    });
    expect(seen.slice(0, 5)).toEqual(['dive', 'track', 'shake', 'erupt', 'recover']);
    expect(underground).toBeGreaterThan(60);
    expect(hurtWhileTracking).toBe(0);
    expect(hp(a.player)).toBeLessThan(100);
  });

  it('is exposed while it shakes: a hit then staggers it out of the eruption', () => {
    const a = arena();
    const b = a.add('burrower', 0, 8.5);
    let dealt = 0;
    a.run(5, () => {
      if (stateOf(b) === 'shake' && dealt === 0) dealt = hit(b);
    });
    expect(dealt).toBeGreaterThan(0);
    expect(hp(a.player)).toBe(100);
  });

  it('the erupt hits only where it stopped: a cell that ran off takes nothing', () => {
    const a = arena();
    const b = a.add('burrower', 0, 8.5);
    a.run(0.2);
    // run away while it tracks: speed 8 beats its 6.2
    a.player.rb.teleport({ x: 0, y: 0, z: -20 } as never);
    a.run(6);
    expect(Math.hypot(b.rb.position.x - a.player.rb.position.x, b.rb.position.z - a.player.rb.position.z)).toBeGreaterThan(3);
    expect(hp(a.player)).toBe(100);
  });
});

describe('hypha', () => {
  it('stays rooted, telegraphs a full second, then sends a spike line that hurts', () => {
    const a = arena();
    const h = a.add('hypha', 0, 10);
    a.run(0.8);
    expect(h.rb.position.z).toBeCloseTo(10, 1);
    expect(hp(a.player)).toBe(100);
    a.run(2.2);
    expect(hp(a.player)).toBeLessThan(100);
    expect(h.rb.position.z).toBeCloseTo(10, 1);
  });

  it('the spike line misses a cell that stepped out of it', () => {
    const a = arena();
    a.add('hypha', 0, 10);
    a.run(0.9);
    a.player.rb.teleport({ x: 4, y: 0, z: 0 } as never);
    a.run(1.5);
    expect(hp(a.player)).toBe(100);
  });
});
