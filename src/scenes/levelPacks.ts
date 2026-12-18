import type { PackSpec, PlacedPack } from '../game/encounter/packs';
import type { LevelDef } from '../world/level';

/**
 * Give vex's rolled packs (`rollPacks`, in path order) a place in the level: one pack per chamber (the start and boss chambers
 * stay empty), the earliest chambers first, branches last; extra packs double up in the later chambers. Each pack's centre is one of
 * its chamber's free slots, so it stands on open floor. Pure and seeded by `rand`.
 */
export function placePacks(level: LevelDef, specs: readonly PackSpec[], rand: () => number): PlacedPack[] {
  const homes = level.chambers
    .filter((c) => c.kind === 'combat' || c.kind === 'branch')
    .sort((a, b) => Number(!a.onPath) - Number(!b.onPath) || a.section - b.section);
  if (!homes.length) return [];
  return specs.map((spec, i) => {
    // path chambers in order first; past the end, double up from the back of the path
    const home = i < homes.length ? homes[i]! : homes[homes.length - 1 - ((i - homes.length) % homes.length)]!;
    const slots = level.slots.filter((s) => s.chamber === home.id);
    const at = slots.length ? slots[Math.floor(rand() * slots.length)]! : { x: home.cx, z: home.cz };
    return { spec, at: { x: at.x, z: at.z } };
  });
}

/** Floor test for `layoutPack`: inside the chamber's floor, off obstacles and chests. */
export function floorOk(level: LevelDef, margin = 0.7): (x: number, z: number) => boolean {
  return (x, z) =>
    level.floors.some((f) => x > f.x0 + margin && x < f.x1 - margin && z > f.z0 + margin && z < f.z1 - margin) &&
    !level.obstacles.some((o) => Math.abs(o.x - x) < o.w / 2 + margin && Math.abs(o.z - z) < o.d / 2 + margin) &&
    !level.chests.some((c) => Math.abs(c.x - x) < c.size / 2 + margin && Math.abs(c.z - z) < c.size / 2 + margin);
}
