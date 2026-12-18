import type { PackSpec, PlacedPack } from '../game/encounter/packs';
import type { Chamber, LevelDef } from '../world/level';

/**
 * Give vex's rolled packs (`rollPacks`, in path order) a place in the level. The start and boss chambers stay empty. The last
 * pack (the biggest) always stands in the last path chamber before the gate; the rest fill the path chambers in order. When
 * there are more packs than path chambers the cheapest extras guard branch chambers (one each, branches never get more than one);
 * anything left doubles up on the path from the back. `finale` (the incursion's forced germ) is added to that last pack if it
 * is missing. Each pack's centre is one of its chamber's free slots, so it stands on open floor. Pure and seeded by `rand`.
 */
export function placePacks(level: LevelDef, specs: readonly PackSpec[], rand: () => number, finale?: { germ: string; count: number }): PlacedPack[] {
  const bySection = (a: { section: number }, b: { section: number }): number => a.section - b.section;
  const path = level.chambers.filter((c) => c.kind === 'combat' && c.onPath).sort(bySection);
  const branches = level.chambers.filter((c) => c.kind === 'branch').sort(bySection);
  if (!path.length && !branches.length || !specs.length) return [];
  const homesOf = (): Chamber[] => (path.length ? path : branches);
  const lastHome = homesOf().at(-1)!;

  const last = specs.length - 1;
  const rest = specs.slice(0, last).map((spec, i) => ({ spec, i }));
  const homeFor = new Map<number, Chamber>([[last, lastHome]]);
  const pathSlots = path.length ? path.slice(0, -1) : [];
  // overflow beyond the path goes to branches, cheapest first
  const overflow = Math.max(0, rest.length - pathSlots.length);
  const toBranch = new Set(
    path.length ? [...rest].sort((a, b) => a.spec.cost - b.spec.cost || b.i - a.i).slice(0, Math.min(overflow, branches.length)).map((r) => r.i) : [],
  );
  let next = 0;
  for (const r of rest) {
    if (toBranch.has(r.i)) homeFor.set(r.i, branches[[...toBranch].sort((a, b) => a - b).indexOf(r.i)]!);
    else if (next < pathSlots.length) homeFor.set(r.i, pathSlots[next++]!);
    else homeFor.set(r.i, pathSlots.length ? pathSlots[pathSlots.length - 1 - ((next++ - pathSlots.length) % pathSlots.length)]! : lastHome);
  }

  return specs.map((s, i) => {
    const home = homeFor.get(i)!;
    const slots = level.slots.filter((sl) => sl.chamber === home.id);
    const at = slots.length ? slots[Math.floor(rand() * slots.length)]! : { x: home.cx, z: home.cz };
    let spec = s;
    if (finale && i === last) {
      const have = s.germs.filter((g) => g === finale.germ).length;
      if (have < finale.count) spec = { ...s, germs: [...s.germs, ...Array<string>(finale.count - have).fill(finale.germ)] };
    }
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
