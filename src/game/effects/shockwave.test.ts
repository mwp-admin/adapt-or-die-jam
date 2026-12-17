import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from '../combat/HealthComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { stepCharacter } from '../combat/HitstopComponent';

/** Player hovering at height 4 above the origin, germs on the floor around the landing spot. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 4, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
  };
  return { p, targets, fx, run };
}
const hp = (t: { ch: ReturnType<typeof makeBody>['ch'] }) => t.ch.get(HealthComponent).hp;

describe('air_slam: hang, fall, shockwave on landing (radius 3, damage 15, knockback 10)', () => {
  it('hits germs on every side inside the radius and spares those outside', () => {
    const { p, targets, run } = arena([[0, 2], [0, -2], [2, 0], [0, 6]]);
    p.cast('air_slam');
    run(2);
    expect(p.rb.grounded).toBe(true);
    expect(targets.map((t) => hp(t))).toEqual([15, 15, 15, 30]);
  });

  it('does not strike while still falling', () => {
    const { p, targets, run } = arena([[0, 2]]);
    p.cast('air_slam');
    run(0.3); // hang 0.2 + a little fall, still above the floor
    expect(p.rb.grounded).toBe(false);
    expect(hp(targets[0]!)).toBe(30);
  });

  it('knocks germs radially away, shakes the screen and flashes the ring', () => {
    const { p, targets, fx, run } = arena([[-2, 0]]);
    p.cast('air_slam');
    run(2);
    expect(targets[0]!.rb.position.x).toBeLessThan(-2);
    expect(fx.shakes).toEqual([0.45]);
    expect(fx.vfx).toContain('shockwave');
  });

  it('restores everything it overrode', () => {
    const { p, run } = arena([]);
    p.cast('air_slam');
    run(3);
    expect(p.ch.overrides.size).toBe(0);
  });
});
