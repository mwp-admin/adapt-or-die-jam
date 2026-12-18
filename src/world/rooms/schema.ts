// Run-room and biome data. Strict zod: unknown fields are errors, like rex's schemas.
import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'snake_case id');
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'colour like #a8cdea');
const n = z.number().finite();
const point = z.strictObject({ x: n, z: n });

export const SIDES = ['north', 'south', 'east', 'west'] as const;
export type Side = (typeof SIDES)[number];

/** A gap in the wall. Locked doors are plugged until the room is cleared. */
export const Door = z.strictObject({
  id,
  side: z.enum(SIDES),
  /** along the wall from its centre: x for north/south, z for east/west */
  offset: n.default(0),
  width: n.min(2).default(4),
  role: z.enum(['entry', 'exit']),
});
export type DoorDef = z.infer<typeof Door>;

/** Axis-aligned block (centre + size). Pillars are just small blocks. */
export const Obstacle = z.strictObject({
  x: n,
  z: n,
  w: n.positive(),
  d: n.positive(),
  h: n.positive().default(2.5),
  /** only present when the incursion lists this feature (GDD 0.5); no feature = part of the room's base layout */
  feature: z.enum(['alveoli_pillar', 'pillar_lanes']).optional(),
});
export type ObstacleDef = z.infer<typeof Obstacle>;

/** Incursion `features` ids that place something in a room. A hazard's kind decides which one it belongs to. */
export const FEATURES = ['air_gust', 'alveoli_pillar', 'acid_pool', 'mucus_floor', 'bone_spike', 'pillar_lanes'] as const;
export type FeatureId = (typeof FEATURES)[number];

/** Which incursion feature switches a hazard kind on. */
export const HAZARD_FEATURE = { acid: 'acid_pool', spikes: 'bone_spike', gust: 'air_gust', mucus: 'mucus_floor' } as const;

/**
 * A floor zone. `acid` = pool, `spikes` = bone spikes (contact): hurt `damage` every `interval` s.
 * `gust` pushes whoever stands in it by `push` (m/s). `mucus` cuts traction to `grip` (0..1, 1 = normal).
 */
export const Hazard = z.strictObject({
  id,
  kind: z.enum(['acid', 'spikes', 'gust', 'mucus']),
  x: n,
  z: n,
  w: n.positive(),
  d: n.positive(),
  damage: n.min(0).default(0),
  interval: n.positive().default(0.5),
  push: point.optional(),
  grip: n.min(0.05).max(1).optional(),
});
export type HazardDef = z.infer<typeof Hazard>;

/** A breakable crate: solid until `hp` hits have landed, then it drops `loot` (resource id → amount) into the run's haul. */
export const Chest = z.strictObject({
  id,
  x: n,
  z: n,
  hp: n.positive().default(3),
  size: n.positive().default(1.4),
  loot: z.record(id, n.positive()),
});
export type ChestDef = z.infer<typeof Chest>;

/**
 * data/world/arena.json: the arena-wide knobs, applied to every room when the world loads.
 * `scale` stretches the layout linearly (floor area = scale squared): bounds, door offsets, spawns, nodes, hazards,
 * chests and obstacle positions. `obstacleScale` / `hazardScale` grow the obstacles' and hazard zones' own footprint (1 = as authored).
 * `wall.thickness` is the rim wall's depth in metres.
 */
export const Arena = z.strictObject({
  scale: n.min(1).max(3),
  obstacleScale: n.min(0.5).max(3).default(1),
  /** grows the hazard zones' own footprint (1 = as authored) */
  hazardScale: n.min(0.5).max(3).default(1),
  wall: z.strictObject({ thickness: n.min(0.2).max(2) }),
});
export type ArenaDef = z.infer<typeof Arena>;

