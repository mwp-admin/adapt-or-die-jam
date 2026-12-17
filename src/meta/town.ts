// The town's rules: stash, buildings, upgrades, blueprints, medicines, unlocks, loadout, run results.
// Pure state + methods (no DOM, no Three). Everything it decides comes from MetaContent (data/meta).
// UI and scenes call these methods and subscribe to `onChange`; they never edit `state` themselves.
import { Emitter } from '../core/events';
import type { MetaContent } from './loader';
import type { ArmorDef, BlueprintDef, BonusStat, CostDef, MedicineDef, SaveDataT, UnlockKind, WeaponDef } from './schema';
import { SAVE_VERSION } from './schema';

export type Loadout = SaveDataT['loadout'];
export type Bonuses = Record<BonusStat, number>;

export type BuyResult =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'maxed' | 'locked' | 'notFound' | 'cantAfford'; missing?: CostDef };

/** 'hidden' = not found yet (not shown in the lab), 'found' = can be built, 'built' = in the DNA pool. */
export type BlueprintStatus = 'hidden' | 'found' | 'built';

export interface RunReport {
  incursion: string;
  won: boolean;
  /** resources the player picked up during the run */
  loot: CostDef;
  /** blueprints picked up (elites, nodes). Kept even on death. The boss's own one is added by finishRun on a win. */
  blueprints?: string[];
  /** the boss that was fought; default is the one `bossFor(incursion)` rolled for this visit */
  boss?: string;
}

