// Stand-in Town for UI tests and for running the app before rex's Town lands on main.
// Same rules as src/meta/town.ts (spend on build, unlocks from levels, keep 100%/50%), minimal and in memory.
// Delete from main.ts once the real Town is wired; tests keep using it so the UI never depends on content files.
import type { BuildingDef, BuyResult, Cost, IncursionDef, ResourceDef, RunReport, RunReward, SlotKind, TownView, UnlockKind, UpgradeDef, WeaponDef } from './townApi';

const res = (id: string, name: string, rarity: ResourceDef['rarity'], color: string): [string, ResourceDef] => [id, { id, name, rarity, color }];

export const SAMPLE_META: TownView['meta'] = {
  resources: new Map([
    res('oxygen', 'Oxygen', 'common', '#6fc3ff'),
    res('glucose', 'Glucose', 'common', '#ffd23f'),
    res('iron', 'Iron', 'uncommon', '#c0583a'),
    res('calcium', 'Calcium', 'uncommon', '#f1ece0'),
    res('stem_crystal', 'Stem Crystal', 'scarce', '#c45cff'),
  ]),
  buildings: new Map<string, BuildingDef>([
    ['tree', { id: 'tree', name: 'Bloodstream Tree', text: 'Opens the body map. Upgrades unlock more incursions.', levels: [{ cost: {}, unlocks: [] }, { cost: {}, unlocks: ['incursion:lungs'] }, { cost: { oxygen: 20, calcium: 10 }, unlocks: ['incursion:gut'] }, { cost: { iron: 15, stem_crystal: 1 }, unlocks: ['incursion:bone_marrow'] }] }],
    ['bone_forge', { id: 'bone_forge', name: 'Bone Forge', text: 'Craft and upgrade weapons.', levels: [{ cost: {}, unlocks: [] }, { cost: { oxygen: 6, calcium: 2 }, unlocks: ['weapon:spear'] }, { cost: { calcium: 10, glucose: 20 }, unlocks: ['weapon:bow'] }, { cost: { iron: 15, stem_crystal: 1 }, unlocks: [] }] }],
    ['gene_lab', { id: 'gene_lab', name: 'Gene Lab', text: 'Unlock and equip skills.', levels: [{ cost: {}, unlocks: [] }, { cost: { oxygen: 10, iron: 4 }, unlocks: ['secondary:heavy_slam', 'special:cytokine_burst'] }, { cost: { glucose: 15, calcium: 8 }, unlocks: ['secondary:pseudopod_hook', 'special:engulf'] }, { cost: { stem_crystal: 2 }, unlocks: ['adaptation:rare_pool'] }] }],
    ['marrow_gym', { id: 'marrow_gym', name: 'Marrow Gym', text: 'Train your character.', levels: [{ cost: {}, unlocks: [] }, { cost: { glucose: 10, iron: 3 }, unlocks: [] }, { cost: { glucose: 20, iron: 8 }, unlocks: [] }] }],
    ['mitochondrion', { id: 'mitochondrion', name: 'Mitochondrion', text: 'Makes Oxygen and Glucose after every run.', levels: [{ cost: {}, unlocks: [] }, { cost: { iron: 4, calcium: 4 }, unlocks: [], produces: { oxygen: 2, glucose: 2 } }, { cost: { iron: 10, calcium: 10 }, unlocks: [], produces: { oxygen: 4, glucose: 4 } }] }],
  ]),
  incursions: new Map<string, IncursionDef>([
    ['lungs', { id: 'lungs', name: 'Lung Infection', biome: 'lungs', rooms: 2, enemies: ['chaser', 'spitter', 'bloater'], boss: 'spore_queen', loot: { oxygen: [3, 6], iron: [0, 2] }, bossLoot: { calcium: 2 }, difficulty: 1 }],
    ['gut', { id: 'gut', name: 'Gut Outbreak', biome: 'gut', rooms: 3, enemies: ['chaser', 'lobber', 'shelled'], boss: 'gut_worm', loot: { glucose: [4, 7], calcium: [0, 2] }, bossLoot: { iron: 3 }, difficulty: 2, requires: 'tree:2' }],
    ['bone_marrow', { id: 'bone_marrow', name: 'Marrow Siege', biome: 'marrow', rooms: 4, enemies: ['brute', 'shelled', 'spitter', 'lobber'], boss: 'marrow_colossus', loot: { iron: [3, 6], calcium: [2, 4], stem_crystal: [0, 1] }, bossLoot: { stem_crystal: 1 }, difficulty: 3, requires: 'tree:3' }],
  ]),
  weapons: new Map<string, WeaponDef>([
    ['sword', { id: 'sword', name: 'Sword', combo: ['sword_1'], hold: 'sword_spin', starter: true }],
    ['spear', { id: 'spear', name: 'Spear', combo: ['spear_1'], hold: 'spear_charge', starter: false, craft: { building: 'bone_forge', level: 1 } }],
    ['bow', { id: 'bow', name: 'Bow', combo: ['bow_1'], hold: 'bow_charge', starter: false, craft: { building: 'bone_forge', level: 2 } }],
  ]),
  upgrades: new Map<string, UpgradeDef>([
    ['membrane', { id: 'membrane', name: 'Membrane', requires: 'marrow_gym:1', stat: 'maxHp', perLevel: 20, levels: [{ cost: { glucose: 8 } }, { cost: { glucose: 14 } }, { cost: { glucose: 20, iron: 2 } }] }],
    ['enzymes', { id: 'enzymes', name: 'Enzymes', requires: 'marrow_gym:1', stat: 'damage', perLevel: 0.1, levels: [{ cost: { iron: 3 } }, { cost: { iron: 6 } }, { cost: { iron: 9, calcium: 4 } }] }],
    ['cilia', { id: 'cilia', name: 'Cilia', requires: 'marrow_gym:2', stat: 'dashCharges', perLevel: 1, levels: [{ cost: { calcium: 8 } }, { cost: { calcium: 14, stem_crystal: 1 } }] }],
  ]),
};

