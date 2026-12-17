// Building blocks: the only place new behaviour is code. Content refers to them by name.
import type { z } from 'zod';
import type { Character, Scope } from './character';
import type { EffectDef, StateDef } from './content/schema';
import type { EffectContext } from './effects';
import type { Vars } from './expr';
import type { SkillAction } from './skill';

export interface TagContext<D = unknown> {
  ch: Character;
  /** the tag's data from the state (`true` for data-less tags) */
  data: D;
  /** everything pushed here is undone when the state ends, whatever the reason */
  scope: Scope;
  action: SkillAction;
  state: StateDef;
  /** live action vars; `charge` writes vars.charge */
  vars: Vars;
}

/**
 * A behaviour tag (`velocity`, `lunge`, `charge`...). Also used for the state
 * fields `steer`, `gravity` and `face`: their value arrives as `data`.
 * Undo in `end` or, better, only change things through `ctx.scope`.
 */
export interface TagBehaviour<D = unknown> {
  schema?: z.ZodType<D>;
  start?(ctx: TagContext<D>): void;
  update?(ctx: TagContext<D>, dt: number): void;
  end?(ctx: TagContext<D>): void;
}

export interface EffectType {
  /** Stat values when the data omits them, so mods can add to them (projectile: count 1, chain 0). */
  defaults?: Readonly<Record<string, number>>;
  spawn(ctx: EffectContext, def: EffectDef): void;
}

export class Registry {
  readonly tags = new Map<string, TagBehaviour<never>>();
  readonly effects = new Map<string, EffectType>();

  registerTag<D>(name: string, behaviour: TagBehaviour<D>): void {
    if (this.tags.has(name)) throw new Error(`tag behaviour "${name}" registered twice`);
    this.tags.set(name, behaviour as TagBehaviour<never>);
  }

  registerEffect(type: string, effect: EffectType): void {
    if (this.effects.has(type)) throw new Error(`effect type "${type}" registered twice`);
    this.effects.set(type, effect);
  }
}

/** The game's registry. Tests make their own. */
export const registry = new Registry();
export const registerTag = <D>(name: string, b: TagBehaviour<D>): void => registry.registerTag(name, b);
export const registerEffect = (type: string, e: EffectType): void => registry.registerEffect(type, e);
