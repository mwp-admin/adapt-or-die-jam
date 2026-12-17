import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Character, SkillAction } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { HitstopComponent, stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';

/** Player at the origin facing +Z (facingAngle 0) with germs placed relative to it. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const all = [p, ...targets];
  /** Step everyone, as the game loop does. */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) for (const b of all) stepCharacter(b.ch, DT);
  };
  run(0.1);
  return { p, targets, fx, run };
}
const hp = (t: { ch: Character }) => t.ch.get(HealthComponent).hp;

describe('swing effect (swing_1: dmg 14, radius 2, arc 110, knockback 3)', () => {
  it('hits germs in the arc and misses those behind or out of range', () => {
    const { p, targets, run } = arena([
      [0, 1.5], // in front
      [0, -1.5], // behind
      [0, 4], // too far
      [1.9, 0], // 90° off: outside the 55° half-arc (plus body slack)
    ]);
    p.cast('swing_1');
    run(0.3);
    expect(targets.map((t) => hp(t))).toEqual([16, 30, 30, 30]);
  });

  it('knocks the victim away from the swinger and emits hitTarget on the owner', () => {
    const { p, targets, run } = arena([[0, 1.5]]);
    const hits: unknown[] = [];
    p.ch.events.on('hitTarget', (e) => hits.push(e.target));
    p.cast('swing_1');
    run(0.3);
    expect(hits).toEqual([targets[0]!.ch]);
    expect(targets[0]!.rb.position.z).toBeGreaterThan(1.5);
  });

  it('onHit hitstop freezes owner and victim only, for the data time', () => {
    const { p, targets, run } = arena([[0, 1.5], [0, -6]]);
    p.cast('swing_1');
    run(0.09); // windup is 0.08; the strike (and its hitstop) just fired
    const freeze = (b: typeof p) => b.ch.get(HitstopComponent).remaining;
    expect(freeze(targets[0]!)).toBeGreaterThan(0);
    expect(freeze(p)).toBeGreaterThan(0);
    expect(freeze(targets[1]!)).toBe(0);
  });

  it('a frozen character does not advance its action', () => {
    const { p, run } = arena([[0, 1.5]]);
    p.cast('swing_1');
    run(0.085); // strike just fired, hitstop 0.05 active
    const t0 = (p.ac.current as SkillAction).stateTime;
    run(0.03);
    expect((p.ac.current as SkillAction).stateTime).toBe(t0);
    run(0.1);
    expect((p.ac.current as SkillAction).stateTime).toBeGreaterThan(t0);
  });

  it('swing_3 (finisher) hits harder and shakes the screen', () => {
    const { p, targets, fx, run } = arena([[0, 1.5]]);
    p.cast('swing_3');
    run(0.5);
    expect(hp(targets[0]!)).toBe(0); // 30 damage: one-shots a 30 hp chaser
    expect(fx.shakes).toEqual([0.25]);
  });

  it('spin (360°) hits germs on every side with no hold-time bookkeeping in code', () => {
    const { p, targets, run } = arena([[0, 2], [0, -2], [2, 0], [-2, 0]]);
    p.cast('spin');
    run(0.6);
    expect(targets.map((t) => hp(t))).toEqual([12, 12, 12, 12]);
  });

  it('never hurts its own team', () => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const a = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
    const b = makeBody(world, new Vector3(0, 0, 1.2), undefined, fx);
    a.run(0.1);
    a.cast('swing_1');
    a.run(0.3);
    expect(b.ch.get(HealthComponent).hp).toBe(100);
  });

  it('the action restores everything it overrode', () => {
    const { p, run } = arena([[0, 1.5]]);
    p.cast('swing_1');
    run(1);
    expect(p.ch.overrides.size).toBe(0);
    expect(DT).toBeGreaterThan(0);
  });
});
