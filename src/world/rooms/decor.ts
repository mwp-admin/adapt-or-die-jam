// Biome scenery. `placeDecor` is pure (seeded, unit-tested); `buildDecor` turns it into one InstancedMesh per decor entry.
import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, OctahedronGeometry, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { doorPos, WALL_THICKNESS } from './geometry';
import type { BiomeDef, DecorDef, RoomDef } from './schema';

export interface DecorSpot {
  x: number;
  z: number;
  yaw: number;
  /** footprint radius and height, m */
  r: number;
  h: number;
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** mulberry32: small, seedable, good enough for scenery. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BEHIND_DEPTH = 3; // how far past the wall `behind` decor may sit
const KEEP_CLEAR = 1.6; // floor decor stays this far from spawns, nodes and doors

/** Where this decor entry goes in this room. Same inputs, same spots. */
export function placeDecor(room: RoomDef, def: DecorDef): DecorSpot[] {
  const rand = rng(hash(`${room.id}/${def.id}`));
  const between = (a: number, b: number) => a + (b - a) * rand();
  const { halfX, halfZ } = room.bounds;
  const spots: DecorSpot[] = [];
  const doors = room.doors.map((d) => ({ ...doorPos(room, d), side: d.side, half: d.width / 2 }));
  const points = [room.spawns.player, ...room.spawns.enemies, ...(room.spawns.boss ? [room.spawns.boss] : []), ...room.nodes];

  for (let tries = 0; spots.length < def.count && tries < def.count * 40; tries++) {
    const r = between(def.size[0], def.size[1]);
    const h = between(def.height[0], def.height[1]);
    const yaw = rand() * Math.PI * 2;
    if (def.zone === 'behind') {
      // north, east or west wall (the south wall is the camera side: nothing there)
      const side = (['north', 'east', 'west'] as const)[Math.floor(rand() * 3)]!;
      const depth = WALL_THICKNESS + r + rand() * BEHIND_DEPTH;
      const x = side === 'north' ? between(-halfX - BEHIND_DEPTH, halfX + BEHIND_DEPTH) : (side === 'east' ? 1 : -1) * (halfX + depth);
      const z = side === 'north' ? -(halfZ + depth) : between(-halfZ, halfZ - 3); // stop short of the camera-side corners
      // keep the doorways open
      if (doors.some((d) => d.side === side && Math.abs((side === 'north' ? x : z) - (side === 'north' ? d.x : d.z)) < d.half + r + 0.5)) continue;
      spots.push({ x, z, yaw, r, h });
    } else {
      const x = between(-halfX + r + 1, halfX - r - 1);
      const z = between(-halfZ + r + 1, halfZ - r - 1);
      const pad = r + 0.3;
      if (room.obstacles.some((o) => Math.abs(o.x - x) < o.w / 2 + pad && Math.abs(o.z - z) < o.d / 2 + pad)) continue;
      if (room.hazards.some((hz) => Math.abs(hz.x - x) < hz.w / 2 + pad && Math.abs(hz.z - z) < hz.d / 2 + pad)) continue;
      if (room.chests.some((c) => Math.abs(c.x - x) < c.size / 2 + pad && Math.abs(c.z - z) < c.size / 2 + pad)) continue;
      if (points.some((p) => Math.hypot(p.x - x, p.z - z) < KEEP_CLEAR + r)) continue;
      if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < d.half + KEEP_CLEAR + r)) continue;
      spots.push({ x, z, yaw, r, h });
    }
  }
  return spots;
}

/** Unit shapes standing on y = 0, 1 m radius, 1 m tall: instances scale them to (r, h, r). */
function unitGeometry(shape: DecorDef['shape']): BufferGeometry {
  switch (shape) {
    case 'sphere': return new SphereGeometry(1, 14, 10).translate(0, 1, 0).scale(1, 0.5, 1);
    case 'cone': return new ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
    case 'cylinder': return new CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0);
    case 'box': return new BoxGeometry(2, 1, 2).translate(0, 0.5, 0);
    case 'octahedron': return new OctahedronGeometry(1).translate(0, 1, 0).scale(1, 0.5, 1);
  }
}

/** Every decor entry of the biome as one instanced mesh each. Static: no shadows, no per-frame cost. */
export function buildDecor(room: RoomDef, biome: BiomeDef): Group {
  const group = new Group();
  group.name = 'decor';
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  for (const def of biome.decor) {
    const spots = placeDecor(room, def);
    if (!spots.length) continue;
    const material = new MeshStandardMaterial({ color: def.color, ...(def.glow > 0 ? { emissive: def.color, emissiveIntensity: def.glow } : {}), roughness: 0.7 });
    const mesh = new InstancedMesh(unitGeometry(def.shape), material, spots.length);
    spots.forEach((s, i) => {
      q.setFromAxisAngle(up, s.yaw);
      m.compose(new Vector3(s.x, 0, s.z), q, new Vector3(s.r, s.h, s.r));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = `decor:${def.id}`;
    group.add(mesh);
  }
  return group;
}
