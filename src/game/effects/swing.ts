import { type Character, type EffectContext, type EffectDef, num, type Registry } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { inSector } from '../combat/geometry';
import type { CombatWorld } from '../combat/CombatWorld';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** The numbers a sector strike reads from its def; the effect type picks the defaults. */
export type StrikeDefaults = { damage: number; radius: number; arc: number; knockback: number; vfx: string };

/** One hit on one target: damage, knockback (beaten by the target's poise), `hitTarget` (exitOn), `hit`/`kill` for adaptations, then `onHit` children. */
export function landHit(ctx: EffectContext, def: EffectDef, target: Character, dir: { x: number; z: number }, damage: number, knockback: number): void {
  const owner = ctx.ch;
  const trb = target.get(RigidbodyComponent);
  const health = target.get(HealthComponent);
  // Poise: a hit must out-knock it to stagger or push at all.
  const stagger = health.poise <= 0 || knockback > health.poise;
  const push = stagger ? knockback : 0;
  health.damage(damage, { source: owner, dir, tags: ctx.tags, stagger });
  trb.shove(dir, push * trb.stats.knockScale);
  owner.events.emit('hitTarget', { target });
  const at = { x: trb.position.x, y: trb.position.y, z: trb.position.z };
  const along = { x: dir.x, y: 0, z: dir.z };
  ctx.emit('hit', { target, pos: at, dir: along });
  if (!target.get(HealthComponent).alive) ctx.emit('kill', { target, pos: at, dir: along });
  if (def.onHit) ctx.spawn(def.onHit, { target, pos: at, dir: along });
}

/** Hit every enemy (or everyone, with `targets: "all"`) once in the sector in front of the owner: damage, knockback, `hitTarget`, then `onHit`. */
export function strike(combat: CombatWorld, ctx: EffectContext, def: EffectDef, defaults: StrikeDefaults, at?: { x: number; y: number; z: number }, event: 'swing' | 'land' = 'swing'): void {
  const owner = ctx.ch;
  const rb = owner.get(RigidbodyComponent);
  const mover = owner.get(MoverComponent);
  const facing = mover.facing;
  const stat = (k: 'damage' | 'radius' | 'arc' | 'knockback') => (def[k] === undefined ? defaults[k] : num(def[k] as number, ctx.vars));
  const [damage, radius, arc, knockback] = [stat('damage'), stat('radius'), stat('arc'), stat('knockback')];
  const origin = at ?? rb.position;
  owner.events.emit('strike', { pos: { x: origin.x, y: origin.y, z: origin.z }, dir: { x: facing.x, z: facing.y }, radius, arc });
  if (combat.feel.cue) combat.feel.cue({ event, tags: ctx.tags, shape: { radius, arc }, at: origin, yaw: mover.facingAngle, dir: { x: facing.x, z: facing.y }, color: def.color, look: def.vfx, source: owner });
  else combat.feel.vfx(def.vfx ?? defaults.vfx, origin, { radius, arc, yaw: mover.facingAngle, color: def.color });

  for (const target of def.targets === 'all' ? combat.othersOf(owner) : combat.enemiesOf(owner)) {
    const trb = target.get(RigidbodyComponent);
    if (!inSector(origin, facing, radius, arc, trb.position, trb.radius)) continue;
    const dx = trb.position.x - origin.x;
    const dz = trb.position.z - origin.z;
    const len = Math.hypot(dx, dz);
    // Dead-centre hits fall back to the swing direction.
    const dir = len > 1e-6 ? { x: dx / len, z: dz / len } : { x: facing.x, z: facing.y };
    const mul = def.playerDamageMul !== undefined && target.get(HealthComponent).team === 'player' ? def.playerDamageMul : 1;
    landHit(ctx, def, target, dir, damage * mul, knockback);
  }
}

/**
 * `swing`: an instant sector hit in front of the owner (the strike frame of a melee state).
 * Hits every enemy once, emits `hitTarget` on the owner (exitOn), then spawns `onHit` per target.
 */
export function registerSwing(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('swing', {
    spawn: (ctx, def) => strike(combat, ctx, def, { damage: 1, radius: 2, arc: 120, knockback: 0, vfx: 'swing' }),
  });
}

/** `shockwave`: the same strike, all the way around (slam impacts). Adaptations match it by its `aoe` tag. */
export function registerShockwave(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shockwave', {
    // A proc's shockwave goes off where the proc says (on the hit germ); a skill's at the owner.
    spawn: (ctx, def) => strike(combat, ctx, def, { damage: 1, radius: 3, arc: 360, knockback: 0, vfx: 'shockwave' }, ctx.origin?.pos, 'land'),
  });
}
