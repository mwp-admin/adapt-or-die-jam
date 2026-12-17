// Weakness model: a character's `resist` scales damage by the attacking tags. No germ uses it (weaknesses were cut), so the test uses a made-up resist map.
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { stepCharacter } from './HitstopComponent';
import { HealthComponent, resistMul } from './HealthComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';

const hit = (tags: string[]) => ({ source: null, dir: { x: 0, z: 1 }, tags });

describe('resistMul', () => {
  it('1 when nothing matches; the strongest entry wins when several do', () => {
    expect(resistMul({}, ['swing'])).toBe(1);
    expect(resistMul({ swing: 0.2 }, ['dash'])).toBe(1);
    expect(resistMul({ swing: 0.2, proc: 1.5 }, ['swing', 'proc'])).toBe(1.5);
    expect(resistMul({ swing: 0.2, melee: 0.5 }, ['swing', 'melee'])).toBe(0.5);
  });
});

describe('resist on a body', () => {
  const resistant = { ...CONTENT.characters.get('chaser')!, resist: { swing: 0.2, proc: 1.5 } };

  it('scales damage by tag; self damage ignores it; the damaged event reports the multiplier', () => {
    const { ch } = makeBody(new PhysicsWorld(), new Vector3(), resistant);
    const hp = ch.get(HealthComponent);
    const muls: number[] = [];
    ch.events.on('damaged', (e) => muls.push(e.mul ?? 1));
    expect(hp.damage(1, hit(['swing', 'primary', 'melee']))).toBeCloseTo(0.2);
    hp.damage(1, hit(['swing', 'self']));
    hp.damage(1, hit(['proc']));
    expect(muls).toEqual([0.2, 1, 1.5]);
  });

  it('no germ in the pool has a resist map', () => {
    for (const c of CONTENT.characters.values()) expect(c.resist, c.id).toEqual({});
  });
});