export interface FakeState {
  resources: Record<string, number>;
  buildings: Record<string, number>;
  upgrades: Record<string, number>;
  loadout: { weapon: string; secondary?: string; special?: string };
  flags: Record<string, boolean>;
}

export class FakeTown implements TownView {
  readonly meta = SAMPLE_META;
  state: FakeState;
  private listeners = new Set<() => void>();

  constructor(state: Partial<FakeState> = {}) {
    this.state = {
      resources: { oxygen: 12, calcium: 4 },
      buildings: { tree: 1, bone_forge: 0, gene_lab: 0, marrow_gym: 0, mitochondrion: 0 },
      upgrades: {},
      loadout: { weapon: 'sword' },
      flags: {},
      ...state,
    };
  }

  private touch() {
    this.listeners.forEach((f) => f());
  }
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  resource(id: string) {
    return this.state.resources[id] ?? 0;
  }
  give(c: Cost) {
    for (const [r, n] of Object.entries(c)) this.state.resources[r] = this.resource(r) + n;
    this.touch();
  }
  missing(cost: Cost): Cost {
    const out: Cost = {};
    for (const [r, n] of Object.entries(cost)) if (this.resource(r) < n) out[r] = n - this.resource(r);
    return out;
  }
  private spend(cost: Cost) {
    for (const [r, n] of Object.entries(cost)) this.state.resources[r] = this.resource(r) - n;
  }
  buildingLevel(id: string) {
    return this.state.buildings[id] ?? 0;
  }
  nextBuildingLevel(id: string) {
    return this.meta.buildings.get(id)?.levels[this.buildingLevel(id) + 1] ?? null;
  }
  upgradeBuilding(id: string): BuyResult {
    const next = this.nextBuildingLevel(id);
    if (!next) return { ok: false, reason: 'maxed' };
    const missing = this.missing(next.cost);
    if (Object.keys(missing).length) return { ok: false, reason: 'cantAfford', missing };
    this.spend(next.cost);
    this.state.buildings[id] = this.buildingLevel(id) + 1;
    this.touch();
    return { ok: true };
  }
  meets(req: string | undefined) {
    if (!req) return true;
    const [id, lvl] = req.split(':') as [string, string];
    return this.buildingLevel(id) >= Number(lvl);
  }
  private unlocks() {
    const out = new Set<string>(['weapon:sword']);
    for (const b of this.meta.buildings.values()) for (let i = 0; i <= this.buildingLevel(b.id); i++) for (const u of b.levels[i]?.unlocks ?? []) out.add(u);
    return out;
  }
  isUnlocked(kind: UnlockKind, id: string) {
    return this.unlocks().has(`${kind}:${id}`);
  }
  unlockedIds(kind: UnlockKind) {
    return [...this.unlocks()].filter((u) => u.startsWith(`${kind}:`)).map((u) => u.slice(kind.length + 1));
  }
  upgradeLevel(id: string) {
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
  incursionOpen(id: string) {
    const inc = this.meta.incursions.get(id);
    return !!inc && this.meets(inc.requires);
  }
  get loadout() {
    return this.state.loadout;
  }
  equip(slot: SlotKind, id: string | null) {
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
  production(): Cost {
    const out: Cost = {};
    for (const b of this.meta.buildings.values()) for (const [r, n] of Object.entries(b.levels[this.buildingLevel(b.id)]?.produces ?? {})) out[r] = (out[r] ?? 0) + n;
    return out;
  }
  finishRun(report: RunReport): RunReward {
    const inc = this.meta.incursions.get(report.incursion)!;
    const kept: Cost = {};
    for (const [r, n] of Object.entries(report.loot)) {
      const k = report.won ? n : Math.floor(n * 0.5);
      if (k > 0) kept[r] = k;
    }
    const boss = report.won ? { ...inc.bossLoot } : {};
    const produced = this.production();
    const total: Cost = {};
    for (const part of [kept, boss, produced]) for (const [r, n] of Object.entries(part)) total[r] = (total[r] ?? 0) + n;
    this.give(total);
    return { kept, boss, produced, total };
  }
  flag(name: string) {
    return this.state.flags[name] ?? false;
  }
  setFlag(name: string, value = true) {
    this.state.flags[name] = value;
    this.touch();
  }
}
