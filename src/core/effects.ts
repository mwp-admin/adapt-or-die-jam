// What an effect type receives when it spawns, and the events it reports.
// Effects talk back through ctx.emit / ctx.spawn so every hit and every child
// goes through the same pipeline (mods, depth, owner scope).
import type { Character } from './character';
import type { EffectDef } from './content/schema';
import type { Vars } from './expr';
import type { SkillAction } from './skill';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Where a spawn happens, when it is not simply "at the owner, along its aim". */
export interface EffectOrigin {
  pos?: Vec3;
  dir?: Vec3;
  target?: Character;
}

/** Payload of the adaptation events (cast hit kill finisher land proc ...). Extra numbers are `min` filters. */
export interface GameEvent {
  /** source tags: what caused it (skill tags, effect tags) */
  tags: readonly string[];
  /** how many procs deep this is; procs stop at config.maxProcDepth */
  depth?: number;
  pos?: Vec3;
  dir?: Vec3;
  /** the hit / killed character */
  target?: Character;
  [key: string]: unknown;
}

export interface EffectInit {
  /** who owns it: the skill's or the adaptation's character. Events go to its bus. */
  ch: Character;
  action: SkillAction | null;
  vars: Vars;
  /** the skill's tags, or `proc` + adaptation id; children inherit them */
  baseTags: readonly string[];
  depth: number;
  origin?: EffectOrigin;
}

export interface EffectContext extends EffectInit {
  /** final tags: type + effect tags + base tags */
  tags: string[];
  /** Spawn child effect(s) (onHit/onExpire) through the same pipeline. `origin` overrides this effect's, e.g. `{ target }` for onHit children. */
  spawn(defs: EffectDef | readonly EffectDef[], origin?: EffectOrigin): void;
  /** Emit an event on the owner with this effect's tags and depth, e.g. `ctx.emit('hit', { target, pos })`. */
  emit(type: string, extra?: Omit<GameEvent, 'tags'>): void;
}

export type SpawnEffect = (def: EffectDef, ctx: EffectContext) => void;

/** An effect's final tags: its type + its own tags + the skill's (or proc's) tags. */
export function effectTags(def: EffectDef, baseTags: readonly string[]): string[] {
  return [...new Set([def.type, ...(def.tags ?? []), ...baseTags])];
}

export function makeEffectContext(init: EffectInit, def: EffectDef, spawn: SpawnEffect): EffectContext {
  const ctx: EffectContext = {
    ...init,
    tags: effectTags(def, init.baseTags),
    spawn: (defs, origin) => {
      const childInit = origin ? { ...init, origin: { ...init.origin, ...origin } } : init;
      for (const child of Array.isArray(defs) ? defs : [defs]) spawn(child, makeEffectContext(childInit, child, spawn));
    },
    emit: (type, extra) => {
      init.ch.events.emit(type, { tags: ctx.tags, depth: init.depth, ...init.origin, ...extra });
    },
  };
  return ctx;
}
