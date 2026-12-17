import type { EffectContext, EffectDef, Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { originOf, stat } from './projectile';

/** How far ahead of the owner a lob lands when it has nothing to aim at (x `range`). */
const BLIND_REACH = 0.75;
/** A lob never lands closer than this: on top of the thrower is no throw. */
const MIN_THROW = 1.5;
/** Enemies further than this from the aim line (cos of the angle) are not what the thrower means. */
const AIM_CONE = 0.5;
/** Height the shot leaves the owner's hand. */
const HAND = 1;

/** The enemy nearest the aim line within `range`: where a thrower means to land. Null when nobody is in the cone. */
function aimedEnemy(combat: CombatWorld, ctx: EffectContext, pos: { x: number; z: number }, dir: { x: number; z: number }, range: number) {
  let best: { x: number; z: number } | null = null;
  let bestScore = Infinity;
  for (const e of combat.enemiesOf(ctx.ch)) {
    const p = combat.position(e);
    const dx = p.x - pos.x;
    const dz = p.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) continue;
    const cos = d < 1e-6 ? 1 : (dx * dir.x + dz * dir.z) / d;
    if (cos < AIM_CONE) continue;
    const score = (1 - cos) * 10 + d * 0.1;
    if (score < bestScore) [best, bestScore] = [{ x: p.x, z: p.z }, score];
  }
  return best;
}

/**
 * `lob`: a shot thrown along an arc to a point on the floor, `time` s in the air, rising `arc` m above the straight line
 * (so gravity is 8 x arc / time²). It lands on the enemy nearest the aim line within `range`, else `range` x 0.75 ahead,
 * and spawns its `onGround` effects there (`impactSfx` plays on landing, `vfx` is the particle recipe trailing the shot). Hits nothing on the way: what it does is up to `onGround` (a blast, a `zone`).
 * A proc that gives a point (`origin.pos` on a `kill` / `hit`) throws from there.
 */
export function registerLob(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('lob', {
    spawn: (ctx, def) => {
      const { pos, dir } = originOf(ctx);
      const range = stat(def, ctx, 'range', 12);
      const aimed = aimedEnemy(combat, ctx, pos, dir, range);
      const goal = aimed ?? { x: pos.x + dir.x * range * BLIND_REACH, z: pos.z + dir.z * range * BLIND_REACH };
      let dx = goal.x - pos.x;
      let dz = goal.z - pos.z;
      const away = Math.hypot(dx, dz);
      if (away < MIN_THROW) [dx, dz] = [dir.x * MIN_THROW, dir.z * MIN_THROW];
      const k = away < MIN_THROW ? 1 : Math.min(1, range / away);
      const to = { x: pos.x + dx * k, y: pos.y, z: pos.z + dz * k };
      combat.transients.lobs.push({
        kind: 'lob',
        ctx,
        def,
        x: pos.x,
        y: pos.y + HAND,
        z: pos.z,
        from: { x: pos.x, y: pos.y + HAND, z: pos.z },
        to,
        dir,
        time: Math.max(0.1, stat(def, ctx, 'time', 1)),
        age: 0,
        arc: stat(def, ctx, 'arc', 3),
        size: stat(def, ctx, 'size', 0.35),
        color: def.color as string | undefined,
      });
    },
  });
}

/**
 * `zone`: a puddle on the floor at the spawn point (a lob's landing, else the owner's feet) for `duration` s.
 * Whoever stands in it gets `status` (default `acid`: a tag) with `dps` damage per second and `slow` x move speed.
 * With `hatch` (a character id) the puddle hatches `hatchCount` of them after `hatchAfter` s if it is still open (the Puffball's spores).
 * `sfx` sizzles while it lasts, `vfx` is the splash recipe where it opens. `targets: "all"` makes it work on everyone alive, the owner too; `playerDamageMul` softens it for the player's team.
 */
export function registerZone(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('zone', {
    spawn: (ctx, def: EffectDef) => {
      const { pos } = originOf(ctx);
      const duration = stat(def, ctx, 'duration', 4);
      combat.transients.zones.push({
        kind: 'zone',
        ctx,
        def,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        radius: stat(def, ctx, 'radius', 2.2),
        time: duration,
        life: duration,
        status: def.status ?? 'acid',
        dps: stat(def, ctx, 'dps', 5),
        slow: Math.min(1, Math.max(0.05, stat(def, ctx, 'slow', 1))),
        targets: def.targets ?? 'enemies',
        playerMul: def.playerDamageMul ?? 1,
        sfx: def.sfx,
        sfxIn: 0,
        ...(typeof def.hatch === 'string' ? { hatch: { who: def.hatch, in: stat(def, ctx, 'hatchAfter', duration), count: Math.max(1, Math.round(stat(def, ctx, 'hatchCount', 2))) } } : {}),
        color: def.color as string | undefined,
      });
    },
  });
}
