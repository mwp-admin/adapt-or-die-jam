// The in-run DNA offer: pick 1 of N. Pure; the scene passes in what the run owns and gets choices back.
// Adaptations come from town.adaptationPool(), specials from town.specialPool() (they fill Q for the run).
import type { Rng, Town } from './town';

export interface DnaChoice {
  kind: 'adaptation' | 'special';
  id: string;
  /** the rank this pick gives (adaptations), 1 for a special */
  rank: number;
  /** true when it raises a rank you already own */
  upgrade: boolean;
}

export interface DnaOfferInput {
  /** adaptations the run owns right now */
  owned: readonly { id: string; rank: number }[];
  /** core content lookup: the max rank of an adaptation (`AdaptationDef.maxRank`) */
  maxRank: (id: string) => number;
  /** the special currently in Q, if any */
  special?: string | null;
  /** how many choices to show (default 3) */
  count?: number;
  rng?: Rng;
}

function pickOne<T>(list: T[], rng: Rng): T {
  return list.splice(Math.min(list.length - 1, Math.floor(rng() * list.length)), 1)[0]!;
}

/**
 * Up to `count` distinct choices. Adaptations at max rank are left out; owned ones appear as rank-ups.
 * At most one choice is a special, and only one you don't have in Q already. Fewer than `count` when the pool is small, [] when it is empty.
 */
export function rollDnaOffer(town: Town, input: DnaOfferInput): DnaChoice[] {
  const rng = input.rng ?? Math.random;
  const count = input.count ?? 3;
  const rankOf = new Map(input.owned.map((o) => [o.id, o.rank]));

  const adaptations: DnaChoice[] = [...new Set(town.adaptationPool())].flatMap((id) => {
    const have = rankOf.get(id) ?? 0;
    return have < input.maxRank(id) ? [{ kind: 'adaptation' as const, id, rank: have + 1, upgrade: have > 0 }] : [];
  });
  const specials = [...new Set(town.specialPool())].filter((id) => id !== input.special);

  const out: DnaChoice[] = [];
  // a special takes a slot only sometimes, so offers don't turn into a Q shop: one in `count` on average
  if (specials.length && count > 0 && rng() < 1 / count) out.push({ kind: 'special', id: pickOne(specials, rng), rank: 1, upgrade: false });
  while (out.length < count && adaptations.length) out.push(pickOne(adaptations, rng));
  // not enough adaptations: fill with a special rather than offer nothing
  if (out.length < count && !out.some((c) => c.kind === 'special') && specials.length) out.push({ kind: 'special', id: pickOne(specials, rng), rank: 1, upgrade: false });
  return out;
}
