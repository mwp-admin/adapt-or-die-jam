// The level generator: one seeded level per incursion visit, built from the room templates (the chamber kit).
// Pure data in, pure data out (no Three.js). A level = chambers joined by corridors, a winding main path from the
// entrance to the boss chamber, and a few dead-end branches. Everything is in world metres, the start chamber at (0, 0).
import type { Box } from '../../scenes/collide';
import { resolveRoom } from '../rooms/features';
import type { WorldContent } from '../rooms/loader';
import type { ChestDef, HazardDef, ObstacleDef, RoomDef } from '../rooms/schema';
import { between, hash, rng, shuffle } from './rng';
import { buildWalls, inRect, rectBox, type Rect, type Wall } from './walls';
import { validateLevel } from './validate';

/** `level` in data/meta/incursions/*.json. `packs` = how many germ packs the level holds (vex's rollPacks; default: one per chamber). */
export interface LevelSpec {
  /** chambers on the main path before the boss chamber, the start chamber included: [min, max] */
  chambers: readonly [number, number];
  /** dead-end side chambers (chests, nodes): [min, max] */
  branches: readonly [number, number];
  packs?: number | undefined;
}

export type ChamberKind = 'start' | 'combat' | 'branch' | 'boss';

export interface Chamber {
  id: string;
  kind: ChamberKind;
  /** the room template this chamber is built from */
  template: string;
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  /** 0..1 how far along the main path (a branch has its parent's) */
  section: number;
  onPath: boolean;
  /** grid cell, for tools and tests */
  cell: { gx: number; gz: number };
}

/** A free floor spot for a germ pack. */
export interface Slot {
  x: number;
  z: number;
  chamber: string;
  section: number;
  branch: boolean;
}

export interface Corridor {
  from: string;
  to: string;
  rect: Rect;
}

export interface LevelDef {
  seed: number;
  biome: string;
  chambers: Chamber[];
  corridors: Corridor[];
  /** every walkable rectangle: chambers + corridors */
  floors: Rect[];
  walls: Wall[];
  /** rim wall depth (data/world/arena.json) */
  wallThickness: number;
  obstacles: (ObstacleDef & { chamber: string })[];
  hazards: HazardDef[];
  chests: ChestDef[];
  nodes: { x: number; z: number; rare: boolean; chamber: string }[];
  slots: Slot[];
  playerSpawn: { x: number; z: number };
  bossChamber: string;
  bossSpawn: { x: number; z: number };
  /** the plug in the corridor into the boss chamber: open until the player is inside, then it seals */
  gate: Box;
  /** inside the boss chamber, beyond this rectangle the gate seals */
  sealRect: Rect;
  /** the exit pad at the far side of the boss chamber, live once the boss is dead */
  exitPad: Box;
  /** overall rectangle of the level incl. walls (the camera stays inside it) */
  bounds: Rect;
  spec: LevelSpec;
}

export const CORRIDOR_WIDTH = 4;
export const CORRIDOR_LENGTH = 10;
const LANE_DEPTH = 4.5; // clear space inside a chamber in front of each corridor mouth
const MAX_GX = 2; // the path stays inside this many columns either side of the start
const ATTEMPTS = 24;

type Dir = 'north' | 'south' | 'east' | 'west';
const DIRS: Record<Dir, { dx: number; dz: number; opposite: Dir }> = {
  north: { dx: 0, dz: -1, opposite: 'south' },
  south: { dx: 0, dz: 1, opposite: 'north' },
  east: { dx: 1, dz: 0, opposite: 'west' },
  west: { dx: -1, dz: 0, opposite: 'east' },
};
/** the main path never goes south: the camera looks north, a path that climbs the screen reads best */
const PATH_DIRS: Dir[] = ['north', 'east', 'west'];

interface Cell {
  gx: number;
  gz: number;
}
const key = (c: Cell) => `${c.gx},${c.gz}`;

const dirBetween = (a: Cell, b: Cell): Dir => (b.gx > a.gx ? 'east' : b.gx < a.gx ? 'west' : b.gz < a.gz ? 'north' : 'south');

