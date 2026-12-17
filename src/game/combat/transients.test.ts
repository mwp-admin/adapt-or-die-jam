import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import { stepCharacter } from './HitstopComponent';
import { HealthComponent } from './HealthComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat, type TestBody } from '../testkit';

/** A player at the origin facing +Z, germs placed around it. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  /** Spawn an effect straight from its def, as a proc or a skill state would. */
  const fire = (who: TestBody, def: EffectDef, origin?: { pos?: { x: number; y: number; z: number }; dir?: { x: number; y: number; z: number } }) => {
    const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => who.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: who.ch, action: null, vars: {}, baseTags: ['test'], depth: 0, origin };
    spawn(def, makeEffectContext(init, def, (d, c) => spawn(d, c)));
  };
  return { p, targets, fx, run, fire };
}
const hp = (t: TestBody) => t.ch.get(HealthComponent).hp;

describe('projectile', () => {
  it('flies along the facing, hits the first germ once for its damage, then ends', () => {
    const { p, targets, fx, run, fire } = arena([[0, 5], [0, 9]]);
    fire(p, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 16 });
    expect(fx.combat.transients.projectiles).toHaveLength(1);
    run(2);
    expect(hp(targets[0]!)).toBe(22);
    expect(hp(targets[1]!)).toBe(30); // stopped at the first
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('misses germs off its line and dies at the end of its range', () => {
    const { p, targets, fx, run, fire } = arena([[4, 3]]);
    fire(p, { type: 'projectile', damage: 8, speed: 10, range: 6 });
    run(1);
    expect(hp(targets[0]!)).toBe(30);
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('count + spread fan the shots out around the aim', () => {
    const { p, fx, fire } = arena([]);
    fire(p, { type: 'projectile', count: 3, spread: 20 });
    const dirs = fx.combat.transients.projectiles.map((q) => Math.round((Math.atan2(q.dir.x, q.dir.z) * 180) / Math.PI));
    expect(dirs).toEqual([-20, 0, 20]);
  });

  it('path sine swings it sideways by `wobble` and back, ending on the straight line', () => {
    const { p, fx, run, fire } = arena([]);
    fire(p, { type: 'projectile', speed: 8, range: 40, path: 'sine', wobble: 1, wobbleHz: 1 });
    const q = fx.combat.transients.projectiles[0]!;
    let max = 0;
    for (let i = 0; i < 60; i++) {
      run(DT);
      max = Math.max(max, Math.abs(q.x));
    }
    expect(max).toBeGreaterThan(0.95);
    expect(max).toBeLessThan(1.05);
    run(0.5); // one second in total: a whole cycle
    expect(Math.abs(q.x)).toBeLessThan(0.05);
  });

  it('a straight shot has no sideways drift', () => {
    const { p, fx, run, fire } = arena([]);
    fire(p, { type: 'projectile', speed: 8, range: 40 });
    run(1);
    expect(fx.combat.transients.projectiles[0]!.x).toBeCloseTo(0, 6);
  });

  it('homing bends the shot toward a germ, at most `homing` deg/s, and a straight one misses it', () => {
    const miss = arena([[6, 6]]);
    miss.fire(miss.p, { type: 'projectile', damage: 5, speed: 6, range: 20, size: 0.5 });
    miss.run(4);
    expect(hp(miss.targets[0]!)).toBe(30);
    const { p, targets, fx, run, fire } = arena([[6, 6]]);
    fire(p, { type: 'projectile', damage: 5, speed: 6, range: 20, size: 0.5, homing: 90 });
    run(0.5);
    const turned = Math.atan2(fx.combat.transients.projectiles[0]!.dir.x, fx.combat.transients.projectiles[0]!.dir.z);
    expect(turned).toBeGreaterThan(0.5);
    expect(turned).toBeLessThanOrEqual(Math.PI / 4 + 1e-6); // 90 deg/s x 0.5 s
    run(4);
    expect(hp(targets[0]!)).toBe(25);
  });

  it('the shot carries its own trail look', () => {
    const { p, fx, fire } = arena([]);
    fire(p, { type: 'projectile', trailLife: 2, trailWidth: 1.5 });
    expect(fx.combat.transients.projectiles[0]).toMatchObject({ trailLife: 2, trailWidth: 1.5 });
  });

  it('chain jumps to the nearest germ it has not hit, and never hits the same one twice', () => {
    const { p, targets, run, fire } = arena([[0, 4], [3, 4], [-3, 6]]);
    fire(p, { type: 'projectile', damage: 5, speed: 20, range: 20, chain: 2 });
    run(2);
    expect(targets.map(hp)).toEqual([25, 25, 25]);
  });

  it('emits hit and kill, and runs onHit children on the target (infection spreads)', () => {
    const { p, targets, run, fire } = arena([[0, 3]]);
    const seen: string[] = [];
    p.ch.events.on('hit', () => seen.push('hit'));
    p.ch.events.on('kill', () => seen.push('kill'));
    fire(p, { type: 'projectile', damage: 99, speed: 20, onHit: [{ type: 'status', status: 'infected', duration: 5 }] });
    run(0.5);
    expect(seen).toEqual(['hit', 'kill']);
    expect(hp(targets[0]!)).toBe(0);
  });

  it('fired by a germ, it hurts the player and not other germs', () => {
    const { p, targets, run, fire } = arena([[0, 6], [0, 3]]);
    // Spitter at z=6 shooting back along -Z: the germ in between is on its own team.
    targets[0]!.rb.position.set(0, 0, 6);
    fire(targets[0]!, { type: 'projectile', damage: 8, speed: 20, range: 20 }, { pos: { x: 0, y: 0, z: 6 }, dir: { x: 0, y: 0, z: -1 } });
    run(1);
    expect(hp(targets[1]!)).toBe(30);
    expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp - 8);
  });
});

describe('hitbox', () => {
  it('hits germs in front for its duration, once each, with knockback', () => {
    const { p, targets, fx, run, fire } = arena([[0, 1.2], [0, -3]]);
    fire(p, { type: 'hitbox', radius: 0.8, duration: 0.2, damage: 10, knockback: 6 });
    run(0.5);
    expect(hp(targets[0]!)).toBe(20);
    expect(targets[0]!.rb.position.z).toBeGreaterThan(1.2);
    expect(hp(targets[1]!)).toBe(30);
    expect(fx.combat.transients.hitboxes).toHaveLength(0);
  });

  it('bite_lunge from a germ lands damage on the player', () => {
    const { p, targets, run } = arena([[0, 0.9]]);
    const g = targets[0]!;
    g.input.setAim(g.v2(0, -1)); // the brain aims at the player standing at the origin
    g.cast('bite_lunge');
    run(1.2);
    expect(hp(p)).toBeLessThan(p.ch.get(HealthComponent).maxHp);
  });
});

describe('ring', () => {
  it('expands to its radius, hitting each germ once when the front reaches it', () => {
    const { p, targets, fx, run, fire } = arena([[3, 0], [0, -5], [9, 0]]);
    fire(p, { type: 'ring', radius: 7, speed: 12, damage: 8 });
    run(0.1); // front at 1.2: nobody yet
    expect(targets.map(hp)).toEqual([30, 30, 30]);
    run(1);
    expect(targets.map(hp)).toEqual([22, 22, 30]);
    expect(fx.combat.transients.rings).toHaveLength(0);
  });

  it('count sends staggered rings, but a germ is hit once per ring', () => {
    const { p, targets, run, fire } = arena([[3, 0]]);
    fire(p, { type: 'ring', count: 2, radius: 7, speed: 12, damage: 8 });
    run(2);
    expect(hp(targets[0]!)).toBe(14);
  });
});
