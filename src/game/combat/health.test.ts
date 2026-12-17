// Health: which tags absorb which damage. `god` (debug) blocks everything; `invulnerable` (i-frames) lets `self` through.
import { describe, expect, it } from 'vitest';
import { makeBody } from '../testkit';
import { HealthComponent } from './HealthComponent';

const HIT = { source: null, dir: { x: 0, z: 1 }, tags: ['melee'] };
const SELF = { source: null, dir: { x: 0, z: 1 }, tags: ['self'] };

function player() {
  const p = makeBody();
  return { hp: p.ch.get(HealthComponent), tags: p.ch.tags };
}

describe('HealthComponent tag gates', () => {
  it('no tag: hits and self damage both land', () => {
    const { hp } = player();
    expect(hp.damage(2, HIT)).toBe(2);
    expect(hp.damage(2, SELF)).toBe(2);
  });

  it('invulnerable blocks hits but self damage (curses) still lands', () => {
    const { hp, tags } = player();
    tags.add('invulnerable');
    expect(hp.damage(2, HIT)).toBe(0);
    expect(hp.damage(2, SELF)).toBe(2);
  });

  it('god blocks everything, curse self damage included', () => {
    const { hp, tags } = player();
    tags.add('god');
    const before = hp.hp;
    expect(hp.damage(2, HIT)).toBe(0);
    expect(hp.damage(2, SELF)).toBe(0);
    expect(hp.hp).toBe(before);
  });
});
