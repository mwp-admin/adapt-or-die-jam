import { describe, expect, it } from 'vitest';
import type { Character } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import type { AIInput } from '../input/AIInput';
import { StatusComponent } from '../effects/status';
import { arena, DATA, germ } from './aitestkit';

const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;
const hit = (b: { ch: Character }, n = 1) => b.ch.get(HealthComponent).damage(n, { source: null, dir: { x: 0, z: 1 }, tags: ['swing'] });
const stateOf = (b: { ac: { current: unknown } }) => ((b.ac.current as { state?: { name: string } } | null)?.state?.name ?? null);

describe('germ data (Fungi + Parasites)', () => {
  it('each loads on a germ brain and has a primary skill', () => {
    for (const id of ['burrower', 'hypha', 'leech', 'sporeling']) {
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

describe('sporeling', () => {
  it('crouches (a warning), hops, and the landing hurts a cell that stood still', () => {
    const a = arena();
    const s = a.add('sporeling', 0, 3.5);
    const seen: string[] = [];
    a.run(0.4, () => { const n = stateOf(s); if (n && seen[seen.length - 1] !== n) seen.push(n); });
    expect(hp(a.player)).toBe(100);
    a.run(2, () => { const n = stateOf(s); if (n && seen[seen.length - 1] !== n) seen.push(n); });
    expect(seen).toContain('leap');
    expect(seen).toContain('land');
    expect(hp(a.player)).toBeLessThan(100);
  });

  it('dies in one hit of a sword-sized blow (6 HP)', () => {
    const a = arena();
    const s = a.add('sporeling', 0, 8);
    expect(hit(s, 6)).toBe(6);
    expect(s.ch.get(HealthComponent).alive).toBe(false);
  });
});

describe('leech', () => {
  const latchedTo = (a: ReturnType<typeof arena>) => a.player.ch.find(StatusComponent)?.has('latched') ?? false;

  it('lunges, latches on and drains HP while slowing the cell', () => {
    const a = arena();
    const l = a.add('leech', 0, 2);
    a.run(1.6);
    expect(latchedTo(a)).toBe(true);
    const before = hp(a.player);
    a.run(2);
    expect(hp(a.player)).toBeLessThan(before);
    // it rides the cell
    const d = Math.hypot(l.rb.position.x - a.player.rb.position.x, l.rb.position.z - a.player.rb.position.z);
    expect(d).toBeLessThan(1);
  });

  it('a dash shakes it off: the slow ends at once and the leech is thrown clear', () => {
    const a = arena();
    a.add('leech', 0, 2);
    a.run(1.6);
    expect(latchedTo(a)).toBe(true);
    (a.player.input as AIInput).tap('dash');
    a.run(0.1);
    expect(latchedTo(a)).toBe(false);
  });

  it('hurting it pries it off', () => {
    const a = arena();
    const l = a.add('leech', 0, 2);
    a.run(1.6);
    expect(latchedTo(a)).toBe(true);
    hit(l, 1);
    a.run(0.1);
    expect(latchedTo(a)).toBe(false);
  });
});

describe('puffball spore puddle', () => {
  it('puffball_lob lands a puddle that hatches a sporeling that exists', () => {
    const skill = DATA.skills.get('puffball_lob')!;
    const zone = skill.states
      .flatMap((st) => st.effects ?? [])
      .flatMap((e) => e.onGround ?? [])
      .find((e) => e.type === 'zone');
    expect(zone?.hatch).toBe('sporeling');
    expect(DATA.characters.has(zone!.hatch as string)).toBe(true);
    expect(zone!.hatchAfter as number).toBeLessThan(zone!.duration as number);
  });
});
