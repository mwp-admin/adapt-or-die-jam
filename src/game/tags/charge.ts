import { z } from 'zod';
import type { Registry, TagBehaviour } from '../../core';

/** `charge` tag data: `fill` per second up to 1; releasing below `min` cancels the action. */
export const ChargeData = z.strictObject({
  fill: z.number().positive(),
  min: z.number().min(0).max(1).default(0),
});
export type ChargeData = z.infer<typeof ChargeData>;

/**
 * Writes `vars.charge` (0..1) while the state runs, so later states and effect
 * expressions read it. Emits `chargeFull` once. It only writes the action's own
 * vars, so End has nothing to restore.
 */
export const chargeTag: TagBehaviour<ChargeData> = {
  schema: ChargeData,
  start(ctx) {
    ctx.vars.charge = 0;
  },
  update(ctx, dt) {
    const before = ctx.vars.charge ?? 0;
    const now = Math.min(1, before + ctx.data.fill * dt);
    ctx.vars.charge = now;
    if (before < 1 && now >= 1) ctx.ch.events.emit('chargeFull', { skill: ctx.action.id, tags: ctx.action.tags });
  },
  end(ctx) {
    // released too early: the whole skill is dropped instead of slamming at 0
    if (ctx.action.released && (ctx.vars.charge ?? 0) < ctx.data.min) ctx.action.cancel();
  },
};

export function registerCharge(reg: Registry): void {
  reg.registerTag('charge', chargeTag);
}
