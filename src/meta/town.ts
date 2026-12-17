// The town's rules: stash, buildings, upgrades, unlocks, loadout, run results.
// Pure state + methods (no DOM, no Three). Everything it decides comes from MetaContent (data/meta).
// UI and scenes call these methods and subscribe to `onChange`; they never edit `state` themselves.
import { Emitter } from '../core/events';
import type { MetaContent } from './loader';
import type { BonusStat, CostDef, SaveDataT, UnlockKind } from './schema';
import { SAVE_VERSION } from './schema';

export type Loadout = SaveDataT['loadout'];
export type Bonuses = Record<BonusStat, number>;

export type BuyResult =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'maxed' | 'locked' | 'cantAfford'; missing?: CostDef };

export interface RunReport {
  incursion: string;
  won: boolean;
  /** resources the player picked up during the run */
  loot: CostDef;
}

export interface RunReward {
  /** what went into the stash from the run's pickups */
  kept: CostDef;
  /** boss drop (win only) */
  boss: CostDef;
  /** Mitochondrion output */
  produced: CostDef;
  /** everything added to the stash, summed */
  total: CostDef;
}

export interface Rng {
  (): number;
}

export class Town {
  readonly changed = new Emitter<{ change: undefined }>();
  state: SaveDataT;

  constructor(readonly meta: MetaContent, state?: SaveDataT) {
    this.state = state ?? Town.freshState(meta);
  }

  static freshState(meta: MetaContent): SaveDataT {
    const c = meta.config;
    return {
      version: SAVE_VERSION,
      resources: { ...c.startResources },
      buildings: Object.fromEntries([...meta.buildings.keys()].map((id) => [id, 0])),
      upgrades: {},
      loadout: { ...c.startLoadout },
      flags: {},
      wins: {},
      runs: 0,
    };
  }

  onChange(fn: () => void): () => void {
    return this.changed.on('change', fn);
  }
  private touch() {
    this.changed.emit('change', undefined);
  }

  // ---- stash -------------------------------------------------------------------------------------------------
  resource(id: string): number {
    return this.state.resources[id] ?? 0;
  }
  canAfford(cost: CostDef): boolean {
    return Object.keys(this.missing(cost)).length === 0;
  }
  /** What's still short for `cost` (empty when affordable). */
  missing(cost: CostDef): CostDef {
    const out: CostDef = {};
    for (const [r, n] of Object.entries(cost)) if (this.resource(r) < n) out[r] = n - this.resource(r);
    return out;
  }
  add(amounts: CostDef) {
    for (const [r, n] of Object.entries(amounts)) {
      if (!this.meta.resources.has(r)) throw new Error(`unknown resource "${r}"`);
      this.state.resources[r] = this.resource(r) + n;
    }
    this.touch();
  }
  private spend(cost: CostDef) {
    for (const [r, n] of Object.entries(cost)) this.state.resources[r] = this.resource(r) - n;
  }

  // ---- buildings ---------------------------------------------------------------------------------------------
  buildingLevel(id: string): number {
    return this.state.buildings[id] ?? 0;
  }
  maxBuildingLevel(id: string): number {
    return (this.meta.buildings.get(id)?.levels.length ?? 1) - 1;
  }
  /** The level the next purchase buys, or null when maxed. Panels show its cost/unlocks/text. */
  nextBuildingLevel(id: string) {
    const b = this.meta.buildings.get(id);
    const lvl = b?.levels[this.buildingLevel(id) + 1];
    return lvl ?? null;
  }
  upgradeBuilding(id: string): BuyResult {
    const next = this.nextBuildingLevel(id);
    if (!this.meta.buildings.has(id)) return { ok: false, reason: 'unknown' };
    if (!next) return { ok: false, reason: 'maxed' };
    const missing = this.missing(next.cost);
    if (Object.keys(missing).length) return { ok: false, reason: 'cantAfford', missing };
    this.spend(next.cost);
    this.state.buildings[id] = this.buildingLevel(id) + 1;
    this.touch();
    return { ok: true };
  }

  // ---- requirements and unlocks ------------------------------------------------------------------------------
  /** "bone_forge:1" is met when that building is at level 1 or higher. */
  meets(requirement: string | undefined): boolean {
    if (!requirement) return true;
    const [id, lvl] = requirement.split(':') as [string, string];
    return this.buildingLevel(id) >= Number(lvl);
  }
  /** Every unlock token currently held: start unlocks + all levels reached on every building. */
  unlocks(): Set<string> {
    const out = new Set<string>(this.meta.config.startUnlocks);
    for (const b of this.meta.buildings.values()) {
      for (let i = 0; i <= this.buildingLevel(b.id); i++) for (const u of b.levels[i]?.unlocks ?? []) out.add(u);
    }
    for (const w of this.meta.weapons.values()) if (w.starter) out.add(`weapon:${w.id}`);
    return out;
  }
  isUnlocked(kind: UnlockKind, id: string): boolean {
    return this.unlocks().has(`${kind}:${id}`);
  }
  unlockedIds(kind: UnlockKind): string[] {
    const p = `${kind}:`;
    return [...this.unlocks()].filter((u) => u.startsWith(p)).map((u) => u.slice(p.length));
  }

