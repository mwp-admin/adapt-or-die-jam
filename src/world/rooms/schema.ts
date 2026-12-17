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
export const Obstacle = z.strictObject({ x: n, z: n, w: n.positive(), d: n.positive(), h: n.positive().default(2.5) });
export type ObstacleDef = z.infer<typeof Obstacle>;

/**
 * A floor hazard: hurts whatever stands on it, `damage` every `interval` seconds.
 * `acid` = pool (damage zone), `spikes` = spike membrane (contact damage). Same behaviour, different look; tune per entry.
 */
export const Hazard = z.strictObject({
  id,
  kind: z.enum(['acid', 'spikes']),
  x: n,
  z: n,
  w: n.positive(),
  d: n.positive(),
  damage: n.positive(),
  interval: n.positive().default(0.5),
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

export const Room = z.strictObject({
  id,
  kind: z.enum(['combat', 'boss']),
  /** playable half extents, centred on the origin (x right, z down the screen) */
  bounds: z.strictObject({ halfX: n.min(6), halfZ: n.min(5) }),
  /** walls on the camera side (south) stay low so the player is never hidden */
  wallHeight: n.positive().default(3.2),
  frontWallHeight: n.positive().default(0.9),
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
  /** 1-2 floor hazards per room */
  hazards: z.array(Hazard).max(2).default([]),
  /** breakable crates with loot */
  chests: z.array(Chest).max(2).default([]),
});
export type RoomDef = z.infer<typeof Room>;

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
  hazard: z.strictObject({ acid: color, spikes: color }),
  chest: color,
  background: color,
  fog: z.strictObject({ color, near: n.positive(), far: n.positive() }),
  ambient: z.strictObject({ color, intensity: n.min(0) }),
  sun: z.strictObject({ color, intensity: n.min(0), position: z.tuple([n, n, n]) }),
  /** combat room templates, used in order and cycled if the incursion has more rooms than this */
  rooms: z.array(id).min(1),
  bossRoom: id,
});
export type BiomeDef = z.infer<typeof Biome>;
