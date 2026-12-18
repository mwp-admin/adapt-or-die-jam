// Zod schemas for data/meta/**: resources, buildings, incursions, weapons, armor, upgrades, blueprints, medicines, meta config.
// Strict like core: unknown fields are errors. docs/META_FORMAT.md explains them.
import { z } from 'zod';
import { Rule } from '../core/content/schema';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'ids are lowercase words: a-z, 0-9, _');
const count = z.number().int().min(0);

/** { oxygen: 10, iron: 2 }: keys are resource ids (checked against data/meta/resources on load). */
export const Cost = z.record(id, count.min(1));
export type CostDef = z.infer<typeof Cost>;

/** "building:level" (e.g. "armory:1"): met when that building is at that level or higher. */
const requirement = z.string().regex(/^[a-z][a-z0-9_]*:\d+$/, 'requirements read "building_id:level", e.g. "tree:1"');

/** "kind:id": what a building level unlocks. Kinds are the ones the game knows how to equip or offer. */
export const UNLOCK_KINDS = ['weapon', 'armor', 'medicine', 'incursion'] as const;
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
  /** Granted to the stash after every run while the building is at this level. Not cumulative. No building uses it right now. */
  produces: Cost.optional(),
  /** Named multipliers this level adds, read with `Town.boost(name)`: { medicineDuration: 0.5 } = +50%. Not cumulative: the current level's value. */
  boosts: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/, "boost names are camelCase words"), z.number()).default({}),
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
  /** combat rooms before the boss room (the old room-by-room run; a `level` replaces it) */
  rooms: z.number().int().min(1).max(8),
  /** GDD 0.7: a run is ONE generated level (atlas, src/world/level). chambers/branches are [min, max]; `packs` = how many germ packs the level holds (vex's rollPacks) */
  level: z
    .strictObject({
      chambers: z.tuple([z.number().int().min(2).max(8), z.number().int().min(2).max(8)]).refine(([a, b]) => a <= b, 'chambers must be [min, max]'),
      branches: z.tuple([z.number().int().min(0).max(3), z.number().int().min(0).max(3)]).refine(([a, b]) => a <= b, 'branches must be [min, max]'),
      packs: z.number().int().min(1).max(30).optional(),
    })
    .optional(),
  /** GDD 0.5: the encounter picks families by `threat`, so the body part lists no enemies. Legacy: kept optional. */
  enemies: z.array(id).default([]),
  /** how far up the germ tiers it reaches: 1 = tier 1 only, 2 adds tier 2, 3+ all tiers and more elites */
  threat: z.number().int().min(1),
  /** environment features of the arena (air_gust, acid_pool ...): rooms and hazards read them */
  features: z.array(id).default([]),
  /** boss pool in unlock order: one is rolled per visit from those whose data/meta/bosses entry is met (GDD 5.1) */
  bosses: z.array(id).min(1),
  /** the boss of the first visit, whatever the roll (the first Lungs visit is always the Colony Colossus) */
  firstBoss: id.optional(),
  /** per run: resource -> [min, max] before the boss drop */
  loot: z.record(id, z.tuple([count, count]).refine(([a, b]) => a <= b, 'loot range must be [min, max]')),
  /** boss drops on a win, added on top of the run's loot */
  bossLoot: Cost.default({}),
  requires: requirement.optional(),
  text: z.string().optional(),
});
export type IncursionDef = z.infer<typeof Incursion>;

/**
 * What a boss means to the town (data/meta/bosses/<id>.json; the fight itself is data/bosses/<id>.json).
 * The blueprint belongs to the boss, not to the body part: whichever incursion it is fought in, a win drops it.
 */
export const BossMeta = z
  .strictObject({
    id,
    /** the blueprint this boss always drops on a win (when not found yet) */
    blueprint: id.optional(),
    /** or: one blueprint of this tier that is not found yet (rolled) */
    blueprintTier: z.number().int().min(1).max(3).optional(),
    /** building level that puts the boss in the per-visit roll, e.g. "tree:1"; none = from the start */
    requires: requirement.optional(),
  })
  .refine((b) => Number(b.blueprint !== undefined) + Number(b.blueprintTier !== undefined) === 1, { message: 'set exactly one of "blueprint" or "blueprintTier"' });
export type BossMetaDef = z.infer<typeof BossMeta>;