export const Room = z.strictObject({
  id,
  kind: z.enum(['combat', 'boss']),
  /** playable half extents, centred on the origin (x right, z down the screen) */
  bounds: z.strictObject({ halfX: n.min(6), halfZ: n.min(5) }),
  /** walls on the camera side (south) stay low so the player is never hidden */
  wallHeight: n.positive().default(3.2),
  frontWallHeight: n.positive().default(0.9),
  /** rim wall depth; set for every room by data/world/arena.json (`wall.thickness`) */
  wallThickness: n.min(0.2).default(1),
  obstacles: z.array(Obstacle).default([]),
  doors: z.array(Door).min(2),
  spawns: z.strictObject({
    player: point,
    /** germ spawn points; in a boss room these are where its adds appear */
    enemies: z.array(point).min(1),
    boss: point.optional(),
  }),
  /** how many of `spawns.enemies` get used per visit: [min, max]. Default: all. */
  enemyCount: z.tuple([z.number().int().min(1), z.number().int().min(1)]).optional(),
  /** resource crystal spots; `rare` nodes hold the scarce crystal */
  nodes: z.array(z.strictObject({ x: n, z: n, rare: z.boolean().default(false) })).default([]),
  /** floor zones; which ones appear depends on the incursion's `features` */
  hazards: z.array(Hazard).max(4).default([]),
  /** breakable crates with loot */
  chests: z.array(Chest).max(2).default([]),
});
export type RoomDef = z.infer<typeof Room>;

/**
 * Scenery for a biome: `count` instances of one shape, drawn as a single InstancedMesh (one draw call).
 * `behind` = outside the north/east/west walls, tall enough to show over them. `floor` = flat patches on the free floor.
 * Placement is seeded by room + decor id, so a room always looks the same.
 */
export const Decor = z.strictObject({
  id,
  shape: z.enum(['sphere', 'cone', 'cylinder', 'box', 'octahedron']),
  zone: z.enum(['behind', 'floor']),
  count: z.number().int().min(1).max(60),
  color,
  /** 0..1 self-glow in the same colour */
  glow: n.min(0).max(1).default(0),
  /** footprint radius range, m */
  size: z.tuple([n.positive(), n.positive()]),
  /** height range, m */
  height: z.tuple([n.positive(), n.positive()]),
});
export type DecorDef = z.infer<typeof Decor>;

/** What the showcase Scene shows for this biome: its own room, the boss arena, and the features that switch hazards on. */
export const BiomeShowcase = z.strictObject({
  room: id,
  boss: id,
  features: z.array(z.enum(FEATURES)),
  /** no door gaps: the rim runs all the way round (the room is for looking at) */
  closed: z.boolean().default(false),
});
export type BiomeShowcaseDef = z.infer<typeof BiomeShowcase>;

<<<<<<< HEAD
/** Folded floor (brain gyri): lobes lit by colour + bump, grooves glow (`grooveAlt` takes `altShare` of them). `tile` = metres per texture tile. */
export const FloorFolds = z.strictObject({
  top: color,
  low: color,
  groove: color,
  grooveAlt: color,
  altShare: n.min(0).max(1).default(0.35),
  glow: n.min(0).default(1.4),
  bump: n.min(0).default(2),
  /** lobes per tile side: more = smaller lobes */
  cells: z.number().int().min(2).max(16).default(5),
  /** how far the groove network wanders (0 = straight cell edges), fraction of a tile */
  warp: n.min(0).max(0.5).default(0.12),
  /** groove width in cell units */
  grooveWidth: n.positive().max(0.6).default(0.14),
  tile: n.positive().default(14),
  resolution: z.number().int().min(64).max(1024).default(512),
  seed: z.number().int(),
});
export type FloorFoldsDef = z.infer<typeof FloorFolds>;

/** Rim wall drawn as chunky stone blocks that tile the wall's collider exactly. */
export const RimBlocks = z.strictObject({
  color,
  /** thin cap on top of every block: the bevel highlight */
  bevel: color,
  /** block length range along the wall, m */
  length: z.tuple([n.positive(), n.positive()]),
  /** 0..1: how much shorter than the full wall height a block may be */
  heightJitter: n.min(0).max(0.9).default(0.2),
  seed: z.number().int(),
});
export type RimBlocksDef = z.infer<typeof RimBlocks>;

