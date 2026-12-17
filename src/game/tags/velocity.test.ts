import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { SkillAction, TagContext } from '../../core';
import type { AIInput } from '../input/AIInput';
import { makeBody, type TestBody } from '../testkit';
import { type VelocityData, velocityDir, velocityTag } from './velocity';

function ctx(t: TestBody, data: VelocityData): TagContext<VelocityData> {
  return { ch: t.ch, data, scope: t.ch.scope(), action: null as unknown as SkillAction, state: { name: 'test', duration: 1 }, vars: {} };
}

describe('velocity tag', () => {
  it('sets only the listed axes, once, without hold', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    t.rb.velocity.set(3, -2, 0);
    const c = ctx(t, { up: 9 });
    velocityTag.start!(c);
    expect(t.rb.velocity.toArray()).toEqual([3, 9, 0]);
    t.rb.velocity.y = 1;
    velocityTag.update!(c, 1 / 60);
    expect(t.rb.velocity.y).toBe(1);
  });

  it('re-applies every tick with hold; {up:0, forward:0, hold} hangs', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    t.rb.velocity.set(4, -6, 4);
    const c = ctx(t, { up: 0, forward: 0, hold: true });
    velocityTag.start!(c);
    t.rb.velocity.set(1, -1, 1);
    velocityTag.update!(c, 1 / 60);
    expect(t.rb.velocity.toArray()).toEqual([0, 0, 0]);
  });

  it('follow re-picks the direction every tick (homing); without it the first one is kept', () => {
    const t = makeBody(undefined, new Vector3(0, 0, 0));
    const aim = (x: number, z: number) => (t.input as AIInput).setAim(new Vector2(x, z));
    const keep = ctx(t, { forward: 5, dir: 'aim', hold: true });
    const home = ctx(t, { forward: 5, dir: 'aim', hold: true, follow: true });
    aim(1, 0);
    velocityTag.start!(keep);
    velocityTag.start!(home);
    aim(0, 1);
    velocityTag.update!(keep, 1 / 60);
    expect(t.rb.velocity.toArray()).toEqual([5, 0, 0]);
    velocityTag.update!(home, 1 / 60);
    expect(t.rb.velocity.x).toBeCloseTo(0);
    expect(t.rb.velocity.z).toBeCloseTo(5);
  });

  it('exitSpeed caps horizontal speed at end, keeps y, and never speeds up', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    const cap = ctx(t, { forward: 24, hold: true, exitSpeed: 8 });
    t.rb.velocity.set(24, -3, 0);
    velocityTag.end!(cap);
    expect(t.rb.velocity.toArray()).toEqual([8, -3, 0]);
    t.rb.velocity.set(2, 0, 0);
    velocityTag.end!(ctx(t, { exitSpeed: 'moveSpeed' }));
    expect(t.rb.velocity.x).toBe(2);
  });

  it('down is negative y', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    velocityTag.start!(ctx(t, { down: 30 }));
    expect(t.rb.velocity.y).toBe(-30);
  });

  it('rejects unknown fields in data', () => {
    expect(velocityTag.schema!.safeParse({ up: 1, speed: 3 }).success).toBe(false);
  });

  it('dir aim uses the aim axis; dir move falls back to facing', () => {
    const t = makeBody();
    t.input.setAim(t.v2(1, 0));
    t.run(0.2); // turn to face +X, then aim elsewhere
    t.input.setAim(t.v2(0, -1));
    t.run(1 / 60);
    const aim = ctx(t, { forward: 10, dir: 'aim' });
    velocityTag.start!(aim);
    expect(velocityDir(aim)!.y).toBeCloseTo(-1);
    const move = ctx(t, { forward: 10, dir: 'move' });
    t.ch.overrides.push(t.mover, { face: 'lock' });
    t.mover.facingAngle = Math.PI / 2;
    velocityTag.start!(move);
    expect(velocityDir(move)!.x).toBeCloseTo(1);
    expect(t.rb.velocity.x).toBeCloseTo(10);
  });
});