/** Walk `len` cells from (0,0) without crossing itself (depth-first, random turns). */
function walkPath(len: number, rand: () => number): Cell[] | null {
  const path: Cell[] = [{ gx: 0, gz: 0 }];
  const seen = new Set([key(path[0]!)]);
  const step = (): boolean => {
    if (path.length === len) return true;
    const at = path[path.length - 1]!;
    const last = path.length > 1 ? dirBetween(path[path.length - 2]!, at) : null;
    // turn rather than run on: the same direction as the last step is tried last, so the path winds
    const order = shuffle(PATH_DIRS, rand).sort((a, b) => Number(a === last) - Number(b === last));
    for (const d of order) {
      const next = { gx: at.gx + DIRS[d].dx, gz: at.gz + DIRS[d].dz };
      if (Math.abs(next.gx) > MAX_GX || seen.has(key(next))) continue;
      path.push(next);
      seen.add(key(next));
      if (step()) return true;
      path.pop();
      seen.delete(key(next));
    }
    return false;
  };
  return step() ? path : null;
}


interface Placed {
  chamber: Chamber;
  room: RoomDef;
  mirror: boolean;
}

/**
 * Generate the level of one visit. Same seed, same level. Walks up to ATTEMPTS derived seeds until one passes
 * `validateLevel` (everything reachable), so a bad roll is never played.
 */
export function generateLevel(world: WorldContent, biomeId: string, spec: LevelSpec, features: readonly string[] | undefined, seed: number): LevelDef {
  let lastErrors: string[] = [];
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const level = build(world, biomeId, spec, features, (seed + attempt * 7919) >>> 0);
    if (!level) continue;
    lastErrors = validateLevel(level);
    if (lastErrors.length === 0) return { ...level, seed: (seed + attempt * 7919) >>> 0 };
  }
  throw new Error(`generateLevel: no valid level for biome "${biomeId}" seed ${seed}: ${lastErrors.join('; ') || 'no path fits'}`);
}

