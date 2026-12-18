import { type Character, type EffectContext, type EffectDef, num, type Registry } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { type AttackShape, inShape, shapeRadius } from '../combat/geometry';
import { type Cue, type CueEvent, weightFor } from '../combat/cues';
import type { CombatWorld } from '../combat/CombatWorld';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** The numbers a strike reads from its def; the effect type picks the defaults. */
export type StrikeDefaults = { damage: number; radius: number; arc: number; knockback: number; vfx: string; event: CueEvent };

/**
 * The shape a def asks for (FX_SYSTEM.md): `shape` arc|circle|ring|rect plus its numbers (`radius`+`arc`, `radius`,
 * `inner`+`outer`, `length`+`width`). Without `shape` it is an arc (a full 360 is a circle). Hitbox, telegraph and look share it.
 */
export function shapeOf(def: EffectDef, d: Pick<StrikeDefaults, 'radius' | 'arc'>, vars: EffectContext['vars']): AttackShape {
  const n = (k: string, fallback: number) => (def[k] === undefined ? fallback : num(def[k] as number, vars));
  const kind = (def.shape as string | undefined) ?? (def.width !== undefined ? 'rect' : 'arc');
  if (kind === 'rect') return { kind: 'rect', length: n('length', n('radius', d.radius)), width: n('width', 1) };
  if (kind === 'ring') return { kind: 'ring', inner: n('inner', 0), outer: n('outer', n('radius', d.radius)) };
  const radius = n('radius', d.radius);
  const arc = n('arc', d.arc);
  return kind === 'circle' || arc >= 360 ? { kind: 'circle', radius } : { kind: 'arc', radius, arc };
}

/** One hit on one target: damage, knockback (beaten by the target's poise), `hitTarget` (exitOn), `hit`/`kill` for adaptations, then `onHit` children. */
export function landHit(ctx: EffectContext, def: EffectDef, target: Character, dir: { x: number; z: number }, damage: number, knockback: number, combat?: CombatWorld): void {
  const owner = ctx.ch;
  const trb = target.get(RigidbodyComponent);
  const health = target.get(HealthComponent);
  // Poise: a hit must out-knock it to stagger or push at all.
  const stagger = health.poise <= 0 || knockback > health.poise;
  const push = stagger ? knockback : 0;
  const weight = weightFor(def.weight as string | undefined, damage, combat?.cues);
  health.damage(damage, { source: owner, dir, tags: ctx.tags, stagger, weight });
  trb.shove(dir, push * trb.stats.knockScale);
  owner.events.emit('hitTarget', { target });
  const at = { x: trb.position.x, y: trb.position.y, z: trb.position.z };
  const along = { x: dir.x, y: 0, z: dir.z };
  ctx.emit('hit', { target, pos: at, dir: along });
  const dead = !target.get(HealthComponent).alive;
  if (dead) ctx.emit('kill', { target, pos: at, dir: along });
  if (combat) {
    const cue: Cue = { event: 'hit', tags: [...ctx.tags, owner.find(HealthComponent)?.team ?? 'neutral'], weight, shape: { kind: 'circle', radius: trb.radius }, pos: at, yaw: Math.atan2(dir.x, dir.z), color: def.color as string | undefined };
    // an `onHit` list is the skill's own feel; the map then only adds what it does not say
    combat.cue(cue, { owner, victim: target }, def.onHit !== undefined);
    if (dead) combat.cue({ ...cue, event: 'kill' }, { owner, victim: target }, def.onHit !== undefined);
  }
  if (def.onHit) ctx.spawn(def.onHit, { target, pos: at, dir: along });
}

/** Hit every enemy (or everyone, with `targets: "all"`) once in the sector in front of the owner: damage, knockback, `hitTarget`, then `onHit`. */
export function strike(combat: CombatWorld, ctx: EffectContext, def: EffectDef, defaults: StrikeDefaults, at?: { x: number; y: number; z: number }): void {
  const owner = ctx.ch;
  const rb = owner.get(RigidbodyComponent);
  const mover = owner.get(MoverComponent);
  const facing = mover.facing;
  const damage = def.damage === undefined ? defaults.damage : num(def.damage as number, ctx.vars);
  const knockback = def.knockback === undefined ? defaults.knockback : num(def.knockback as number, ctx.vars);
  const shape = shapeOf(def, defaults, ctx.vars);
  const origin = at ?? rb.position;
  owner.events.emit('strike', { pos: { x: origin.x, y: origin.y, z: origin.z }, dir: { x: facing.x, z: facing.y }, radius: shapeRadius(shape), arc: shape.kind === 'arc' ? shape.arc : 360 });
  const tags = [...ctx.tags, owner.find(HealthComponent)?.team ?? 'neutral'];
  combat.cue(
    { event: defaults.event, tags, weight: weightFor(def.weight as string | undefined, damage, combat.cues), shape, pos: origin, yaw: mover.facingAngle, color: def.color as string | undefined, vfx: (def.vfx as string | undefined) ?? defaults.vfx },
    { owner },
  );

  for (const target of def.targets === 'all' ? combat.othersOf(owner) : combat.enemiesOf(owner)) {
    const trb = target.get(RigidbodyComponent);
    if (!inShape(shape, origin, facing, trb.position, trb.radius)) continue;
    const dx = trb.position.x - origin.x;
    const dz = trb.position.z - origin.z;
    const len = Math.hypot(dx, dz);
    // Dead-centre hits fall back to the swing direction.
    const dir = len > 1e-6 ? { x: dx / len, z: dz / len } : { x: facing.x, z: facing.y };
    const mul = def.playerDamageMul !== undefined && target.get(HealthComponent).team === 'player' ? def.playerDamageMul : 1;
    landHit(ctx, def, target, dir, damage * mul, knockback, combat);
  }
}

/**
 * `swing`: an instant sector hit in front of the owner (the strike frame of a melee state).
 * Hits every enemy once, emits `hitTarget` on the owner (exitOn), then spawns `onHit` per target.
 */
export function registerSwing(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('swing', {
    spawn: (ctx, def) => strike(combat, ctx, def, { damage: 1, radius: 2, arc: 120, knockback: 0, vfx: 'swing', event: 'swing' }),
  });
}

/** `shockwave`: the same strike, all the way around (slam impacts). Adaptations match it by its `aoe` tag. */
export function registerShockwave(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shockwave', {
    // A proc's shockwave goes off where the proc says (on the hit germ); a skill's at the owner.
    spawn: (ctx, def) => strike(combat, ctx, def, { damage: 1, radius: 3, arc: 360, knockback: 0, vfx: 'shockwave', event: 'land' }, ctx.origin?.pos),
  });
}
