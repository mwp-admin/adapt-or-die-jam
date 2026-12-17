// What the UI needs from rex's Town (src/meta/town.ts). Structural on purpose: the real `Town` satisfies it,
// and tests pass a small fake. When rex's API changes, this file is the one place the UI has to follow.
export type Cost = Record<string, number>;

export interface ResourceDef {
  id: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'scarce';
  color: string;
}
export interface BuildingLevelDef {
  cost: Cost;
  unlocks: string[];
  produces?: Cost;
  text?: string;
}
export interface BuildingDef {
  id: string;
  name: string;
  text?: string;
  levels: BuildingLevelDef[];
}
export interface IncursionDef {
  id: string;
  name: string;
  biome: string;
  rooms: number;
  /** GDD 0.5: no enemy list; the encounter picks families filtered by `threat` */
  enemies?: string[];
  /** legacy single boss; GDD 0.5 uses the `bosses` pool and a per-visit roll */
  boss?: string;
  bosses?: string[];
  firstBoss?: string;
  threat?: number;
  features?: string[];
  loot: Record<string, [number, number]>;
  bossLoot: Cost;
  difficulty?: number;
  requires?: string;
  text?: string;
}
export interface WeaponDef {
  id: string;
  name: string;
  combo: string[];
  hold?: string;
  secondary: string;
  secondaryHold?: string;
  starter: boolean;
  craft?: { building: string; level: number };
}
export interface ArmorDef {
  id: string;
  name: string;
  tier: number;
  /** multiplier on incoming damage: 0.85 = -15% */
  damageTaken: number;
  thorns?: number;
  text?: string;
}
export interface BlueprintDef {
  id: string;
  name: string;
  tier: number;
  adaptation?: string;
  special?: string;
  cost: Cost;
  requires?: string;
  starter: boolean;
  text?: string;
}
export interface MedicineDef {
  id: string;
  name: string;
  duration: number;
  color?: string;
  text?: string;
}
export interface UpgradeDef {
  id: string;
  name: string;
  requires: string;
  stat: string;
  perLevel: number;
  levels: { cost: Cost }[];
}

export type BuyResult =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'maxed' | 'locked' | 'notFound' | 'cantAfford'; missing?: Cost };

export type SlotKind = 'weapon' | 'armor';
export type UnlockKind = SlotKind | 'medicine' | 'incursion';

export interface RunReward {
  kept: Cost;
  boss: Cost;
  produced: Cost;
  /** blueprint ids found this run that were new */
  blueprints?: string[];
  total: Cost;
}

export interface TownView {
  meta: {
    resources: ReadonlyMap<string, ResourceDef>;
    buildings: ReadonlyMap<string, BuildingDef>;
    incursions: ReadonlyMap<string, IncursionDef>;
    weapons: ReadonlyMap<string, WeaponDef>;
    upgrades: ReadonlyMap<string, UpgradeDef>;
    armor: ReadonlyMap<string, ArmorDef>;
    blueprints: ReadonlyMap<string, BlueprintDef>;
    medicines: ReadonlyMap<string, MedicineDef>;
  };
  resource(id: string): number;
  missing(cost: Cost): Cost;
  buildingLevel(id: string): number;
  nextBuildingLevel(id: string): BuildingLevelDef | null;
  upgradeBuilding(id: string): BuyResult;
  meets(requirement: string | undefined): boolean;
  isUnlocked(kind: UnlockKind, id: string): boolean;
  unlockedIds(kind: UnlockKind): string[];
  upgradeLevel(id: string): number;
  buyUpgrade(id: string): BuyResult;
  incursionOpen(id: string): boolean;
  /** this visit's rolled boss for an incursion (rex's per-visit roll); absent -> first of the pool / legacy `boss` */
  rolledBoss?(incursionId: string): string | undefined;
  readonly loadout: Readonly<{ weapon: string; armor?: string }>;
  equip(slot: SlotKind, id: string | null): boolean;
  production(): Cost;
  blueprintList(): { def: BlueprintDef; status: 'found' | 'built'; locked: boolean }[];
  buildBlueprint(id: string): BuyResult;
  medicineDuration(id: string): number;
  boost(name: string): number;
  finishRun(report: RunReport): RunReward;
  flag(name: string): boolean;
  setFlag(name: string, value?: boolean): void;
  onChange(fn: () => void): () => void;
}

export interface RunReport {
  incursion: string;
  won: boolean;
  loot: Cost;
  blueprints?: string[];
  boss?: string;
}
