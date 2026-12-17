import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { box, PhysicsWorld } from './physics/World';
import { DT, makeBody } from './testkit';

describe('RigidbodyComponent', () => {
  it('falls, lands on the floor once, tags grounded and reports fallHeight', () => {
    const t = makeBody(undefined, new Vector3(0, 3, 0));
    t.run(0.05);
    expect(t.ch.tags.has('airborne')).toBe(true);
    expect(t.ch.tags.has('grounded')).toBe(false);
    t.run(1);
    expect(t.rb.position.y).toBe(0);
    expect(t.rb.grounded).toBe(true);
    expect(t.ch.tags.has('grounded')).toBe(true);
    expect(t.ch.tags.has('airborne')).toBe(false);
    expect(t.count('landed')).toBe(1);
    expect(t.fallHeights[0]).toBeCloseTo(3, 1);
  });

  it('lands on top of a box', () => {
    const world = new PhysicsWorld();
    world.add(box(0, 1, 0, 4, 2, 4));
    const t = makeBody(world, new Vector3(0, 5, 0));
    t.run(1.5);
    expect(t.rb.position.y).toBeCloseTo(2, 5);
    expect(t.rb.grounded).toBe(true);
  });

  it('is stopped by a wall and emits hitWall once while pushing into it', () => {
    const world = new PhysicsWorld();
    world.add(box(3, 1, 0, 1, 2, 10)); // wall face at x = 2.5
    const t = makeBody(world);
    t.input.setMove(t.v2(1, 0));
    t.run(1.5);
    expect(t.rb.position.x).toBeCloseTo(2.5 - t.rb.radius, 5);
    expect(t.count('hitWall')).toBe(1);
    expect(t.rb.wallNormal.x).toBeCloseTo(-1);
  });

  it('slides along a wall instead of sticking', () => {
    const world = new PhysicsWorld();
    world.add(box(3, 1, 0, 1, 2, 40));
    const t = makeBody(world, new Vector3(2, 0, 0));
    t.input.setMove(t.v2(1, 1).normalize());
    t.run(1);
    expect(t.rb.position.z).toBeGreaterThan(3);
  });

  it('falls faster than it rises (fallGravityMul)', () => {
    const t = makeBody(undefined, new Vector3(0, 0, 0));
    t.rb.velocity.y = 10;
    let rise = 0;
    let fall = 0;
    t.run(2, () => {
      if (t.rb.grounded && rise > 0) return;
      if (t.rb.velocity.y > 0 || rise === 0) rise++;
      else fall++;
    });
    expect(fall).toBeLessThan(rise);
  });

  it('keeps grounded for coyoteTime after walking off a ledge', () => {
    const world = new PhysicsWorld();
    world.groundY = -10;
    world.add(box(0, 1, 0, 4, 2, 4));
    const u = makeBody(world, new Vector3(1.4, 2, 0));
    u.run(0.1);
    u.input.setMove(u.v2(1, 0));
    let air = 0;
    const seen: boolean[] = [];
    u.run(0.5, () => {
      if (!u.rb.grounded) {
        air += DT;
        seen.push(u.ch.tags.has('grounded'));
      }
    });
    expect(air).toBeGreaterThan(0.2);
    expect(seen.slice(0, 3)).toEqual([true, true, true]); // within 0.08 s
    expect(seen.at(-1)).toBe(false);
    expect(u.ch.tags.has('airborne')).toBe(true);
  });
});
