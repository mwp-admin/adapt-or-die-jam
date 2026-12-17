import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { SkillAction, TagContext } from '../../core';
import { CONTENT, makeBody, makeCombat } from '../testkit';
import { makeLungeTag, type LungeData } from './lunge';

const DATA: LungeData = { speed: 18, seekRange: 8, seekAngle: 50, stopDistance: 1 };

function setup(enemyAt: Vector3, aim: [number, number] = [0, 1]) {
  const fx = makeCombat();
  const t = makeBody(undefined, new Vector3(), undefined, fx);
  const e = makeBody(undefined, enemyAt, CONTENT.characters.get('chaser')!, fx);
  t.input.setAim(t.v2(aim[0], aim[1]));
  const tag = makeLungeTag(fx.combat);
  const ctx = { ch: t.ch, data: DATA, scope: t.ch.scope(), action: null as unknown as SkillAction, state: { name: 'x', duration: 1 }, vars: {} } as TagContext<LungeData>;
  return { t, e, tag, ctx };
}

describe('lunge tag', () => {
  it('pushes toward the nearest germ inside the cone and faces it', () => {
    const { t, tag, ctx } = setup(new Vector3(2, 0, 5)); // ~22 deg off the aim
    tag.start!(ctx);
    expect(t.rb.velocity.z).toBeGreaterThan(10);
    expect(t.rb.velocity.x).toBeGreaterThan(0);
    expect(Math.hypot(t.rb.velocity.x, t.rb.velocity.z)).toBeCloseTo(18);
    expect(t.mover.facing.x).toBeGreaterThan(0);
  });

  it('does nothing for a germ out of range or outside the cone', () => {
    for (const at of [new Vector3(0, 0, 12), new Vector3(0, 0, -4), new Vector3(5, 0, 0)]) {
      const { t, tag, ctx } = setup(at);
      tag.start!(ctx);
      expect(t.rb.velocity.lengthSq()).toBe(0);
    }
  });

  it('stops pushing once within stopDistance', () => {
    const { t, tag, ctx } = setup(new Vector3(0, 0, 3));
    tag.start!(ctx);
    t.rb.position.set(0, 0, 2.5);
    tag.update!(ctx, 1 / 60);
    expect(t.rb.velocity.lengthSq()).toBe(0);
  });
});
