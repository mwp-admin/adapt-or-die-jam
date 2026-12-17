import { describe, expect, it } from 'vitest';
import type { EffectContext, EffectDef } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { makeBody } from '../testkit';

describe('damageSelf and placeholder effects', () => {
  it('damageSelf hurts the owner with no source and emits damaged', () => {
    const p = makeBody();
    const health = p.ch.get(HealthComponent);
    const before = health.hp;
    const damaged: unknown[] = [];
    p.ch.events.on('damaged', (e) => damaged.push(e));
    const def: EffectDef = { type: 'damageSelf', tags: ['drawback'], damage: 1 };
    p.registry.effects.get('damageSelf')!.spawn({ ch: p.ch, tags: ['damageSelf', 'drawback'], vars: {} } as unknown as EffectContext, def);
    expect(health.hp).toBe(before - 1);
    expect(damaged).toHaveLength(1);
    expect(damaged[0]).toMatchObject({ amount: 1, source: null, tags: expect.arrayContaining(['damageSelf', 'drawback', 'self']) });
  });

  it('registers hitbox (placeholder) and status so data referencing them does not throw', () => {
    const { registry } = makeBody();
    expect(registry.effects.has('hitbox')).toBe(true);
    expect(registry.effects.has('status')).toBe(true);
  });
});
