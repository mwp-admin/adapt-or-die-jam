// Loads data/world/**. Errors read `file › path: why`; bad data never half-loads.
import type { z } from 'zod';
import type { Box } from '../../scenes/collide';
import { doorPos } from './geometry';
import { Arena, type ArenaDef, Biome, type BiomeDef, Room, type RoomDef } from './schema';

export interface WorldError {
  file: string;
  path: string;
  message: string;
}

export interface WorldContent {
  rooms: Map<string, RoomDef>;
  biomes: Map<string, BiomeDef>;
  arena: ArenaDef;
}

export const formatWorldError = (e: WorldError): string => `${e.file}${e.path ? ` › ${e.path}` : ''}: ${e.message}`;

const MARGIN = 0.8; // roughly the player's radius plus a little

const inside = (b: Box, x: number, z: number, pad: number) => Math.abs(x - b.x) < b.hx + pad && Math.abs(z - b.z) < b.hz + pad;

/** `files` maps a path containing `data/world/...` to parsed JSON. */
export function loadWorld(files: Record<string, unknown>): { world: WorldContent | null; errors: WorldError[] } {
  const errors: WorldError[] = [];
  const rooms = new Map<string, RoomDef>();
  const biomes = new Map<string, BiomeDef>();
  const fileOf = new Map<string, string>();
  let arena: ArenaDef | null = null;

  const parse = <T>(schema: z.ZodType<T>, file: string, raw: unknown): T | null => {
    const r = schema.safeParse(raw);
    if (r.success) return r.data;
    for (const i of r.error.issues) errors.push({ file, path: i.path.join('.'), message: i.message });
    return null;
  };

  for (const [path, raw] of Object.entries(files)) {
    const file = path.slice(path.indexOf('data/world/') >= 0 ? path.indexOf('data/world/') : 0);
    if (file.endsWith('/arena.json')) {
      arena = parse(Arena, file, raw);
    } else if (file.includes('/rooms/')) {
      const room = parse(Room, file, raw);
      if (!room) continue;
      if (rooms.has(room.id)) errors.push({ file, path: 'id', message: `duplicate room id "${room.id}"` });
      rooms.set(room.id, room);
      fileOf.set(`room:${room.id}`, file);
    } else if (file.includes('/biomes/')) {
      const biome = parse(Biome, file, raw);
      if (!biome) continue;
      if (biomes.has(biome.id)) errors.push({ file, path: 'id', message: `duplicate biome id "${biome.id}"` });
      biomes.set(biome.id, biome);
      fileOf.set(`biome:${biome.id}`, file);
    }
  }

  for (const room of rooms.values()) checkRoom(room, fileOf.get(`room:${room.id}`) ?? room.id, errors);

  for (const b of biomes.values()) {
    const file = fileOf.get(`biome:${b.id}`) ?? b.id;
    b.rooms.forEach((rid, i) => {
      const r = rooms.get(rid);
      if (!r) errors.push({ file, path: `rooms.${i}`, message: `unknown room "${rid}"` });
      else if (r.kind !== 'combat') errors.push({ file, path: `rooms.${i}`, message: `"${rid}" is a boss room` });
    });
    if (b.showcase) {
      const r = rooms.get(b.showcase.room);
      if (!r) errors.push({ file, path: 'showcase.room', message: `unknown room "${b.showcase.room}"` });
      else if (r.kind !== 'combat') errors.push({ file, path: 'showcase.room', message: `"${b.showcase.room}" is a boss room` });
      const sb = rooms.get(b.showcase.boss);
      if (!sb) errors.push({ file, path: 'showcase.boss', message: `unknown room "${b.showcase.boss}"` });
      else if (sb.kind !== 'boss') errors.push({ file, path: 'showcase.boss', message: `"${b.showcase.boss}" is not a boss room` });
    }
    const ids = new Set<string>();
    b.decor.forEach((d, i) => {
      if (ids.has(d.id)) errors.push({ file, path: `decor.${i}.id`, message: `duplicate decor id "${d.id}"` });
      ids.add(d.id);
      if (d.size[0] > d.size[1]) errors.push({ file, path: `decor.${i}.size`, message: 'min is above max' });
      if (d.height[0] > d.height[1]) errors.push({ file, path: `decor.${i}.height`, message: 'min is above max' });
    });
    const boss = rooms.get(b.bossRoom);
    if (!boss) errors.push({ file, path: 'bossRoom', message: `unknown room "${b.bossRoom}"` });
    else if (boss.kind !== 'boss') errors.push({ file, path: 'bossRoom', message: `"${b.bossRoom}" is not a boss room` });
  }

  if (!arena && !errors.some((e) => e.file.endsWith('arena.json'))) errors.push({ file: 'data/world/arena.json', path: '', message: 'missing' });
  if (errors.length || !arena) return { world: null, errors };
  // rooms are validated as authored, then stretched: the knobs never change what is legal in a room file
  for (const [id, room] of rooms) rooms.set(id, applyArena(room, arena));
  return { world: { rooms, biomes, arena }, errors };
}

/** A copy of `room` with the arena knobs applied (see `Arena`). */
export function applyArena(room: RoomDef, arena: ArenaDef): RoomDef {
  const k = arena.scale;
  const at = <T extends { x: number; z: number }>(p: T): T => ({ ...p, x: p.x * k, z: p.z * k });
  return {
    ...room,
    wallThickness: arena.wall.thickness,
    bounds: { halfX: room.bounds.halfX * k, halfZ: room.bounds.halfZ * k },
    obstacles: room.obstacles.map((o) => ({ ...at(o), w: o.w * arena.obstacleScale, d: o.d * arena.obstacleScale })),
    doors: room.doors.map((d) => ({ ...d, offset: d.offset * k })),
    spawns: {
      player: at(room.spawns.player),
      enemies: room.spawns.enemies.map(at),
      ...(room.spawns.boss ? { boss: at(room.spawns.boss) } : {}),
    },
    nodes: room.nodes.map(at),
    hazards: room.hazards.map((h) => ({ ...at(h), w: h.w * arena.hazardScale, d: h.d * arena.hazardScale })),
    chests: room.chests.map(at),
  };
}