/** A bare forking tree with glowing twigs and floor roots. `at` = position as a fraction of the room's half extents (1 = on the wall line). */
export const Tree = z.strictObject({
  at: z.tuple([n, n]),
  height: n.positive(),
  color,
  /** emissive twig colour */
  edge: color,
  glow: n.min(0).default(1.2),
  forks: z.number().int().min(2).max(4).default(2),
  depth: z.number().int().min(2).max(6).default(5),
  roots: z.number().int().min(0).max(8).default(5),
  seed: z.number().int(),
});
export type TreeDef = z.infer<typeof Tree>;
=======
/** Optional lighting rig on top of ambient/sun: the hemisphere's ground colour and the two coloured fill lights (rim, back). Without it the scene's own rig stays. */
export const BiomeLighting = z.strictObject({
  hemiGround: color.optional(),
  rim: z.strictObject({ color, intensity: n.min(0) }).optional(),
  back: z.strictObject({ color, intensity: n.min(0) }).optional(),
});
export type BiomeLightingDef = z.infer<typeof BiomeLighting>;

/** A flickering lightning bolt between two points (crown to crown): re-rolled `hz` times a second, with a spark burst at its midpoint. */
export const BiomeBolt = z.strictObject({
  from: z.tuple([n, n, n]),
  to: z.tuple([n, n, n]),
  /** path points; more = finer zigzag */
  segments: z.number().int().min(4).max(64).default(28),
  /** sideways zigzag, m (shrinks toward the ends) */
  jitter: n.positive().default(0.9),
  /** how far the middle sags (negative) or arches (positive), m */
  arch: n.default(-0.6),
  hz: n.positive().max(30).default(12),
  /** glow half-width and white core half-width, m */
  glow: n.positive().default(0.34),
  core: n.positive().default(0.07),
  color: color.default('#5ab8ff'),
  coreColor: color.default('#ffffff'),
  intensity: n.positive().default(1.5),
  /** short side branches per roll */
  forks: z.number().int().min(0).max(6).default(2),
  /** sparks thrown from the midpoint per strong roll (0 = none) */
  sparks: z.number().int().min(0).max(60).default(22),
});
export type BiomeBoltDef = z.infer<typeof BiomeBolt>;
>>>>>>> 70ff3a1 (WIP: biome lighting + bolt (Bolt.ts))

export const Biome = z.strictObject({
  id,
  name: z.string().min(1),
  floor: color,
  wall: color,
  obstacle: color,
  door: z.strictObject({ locked: color, open: color }),
  node: color,
  /** scarce-crystal node colour */
  rareNode: color,
  hazard: z.strictObject({ acid: color, spikes: color, gust: color, mucus: color }),
  chest: color,
  background: color,
  fog: z.strictObject({ color, near: n.positive(), far: n.positive() }),
  ambient: z.strictObject({ color, intensity: n.min(0) }),
  sun: z.strictObject({ color, intensity: n.min(0), position: z.tuple([n, n, n]) }),
  /** combat room templates, used in order and cycled if the incursion has more rooms than this */
  rooms: z.array(id).min(1),
  bossRoom: id,
  /** scenery, same for every room of this biome */
  decor: z.array(Decor).max(8).default([]),
  showcase: BiomeShowcase.optional(),
<<<<<<< HEAD
  /** optional special looks; without them the biome is plain block-out */
  floorFolds: FloorFolds.optional(),
  rimBlocks: RimBlocks.optional(),
  trees: z.array(Tree).max(4).default([]),
=======
  lighting: BiomeLighting.optional(),
  bolt: BiomeBolt.optional(),
>>>>>>> 70ff3a1 (WIP: biome lighting + bolt (Bolt.ts))
});
export type BiomeDef = z.infer<typeof Biome>;
