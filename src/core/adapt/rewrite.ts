// Rewrites and binds. Skills are a pure function of base def + owned adaptations,
// so removing an adaptation is always clean: just rebuild.
import type { AdaptationDef, SkillDef, SlotDef, SlotName, StateDef } from '../content/schema';
import { matchTags } from '../tags';
import { resolveRank } from './rank';

export interface Owned {
  def: AdaptationDef;
  rank: number;
}

function selects(selector: string, index: number, count: number, name: string): boolean {
  if (selector === 'all') return true;
  if (selector === 'first') return index === 0;
  if (selector === 'last') return index === count - 1;
  return selector === name;
}

/** Applies every rewrite rule whose `match` fits the BASE skill's tags (order-independent). */
export function buildSkill(base: SkillDef, owned: readonly Owned[]): SkillDef {
  let def: SkillDef | null = null;
  for (const { def: a, rank } of owned) {
    for (const rule of a.rules) {
      if (!('rewrite' in rule)) continue;
      const rw = rule.rewrite;
      if (!matchTags(rw.match, base.tags)) continue;
      def ??= structuredClone(base);
      const n = def.states.length;
      def.states = def.states.map((st, i): StateDef => {
        if (!selects(rw.states, i, n, st.name)) return st;
        const out: StateDef = { ...st };
        if (rw.addTags) out.tags = { ...st.tags, ...resolveRank(rw.addTags, rank) };
        if (rw.addEffects) out.effects = [...(st.effects ?? []), ...resolveRank(rw.addEffects, rank)];
        return out;
      });
      if (rw.addSkillTags) def.tags = [...new Set([...def.tags, ...rw.addSkillTags])];
    }
  }
  return def ?? base;
}

/** Base slot plus every owned bind for it, in grant order (later wins). */
export function buildSlot(name: SlotName, base: SlotDef | undefined, owned: readonly Owned[]): SlotDef | undefined {
  let slot = base;
  for (const { def: a } of owned) {
    for (const rule of a.rules) {
      if (!('bind' in rule) || rule.bind.slot !== name) continue;
      const { tap, hold, airTap, airHold } = rule.bind;
      slot = { ...slot };
      if (tap) slot.tap = [tap];
      if (hold) slot.hold = hold;
      if (airTap) slot.airTap = airTap;
      if (airHold) slot.airHold = airHold;
    }
  }
  return slot;
}
