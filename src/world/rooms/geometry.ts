// Pure room geometry: where doors, walls and exit zones are. No Three.js, so it's all unit-testable.
import type { Box } from '../../scenes/collide';
import type { CameraRig } from '../../scenes/BlockoutScene';
import type { DoorDef, RoomDef, Side } from './schema';

export const WALL_THICKNESS = 1;

/** Door centre on the room's bounds line. */
export function doorPos(room: RoomDef, door: DoorDef): { x: number; z: number } {
  const { halfX, halfZ } = room.bounds;
  switch (door.side) {
    case 'north': return { x: door.offset, z: -halfZ };
    case 'south': return { x: door.offset, z: halfZ };
    case 'east': return { x: halfX, z: door.offset };
    case 'west': return { x: -halfX, z: door.offset };
  }
}

/** The plug that fills a locked door: spans the gap, one wall thick, sitting outside the bounds line. */
export function doorPlug(room: RoomDef, door: DoorDef): Box {
  const p = doorPos(room, door);
  const t = WALL_THICKNESS / 2;
  const w = door.width / 2;
  switch (door.side) {
    case 'north': return { x: p.x, z: p.z - t, hx: w, hz: t };
    case 'south': return { x: p.x, z: p.z + t, hx: w, hz: t };
    case 'east': return { x: p.x + t, z: p.z, hx: t, hz: w };
    case 'west': return { x: p.x - t, z: p.z, hx: t, hz: w };
  }
}

export interface WallSegment {
  side: Side;
  box: Box;
  height: number;
}

/** The four walls with the door gaps cut out. Walls sit outside the bounds, so the playable area is exactly `bounds`. */
export function wallSegments(room: RoomDef): WallSegment[] {
  const { halfX, halfZ } = room.bounds;
  const t = WALL_THICKNESS;
  const out: WallSegment[] = [];
  for (const side of ['north', 'south', 'east', 'west'] as const) {
    const alongX = side === 'north' || side === 'south';
    const half = alongX ? halfX + t : halfZ; // N/S span the corners, E/W butt against them
    const height = side === 'south' ? room.frontWallHeight : room.wallHeight;
    const gaps = room.doors
      .filter((d) => d.side === side)
      .map((d) => [d.offset - d.width / 2, d.offset + d.width / 2] as const)
      .sort((a, b) => a[0] - b[0]);
    let cursor = -half;
    const spans: [number, number][] = [];
    for (const [a, b] of gaps) {
      if (a > cursor) spans.push([cursor, a]);
      cursor = Math.max(cursor, b);
    }
    if (cursor < half) spans.push([cursor, half]);
    for (const [a, b] of spans) {
      const mid = (a + b) / 2;
      const hl = (b - a) / 2;
      const box: Box =
        side === 'north' ? { x: mid, z: -halfZ - t / 2, hx: hl, hz: t / 2 }
        : side === 'south' ? { x: mid, z: halfZ + t / 2, hx: hl, hz: t / 2 }
        : side === 'east' ? { x: halfX + t / 2, z: mid, hx: t / 2, hz: hl }
        : { x: -halfX - t / 2, z: mid, hx: t / 2, hz: hl };
      out.push({ side, box, height });
    }
  }
  return out;
}

/** Walk-in zone for taking a door: a strip just inside the bounds line, the width of the gap. */
export function exitZone(room: RoomDef, door: DoorDef, depth = 1.2): Box {
  const p = doorPos(room, door);
  const w = door.width / 2;
  const h = depth / 2;
  switch (door.side) {
    case 'north': return { x: p.x, z: p.z + h, hx: w, hz: h };
    case 'south': return { x: p.x, z: p.z - h, hx: w, hz: h };
    case 'east': return { x: p.x - h, z: p.z, hx: h, hz: w };
    case 'west': return { x: p.x + h, z: p.z, hx: h, hz: w };
  }
}

export function inBox(b: Box, x: number, z: number): boolean {
  return Math.abs(x - b.x) <= b.hx && Math.abs(z - b.z) <= b.hz;
}

/** Fixed camera for a room: the town's angle, scaled so the whole room fits. */
export function roomCamera(room: RoomDef): CameraRig {
  // Town: ground 20x15 half-extents framed from (0, 37, 32) looking at (0, 0, 1), fov 38.
  const s = Math.max(0.55, Math.max((room.bounds.halfX + 2) / 20, (room.bounds.halfZ + 2) / 15));
  return { x: 0, y: 37 * s, z: 32 * s, lookAt: { x: 0, y: 0, z: 1 * s }, fov: 38 };
}
