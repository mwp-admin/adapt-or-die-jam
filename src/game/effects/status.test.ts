import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Character, type EffectDef, makeEffectContext, type SpawnEffect } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { STATUS_TICK, StatusComponent } from './status';

function setup() {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const player = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const germ = makeBody(world, new Vector3(0, 0, 3), CONTENT.characters.get('chaser')!, fx);
  const spawn: SpawnEffect = (def, ctx) => player.registry.effects.get(def.type)!.spawn(ctx, def);
  /** Spawn an effect owned by the player, like a proc does. */
  const fire = (def: EffectDef, target?: Character) => {
    const init = { ch: player.ch, action: null, vars: { rank: 2 }, baseTags: ['proc', 'test'], depth: 1, origin: { target } };
    spawn(def, makeEffectContext(init, def, spawn));
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) for (const b of [player, germ]) stepCharacter(b.ch, DT);
  };
  const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;
  return { player, germ, fire, run, hp };
}

describe('status', () => {
  it('tags the target, deals dps in ticks, then expires and removes the tag', () => {
    const { germ, player, fire, run, hp } = setup();
    fire({ type: 'status', status: 'infected', duration: 2, dps: [3, 6] }, germ.ch);
    expect(germ.ch.tags.has('infected')).toBe(true);
    expect(player.ch.tags.has('infected')).toBe(false);
    const start = hp(germ);
    run(1.01);
    expect(start - hp(germ)).toBeCloseTo(6, 5); // rank 2: 6 dps for 1s
    run(2);
    expect(germ.ch.tags.has('infected')).toBe(false);
    expect(start - hp(germ)).toBeLessThanOrEqual(12.001); // 2s of 6 dps, no more after expiry
  });

  it('a silent status tags its ticks `silent` (no floating number), a plain one does not', () => {
    const { germ, player, run } = setup();
    const seen: (readonly string[])[] = [];
    germ.ch.events.on('damaged', (e) => seen.push(e.tags));
    const comp = germ.ch.add(new StatusComponent());
    comp.apply('acid', 1, 6, player.ch, 1, true);
    comp.apply('infected', 1, 6, player.ch);
    run(STATUS_TICK + 0.05);
    expect(seen.find((t) => t.includes('acid'))).toContain('silent');
    expect(seen.find((t) => t.includes('infected'))).not.toContain('silent');
  });

  it('refreshes instead of stacking, keeping the stronger dps', () => {
    const { germ, fire, run, hp } = setup();
    fire({ type: 'status', status: 'infected', duration: 1, dps: 3 }, germ.ch);
    fire({ type: 'status', status: 'infected', duration: 1, dps: 6 }, germ.ch);
    const start = hp(germ);
    run(2);
    expect(start - hp(germ)).toBeCloseTo(6, 5); // one copy, 6 dps for 1s
    expect(germ.ch.get(StatusComponent).has('infected')).toBe(false);
  });

  it('does not stagger the victim', () => {
    const { germ, fire, run } = setup();
    fire({ type: 'status', status: 'infected', duration: 1, dps: 3 }, germ.ch);
    run(STATUS_TICK + 0.1);
    expect(germ.ch.tags.has('staggered')).toBe(false);
    expect(germ.ac.current?.id ?? '').not.toMatch(/stagger|hurt/);
  });

  it('puts the status on the owner when there is no target, and not on the dead', () => {
    const { player, germ, fire } = setup();
    fire({ type: 'status', status: 'burning', duration: 1 });
    expect(player.ch.tags.has('burning')).toBe(true);
    germ.ch.get(HealthComponent).damage(999, { source: null, dir: { x: 0, z: 0 }, tags: [] });
    fire({ type: 'status', status: 'infected', duration: 1 }, germ.ch);
    expect(germ.ch.tags.has('infected')).toBe(false);
  });

  it('a status kill reports the killer and removes the tag', () => {
    const { germ, fire, run, hp } = setup();
    const kills: unknown[] = [];
    germ.ch.events.on('death', (e) => kills.push(e));
    fire({ type: 'status', status: 'infected', duration: 60, dps: 1000 }, germ.ch);
    run(STATUS_TICK + 0.1);
    expect(hp(germ)).toBe(0);
    expect(kills).toHaveLength(1);
    expect(germ.ch.tags.has('infected')).toBe(false);
  });
});

describe('damageSelf', () => {
  it('hurts the owner without staggering, even at 0 damage tags', () => {
    const { player, fire, hp } = setup();
    const before = hp(player);
    fire({ type: 'damageSelf', tags: ['drawback'], damage: 1 });
    expect(hp(player)).toBe(before - 1);
    expect(player.ac.current?.id ?? '').not.toMatch(/stagger|hurt/);
  });
});
