import { num, type Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { HitstopComponent } from '../combat/HitstopComponent';

/** `hitstop`: freezes the owner and (as an onHit child) the victim, never global time. */
export function registerHitstop(reg: Registry): void {
  reg.registerEffect('hitstop', {
    spawn(ctx, def) {
      const time = num((def.time as number | undefined) ?? 0.05, ctx.vars);
      ctx.ch.find(HitstopComponent)?.freeze(time);
      ctx.origin?.target?.find(HitstopComponent)?.freeze(time);
    },
  });
}

/** `shake`: screen shake; the camera decides how to show `amount`. */
export function registerShake(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shake', {
    spawn: (ctx, def) => combat.feel.shake(num((def.amount as number | undefined) ?? 0.2, ctx.vars)),
  });
}

/** `vfx`: a named look on the owner (flash, swell, pop, streak, dust, telegraph). The renderer knows how to draw it. */
export function registerVfx(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('vfx', {
    spawn: (ctx, def) =>
      combat.feel.fx(def.vfx as string, ctx.ch, {
        duration: def.duration === undefined ? undefined : num(def.duration as number, ctx.vars),
        color: def.color as string | undefined,
        radius: def.radius === undefined ? undefined : num(def.radius as number, ctx.vars),
        arc: def.arc === undefined ? undefined : num(def.arc as number, ctx.vars),
        width: def.width === undefined ? undefined : num(def.width as number, ctx.vars),
        length: def.length === undefined ? undefined : num(def.length as number, ctx.vars),
        inner: def.inner === undefined ? undefined : num(def.inner as number, ctx.vars),
        outer: def.outer === undefined ? undefined : num(def.outer as number, ctx.vars),
        shape: def.shape as string | undefined,
      }),
  });
}

/** `sfx`: plays a preset from tuning/sfx.json (`{"type":"sfx","sfx":"hit","pitch":1.2}`). As an `onHit` child it sounds only when the strike lands. */
export function registerSfx(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('sfx', {
    spawn: (ctx, def) =>
      combat.feel.sfx(def.sfx as string, {
        pitch: def.pitch === undefined ? undefined : num(def.pitch as number, ctx.vars),
        volume: def.volume === undefined ? undefined : num(def.volume as number, ctx.vars),
      }),
  });
}