  // ---- upgrades (Marrow Gym) ---------------------------------------------------------------------------------
  upgradeLevel(id: string): number {
    return this.state.upgrades[id] ?? 0;
  }
  buyUpgrade(id: string): BuyResult {
    const u = this.meta.upgrades.get(id);
    if (!u) return { ok: false, reason: 'unknown' };
    if (!this.meets(u.requires)) return { ok: false, reason: 'locked' };
    const next = u.levels[this.upgradeLevel(id)];
    if (!next) return { ok: false, reason: 'maxed' };
    const missing = this.missing(next.cost);
    if (Object.keys(missing).length) return { ok: false, reason: 'cantAfford', missing };
    this.spend(next.cost);
    this.state.upgrades[id] = this.upgradeLevel(id) + 1;
    this.touch();
    return { ok: true };
  }
  /** Sum of every bought upgrade level per stat. The player adds these to base stats: maxHp +60, damage +0.3, ... */
  bonuses(): Bonuses {
    const out: Bonuses = { maxHp: 0, damage: 0, dashCharges: 0, dnaGain: 0 };
    for (const u of this.meta.upgrades.values()) out[u.stat] += u.perLevel * this.upgradeLevel(u.id);
    return out;
  }

  // ---- incursions --------------------------------------------------------------------------------------------
  /** An incursion is open when its requirement is met and, if a building level lists it, that level is reached. */
  incursionOpen(id: string): boolean {
    const inc = this.meta.incursions.get(id);
    if (!inc || !this.meets(inc.requires)) return false;
    const gated = [...this.meta.buildings.values()].some((b) => b.levels.some((l) => l.unlocks.includes(`incursion:${id}`)));
    return !gated || this.isUnlocked('incursion', id);
  }
  openIncursions(): string[] {
    // by difficulty so the body map and the pacing tests don't depend on file order
    return [...this.meta.incursions.values()]
      .filter((i) => this.incursionOpen(i.id))
      .sort((a, b) => a.difficulty - b.difficulty || a.id.localeCompare(b.id))
      .map((i) => i.id);
  }

  // ---- loadout -----------------------------------------------------------------------------------------------
  get loadout(): Readonly<Loadout> {
    return this.state.loadout;
  }
  /** Equip only what's unlocked. Secondary/special can be cleared with `null`. */
  equip(slot: 'weapon' | 'secondary' | 'special', id: string | null): boolean {
    if (id === null) {
      if (slot === 'weapon') return false;
      delete this.state.loadout[slot];
    } else {
      if (!this.isUnlocked(slot, id)) return false;
      this.state.loadout[slot] = id;
    }
    this.touch();
    return true;
  }

  // ---- runs --------------------------------------------------------------------------------------------------
  /** Settle a finished run: win keeps everything + boss loot, death keeps `keepOnDeath`; Mitochondrion pays out either way. */
  finishRun(report: RunReport): RunReward {
    const inc = this.meta.incursions.get(report.incursion);
    if (!inc) throw new Error(`unknown incursion "${report.incursion}"`);
    const kept: CostDef = {};
    for (const [r, n] of Object.entries(report.loot)) {
      const k = report.won ? n : Math.floor(n * this.meta.config.keepOnDeath);
      if (k > 0) kept[r] = k;
    }
    const boss = report.won ? { ...inc.bossLoot } : {};
    const produced = this.production();
    const total: CostDef = {};
    for (const part of [kept, boss, produced]) for (const [r, n] of Object.entries(part)) total[r] = (total[r] ?? 0) + n;
    for (const [r, n] of Object.entries(total)) this.state.resources[r] = this.resource(r) + n;
    this.state.runs += 1;
    if (report.won) this.state.wins[inc.id] = (this.state.wins[inc.id] ?? 0) + 1;
    this.touch();
    return { kept, boss, produced, total };
  }
  /** What the buildings pay out after a run, at their current levels. */
  production(): CostDef {
    const out: CostDef = {};
    for (const b of this.meta.buildings.values()) {
      const p = b.levels[this.buildingLevel(b.id)]?.produces;
      if (p) for (const [r, n] of Object.entries(p)) out[r] = (out[r] ?? 0) + n;
    }
    return out;
  }

  // ---- flags -------------------------------------------------------------------------------------------------
  flag(name: string): boolean {
    return this.state.flags[name] ?? false;
  }
  setFlag(name: string, value = true) {
    if (this.state.flags[name] === value) return;
    this.state.flags[name] = value;
    this.touch();
  }

  // ---- debug (kai's panel) -----------------------------------------------------------------------------------
  debugGive(amount = 100) {
    this.add(Object.fromEntries([...this.meta.resources.keys()].map((r) => [r, amount])));
  }
  debugUnlockAll() {
    for (const b of this.meta.buildings.values()) this.state.buildings[b.id] = b.levels.length - 1;
    for (const u of this.meta.upgrades.values()) this.state.upgrades[u.id] = u.levels.length;
    this.touch();
  }
  debugReset() {
    this.state = Town.freshState(this.meta);
    this.touch();
  }
}

/** Roll a run's resource budget from an incursion's loot table (inclusive ranges). */
export function rollRunLoot(meta: MetaContent, incursionId: string, rng: Rng = Math.random): CostDef {
  const inc = meta.incursions.get(incursionId);
  if (!inc) throw new Error(`unknown incursion "${incursionId}"`);
  const out: CostDef = {};
  for (const [r, [lo, hi]] of Object.entries(inc.loot)) {
    const n = lo + Math.floor(rng() * (hi - lo + 1));
    if (n > 0) out[r] = n;
  }
  return out;
}

/** Split a loot budget into `slots` drops (germs, nodes): the sum is exactly the budget. Empty drops are `{}`. */
export function spreadLoot(budget: CostDef, slots: number, rng: Rng = Math.random): CostDef[] {
  const drops: CostDef[] = Array.from({ length: Math.max(0, slots) }, () => ({}));
  if (!drops.length) return drops;
  for (const [r, n] of Object.entries(budget)) {
    for (let i = 0; i < n; i++) {
      const d = drops[Math.min(drops.length - 1, Math.floor(rng() * drops.length))]!;
      d[r] = (d[r] ?? 0) + 1;
    }
  }
  return drops;
}