export const Weapon = z.strictObject({
  id,
  name: z.string().min(1),
  /** skill ids in data/skills: combo steps on tap, alternate on hold */
  combo: z.array(id).min(1),
  hold: id.optional(),
  /** the weapon owns its secondary (RMB): tap skill, and the charged skill on hold */
  secondary: id,
  secondaryHold: id.optional(),
  /** unlocked from the start (otherwise a building level must list `weapon:<id>` in unlocks) */
  starter: z.boolean().default(false),
  /** display + cross-check: the building level that lists this weapon in its unlocks */
  craft: z.strictObject({ building: id, level: z.number().int().min(1) }).optional(),
});
export type WeaponDef = z.infer<typeof Weapon>;

/** Armor: one slot, crafted at the Armory (a building level lists `armor:<id>` in its unlocks). The game applies the numbers. */
export const Armor = z.strictObject({
  id,
  name: z.string().min(1),
  tier: z.number().int().min(1).max(3),
  /** multiplier on damage taken: 0.85 = -15% */
  damageTaken: z.number().min(0).max(1),
  /** attackers take this much damage when they hit you (Spiked Membrane) */
  thorns: z.number().min(0).default(0),
  text: z.string().optional(),
});
export type ArmorDef = z.infer<typeof Armor>;

/**
 * A blueprint is an adaptation (or a special skill) you don't own yet. Found in runs (boss drop, elites, nodes),
 * built at home for `cost`, then it joins the DNA pick pool of every run. Kept on death. `starter` ones are built from the start.
 */
export const Blueprint = z
  .strictObject({
    id,
    name: z.string().min(1),
    /** 1 common, 2 rare, 3 exotic (display; the gate is `requires`) */
    tier: z.number().int().min(1).max(3),
    /** exactly one of: the core adaptation id it adds to the DNA pool, or the special skill that fills Q for the run */
    adaptation: id.optional(),
    special: id.optional(),
    cost: Cost.default({}),
    /** "adaptation_lab:2": the building level needed to build it */
    requires: requirement.optional(),
    starter: z.boolean().default(false),
    text: z.string().optional(),
  })
  .refine((b) => Number(b.adaptation !== undefined) + Number(b.special !== undefined) === 1, { message: 'set exactly one of "adaptation" or "special"' })
  .refine((b) => b.starter || Object.keys(b.cost).length > 0, { message: 'a blueprint you build needs a cost (or set "starter": true)', path: ['cost'] });
export type BlueprintDef = z.infer<typeof Blueprint>;

/** A timed buff. `rules` are core Mod rules (docs/DATA_FORMAT.md §7) applied to the player for `duration` seconds, then removed. */
export const Medicine = z.strictObject({
  id,
  name: z.string().min(1),
  /** seconds, before Medicine Lab boosts */
  duration: z.number().positive(),
  rules: z.array(Rule).min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color is #rrggbb').optional(),
  text: z.string().optional(),
});
export type MedicineDef = z.infer<typeof Medicine>;

/** Player stats upgrades can change; src/meta/bonuses.ts sums them. The game applies them. */
export const BONUS_STATS = ['maxHp', 'damage', 'dashCharges', 'dnaGain', 'moveSpeed'] as const;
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

export const Loadout = z.strictObject({ weapon: id, armor: id.optional() });

export const MetaConfig = z.strictObject({
  id: z.literal('config'),
  /** fraction of run loot kept on death (win keeps all) */
  keepOnDeath: z.number().min(0).max(1),
  /** stash at a fresh save: enough for the first building after the first run */
  startResources: Cost.default({}),
  /** unlocks at a fresh save, e.g. ["weapon:sword"] */
  startUnlocks: z.array(unlock).default([]),
  /** loadout at a fresh save; ids must be unlocked */
  startLoadout: Loadout,
});
export type MetaConfigDef = z.infer<typeof MetaConfig>;

/** What a save file holds. Bump SAVE_VERSION and add a migration in save.ts when this changes. */
export const SAVE_VERSION = 3;
export const SaveData = z.strictObject({
  version: z.number().int(),
  resources: z.record(id, count),
  buildings: z.record(id, count),
  upgrades: z.record(id, count),
  loadout: Loadout,
  /** blueprint id -> 'found' (in the lab's list, not built) or 'built' (in the DNA pool). Starter blueprints are not stored. */
  blueprints: z.record(id, z.enum(['found', 'built'])),
  /** one-shot story/tutorial flags: { introSeen: true } */
  flags: z.record(z.string(), z.boolean()),
  /** incursion id -> times won; also how "completed" is read */
  wins: z.record(id, count),
  runs: count,
  /** incursion id -> finished runs there; the first visit gets the incursion's `firstBoss` */
  visits: z.record(id, count),
  /** incursion id -> the boss rolled for the next visit. Kept so reopening the card (or reloading) shows the same boss. */
  nextBoss: z.record(id, id),
});
export type SaveDataT = z.infer<typeof SaveData>;