export interface RunReward {
  /** what went into the stash from the run's pickups */
  kept: CostDef;
  /** boss drop (win only) */
  boss: CostDef;
  /** building output (`produces`); no building uses it right now */
  produced: CostDef;
  /** blueprints found this run that were not found before (boss drops included) */
  blueprints: string[];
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
      blueprints: {},
      loadout: { ...c.startLoadout },
      flags: {},
      wins: {},
      runs: 0,
      visits: {},
      nextBoss: {},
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
  /** "armory:1" is met when that building is at level 1 or higher. */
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
    const out: Bonuses = { maxHp: 0, damage: 0, dashCharges: 0, dnaGain: 0, moveSpeed: 0 };
    for (const u of this.meta.upgrades.values()) out[u.stat] += u.perLevel * this.upgradeLevel(u.id);
    return out;
  }

  // ---- blueprints (Adaptation Lab) ---------------------------------------------------------------------------
  blueprintStatus(id: string): BlueprintStatus {
    const b = this.meta.blueprints.get(id);
    if (!b) return 'hidden';
    return b.starter ? 'built' : (this.state.blueprints[id] ?? 'hidden');
  }
  /** Every blueprint the lab panel lists: found or built, sorted by tier then name. Hidden ones are not shown. */
  blueprintList(): { def: BlueprintDef; status: 'found' | 'built'; locked: boolean }[] {
    return [...this.meta.blueprints.values()]
      .map((def) => ({ def, status: this.blueprintStatus(def.id) }))
      .filter((e): e is { def: BlueprintDef; status: 'found' | 'built' } => e.status !== 'hidden')
      .map((e) => ({ ...e, locked: !this.meets(e.def.requires) }))
      .sort((a, b) => a.def.tier - b.def.tier || a.def.name.localeCompare(b.def.name));
  }
  /** Mark a blueprint found (a drop). False when unknown or already found/built. Kept on death: it lives in the save. */
  findBlueprint(id: string): boolean {
    if (!this.meta.blueprints.has(id) || this.blueprintStatus(id) !== 'hidden') return false;
    this.state.blueprints[id] = 'found';
    this.touch();
    return true;
  }
  buildBlueprint(id: string): BuyResult {
    const b = this.meta.blueprints.get(id);
    if (!b) return { ok: false, reason: 'unknown' };
    const status = this.blueprintStatus(id);
    if (status === 'built') return { ok: false, reason: 'maxed' };
    if (status === 'hidden') return { ok: false, reason: 'notFound' };
    if (!this.meets(b.requires)) return { ok: false, reason: 'locked' };
    const missing = this.missing(b.cost);
    if (Object.keys(missing).length) return { ok: false, reason: 'cantAfford', missing };
    this.spend(b.cost);
    this.state.blueprints[id] = 'built';
    this.touch();
    return { ok: true };
  }
  private builtBlueprints(): BlueprintDef[] {
    return [...this.meta.blueprints.values()].filter((b) => this.blueprintStatus(b.id) === 'built');
  }
  /** Adaptation ids the run's DNA offer may draw from (starter pool + built blueprints). */
  adaptationPool(): string[] {
    return this.builtBlueprints().flatMap((b) => (b.adaptation ? [b.adaptation] : []));
  }
  /** Special skill ids a DNA pick may offer for the Q slot (built special blueprints). */
  specialPool(): string[] {
    return this.builtBlueprints().flatMap((b) => (b.special ? [b.special] : []));
  }
  /** A random blueprint that is not found yet (elite / node drop), lower tiers likelier. `tier` limits it to that tier. Null when nothing is left. */
  rollBlueprint(rng: Rng = Math.random, tier?: number): string | null {
    const left = [...this.meta.blueprints.values()].filter((b) => this.blueprintStatus(b.id) === 'hidden' && (tier === undefined || b.tier === tier));
    if (!left.length) return null;
    const weights = left.map((b) => 1 / b.tier);
    let r = rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < left.length; i++) {
      r -= weights[i]!;
      if (r < 0) return left[i]!.id;
    }
    return left[left.length - 1]!.id;
  }

  // ---- medicines (Medicine Lab) ------------------------------------------------------------------------------
  /** Substances researched so far: they can appear as pickups in runs. */
  researchedMedicines(): string[] {
    return this.unlockedIds('medicine');
  }
  /** Seconds a medicine lasts now: base duration x (1 + the Medicine Lab's `medicineDuration` boost). */
  medicineDuration(id: string): number {
    const m = this.meta.medicines.get(id);
    return m ? m.duration * (1 + this.boost('medicineDuration')) : 0;
  }
  medicine(id: string): MedicineDef | undefined {
    return this.meta.medicines.get(id);
  }
  /** Sum of the `boosts[name]` of every building at its current level (levels are not cumulative). */
  boost(name: string): number {
    let out = 0;
    for (const b of this.meta.buildings.values()) out += b.levels[this.buildingLevel(b.id)]?.boosts[name] ?? 0;
    return out;
  }

  // ---- bosses (rolled per visit) ----------------------------------------------------------------------------
  /** Bosses of the incursion's pool whose `requires` is met, in pool order. */
  unlockedBosses(incursion: string): string[] {
    return (this.meta.incursions.get(incursion)?.bosses ?? []).filter((b) => this.meets(this.meta.bossMeta.get(b)?.requires));
  }
  /**
   * The boss of this incursion's next visit. Rolled the first time it is asked (the body map card shows it before Go) and
   * kept in the save until the run is settled, so reopening the card never rerolls. A fresh visit 0 gets `firstBoss`.
   */
  bossFor(incursion: string, rng: Rng = Math.random): string | null {
    const inc = this.meta.incursions.get(incursion);
    if (!inc) return null;
    const pool = this.unlockedBosses(incursion);
    const kept = this.state.nextBoss[incursion];
    if (kept && pool.includes(kept)) return kept;
    const first = (this.state.visits[incursion] ?? 0) === 0 ? inc.firstBoss : undefined;
    const boss = first ?? pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
    if (!boss) return null;
    this.state.nextBoss[incursion] = boss;
    this.touch();
    return boss;
  }
  /** `bossFor` for views that only read (the incursion card): undefined when the incursion has no usable boss. */
  rolledBoss(incursion: string): string | undefined {
    return this.bossFor(incursion) ?? undefined;
  }
  /**
   * What a win against `boss` drops: its own blueprint, or one unfound blueprint of its tier. A tier boss falls back one tier
   * at a time when its tier has nothing left (or nothing yet), and drops one extra Stem Crystal when no tier has.
   */
  private bossDrop(boss: string, rng: Rng): { blueprint: string | null; extra: CostDef } {
    const m = this.meta.bossMeta.get(boss);
    if (!m) return { blueprint: null, extra: {} };
    if (m.blueprint) return { blueprint: m.blueprint, extra: {} };
    if (!m.blueprintTier) return { blueprint: null, extra: {} };
    for (let tier = m.blueprintTier; tier >= 1; tier--) {
      const found = this.rollBlueprint(rng, tier);
      if (found) return { blueprint: found, extra: {} };
    }
    return { blueprint: null, extra: { stem_crystal: 1 } };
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
    // by threat so the body map and the pacing tests don't depend on file order
    return [...this.meta.incursions.values()]
      .filter((i) => this.incursionOpen(i.id))
      .sort((a, b) => a.threat - b.threat || a.id.localeCompare(b.id))
      .map((i) => i.id);
  }

  // ---- loadout -----------------------------------------------------------------------------------------------
  get loadout(): Readonly<Loadout> {
    return this.state.loadout;
  }
  /** The weapon owns its primary and secondary skills (see WeaponDef). Specials are not equipped: they come from DNA picks. */
  weapon(): WeaponDef {
    return this.meta.weapons.get(this.state.loadout.weapon)!;
  }
  armor(): ArmorDef | undefined {
    const id = this.state.loadout.armor;
    return id ? this.meta.armor.get(id) : undefined;
  }
  /** Equip only what's unlocked. Armor can be cleared with `null`; a weapon is always equipped. */
  equip(slot: 'weapon' | 'armor', id: string | null): boolean {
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
  /** Settle a finished run: win keeps everything + boss loot + the boss's blueprints, death keeps `keepOnDeath` of the resources and all blueprints found. */
  finishRun(report: RunReport, rng: Rng = Math.random): RunReward {
    const inc = this.meta.incursions.get(report.incursion);
    if (!inc) throw new Error(`unknown incursion "${report.incursion}"`);
    const kept: CostDef = {};
    for (const [r, n] of Object.entries(report.loot)) {
      const k = report.won ? n : Math.floor(n * this.meta.config.keepOnDeath);
      if (k > 0) kept[r] = k;
    }
    const boss = report.won ? { ...inc.bossLoot } : {};
    const produced = this.production();
    const bossId = report.boss ?? this.bossFor(inc.id, rng);
    const { blueprint: drop, extra } = report.won && bossId ? this.bossDrop(bossId, rng) : { blueprint: null, extra: {} };
    for (const [r, n] of Object.entries(extra)) boss[r] = (boss[r] ?? 0) + n; // the no-blueprint fallback pays out with the boss loot
    const total: CostDef = {};
    for (const part of [kept, boss, produced]) for (const [r, n] of Object.entries(part)) total[r] = (total[r] ?? 0) + n;
    for (const [r, n] of Object.entries(total)) this.state.resources[r] = this.resource(r) + n;
    const blueprints = [...(report.blueprints ?? []), ...(drop ? [drop] : [])].filter((b, i, all) => all.indexOf(b) === i && this.findBlueprint(b));
    this.state.runs += 1;
    this.state.visits[inc.id] = (this.state.visits[inc.id] ?? 0) + 1;
    delete this.state.nextBoss[inc.id];
    if (report.won) this.state.wins[inc.id] = (this.state.wins[inc.id] ?? 0) + 1;
    this.touch();
    return { kept, boss, produced, blueprints, total };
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
    for (const b of this.meta.blueprints.values()) this.state.blueprints[b.id] = 'built';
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