/** The rules that make a room playable: nothing spawns in a wall, doors fit, you start next to the way in. */
function checkRoom(room: RoomDef, file: string, errors: WorldError[]): void {
  const err = (path: string, message: string) => errors.push({ file, path, message });
  const { halfX, halfZ } = room.bounds;
  const blocks: Box[] = room.obstacles.map((o) => ({ x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2 }));
  const free = (path: string, p: { x: number; z: number }) => {
    if (Math.abs(p.x) > halfX - MARGIN || Math.abs(p.z) > halfZ - MARGIN) err(path, `(${p.x}, ${p.z}) is outside the bounds`);
    else if (blocks.some((b) => inside(b, p.x, p.z, MARGIN))) err(path, `(${p.x}, ${p.z}) is inside an obstacle`);
  };

  room.obstacles.forEach((o, i) => {
    if (Math.abs(o.x) + o.w / 2 > halfX || Math.abs(o.z) + o.d / 2 > halfZ) err(`obstacles.${i}`, 'sticks out of the bounds');
  });
  free('spawns.player', room.spawns.player);
  room.spawns.enemies.forEach((p, i) => free(`spawns.enemies.${i}`, p));
  if (room.spawns.boss) free('spawns.boss', room.spawns.boss);
  room.nodes.forEach((p, i) => free(`nodes.${i}`, p));

  const ids = new Set<string>();
  const unique = (path: string, id: string) => {
    if (ids.has(id)) err(path, `duplicate extra id "${id}"`);
    ids.add(id);
  };
  room.hazards.forEach((h, i) => {
    unique(`hazards.${i}.id`, h.id);
    if (h.kind === 'gust' && !h.push) err(`hazards.${i}`, 'a gust needs a push {x, z}');
    if (h.kind === 'mucus' && h.grip === undefined) err(`hazards.${i}`, 'mucus needs a grip (0..1)');
    if ((h.kind === 'acid' || h.kind === 'spikes') && h.damage <= 0) err(`hazards.${i}`, `${h.kind} needs damage above 0`);
    if (Math.abs(h.x) + h.w / 2 > halfX || Math.abs(h.z) + h.d / 2 > halfZ) err(`hazards.${i}`, 'sticks out of the bounds');
    if (inside({ x: h.x, z: h.z, hx: h.w / 2, hz: h.d / 2 }, room.spawns.player.x, room.spawns.player.z, MARGIN + 1))
      err(`hazards.${i}`, 'covers the player spawn');
  });
  room.chests.forEach((c, i) => {
    unique(`chests.${i}.id`, c.id);
    const half = c.size / 2;
    const box = { x: c.x, z: c.z, hx: half, hz: half };
    if (Math.abs(c.x) + half > halfX - 0.5 || Math.abs(c.z) + half > halfZ - 0.5) err(`chests.${i}`, 'is outside the bounds');
    else if (blocks.some((b) => Math.abs(b.x - c.x) < b.hx + half && Math.abs(b.z - c.z) < b.hz + half)) err(`chests.${i}`, 'overlaps an obstacle');
    const spawns = [room.spawns.player, ...room.spawns.enemies, ...(room.spawns.boss ? [room.spawns.boss] : []), ...room.nodes];
    if (spawns.some((p) => inside(box, p.x, p.z, MARGIN))) err(`chests.${i}`, 'is on top of a spawn or node');
    if (room.hazards.some((h) => Math.abs(h.x - c.x) < h.w / 2 + half && Math.abs(h.z - c.z) < h.d / 2 + half)) err(`chests.${i}`, 'overlaps a hazard');
  });

  const entries = room.doors.filter((d) => d.role === 'entry');
  if (entries.length !== 1) err('doors', `needs exactly one entry door (has ${entries.length})`);
  if (!room.doors.some((d) => d.role === 'exit')) err('doors', 'needs at least one exit door');
  const doorIds = new Set<string>();
  room.doors.forEach((d, i) => {
    if (doorIds.has(d.id)) err(`doors.${i}.id`, `duplicate door id "${d.id}"`);
    doorIds.add(d.id);
    const wallHalf = d.side === 'north' || d.side === 'south' ? halfX : halfZ;
    if (Math.abs(d.offset) + d.width / 2 > wallHalf) err(`doors.${i}`, 'does not fit in its wall');
  });
  const entry = entries[0];
  if (entry) {
    const p = doorPos(room, entry);
    const sp = room.spawns.player;
    if (Math.hypot(sp.x - p.x, sp.z - p.z) > 5) err('spawns.player', 'should start within 5 m of the entry door');
  }

  if (room.kind === 'boss' && !room.spawns.boss) err('spawns.boss', 'a boss room needs a boss spawn');
  if (room.kind === 'combat' && room.spawns.boss) err('spawns.boss', 'only boss rooms have a boss spawn');
  if (room.enemyCount && room.enemyCount[0] > room.enemyCount[1]) err('enemyCount', 'min is above max');
  if (room.enemyCount && room.enemyCount[1] > room.spawns.enemies.length) err('enemyCount', 'max is more than the spawn points available');
}
