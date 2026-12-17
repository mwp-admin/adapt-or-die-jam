import { type EffectContext, type EffectDef, type Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { HealthComponent } from '../combat/HealthComponent';
import { inSector } from '../combat/geometry';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { stat } from './projectile';

/**
 * `engulf`: swallow the weakest germ in the sector in front of the owner, if one is at or below `below` (fraction of max HP,
 * default 0.35). It dies on the spot (the effect's own tag `engulf` rides on the `hit`/`kill` events, so DNA rules can pay double), the owner gets `heal`
 * HP back, and `onHit` runs on the swallowed germ. Germs with poise (bosses, brutes) cannot be swallowed. Nothing in range = a whiff.
 */
export function registerEngulf(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('engulf', {
    defaults: { range: 2.8, arc: 100, below: 0.35, heal: 15 },
    spawn: (ctx, def) => engulf(combat, ctx, def),
  });
}

function engulf(combat: CombatWorld, ctx: EffectContext, def: EffectDef): void {
  const owner = ctx.ch;
  const rb = owner.get(RigidbodyComponent);
  const mover = owner.get(MoverComponent);
  const [range, arc, below, heal] = [stat(def, ctx, 'range', 2.8), stat(def, ctx, 'arc', 100), stat(def, ctx, 'below', 0.35), stat(def, ctx, 'heal', 15)];
  combat.feel.vfx(def.vfx ?? 'swing', rb.position, { radius: range, arc, yaw: mover.facingAngle, color: def.color });

  let best: { ch: ReturnType<CombatWorld['enemiesOf']>[number]; d: number } | null = null;
  for (const target of combat.enemiesOf(owner)) {
    const health = target.get(HealthComponent);
    if (health.poise > 0 || health.hp > health.maxHp * below) continue;
    const trb = target.get(RigidbodyComponent);
    if (!inSector(rb.position, mover.facing, range, arc, trb.position, trb.radius)) continue;
    const d = Math.hypot(trb.position.x - rb.position.x, trb.position.z - rb.position.z);
    if (!best || d < best.d) best = { ch: target, d };
  }
  if (!best) return;

  const target = best.ch;
  const trb = target.get(RigidbodyComponent);
  const dir = { x: mover.facing.x, z: mover.facing.y };
  target.get(HealthComponent).damage(Infinity, { source: owner, dir, tags: ctx.tags, stagger: false });
  const mine = owner.get(HealthComponent);
  mine.hp = Math.min(mine.maxHp, mine.hp + heal);
  owner.events.emit('hitTarget', { target });
  const at = { x: trb.position.x, y: trb.position.y, z: trb.position.z };
  const along = { x: dir.x, y: 0, z: dir.z };
  ctx.emit('hit', { target, pos: at, dir: along });
  ctx.emit('kill', { target, pos: at, dir: along });
  if (def.onHit) ctx.spawn(def.onHit, { target, pos: at, dir: along });
}
