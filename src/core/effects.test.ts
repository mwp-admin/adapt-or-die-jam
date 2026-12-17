import { describe, expect, it } from 'vitest';
import { makeEffectContext } from './effects';
import type { EffectDef } from './content/schema';
import type { EffectInit, EffectOrigin } from './effects';

const def = (type: string): EffectDef => ({ type }) as EffectDef;

describe('EffectContext.spawn', () => {
  it('spawns arrays and overrides origin for children only', () => {
    const seen: { type: string; origin?: EffectOrigin }[] = [];
    const init = { ch: {}, action: null, vars: {}, baseTags: [], depth: 0, origin: { pos: { x: 1, y: 0, z: 0 } } } as unknown as EffectInit;
    const target = {} as never;
    const spawn = (d: EffectDef, ctx: { origin?: EffectOrigin }) => seen.push({ type: d.type, origin: ctx.origin });
    const ctx = makeEffectContext(init, def('swing'), spawn);
    ctx.spawn([def('a'), def('b')], { target });
    expect(seen.map((s) => s.type)).toEqual(['a', 'b']);
    expect(seen[0]?.origin).toEqual({ pos: { x: 1, y: 0, z: 0 }, target });
    expect(ctx.origin?.target).toBeUndefined();
  });
});
