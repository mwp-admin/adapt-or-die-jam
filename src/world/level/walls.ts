// Walls around a union of floor rectangles. Pure geometry, no Three.js.
import type { Box } from '../../scenes/collide';

/** Axis-aligned floor rectangle: x0 < x1, z0 < z1 (z grows down the screen). */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type WallSide = 'north' | 'south' | 'east' | 'west';

export interface Wall {
  box: Box;
  height: number;
  /** which edge of its floor rectangle it stands on (south = the camera side) */
  side: WallSide;
}

export const rectBox = (r: Rect): Box => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2 });
export const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

const EPS = 1e-3;

/** Subtract `cuts` from [a, b]; returns what is left. */
function subtract(a: number, b: number, cuts: [number, number][]): [number, number][] {
  let spans: [number, number][] = [[a, b]];
  for (const [c0, c1] of cuts) {
    const next: [number, number][] = [];
    for (const [s0, s1] of spans) {
      if (c1 <= s0 || c0 >= s1) next.push([s0, s1]);
      else {
        if (c0 > s0) next.push([s0, c0]);
        if (c1 < s1) next.push([c1, s1]);
      }
    }
    spans = next;
  }
  return spans.filter(([s0, s1]) => s1 - s0 > EPS);
}

/**
 * One wall segment (thickness `t`, outside the floor) along every rectangle edge, minus the stretches where another
 * rectangle lies on the far side (a corridor mouth, two rooms that touch). South-facing walls are low (camera side).
 */
export function buildWalls(floors: readonly Rect[], t: number, tall: number, low: number): Wall[] {
  const walls: Wall[] = [];
  const covers = (x: number, z: number, self: Rect) => floors.some((q) => q !== self && x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
  for (const r of floors) {
    for (const side of ['north', 'south', 'east', 'west'] as const) {
      const alongX = side === 'north' || side === 'south';
      const line = side === 'north' ? r.z0 : side === 'south' ? r.z1 : side === 'east' ? r.x1 : r.x0;
      const probe = side === 'north' || side === 'west' ? line - EPS : line + EPS;
      const [a, b] = alongX ? [r.x0, r.x1] : [r.z0, r.z1];
      const cuts: [number, number][] = [];
      for (const q of floors) {
        if (q === r) continue;
        const [n0, n1] = alongX ? [q.z0, q.z1] : [q.x0, q.x1];
        if (!(probe > n0 && probe < n1)) continue;
        const [s0, s1] = alongX ? [q.x0, q.x1] : [q.z0, q.z1];
        cuts.push([s0, s1]);
      }
      for (let [s0, s1] of subtract(a, b, cuts)) {
        if (alongX) {
          // N/S walls run past the corners so no notch is left, unless a neighbour room is there
          if (s0 === a && !covers(a - t / 2, probe, r)) s0 -= t;
          if (s1 === b && !covers(b + t / 2, probe, r)) s1 += t;
        }
        const mid = (s0 + s1) / 2;
        const half = (s1 - s0) / 2;
        const box: Box =
          side === 'north' ? { x: mid, z: line - t / 2, hx: half, hz: t / 2 }
          : side === 'south' ? { x: mid, z: line + t / 2, hx: half, hz: t / 2 }
          : side === 'east' ? { x: line + t / 2, z: mid, hx: t / 2, hz: half }
          : { x: line - t / 2, z: mid, hx: t / 2, hz: half };
        walls.push({ box, height: side === 'south' ? low : tall, side });
      }
    }
  }
  return walls;
}
