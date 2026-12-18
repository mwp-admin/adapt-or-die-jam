import type { CharacterDef, EncounterDef, Family, PacksTuningDef } from '../../core';
import { germPool } from './roll';
import { hpMulFor, scaledCount, type Point } from './EncounterRunner';
import type { EncounterHost } from './RoomEncounter';
import { HealthComponent } from '../combat/HealthComponent';
import type { Character } from '../../core';

/** One pack as the level generator gets it: what it is made of and where along the path it belongs. Position comes from the generator. */
export interface PackSpec {
  /** 0-based index along the path, 0 = nearest the entrance */
  index: number;
  /** which stretch of the path it stands in (0..sections-1); the section decides its two families and its budget */
  section: number;
  families: Family[];
  /** germ ids, one entry per germ (so `['coccus','coccus','capsid']`) */
  germs: string[];
  /** total encounter cost of the germs: the pack's threat */
  cost: number;
}

export interface RollPacksOptions {
  /** germs of tier <= threat can appear (the incursion's threat) */
  threat: number;
  /** how many packs the level has (`level.packs`) */
  packs: number;
  /** how many stretches the path is cut into (default 3: start / middle / before the boss) */
  sections?: number;
  /** 1 = base; each step above adds the encounter's `countMulPerDifficulty` to the budget */
  difficulty?: number;
  /** encounter file for the difficulty scaling (optional) */
  def?: Pick<EncounterDef, 'countMulPerDifficulty'>;
  /** 0..1, injectable for seeded levels */
  rng?: () => number;
}

/**
 * How many packs a level of `floorArea` m² holds: its authored `base` (`level.packs`) or one per `areaPerPack` m², whichever is more,
 * never above `maxPacks`. A bigger arena gets more packs; a small one keeps its authored count.
 */
