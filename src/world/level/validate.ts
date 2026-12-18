// Is a generated level playable? Floods the walkable floor from the player's spawn and checks everything that matters is reachable.
import type { LevelDef } from './generate';
import { inRect } from './walls';

const CELL = 0.5;
const PLAYER_R = 0.45;

/** Empty = fine. Errors name what could not be reached. */
export function validateLevel(level: LevelDef): string[] {
  const { bounds: b } = level;
  const w = Math.ceil((b.x1 - b.x0) / CELL);
  const h = Math.ceil((b.z1 - b.z0) / CELL);
  const ok = new Uint8Array(w * h);
  const toCell = (x: number, z: number) => ({ i: Math.floor((x - b.x0) / CELL), j: Math.floor((z - b.z0) / CELL) });
  const centre = (i: number, j: number) => ({ x: b.x0 + (i + 0.5) * CELL, z: b.z0 + (j + 0.5) * CELL });

  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const { x, z } = centre(i, j);
      ok[j * w + i] = level.floors.some((f) => inRect(f, x, z)) ? 1 : 0;
    }
  }
  const block = (x: number, z: number, hx: number, hz: number) => {
    const a = toCell(x - hx - PLAYER_R, z - hz - PLAYER_R);
    const c = toCell(x + hx + PLAYER_R, z + hz + PLAYER_R);
    for (let j = Math.max(0, a.j); j <= Math.min(h - 1, c.j); j++)
      for (let i = Math.max(0, a.i); i <= Math.min(w - 1, c.i); i++) {
        const p = centre(i, j);
        if (Math.abs(p.x - x) < hx + PLAYER_R && Math.abs(p.z - z) < hz + PLAYER_R) ok[j * w + i] = 0;
      }
  };
  for (const wall of level.walls) block(wall.box.x, wall.box.z, wall.box.hx, wall.box.hz);
  for (const o of level.obstacles) block(o.x, o.z, o.w / 2, o.d / 2);
  for (const c of level.chests) block(c.x, c.z, c.size / 2, c.size / 2);

  const reached = new Uint8Array(w * h);
  const s = toCell(level.playerSpawn.x, level.playerSpawn.z);
  const errors: string[] = [];
  if (!ok[s.j * w + s.i]) return ['the player spawn is not on free floor'];
  const queue = [s.j * w + s.i];
  reached[queue[0]!] = 1;
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q]!;
    const i = at % w;
    const j = (at - i) / w;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
      const n = nj * w + ni;
      if (ok[n] && !reached[n]) {
        reached[n] = 1;
        queue.push(n);
      }
    }
  }
  const reach = (what: string, x: number, z: number) => {
    const c = toCell(x, z);
    // a point just beside a block still counts if a neighbouring cell is reached
    const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => reached[(c.j + dj!) * w + c.i + di!]);
    if (!near) errors.push(`${what} at (${x.toFixed(1)}, ${z.toFixed(1)}) cannot be reached`);
  };
  reach('boss spawn', level.bossSpawn.x, level.bossSpawn.z);
  reach('exit pad', level.exitPad.x, level.exitPad.z);
  level.slots.forEach((p, n) => reach(`slot ${n}`, p.x, p.z));
  level.nodes.forEach((p, n) => reach(`node ${n}`, p.x, p.z));
  return errors;
}
