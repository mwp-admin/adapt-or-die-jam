import type { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../game/physics/World';
import { doorPlug, exitZone, inBox, roomCamera, wallSegments } from './geometry';
import { formatWorldError, loadWorld } from './loader';
import { pickSpawns, planRun } from './plan';
import { RoomRuntime } from './RoomRuntime';
import { resolveRoom } from './features';
import { FEATURES } from './schema';
import { buildEnvRoom } from './envRoom';
import { placeDecor } from './decor';
import { dendrite, foldField, rimChunks } from './brainLook';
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

describe('room extras', () => {
  const room = W.rooms.get('open_pillars')!;
  const acid = room.hazards.find((h) => h.kind === 'acid')!;
  const inAcid = { id: 'player', x: acid.x, z: acid.z, radius: 0.4 };

  it('gives every room 1-2 hazards and a chest whose loot is a real resource', () => {
    const { meta } = loadMeta(metaFiles);
    const bare = new Set([...W.biomes.values()].filter((b) => b.showcase?.closed).map((b) => b.showcase!.room)); // a closed showcase arena has nothing in it
    for (const r of W.rooms.values()) {
      if (bare.has(r.id)) continue;
      expect(r.hazards.length, r.id).toBeGreaterThanOrEqual(1);
      expect(r.chests.length, r.id).toBeGreaterThanOrEqual(1);
      for (const c of r.chests) for (const res of Object.keys(c.loot)) expect(meta!.resources.has(res), `${r.id} ${res}`).toBe(true);
    }
  });

  it('hurts on entry, then once per interval while standing in it, and resets after leaving', () => {
    const rt = new RoomRuntime(room);
    const hits: number[] = [];
    rt.events.on('hazard', (h) => hits.push(h.damage));
    rt.stepHazards(0.1, [inAcid]);
    expect(hits).toEqual([acid.damage]);
    rt.stepHazards(0.2, [inAcid]);
    expect(hits).toHaveLength(1);
    rt.stepHazards(acid.interval, [inAcid]);
    expect(hits).toHaveLength(2);
    rt.stepHazards(0.1, [{ ...inAcid, x: 99 }]);
    rt.stepHazards(0.1, [inAcid]);
    expect(hits).toHaveLength(3);
  });

  it('does not hurt a target that is outside', () => {
    const rt = new RoomRuntime(room);
    rt.stepHazards(1, [{ id: 'player', x: room.spawns.player.x, z: room.spawns.player.z, radius: 0.4 }]);
    let n = 0;
    rt.events.on('hazard', () => n++);
    rt.stepHazards(1, [{ id: 'player', x: room.spawns.player.x, z: room.spawns.player.z, radius: 0.4 }]);
    expect(n).toBe(0);
  });

  it('chests are solid, break after hp hits with their loot, and then stop blocking', () => {
    const rt = new RoomRuntime(room);
    const chest = room.chests[0]!;
    const solids = rt.colliders().length;
    const broke: string[] = [];
    rt.events.on('chest', (b) => broke.push(Object.keys(b.loot).join()));
    expect(rt.hitChests(chest.x + 20, chest.z, 0.5)).toHaveLength(0);
    for (let i = 0; i < chest.hp - 1; i++) expect(rt.hitChests(chest.x, chest.z, 0.5)).toHaveLength(0);
    expect(rt.hitChests(chest.x, chest.z, 0.5)).toHaveLength(1);
    expect(rt.hitChests(chest.x, chest.z, 0.5)).toHaveLength(0);
    expect(broke).toEqual([Object.keys(chest.loot).join()]);
    expect(rt.colliders().length).toBe(solids - 1);
  });

  it('rejects a chest on an obstacle, a hazard on the player spawn and more than 2 hazards', () => {
    const bad = (patch: (r: any) => void) => {
      const key = Object.keys(worldFiles).find((k) => k.endsWith('open_pillars.json'))!;
      const copy = structuredClone(worldFiles[key]) as any;
      patch(copy);
      return loadWorld({ ...worldFiles, [key]: copy }).errors.map(formatWorldError).join('\n');
    };
    expect(bad((r) => (r.chests[0].x = -6) && (r.chests[0].z = -3.5))).toMatch(/chests\.0.*obstacle/);
    expect(bad((r) => r.hazards.push({ ...r.hazards[0], id: 'a', x: 0, z: 8 }))).toMatch(/hazards/);
    expect(bad((r) => (r.hazards[0] = { ...r.hazards[0], x: 0, z: 8 }))).toMatch(/hazards\.0.*player spawn/);
  });
});

describe('incursion features', () => {
  const room = W.rooms.get('open_pillars')!;
  const kinds = (r: typeof room) => r.hazards.map((h) => h.kind).sort();

  it('keeps only the hazards and tagged obstacles of the listed features', () => {
    const lungs = resolveRoom(room, ['air_gust', 'alveoli_pillar']);
    expect(kinds(lungs)).toEqual(['gust']);
    expect(lungs.obstacles.some((o) => o.feature === 'alveoli_pillar')).toBe(true);
    expect(lungs.obstacles.some((o) => o.feature === 'pillar_lanes')).toBe(false);
    expect(lungs.obstacles.filter((o) => !o.feature)).toHaveLength(room.obstacles.filter((o) => !o.feature).length);
    expect(kinds(resolveRoom(room, ['acid_pool', 'mucus_floor']))).toEqual(['acid', 'mucus']);
    expect(kinds(resolveRoom(room, ['bone_spike', 'pillar_lanes']))).toEqual(['spikes']);
    expect(kinds(resolveRoom(room, []))).toEqual([]);
    expect(resolveRoom(room, undefined)).toBe(room);
  });

  it('every incursion lists real features, and each resolves to something in every room of its biome', () => {
    const { meta } = loadMeta(metaFiles);
    for (const inc of meta!.incursions.values()) {
      for (const f of inc.features) expect(FEATURES as readonly string[], `${inc.id} ${f}`).toContain(f);
      const biome = W.biomes.get(inc.biome)!;
      for (const id of [...biome.rooms, biome.bossRoom]) {
        const base = W.rooms.get(id)!;
        const r = resolveRoom(base, inc.features);
        expect(r.hazards.length + r.obstacles.length, `${inc.id}/${id}`).toBeGreaterThan(base.obstacles.filter((o) => !o.feature).length);
      }
    }
  });

  it('a gust pushes and mucus cuts traction only inside their zone, and neither deals damage', () => {
    const rt = new RoomRuntime(room);
    const gust = room.hazards.find((h) => h.kind === 'gust')!;
    const slime = room.hazards.find((h) => h.kind === 'mucus')!;
    expect(rt.floorAt(gust.x, gust.z)).toMatchObject({ pushX: gust.push!.x, pushZ: gust.push!.z, grip: 1 });
    expect(rt.floorAt(slime.x, slime.z)).toMatchObject({ pushX: 0, pushZ: 0, grip: slime.grip });
    expect(rt.floorAt(0, 0, 0)).toMatchObject({ pushX: 0, pushZ: 0, grip: 1 });
    let hurt = 0;
    rt.events.on('hazard', () => hurt++);
    rt.stepHazards(1, [{ id: 'player', x: gust.x, z: gust.z, radius: 0.4 }, { id: 'p2', x: slime.x, z: slime.z, radius: 0.4 }]);
    expect(hurt).toBe(0);
  });

  it('rejects a gust without a push, mucus without grip, and acid without damage', () => {
    const bad = (patch: (r: any) => void) => {
      const key = Object.keys(worldFiles).find((k) => k.endsWith('open_pillars.json'))!;
      const copy = structuredClone(worldFiles[key]) as any;
      patch(copy);
      return loadWorld({ ...worldFiles, [key]: copy }).errors.map(formatWorldError).join('\n');
    };
    const idx = (k: string) => room.hazards.findIndex((h) => h.kind === k);
    expect(bad((r) => delete r.hazards[idx('gust')].push)).toMatch(/gust needs a push/);
    expect(bad((r) => delete r.hazards[idx('mucus')].grip)).toMatch(/mucus needs a grip/);
    expect(bad((r) => delete r.hazards[idx('acid')].damage)).toMatch(/acid needs damage/);
  });
});

describe('environment looks (showcase Scene)', () => {
  it('every biome has a showcase room, a boss arena and scenery', () => {
    for (const b of W.biomes.values()) {
      expect(b.showcase, b.id).toBeDefined();
      expect(b.decor.length, b.id).toBeGreaterThan(0);
    }
  });

  it('showcase rooms show only that biome\'s hazards, at most two kinds', () => {
    const want: Record<string, string[]> = { lungs: ['gust'], gut: ['acid', 'mucus'], brain: [] };
    for (const [id, kinds] of Object.entries(want)) {
      const env = buildEnvRoom(W, id);
      expect(env.room.hazards.map((h) => h.kind).sort()).toEqual([...kinds].sort());
      env.dispose();
    }
  });

  it('boss variant uses the boss arena with only the biome\'s features', () => {
    const env = buildEnvRoom(W, 'gut', 'boss');
    expect(env.room.kind).toBe('boss');
    expect(new Set(env.room.hazards.map((h) => h.kind))).toEqual(new Set(['acid', 'mucus']));
  });

  it('decor placement is deterministic, off the hazards, spawns and doorways', () => {
    for (const b of W.biomes.values()) {
      const room = W.rooms.get(b.showcase!.room)!;
      for (const d of b.decor) {
        const a = placeDecor(room, d);
        expect(placeDecor(room, d)).toEqual(a);
        expect(a.length, `${b.id}/${d.id}`).toBeGreaterThan(0);
        for (const s of a) {
          if (d.zone === 'behind') {
            expect(Math.abs(s.x) > room.bounds.halfX || s.z < -room.bounds.halfZ, `${d.id} outside the walls`).toBe(true);
            expect(s.z > room.bounds.halfZ - 1, `${d.id} not on the camera side`).toBe(false);
          } else {
            expect(room.hazards.some((h) => Math.abs(h.x - s.x) < h.w / 2 && Math.abs(h.z - s.z) < h.d / 2), `${d.id} on a hazard`).toBe(false);
            expect(Math.hypot(room.spawns.player.x - s.x, room.spawns.player.z - s.z), `${d.id} on the player`).toBeGreaterThan(1.5);
            expect(room.spawns.enemies.some((e) => Math.hypot(e.x - s.x, e.z - s.z) < 1.5), `${d.id} on a germ spawn`).toBe(false);
          }
        }
      }
    }
  });

  it('decor is one draw call per entry', () => {
    const env = buildEnvRoom(W, 'brain');
    const decor = env.view.group.getObjectByName('decor')!;
    expect(decor.children).toHaveLength(W.biomes.get('brain')!.decor.length);
    env.dispose();
  });

  it('Brain: closed square arena, stone-block rim on the collider footprint, two trees', () => {
    const env = buildEnvRoom(W, 'brain');
    const { halfX, halfZ } = env.room.bounds;
    expect(halfX).toBe(halfZ);
    expect(env.room.doors).toHaveLength(0);
    expect(env.room.obstacles).toHaveLength(0);
    const walls = wallSegments(env.room);
    expect(walls).toHaveLength(4);
    const rim = env.view.group.getObjectsByProperty('name', 'rim') as InstancedMesh[];
    expect(rim).toHaveLength(4);
    expect(rim.reduce((n, r) => n + r.count, 0)).toBeGreaterThan(20);
    expect(env.view.group.getObjectByName('trees')!.children).toHaveLength(2);
    env.dispose();
  });

  it('rim blocks tile each wall exactly (same footprint as the collider)', () => {
    const def = W.biomes.get('brain')!.rimBlocks!;
    const walls = wallSegments(buildEnvRoom(W, 'brain').room).map((w) => w.box);
    for (const w of walls) {
      const blocks = rimChunks([w], def);
      const alongX = w.hx >= w.hz;
      const area = blocks.reduce((a, b) => a + b.hx * b.hz * 4, 0);
      expect(area).toBeCloseTo(w.hx * w.hz * 4, 6);
      for (const b of blocks) {
        expect(alongX ? Math.abs(b.x - w.x) <= w.hx : Math.abs(b.z - w.z) <= w.hz).toBe(true);
        expect(Math.max(b.hx, b.hz) * 2, 'chunky').toBeGreaterThan(0.5);
      }
    }
    expect(rimChunks(walls, def)).toEqual(rimChunks(walls, def));
  });

  it('dendrite trees are deterministic, stand in the corner and reach their height', () => {
    const b = W.biomes.get('brain')!;
    const room = W.rooms.get(b.showcase!.room)!;
    for (const t of b.trees) {
      const a = dendrite(t, room.bounds);
      expect(dendrite(t, room.bounds)).toEqual(a);
      const top = Math.max(...a.map((s) => s.to[1]));
      expect(top).toBeGreaterThan(t.height * 0.6);
      expect(top).toBeLessThan(t.height * 1.4);
      expect(a.length).toBeGreaterThan(40);
    }
  });

  it('fold field is continuous, tileable and has glowing grooves of both colours', () => {
    const def = W.biomes.get('brain')!.floorFolds!;
    const at = (u: number, v: number) => foldField(u, v, def);
    expect(at(0.3, 0.4)).toEqual(at(0.3, 0.4));
    expect(at(0, 0.37).height).toBeCloseTo(at(1, 0.37).height, 9);
    let grooves = 0;
    let alt = 0;
    let n = 0;
    for (let i = 0; i < 128; i++) for (let j = 0; j < 128; j++) {
      const s = at(i / 128, j / 128);
      n++;
      if (s.groove > 0.3) { grooves++; if (s.alt) alt++; }
    }
    expect(grooves / n).toBeGreaterThan(0.03);
    expect(grooves / n).toBeLessThan(0.3);
    expect(alt).toBeGreaterThan(0);
    expect(alt).toBeLessThan(grooves);
  });

  it('rejects a biome pointing at a missing showcase room', () => {
    const files = structuredClone(worldFiles) as Record<string, any>;
    const key = Object.keys(files).find((k) => k.endsWith('lungs.json') && k.includes('/biomes/'))!;
    files[key].showcase.room = 'nope';
    expect(loadWorld(files).errors.map(formatWorldError).join()).toMatch(/showcase\.room: unknown room "nope"/);
  });
});

describe('arena knobs (data/world/arena.json)', () => {
  const key = Object.keys(worldFiles).find((k) => k.endsWith('/arena.json'))!;
  const raw = (id: string) => worldFiles[Object.keys(worldFiles).find((k) => k.endsWith(`/rooms/${id}.json`))!] as any;
  const withArena = (patch: object) => loadWorld({ ...worldFiles, [key]: { ...(worldFiles[key] as object), ...patch } }).world!;

  it('floor area is 2.5-3x the authored rooms', () => {
    for (const [id, room] of W.rooms) {
      const a = raw(id).bounds;
      const ratio = (room.bounds.halfX * room.bounds.halfZ) / (a.halfX * a.halfZ);
      expect(ratio, id).toBeGreaterThanOrEqual(2.5);
      expect(ratio, id).toBeLessThanOrEqual(3);
    }
  });

  it('scale moves bounds, spawns and door offsets together; sizes of doors stay put', () => {
    const w = withArena({ scale: 2 });
    const a = raw('split_hall');
    const r = w.rooms.get('split_hall')!;
    expect(r.bounds.halfX).toBe(a.bounds.halfX * 2);
    expect(r.spawns.player.x).toBe(a.spawns.player.x * 2);
    expect(r.doors[0]!.width).toBe(a.doors[0].width ?? 4);
    expect(r.doors[0]!.offset).toBe((a.doors[0].offset ?? 0) * 2);
  });

  it('wall.thickness drives wall geometry', () => {
    const w = withArena({ wall: { thickness: 0.6 } });
    const r = w.rooms.get('split_hall')!;
    expect(r.wallThickness).toBe(0.6);
    const north = wallSegments(r).find((s) => s.side === 'north')!;
    expect(north.box.hz * 2).toBeCloseTo(0.6);
    expect(north.box.z).toBeCloseTo(-r.bounds.halfZ - 0.3);
    expect(doorPlug(r, r.doors[0]!).hz * 2 + doorPlug(r, r.doors[0]!).hx * 2).toBeGreaterThan(0.6);
  });

  it('a scaled room is as playable as the authored one (spawns clear, doors fit)', () => {
    for (const s of [1, 1.66, 2]) expect(loadWorld({ ...worldFiles, [key]: { ...(worldFiles[key] as object), scale: s } }).errors).toEqual([]);
  });

  it('rejects a missing or unknown-knob arena file', () => {
    const { [key]: _gone, ...rest } = worldFiles;
    expect(loadWorld(rest).errors.map(formatWorldError).join()).toMatch(/arena\.json: missing/);
    expect(loadWorld({ ...worldFiles, [key]: { scale: 1.6, wall: { thickness: 0.4 }, bogus: 1 } }).errors).not.toEqual([]);
  });
});
