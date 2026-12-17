// Weakness model: a character's `resist` scales damage by the attacking tags. The shelled germ is data only.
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

describe('shelled germ', () => {
  const shelled = CONTENT.characters.get('shelled')!;

  it('swings barely scratch it, procs and shockwaves hit harder', () => {
    const { ch } = makeBody(new PhysicsWorld(), new Vector3(), shelled);
    const hp = ch.get(HealthComponent);
    expect(hp.damage(1, hit(['swing', 'primary', 'melee']))).toBeCloseTo(0.2);
    expect(hp.damage(1, hit(['projectile', 'spore', 'proc', 'spore_shot']))).toBeCloseTo(1.5);
    expect(hp.damage(1, hit(['shockwave', 'aoe']))).toBeCloseTo(1.5);
    expect(hp.damage(1, hit(['ring', 'proc']))).toBeCloseTo(1.5);
  });

  it('self damage ignores resist; the damaged event reports the multiplier', () => {
    const { ch } = makeBody(new PhysicsWorld(), new Vector3(), shelled);
    const hp = ch.get(HealthComponent);
    const muls: number[] = [];
    ch.events.on('damaged', (e) => muls.push(e.mul ?? 1));
    hp.damage(1, hit(['swing']));
    hp.damage(1, hit(['swing', 'self']));
    hp.damage(1, hit(['proc']));
    expect(muls).toEqual([0.2, 1, 1.5]);
  });

  it('a real swing_1 from the player does 14 x 0.2', () => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
    const g = makeBody(world, new Vector3(0, 0, 1.5), shelled, fx);
    for (let i = 0; i < 6; i++) for (const b of [p, g]) stepCharacter(b.ch, DT);
    p.cast('swing_1');
    for (let i = 0; i < 20; i++) for (const b of [p, g]) stepCharacter(b.ch, DT);
    const hp = g.ch.get(HealthComponent);
    expect(hp.maxHp - hp.hp).toBeCloseTo(2.8);
  });

  it('shows up from wave 2, one or two at a time', () => {
    const list = CONTENT.tuning.waves.list;
    expect(list[0]!.shelled).toBeUndefined();
    for (const w of list.slice(1)) expect(w.shelled).toBeGreaterThanOrEqual(1);
    for (const w of list) expect(w.shelled ?? 0).toBeLessThanOrEqual(2);
  });
});