function build(world: WorldContent, biomeId: string, spec: LevelSpec, features: readonly string[] | undefined, seed: number): LevelDef | null {
  const biome = world.biomes.get(biomeId);
  if (!biome) throw new Error(`generateLevel: unknown biome "${biomeId}"`);
  const rand = rng(seed ^ hash(biomeId));
  const templates = biome.rooms.map((id) => world.rooms.get(id)!);
  const bossTemplate = world.rooms.get(biome.bossRoom)!;
  const wallT = world.arena.wall.thickness;

  // 1. the main path and the dead ends
  const pathLen = between(rand, spec.chambers) + 1; // + the boss chamber
  const path = walkPath(Math.max(2, pathLen), rand);
  if (!path) return null;
  const used = new Set(path.map(key));
  const branches: { cell: Cell; parent: number; dir: Dir }[] = [];
  const wantBranches = between(rand, spec.branches);
  for (const parent of shuffle([...Array(path.length - 2).keys()].map((i) => i + 1), rand)) {
    if (branches.length >= wantBranches) break;
    const at = path[parent]!;
    const dir = shuffle(Object.keys(DIRS) as Dir[], rand).find((d) => {
      const c = { gx: at.gx + DIRS[d].dx, gz: at.gz + DIRS[d].dz };
      return !used.has(key(c)) && Math.abs(c.gx) <= MAX_GX + 1;
    });
    if (!dir) continue;
    const cell = { gx: at.gx + DIRS[dir].dx, gz: at.gz + DIRS[dir].dz };
    used.add(key(cell));
    branches.push({ cell, parent, dir });
  }

  // 2. pick a template per cell and size the grid so every chamber fits its cell plus a corridor
  const pick = (): RoomDef => resolveRoom(templates[Math.floor(rand() * templates.length)]!, features);
  const placed: Placed[] = [];
  const cellCenter = (c: Cell, pitchX: number, pitchZ: number) => ({ cx: c.gx * pitchX, cz: c.gz * pitchZ });
  const rooms: { cell: Cell; kind: ChamberKind; room: RoomDef; section: number; onPath: boolean }[] = [];
  path.forEach((cell, i) => {
    const last = i === path.length - 1;
    rooms.push({
      cell,
      kind: last ? 'boss' : i === 0 ? 'start' : 'combat',
      room: last ? resolveRoom(bossTemplate, features) : pick(),
      section: i / (path.length - 1),
      onPath: true,
    });
  });
  branches.forEach((b) => rooms.push({ cell: b.cell, kind: 'branch', room: pick(), section: b.parent / (path.length - 1), onPath: false }));
  const pitchX = 2 * Math.max(...rooms.map((r) => r.room.bounds.halfX)) + CORRIDOR_LENGTH;
  const pitchZ = 2 * Math.max(...rooms.map((r) => r.room.bounds.halfZ)) + CORRIDOR_LENGTH;
  rooms.forEach((r, i) => {
    const { cx, cz } = cellCenter(r.cell, pitchX, pitchZ);
    const id = r.kind === 'boss' ? 'boss' : r.kind === 'start' ? 'start' : `${r.kind === 'branch' ? 'branch' : 'c'}${i}`;
    placed.push({
      chamber: { id, kind: r.kind, template: r.room.id, cx, cz, halfX: r.room.bounds.halfX, halfZ: r.room.bounds.halfZ, section: r.section, onPath: r.onPath, cell: r.cell },
      room: r.room,
      mirror: r.kind !== 'start' && rand() < 0.5,
    });
  });
  const at = (c: Cell) => placed.find((p) => p.chamber.cell.gx === c.gx && p.chamber.cell.gz === c.gz)!;

  // 3. corridors: main path, then branches
  const links: { a: Placed; b: Placed; dir: Dir }[] = [];
  for (let i = 0; i + 1 < path.length; i++) links.push({ a: at(path[i]!), b: at(path[i + 1]!), dir: dirBetween(path[i]!, path[i + 1]!) });
  branches.forEach((br) => links.push({ a: at(path[br.parent]!), b: at(br.cell), dir: br.dir }));

  const corridors: Corridor[] = [];
  const lanes: Rect[] = []; // clear zones inside chambers (corridor mouths, the exit pad)
  let gate: Box | null = null;
  const cw = CORRIDOR_WIDTH / 2;
  for (const { a, b, dir } of links) {
    const A = a.chamber;
    const B = b.chamber;
    let rect: Rect;
    if (dir === 'east') rect = { x0: A.cx + A.halfX, x1: B.cx - B.halfX, z0: A.cz - cw, z1: A.cz + cw };
    else if (dir === 'west') rect = { x0: B.cx + B.halfX, x1: A.cx - A.halfX, z0: A.cz - cw, z1: A.cz + cw };
    else if (dir === 'north') rect = { z0: B.cz + B.halfZ, z1: A.cz - A.halfZ, x0: A.cx - cw, x1: A.cx + cw };
    else rect = { z0: A.cz + A.halfZ, z1: B.cz - B.halfZ, x0: A.cx - cw, x1: A.cx + cw };
    corridors.push({ from: A.id, to: B.id, rect });
    for (const [c, side] of [[A, dir], [B, DIRS[dir].opposite]] as const) {
      const w = cw + 0.8;
      lanes.push(
        side === 'east' ? { x0: c.cx + c.halfX - LANE_DEPTH, x1: c.cx + c.halfX, z0: c.cz - w, z1: c.cz + w }
        : side === 'west' ? { x0: c.cx - c.halfX, x1: c.cx - c.halfX + LANE_DEPTH, z0: c.cz - w, z1: c.cz + w }
        : side === 'north' ? { x0: c.cx - w, x1: c.cx + w, z0: c.cz - c.halfZ, z1: c.cz - c.halfZ + LANE_DEPTH }
        : { x0: c.cx - w, x1: c.cx + w, z0: c.cz + c.halfZ - LANE_DEPTH, z1: c.cz + c.halfZ },
      );
    }
    if (B.kind === 'boss') {
      // the plug sits in the corridor, flush against the boss chamber's wall line
      const t = wallT / 2;
      gate =
        dir === 'east' ? { x: rect.x1 - t, z: A.cz, hx: t, hz: cw }
        : dir === 'west' ? { x: rect.x0 + t, z: A.cz, hx: t, hz: cw }
        : { x: A.cx, z: rect.z0 + t, hx: cw, hz: t };
    }
  }
  const boss = placed.find((p) => p.chamber.kind === 'boss')!.chamber;
  if (!gate) return null;
  const exitPad: Box = { x: boss.cx, z: boss.cz - boss.halfZ + 1.4, hx: 2.5, hz: 0.9 };
  lanes.push({ x0: exitPad.x - exitPad.hx - 0.8, x1: exitPad.x + exitPad.hx + 0.8, z0: exitPad.z - exitPad.hz - 0.8, z1: exitPad.z + exitPad.hz + 1.2 });

  // 4. fill each chamber from its template (mirrored sometimes), moved to its place
  const touches = (r: Rect, x: number, z: number, hx: number, hz: number) => x + hx > r.x0 && x - hx < r.x1 && z + hz > r.z0 && z - hz < r.z1;
  const obstacles: LevelDef['obstacles'] = [];
  const hazards: HazardDef[] = [];
  const chests: ChestDef[] = [];
  const nodes: LevelDef['nodes'] = [];
  const slots: Slot[] = [];
  placed.forEach(({ chamber: c, room, mirror }) => {
    const mx = (x: number) => c.cx + (mirror ? -x : x);
    const mz = (z: number) => c.cz + z;
    for (const o of room.obstacles) {
      const x = mx(o.x);
      const z = mz(o.z);
      if (lanes.some((l) => touches(l, x, z, o.w / 2, o.d / 2))) continue;
      obstacles.push({ ...o, x, z, chamber: c.id });
    }
    for (const h of room.hazards) {
      const x = mx(h.x);
      const z = mz(h.z);
      if (lanes.some((l) => touches(l, x, z, h.w / 2, h.d / 2))) continue;
      hazards.push({ ...h, id: `${c.id}_${h.id}`, x, z, ...(h.push ? { push: { x: mirror ? -h.push.x : h.push.x, z: h.push.z } } : {}) });
    }
    for (const ch of room.chests) {
      const x = mx(ch.x);
      const z = mz(ch.z);
      if (lanes.some((l) => touches(l, x, z, ch.size / 2, ch.size / 2))) continue;
      chests.push({ ...ch, id: `${c.id}_${ch.id}`, x, z });
    }
    for (const n of room.nodes) nodes.push({ x: mx(n.x), z: mz(n.z), rare: n.rare, chamber: c.id });
    if (c.kind !== 'start') for (const s of room.spawns.enemies) slots.push({ x: mx(s.x), z: mz(s.z), chamber: c.id, section: c.section, branch: !c.onPath });
  });

  // 5. floors, walls, overall bounds
  const floors: Rect[] = [
    ...placed.map(({ chamber: c }) => ({ x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ })),
    ...corridors.map((c) => c.rect),
  ];
  const first = placed[0]!.room;
  const walls = buildWalls(floors, wallT, first.wallHeight, first.frontWallHeight);
  const bounds: Rect = {
    x0: Math.min(...floors.map((f) => f.x0)) - wallT,
    x1: Math.max(...floors.map((f) => f.x1)) + wallT,
    z0: Math.min(...floors.map((f) => f.z0)) - wallT,
    z1: Math.max(...floors.map((f) => f.z1)) + wallT,
  };
  const start = placed[0]!;
  const bossPlaced = placed.find((p) => p.chamber.kind === 'boss')!;
  const mxBoss = (x: number) => boss.cx + (bossPlaced.mirror ? -x : x);
  const bs = bossPlaced.room.spawns.boss!;
  const inset = 2.5;
  return {
    seed,
    biome: biomeId,
    chambers: placed.map((p) => p.chamber),
    corridors,
    floors,
    walls,
    wallThickness: wallT,
    obstacles,
    hazards,
    chests,
    nodes,
    slots,
    playerSpawn: { x: start.chamber.cx + start.room.spawns.player.x, z: start.chamber.cz + start.room.spawns.player.z },
    bossChamber: boss.id,
    bossSpawn: { x: mxBoss(bs.x), z: boss.cz + bs.z },
    gate,
    sealRect: { x0: boss.cx - boss.halfX + inset, x1: boss.cx + boss.halfX - inset, z0: boss.cz - boss.halfZ + inset, z1: boss.cz + boss.halfZ - inset },
    exitPad,
    bounds,
    spec,
  };
}

/** The chamber whose floor holds (x, z), or null in a corridor / outside. */
export function chamberAt(level: LevelDef, x: number, z: number): Chamber | null {
  return level.chambers.find((c) => inRect({ x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ }, x, z)) ?? null;
}

export { rectBox };
