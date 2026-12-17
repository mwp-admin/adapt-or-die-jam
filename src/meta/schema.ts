// Zod schemas for data/meta/**: resources, buildings, incursions, weapons, upgrades, meta config.
// Strict like core: unknown fields are errors. docs/META_FORMAT.md explains them.
import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'ids are lowercase words: a-z, 0-9, _');
const count = z.number().int().min(0);

/** { oxygen: 10, iron: 2 }: keys are resource ids (checked against data/meta/resources on load). */
export const Cost = z.record(id, count.min(1));
export type CostDef = z.infer<typeof Cost>;

/** "building:level" (e.g. "bone_forge:1"): met when that building is at that level or higher. */
const requirement = z.string().regex(/^[a-z][a-z0-9_]*:\d+$/, 'requirements read "building_id:level", e.g. "tree:1"');

/** "kind:id": what a building level unlocks. Kinds are the ones the game knows how to equip or offer. */
export const UNLOCK_KINDS = ['weapon', 'secondary', 'special', 'adaptation', 'incursion'] as const;
export type UnlockKind = (typeof UNLOCK_KINDS)[number];
const unlock = z.string().regex(new RegExp(`^(${UNLOCK_KINDS.join('|')}):[a-z][a-z0-9_]*$`), `unlocks read "kind:id", kind is one of ${UNLOCK_KINDS.join(', ')}`);

export const RARITIES = ['common', 'uncommon', 'scarce'] as const;

export const Resource = z.strictObject({
  id,
  name: z.string().min(1),
  rarity: z.enum(RARITIES),
  /** crystal tint in the world and on the HUD */
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color is #rrggbb'),
});
export type ResourceDef = z.infer<typeof Resource>;

/** Level 0 is the ruin (cost must be empty); levels[i] is what it costs to reach level i. */
const BuildingLevel = z.strictObject({
  cost: Cost.default({}),
  unlocks: z.array(unlock).default([]),
  /** Granted to the stash after every run while the building is at this level (Mitochondrion). Not cumulative. */
  produces: Cost.optional(),
  /** Shown on the building panel. */
  text: z.string().optional(),
});

export const Building = z.strictObject({
  id,
  name: z.string().min(1),
  text: z.string().optional(),
  levels: z.array(BuildingLevel).min(2, 'a building needs level 0 (ruin) and at least level 1'),
});
export type BuildingDef = z.infer<typeof Building>;
export type BuildingLevelDef = z.infer<typeof BuildingLevel>;

export const Incursion = z.strictObject({
  id,
  name: z.string().min(1),
  biome: id,
  /** combat rooms before the boss room */
  rooms: z.number().int().min(1).max(8),
  enemies: z.array(id).min(1),
  boss: id,
  /** per run: resource -> [min, max] before the boss drop and Mitochondrion */
  loot: z.record(id, z.tuple([count, count]).refine(([a, b]) => a <= b, 'loot range must be [min, max]')),
  /** boss drops on a win, added on top of the run's loot */
  bossLoot: Cost.default({}),
  difficulty: z.number().int().min(1),
  requires: requirement.optional(),
  text: z.string().optional(),
});
export type IncursionDef = z.infer<typeof Incursion>;

export const Weapon = z.strictObject({
  id,
  name: z.string().min(1),
  /** skill ids in data/skills: combo steps on tap, alternate on hold */
  combo: z.array(id).min(1),
  hold: id.optional(),
  /** unlocked from the start (otherwise a building level must list `weapon:<id>` in unlocks) */
  starter: z.boolean().default(false),
  /** display + cross-check: the building level that lists this weapon in its unlocks */
  craft: z.strictObject({ building: id, level: z.number().int().min(1) }).optional(),
});
export type WeaponDef = z.infer<typeof Weapon>;

/** Player stats upgrades can change; src/meta/bonuses.ts sums them. The game applies them. */
export const BONUS_STATS = ['maxHp', 'damage', 'dashCharges', 'dnaGain'] as const;
export type BonusStat = (typeof BONUS_STATS)[number];

export const Upgrade = z.strictObject({
  id,
  name: z.string().min(1),
  /** building whose level gates buying it, e.g. "marrow_gym:1" */
  requires: requirement,
  stat: z.enum(BONUS_STATS),
  /** added to the stat per level bought: maxHp +20, damage +0.1 (= +10%), dashCharges +1, dnaGain +0.15 */
  perLevel: z.number(),
  /** levels[i].cost buys level i+1; length is the max level */
  levels: z.array(z.strictObject({ cost: Cost })).min(1),
});
export type UpgradeDef = z.infer<typeof Upgrade>;

export const MetaConfig = z.strictObject({
  id: z.literal('config'),
  /** fraction of run loot kept on death (win keeps all) */
  keepOnDeath: z.number().min(0).max(1),
  /** stash at a fresh save: enough for the first building after the first run */
  startResources: Cost.default({}),
  /** unlocks at a fresh save, e.g. ["weapon:sword"] */
  startUnlocks: z.array(unlock).default([]),
  /** loadout at a fresh save; ids must be unlocked */
  startLoadout: z.strictObject({ weapon: id, secondary: id.optional(), special: id.optional() }),
});
export type MetaConfigDef = z.infer<typeof MetaConfig>;

/** What a save file holds. Bump SAVE_VERSION and add a migration in save.ts when this changes. */
export const SAVE_VERSION = 1;
export const SaveData = z.strictObject({
  version: z.number().int(),
  resources: z.record(id, count),
  buildings: z.record(id, count),
  upgrades: z.record(id, count),
  loadout: z.strictObject({ weapon: id, secondary: id.optional(), special: id.optional() }),
  /** one-shot story/tutorial flags: { introSeen: true } */
  flags: z.record(z.string(), z.boolean()),
  /** incursion id -> times won; also how "completed" is read */
  wins: z.record(id, count),
  runs: count,
});
export type SaveDataT = z.infer<typeof SaveData>;
