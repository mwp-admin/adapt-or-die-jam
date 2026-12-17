// Tag-matched mods: change named stats on everything whose tags match.
// Order: base, + all adds, x all muls. Effects get them at spawn, procs for
// chance/cooldown, characters for any stat.
import type { EffectDef } from '../content/schema';
import { EFFECT_STATS } from '../content/schema';
import { num, type Vars } from '../expr';
import { matchTags } from '../tags';
import { resolveRank } from './rank';
import type { Owned } from './rewrite';

export interface ResolvedMod {
  adaptation: string;
  match: readonly string[];
  add: Record<string, number>;
  mul: Record<string, number>;
}

/** Rank-resolved mods of everything owned. Cheap to keep; rebuilt on grant/revoke. */
export function collectMods(owned: readonly Owned[]): ResolvedMod[] {
  const out: ResolvedMod[] = [];
  for (const { def, rank } of owned) {
    for (const rule of def.rules) {
      if (!('mod' in rule)) continue;
      const m = rule.mod;
      const solve = (r: typeof m.add) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, num(resolveRank(v, rank), { rank })]));
      out.push({ adaptation: def.id, match: m.match, add: solve(m.add), mul: solve(m.mul) });
    }
  }
  return out;
}

/** (base + adds) x muls over every mod whose match fits `tags`. Undefined when nothing touches `stat`. */
export function modValue(mods: readonly ResolvedMod[], tags: readonly string[], stat: string, base: number): number {
  let add = 0;
  let mul = 1;
  let touched = false;
  for (const m of mods) {
    if (!matchTags(m.match, tags)) continue;
    if (stat in m.add) (add += m.add[stat]!), (touched = true);
    if (stat in m.mul) (mul *= m.mul[stat]!), (touched = true);
  }
  return touched ? (base + add) * mul : base;
}

/** A copy of `def` with modded stats resolved to numbers; untouched fields stay as written. */
export function modEffect(
  def: EffectDef,
  tags: readonly string[],
  vars: Vars,
  mods: readonly ResolvedMod[],
  defaults: Readonly<Record<string, number>> = {},
): EffectDef {
  let out: EffectDef | null = null;
  for (const stat of EFFECT_STATS) {
    const raw = def[stat];
    const base = raw === undefined ? defaults[stat] : num(raw as number | string, vars);
    if (base === undefined) continue; // an effect without the stat is not touched (no damage on a vfx)
    const v = modValue(mods, tags, stat, base);
    if (v !== base) (out ??= { ...def })[stat] = v;
  }
  return out ?? def;
}
