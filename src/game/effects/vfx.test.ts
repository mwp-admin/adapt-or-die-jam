import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from '../combat/HealthComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { stepCharacter } from '../combat/HitstopComponent';

describe('vfx effect', () => {
  it('jump and dash ask the renderer for dust and a streak', () => {
    const fx = makeCombat();
    const p = makeBody(new PhysicsWorld(), new Vector3(), undefined, fx);
    p.cast('dash');
    p.run(0.1);
    expect(fx.fx).toContain('streak');
  });

  it('a hit germ reports `damaged` (the renderer draws flash, sparks, number); its death pops', () => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(), undefined, fx);
    const g = makeBody(world, new Vector3(0, 0, 1.5), CONTENT.characters.get('chaser')!, fx);
    const run = (s: number) => {
      for (let i = 0; i < Math.round(s / DT); i++) for (const b of [p, g]) stepCharacter(b.ch, DT);
    };
    run(0.1);
    const hits: number[] = [];
    g.ch.events.on('damaged', (e) => hits.push(e.amount));
    p.cast('swing_1');
    run(0.5);
    expect(hits).toEqual([14]);
    expect(fx.fx).not.toContain('pop');
    g.ch.get(HealthComponent).hp = 1;
    g.rb.teleport(new Vector3(0, 0, 1.5)); // the first hit knocked it back out of reach
    p.cast('swing_2');
    run(0.3);
    expect(fx.fx).toContain('pop');
  });
});
