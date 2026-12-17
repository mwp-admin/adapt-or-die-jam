import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../game/physics/World';
import { doorPlug, exitZone, inBox, roomCamera, wallSegments } from './geometry';
import { formatWorldError, loadWorld } from './loader';
import { pickSpawns, planRun } from './plan';
import { RoomRuntime } from './RoomRuntime';
import { worldFiles } from './dataFiles';
import { metaFiles } from '../../meta/dataFiles';
import { loadMeta } from '../../meta';

const { world, errors } = loadWorld(worldFiles);
const W = world!;

describe('world data', () => {
  it('loads with no errors', () => {
    expect(errors.map(formatWorldError)).toEqual([]);
    expect(world).not.toBeNull();
  });

  it('has a biome for every incursion in data/meta, each with a boss room', () => {
    const { meta } = loadMeta(metaFiles);
    for (const inc of meta!.incursions.values()) {
      const biome = W.biomes.get(inc.biome);
      expect(biome, `biome ${inc.biome}`).toBeDefined();
      expect(W.rooms.get(biome!.bossRoom)?.kind).toBe('boss');
    }
  });

  it('plans combat rooms then the boss room, cycling the biome list', () => {
    const lungs = W.biomes.get('lungs')!;
    expect(planRun(lungs, 2)).toEqual(['open_pillars', 'cross_walls', 'boss_arena']);
    expect(planRun(lungs, 5)).toEqual(['open_pillars', 'cross_walls', 'split_hall', 'open_pillars', 'cross_walls', 'boss_arena']);
  });
});

describe('loader validation', () => {
  const good = Object.fromEntries(Object.entries(worldFiles));
  const bad = (path: string, patch: (r: any) => void) => {
    const key = Object.keys(good).find((k) => k.endsWith(path))!;
    const copy = structuredClone(good[key]);
    patch(copy);
    return loadWorld({ ...good, [key]: copy }).errors.map(formatWorldError);
  };

  it('rejects a spawn inside an obstacle', () => {
    const e = bad('open_pillars.json', (r) => (r.spawns.enemies[0] = { x: -6, z: -3.5 }));
    expect(e.join('\n')).toMatch(/open_pillars.*spawns\.enemies\.0.*inside an obstacle/);
  });

  it('rejects a room with no exit, unknown fields and a boss room without a boss spawn', () => {
    expect(bad('split_hall.json', (r) => (r.doors = r.doors.filter((d: any) => d.role === 'entry'))).join()).toMatch(/split_hall.*doors/);
    expect(bad('split_hall.json', (r) => (r.doors[1].role = 'entry')).join()).toMatch(/exactly one entry/);
    expect(bad('split_hall.json', (r) => (r.surprise = 1)).join()).toMatch(/surprise|Unrecognized/);
    expect(bad('boss_arena.json', (r) => delete r.spawns.boss).join()).toMatch(/boss spawn/);
  });

  it('rejects a biome pointing at a missing room', () => {
    expect(bad('lungs.json', (b) => (b.rooms = ['nope'])).join()).toMatch(/unknown room "nope"/);
  });
});

describe('geometry', () => {
  const room = W.rooms.get('open_pillars')!;

  it('cuts a gap in the wall for each door and fills it with a plug when locked', () => {
    const north = wallSegments(room).filter((s) => s.side === 'north');
    expect(north).toHaveLength(2);
    const gap = north[1]!.box.x - north[1]!.box.hx - (north[0]!.box.x + north[0]!.box.hx);
    expect(gap).toBeCloseTo(4);
    const door = room.doors.find((d) => d.role === 'exit')!;
    expect(doorPlug(room, door).hx).toBeCloseTo(2);
  });

  it('keeps the camera-side wall low', () => {
    const south = wallSegments(room).filter((s) => s.side === 'south');
    expect(south.every((s) => s.height < 1.5)).toBe(true);
  });

  it('fits every room in the camera (larger rooms pull the camera back)', () => {
    expect(roomCamera(W.rooms.get('boss_arena')!).y).toBeGreaterThan(roomCamera(room).y);
  });
});

describe('RoomRuntime', () => {
  const room = W.rooms.get('open_pillars')!;
  const exit = room.doors.find((d) => d.role === 'exit')!;
  const zone = exitZone(room, exit);

  it('starts locked: door plugs are solid and the exit does nothing', () => {
    const rt = new RoomRuntime(room);
    expect(rt.locked).toBe(true);
    expect(rt.exitAt(zone.x, zone.z)).toBeNull();
    const solids = rt.colliders().length;
    rt.clear();
    expect(rt.colliders().length).toBe(solids - room.doors.length);
  });

  it('opens the exit when cleared, and only inside the exit zone', () => {
    const rt = new RoomRuntime(room);
    let cleared = 0;
    rt.events.on('cleared', () => cleared++);
    rt.clear();
    rt.clear();
    expect(cleared).toBe(1);
    expect(rt.exitAt(zone.x, zone.z)?.id).toBe('out');
    expect(rt.exitAt(0, 0)).toBeNull();
    expect(inBox(zone, zone.x, zone.z)).toBe(true);
  });

  it('mirrors its solids into the physics world and replaces them on resync', () => {
    const rt = new RoomRuntime(room);
    const world = new PhysicsWorld();
    rt.syncPhysics(world);
    const locked = world.boxes.length;
    rt.clear();
    rt.syncPhysics(world);
    expect(world.boxes.length).toBe(locked - room.doors.length);
  });
});

describe('pickSpawns', () => {
  it('uses all points without a count, and count-many with one, in original order', () => {
    const pts = [1, 2, 3, 4, 5, 6];
    expect(pickSpawns(pts, undefined, Math.random)).toEqual(pts);
    const got = pickSpawns(pts, [3, 3], () => 0.5);
    expect(got).toHaveLength(3);
    expect([...got].sort()).toEqual(got);
  });
});