export function packCount(tune: Pick<PacksTuningDef, 'areaPerPack' | 'maxPacks'>, base: number, floorArea: number): number {
  return Math.max(base, Math.min(tune.maxPacks, Math.round(floorArea / tune.areaPerPack)));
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
 * Rolls the packs of one generated level (data only: germ `family`/`tier`/`encounter.*` on the characters, `data/tuning/packs.json`).
 * The path is cut into sections; each section gets `tune.families` families (different from the section before when the pool allows), and
 * every pack in it is built from those: one germ of each family first so the pack reads as "these two kinds", the rest of the budget spent
 * by weight. Budget grows with the section, so the level builds up toward the boss. Packs are spread over the sections evenly, in path order.
 * Same rng, same level: the generator seeds it per visit.
 */
export function rollPacks(chars: ReadonlyMap<string, CharacterDef>, tune: PacksTuningDef, o: RollPacksOptions): PackSpec[] {
  const rng = o.rng ?? Math.random;
  const sections = Math.max(1, o.sections ?? 3);
  const pool = germPool(chars, o.threat);
  const all = [...new Set(pool.map((g) => g.family))].sort();
  if (pool.length === 0 || o.packs <= 0) return [];
  const mul = o.def ? scaledCount(o.def, 100, o.difficulty ?? 1) / 100 : 1;

  const sectionFamilies: Family[][] = [];
  for (let s = 0; s < sections; s++) {
    const prev = sectionFamilies[s - 1] ?? [];
    const fresh = all.filter((f) => !prev.includes(f));
    const picks: Family[] = [];
    while (picks.length < tune.families) {
      const from = fresh.filter((f) => !picks.includes(f));
      const src = from.length > 0 ? from : all.filter((f) => !picks.includes(f));
      if (src.length === 0) break;
      picks.push(src[Math.floor(rng() * src.length) % src.length]!);
    }
    sectionFamilies.push(picks);
  }

  const out: PackSpec[] = [];
  for (let i = 0; i < o.packs; i++) {
    const section = Math.min(sections - 1, Math.floor((i * sections) / o.packs));
    const families = sectionFamilies[section]!;
    const mine = pool.filter((g) => families.includes(g.family));
    let budget = (tune.budget.base + tune.budget.perSection * section) * mul;
    const counts = new Map<string, number>();
    const germs: string[] = [];
    let cost = 0;
    const add = (g: (typeof pool)[number]): void => {
      germs.push(g.id);
      counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
      budget -= g.cost;
      cost += g.cost;
    };
    const fits = (g: (typeof pool)[number]): boolean => g.cost <= budget && (counts.get(g.id) ?? 0) < g.cap && germs.length < tune.maxGerms;
    for (const f of families) {
      const of = mine.filter((g) => g.family === f && fits(g));
      if (of.length > 0) add(weighted(of, rng));
    }
    for (;;) {
      const fit = mine.filter(fits);
      if (fit.length === 0) break;
      add(weighted(fit, rng));
    }
    while (germs.length < Math.min(tune.minGerms, tune.maxGerms)) {
      const cheap = mine.filter((g) => (counts.get(g.id) ?? 0) < g.cap).sort((a, b) => a.cost - b.cost)[0];
      if (!cheap) break;
      add(cheap);
    }
    if (germs.length === 0) add(weighted(mine, rng)); // a budget too small for anything still gets one germ
    out.push({ index: i, section, families, germs, cost });
  }
  return out;
}

export interface PlacedGerm {
  who: string;
  x: number;
  z: number;
}

/**
 * Where a pack's germs stand around `at`: a blob of radius `tune.spread`, germs at least `tune.gap` apart when the space allows.
 * `ok(x, z)` lets the generator reject points that are not floor (walls, pits); with no valid point a germ stands on the centre.
 */
export function layoutPack(spec: Pick<PackSpec, 'germs'>, at: Point, tune: Pick<PacksTuningDef, 'spread' | 'gap'>, rng: () => number = Math.random, ok: (x: number, z: number) => boolean = () => true): PlacedGerm[] {
  const out: PlacedGerm[] = [];
  for (const who of spec.germs) {
    let best: Point = { x: at.x, z: at.z };
    let bestGap = -1;
    for (let t = 0; t < 12; t++) {
      const a = rng() * Math.PI * 2;
      const r = tune.spread * Math.sqrt(rng());
      const p = { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r };
      if (!ok(p.x, p.z)) continue;
      const gap = out.reduce((m, g) => Math.min(m, Math.hypot(g.x - p.x, g.z - p.z)), Infinity);
      if (gap > bestGap) {
        best = p;
        bestGap = gap;
      }
      if (gap >= tune.gap) break;
    }
    out.push({ who, x: best.x, z: best.z });
  }
  return out;
}

/** A pack with a place in the level: what the generator hands to the PackField. */
export interface PlacedPack {
  spec: PackSpec;
  /** pack centre (also where the wake radius is measured from) */
  at: Point;
  /** the germs' own positions; default: `layoutPack` around `at` */
  germs?: PlacedGerm[];
}

type PackState = 'dormant' | 'telling' | 'awake';
interface Live {
  pack: PlacedPack;
  germs: PlacedGerm[];
  state: PackState;
  timer: number;
  chars: Set<Character>;
}

export interface PackFieldOptions {
  tune: Pick<PacksTuningDef, 'spread' | 'gap' | 'wakeRadius'> & { maxAlive?: number };
  def: Pick<EncounterDef, 'hpMulPerDifficulty'>;
  /** seconds a spawn is telegraphed (tuning/waves.json spawnTell) */
  tell: number;
  difficulty: number;
  rng?: () => number;
}

/**
 * The packs of one level at runtime. No waves, no locks: each pack waits as data until the player comes within `wakeRadius` of it,
 * then every germ is telegraphed on the floor for `tell` s and appears, and it hunts the player like any germ. Germs are never
 * despawned until `end()`. Wire it like RoomEncounter: `add` once the level is built, `update(dt)` each tick, `end()` on exit.
 * `remaining()` counts germs not yet dead (alive + still dormant) so the HUD/loot split can show the level's whole threat.
 */
export class PackField {
  private packs: Live[] = [];
  private readonly rng: () => number;

  constructor(private readonly host: EncounterHost, private readonly opts: PackFieldOptions) {
    this.rng = opts.rng ?? Math.random;
  }

  add(placed: readonly PlacedPack[]): void {
    for (const pack of placed) {
      const germs = pack.germs ?? layoutPack(pack.spec, pack.at, this.opts.tune, this.rng);
      this.packs.push({ pack, germs, state: 'dormant', timer: 0, chars: new Set() });
    }
  }

  /** Germs the level holds in all (dead or not), for splitting the loot. */
  get planned(): number {
    return this.packs.reduce((n, p) => n + p.germs.length, 0);
  }

  /** Packs not yet woken. */
  get dormant(): number {
    return this.packs.filter((p) => p.state === 'dormant').length;
  }

  /** Germs still to kill: alive ones plus those of packs that have not woken yet. */
  remaining(): number {
    let n = 0;
    for (const p of this.packs) {
      if (p.state === 'dormant' || p.state === 'telling') n += p.germs.length;
      else n += this.liveOf(p);
    }
    return n;
  }

  update(dt: number): void {
    const me = this.host.player();
    const hpMul = hpMulFor(this.opts.def, this.opts.difficulty);
    const cap = this.opts.tune.maxAlive ?? Infinity;
    let busy = this.packs.reduce((n, p) => n + (p.state === 'telling' ? p.germs.length : p.state === 'awake' ? this.liveOf(p) : 0), 0);
    for (const p of this.packs) {
      if (p.state === 'dormant') {
        if (Math.hypot(p.pack.at.x - me.x, p.pack.at.z - me.z) > this.opts.tune.wakeRadius) continue;
        if (busy > 0 && busy + p.germs.length > cap) continue; // wait for room; with nothing alive it always wakes
        busy += p.germs.length;
        p.state = 'telling';
        p.timer = this.opts.tell;
        for (const g of p.germs) this.host.telegraph({ kind: 'telegraph', who: g.who, x: g.x, z: g.z, tell: this.opts.tell });
      } else if (p.state === 'telling') {
        p.timer -= dt;
        if (p.timer > 0) continue;
        p.state = 'awake';
        for (const g of p.germs) {
          const ch = this.host.spawn({ kind: 'spawn', who: g.who, x: g.x, z: g.z, hpMul, boss: false });
          ch.find(HealthComponent)?.scaleMax(hpMul);
          p.chars.add(ch);
        }
      }
    }
  }

  private liveOf(p: Live): number {
    for (const ch of p.chars) if (!ch.find(HealthComponent)?.alive) p.chars.delete(ch);
    return p.chars.size;
  }

  end(): void {
    for (const p of this.packs) for (const ch of p.chars) this.host.despawn(ch);
    this.packs = [];
  }
}
