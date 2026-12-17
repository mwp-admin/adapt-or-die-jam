import type { CharacterDef, EncounterTuningDef, Family } from '../../core';

export interface RolledWave {
  delay: number;
  spawn: Record<string, number>;
}
export interface RolledRoom {
  families: Family[];
  waves: RolledWave[];
}
export interface RollOptions {
  /** germs of tier <= threat can appear */
  threat: number;
  /** 0-based room index in the run: later rooms get more waves and more budget */
  room: number;
  /** 0..1, injectable for tests */
  rng?: () => number;
}

interface Pick {
  id: string;
  family: Family;
  cost: number;
  weight: number;
  cap: number;
}

/** The germs an encounter may use at this threat: not bosses, has a family + tier, tier <= threat. Sorted by id so a seeded roll is stable. */
export function germPool(chars: ReadonlyMap<string, CharacterDef>, threat: number): Pick[] {
  const out: Pick[] = [];
  for (const c of chars.values()) {
    if (!c.family || !c.tier || c.tier > threat || c.tags.includes('boss')) continue;
    out.push({ id: c.id, family: c.family, cost: c.encounter?.cost ?? 1, weight: c.encounter?.weight ?? 1, cap: c.encounter?.cap ?? Infinity });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function weighted<T extends { weight: number }>(items: readonly T[], rng: () => number): T {
  let at = rng() * items.reduce((n, i) => n + i.weight, 0);
  for (const i of items) {
    at -= i.weight;
    if (at < 0) return i;
  }
  return items[items.length - 1]!;
}

/**
 * Rolls one room's fight from the germ pool (data only: `family`, `tier`, `encounter.cost/weight/cap` on the characters,
 * `data/tuning/encounter.json` for the budget): picks `families` families among those with a germ at this threat, then fills each
 * wave's budget, opening with one germ of every picked family so the room reads as "these two kinds" and spending the rest by weight.
 * No weaknesses, no counters: the mix only changes how the room plays, never what kills it.
 */
export function rollRoom(chars: ReadonlyMap<string, CharacterDef>, tune: EncounterTuningDef, o: RollOptions): RolledRoom {
  const rng = o.rng ?? Math.random;
  const pool = germPool(chars, o.threat);
  const available = [...new Set(pool.map((g) => g.family))].sort();
  const families: Family[] = [];
  while (families.length < tune.families && available.length > 0) families.push(available.splice(Math.floor(rng() * available.length) % available.length, 1)[0]!);
  const mine = pool.filter((g) => families.includes(g.family));
  const waveCount = Math.min(tune.waves[1], tune.waves[0] + Math.max(0, o.room));
  const waves: RolledWave[] = [];
  for (let w = 0; w < waveCount; w++) {
    let budget = tune.budget.base + tune.budget.perRoom * o.room + tune.budget.perWave * w;
    const spawn: Record<string, number> = {};
    let alive = 0;
    const add = (g: Pick): boolean => {
      if (g.cost > budget || (spawn[g.id] ?? 0) >= g.cap || alive >= tune.maxAlive) return false;
      spawn[g.id] = (spawn[g.id] ?? 0) + 1;
      budget -= g.cost;
      alive++;
      return true;
    };
    for (const f of families) {
      const ofFamily = mine.filter((g) => g.family === f);
      if (ofFamily.length > 0) add(weighted(ofFamily, rng));
    }
    for (;;) {
      const fit = mine.filter((g) => g.cost <= budget && (spawn[g.id] ?? 0) < g.cap);
      if (fit.length === 0 || alive >= tune.maxAlive) break;
      add(weighted(fit, rng));
    }
    waves.push({ delay: w === 0 ? tune.delay[0] : tune.delay[1], spawn });
  }
  return { families, waves };
}
